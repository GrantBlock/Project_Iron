# SPDX-License-Identifier: AGPL-3.0-only
"""FastAPI app: GET /status read live from the adapters on every call; V2 transcription jobs (POST /jobs, GET /jobs[/{id}])."""
import json
import re
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from .config import SpeechConfig
from .jobs import JobQueue, fmt_of

MAX_AUDIO = 500_000_000  # (A) 500 MB per job, checked before conversion (core uses the same cap)
_LANG = re.compile(r"[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})?")

PARTS = ("stt", "tts", "vad", "gpu")


def _model(adapter) -> Optional[str]:
    try:
        v = adapter.model_id()
        return v if isinstance(v, str) else None
    except Exception:
        return None


def _gpu(adapter) -> Optional[dict]:
    try:
        i = adapter.info()
    except Exception:
        return None
    if not isinstance(i, dict) or not isinstance(i.get("name"), str) or not isinstance(i.get("vramTotal"), int) or isinstance(i.get("vramTotal"), bool):
        return None
    return {"name": i["name"], "vramTotal": i["vramTotal"]}


def read_status(config: SpeechConfig) -> dict:
    stt = _model(config.stt)
    return {
        "stt": stt,
        "tts": _model(config.tts),
        "vad": _model(config.vad),
        "agent": bool(config.agent) and stt is not None,
        "gpu": _gpu(config.gpu),
    }


def _err(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse({"code": code, "message": message}, status_code=status)


def _media_file(root: Path, rel) -> Optional[Path]:
    """`rel` relative under root; None for anything odd (absolute, backslash, encoded, dot segments, empty)."""
    if not isinstance(rel, str) or not rel or len(rel) > 4096 or rel.startswith("/") or "\\" in rel or "%" in rel or "\x00" in rel:
        return None
    if any(seg in ("", ".", "..") for seg in rel.split("/")):
        return None
    base = root.resolve()
    p = (base / rel).resolve()
    try:
        p.relative_to(base)
    except ValueError:
        return None
    return p


def create_app(config: Optional[SpeechConfig] = None) -> FastAPI:
    cfg = config if config is not None else SpeechConfig()
    jobs = JobQueue(cfg)

    @asynccontextmanager
    async def lifespan(_app):
        try:
            yield
        finally:
            jobs.stop()
            for name in PARTS:
                close = getattr(getattr(cfg, name), "close", None)
                if callable(close):
                    try:
                        close()
                    except Exception:
                        pass

    app = FastAPI(title="netting-speech", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

    @app.get("/status")
    def status() -> dict:
        return read_status(cfg)

    @app.post("/jobs")
    async def create_job(request: Request):
        cap = MAX_AUDIO
        clen = request.headers.get("content-length")
        if clen is not None and (not clen.isdigit() or int(clen) > cap):
            return _err(413, "too_large", "Audio is too large")  # body never read
        ctype = request.headers.get("content-type", "").split(";")[0].strip().lower()
        language = request.query_params.get("language") or None
        if ctype == "application/json":
            try:
                body = json.loads(await request.body())
            except ValueError:
                return _err(400, "bad_request", "Body is not JSON")
            if not isinstance(body, dict) or not isinstance(body.get("path"), str):
                return _err(400, "bad_request", "path is required")
            if body.get("language") is not None:
                language = body["language"]
            target = _media_file(cfg.media_dir, body["path"])
            if target is None:
                return _err(400, "bad_path", "Invalid path")
            name = target.name
            if fmt_of(name) is None:
                return _err(400, "unsupported_format", "Unsupported audio format")
            if not target.is_file():
                return _err(404, "not_found", "File not found")
            try:
                if target.stat().st_size > cap:
                    return _err(413, "too_large", "Audio is too large")
                data = target.read_bytes()
            except OSError:
                return _err(404, "not_found", "File not found")
        else:
            name = request.query_params.get("name", "")
            chunks, n = [], 0
            async for chunk in request.stream():
                n += len(chunk)
                if n > cap:
                    return _err(413, "too_large", "Audio is too large")
                chunks.append(chunk)
            data = b"".join(chunks)
        if language is not None and (not isinstance(language, str) or not _LANG.fullmatch(language)):
            return _err(400, "bad_language", "Invalid language code")
        fmt = fmt_of(name)
        if fmt is None:
            return _err(400, "unsupported_format", "Unsupported audio format")
        if not data:
            return _err(400, "empty", "Empty audio")
        if len(data) > cap:
            return _err(413, "too_large", "Audio is too large")
        if _model(cfg.stt) is None:
            return _err(503, "stt_unavailable", "No speech-to-text model is installed")
        return JSONResponse({"id": jobs.submit(data, fmt, language)}, status_code=202)

    @app.get("/jobs")
    def list_jobs():
        return {"items": jobs.list()}

    @app.get("/jobs/{job_id}")
    def get_job(job_id: str):
        j = jobs.get(job_id)
        return j if j is not None else _err(404, "not_found", "Job not found")

    return app
