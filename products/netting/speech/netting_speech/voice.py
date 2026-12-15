# SPDX-License-Identifier: AGPL-3.0-only
"""V4 r2: the speech service's /voice/sessions routes. Each session is one transport (from `transport_factory`) and one
`Pipeline`; core is the only client (loopback). Wire format (A, TEST-CONTRACT.md "V4 r2"): create `{kind, path?, issues?, mode}`
-> `{sessionId, webrtcOffer}`; answer `{sdp}`; mode `{mode}`; end; GET -> `{sessionId, mode, state, ...}`."""
import json
import re
import uuid

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response

from .pipeline import MODES, Pipeline

KINDS = ("talkthrough",)
_ID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")


def _err(status, code, message):
    return JSONResponse({"code": code, "message": message}, status_code=status)


def _unavailable():
    return _err(503, "voice_unavailable", "Live voice is not available on this host")


class _Session:
    def __init__(self, sid, kind, transport, pipeline):
        self.id, self.kind, self.transport, self.pipeline = sid, kind, transport, pipeline
        self.audio_taken = False  # V7 (A): the recording is deleted from the service once core has fetched it

    @property
    def ended(self):
        return self.pipeline.ended


class VoiceSessions:
    """Owns the live sessions of one app. `parts` holds stt, vad, llm, tts, clock and transport_factory; None = real, lazy."""

    def __init__(self, parts=None):
        self.parts = dict(parts) if parts else None
        self.sessions: dict[str, _Session] = {}

    def _factory(self):
        if self.parts is not None and self.parts.get("transport_factory") is not None:
            return self.parts["transport_factory"]
        from .transport import make_transport

        return lambda session_id, kind: make_transport("smallwebrtc")

    def _models(self):
        p = self.parts or {}
        need = ("stt", "vad", "llm", "tts", "clock")
        if p.get("llm") is None and all(p.get(k) is not None for k in need if k != "llm"):
            import os

            from .adapters.llm import CoreLlm

            p = {**p, "llm": CoreLlm.from_env(os.environ)}  # NR2: lazily, per session; a ValueError is the clean 503
        if any(p.get(k) is None for k in need):
            raise RuntimeError("voice models are not configured")  # (A) real host wiring: TESTER-NOTES
        return {k: p[k] for k in need}

    async def create(self, kind, mode):
        sid = str(uuid.uuid4())
        transport = None
        try:
            transport = self._factory()(sid, kind)
            models = self._models()
            pipeline = Pipeline(transport=transport, mode=mode, **models)
            offer = await transport.create_offer()
            await pipeline.start()
        except Exception:
            if transport is not None:
                try:
                    await transport.close()
                except Exception:
                    pass
            return None
        self.sessions[sid] = _Session(sid, kind, transport, pipeline)
        return {"sessionId": sid, "webrtcOffer": offer}

    def get(self, sid):
        return self.sessions.get(sid) if isinstance(sid, str) and _ID.fullmatch(sid) else None

    async def end_all(self):
        for s in list(self.sessions.values()):
            try:
                await s.pipeline.end()
            except Exception:
                pass


async def _json(request: Request):
    try:
        return json.loads(await request.body() or b"null")
    except ValueError:
        return _BAD


_BAD = object()


def register(app: FastAPI, voice: VoiceSessions):
    @app.post("/voice/sessions")
    async def create(request: Request):
        b = await _json(request)
        if not isinstance(b, dict):
            return _err(400, "bad_request", "Body must be a JSON object")
        if b.get("kind") not in KINDS:
            return _err(400, "bad_kind", "kind must be talkthrough")
        if b.get("mode") not in MODES:
            return _err(400, "bad_mode", "mode must be call or push_to_talk")
        if "path" in b and not isinstance(b["path"], str):
            return _err(400, "bad_path", "path must be a string")
        if "issues" in b and not isinstance(b["issues"], list):
            return _err(400, "bad_issues", "issues must be a list")
        out = await voice.create(b["kind"], b["mode"])
        if out is None:
            return _unavailable()
        return JSONResponse(out, status_code=201)

    def _find(sid):
        s = voice.get(sid)
        return s, (None if s else _err(404, "not_found", "Voice session not found"))

    @app.post("/voice/sessions/{sid}/answer")
    async def answer(sid: str, request: Request):
        s, e = _find(sid)
        if e:
            return e
        b = await _json(request)
        if not isinstance(b, dict) or not isinstance(b.get("sdp"), str) or not b["sdp"]:
            return _err(400, "bad_request", "Body must be { sdp }")
        if s.ended:
            return _err(409, "session_ended", "The voice session has ended")
        try:
            await s.transport.accept_answer(b["sdp"])
        except Exception:
            return _unavailable()
        return Response(status_code=204)

    @app.post("/voice/sessions/{sid}/mode")
    async def mode(sid: str, request: Request):
        s, e = _find(sid)
        if e:
            return e
        b = await _json(request)
        if not isinstance(b, dict) or b.get("mode") not in MODES:
            return _err(400, "bad_mode", "mode must be call or push_to_talk")
        if s.ended:
            return _err(409, "session_ended", "The voice session has ended")
        await s.pipeline.set_mode(b["mode"])
        return Response(status_code=204)

    @app.post("/voice/sessions/{sid}/end")
    async def end(sid: str):
        s, e = _find(sid)
        if e:
            return e
        await s.pipeline.end()
        return Response(status_code=204)

    @app.get("/voice/sessions/{sid}")
    async def state(sid: str):
        s, e = _find(sid)
        if e:
            return e
        return {"sessionId": s.id, "mode": s.pipeline.mode, "state": ("dropped" if s.pipeline.dropped else "ended") if s.ended else "live",
                "currentIssueId": None, "answered": [], "deferred": []}

    @app.get("/voice/sessions/{sid}/audio")
    async def audio(sid: str):
        """V7 (A): the Opus recording of an ended or dropped (partial) session, for core only (loopback). Served once, then deleted."""
        s, e = _find(sid)
        if e:
            return e
        if not s.ended:
            return _err(409, "session_live", "The recording is ready when the session has ended")
        rec = getattr(s.transport, "recording", None)
        data = None
        if not s.audio_taken and callable(rec):
            try:
                data = await rec() if _isasync(rec) else rec()
            except Exception:
                data = None
        if not isinstance(data, (bytes, bytearray)) or not data:
            return _err(404, "no_recording", "No recording for this session")
        s.audio_taken = True
        clear = getattr(s.transport, "drop_recording", None)
        if callable(clear):
            try:
                clear()
            except Exception:
                pass
        return Response(content=bytes(data), media_type="audio/ogg")


def _isasync(fn):
    import inspect

    return inspect.iscoroutinefunction(fn)
