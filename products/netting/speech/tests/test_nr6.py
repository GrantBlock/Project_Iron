# SPDX-License-Identifier: AGPL-3.0-only
"""NR6 (Stretch), speech side: item 4 (bind 127.0.0.1, never localhost) and item 6 (POST /tts body cap, 413 before reading it all).
Core-side items are in core/test/nr6.test.ts; the ticket is tickets/NR6.md. Fakes only, synthetic data."""
import asyncio
import json

import pytest
from fastapi.testclient import TestClient

from netting_speech import create_app
from netting_speech.adapters.gpu import FakeGpu
from netting_speech.adapters.stt import FakeStt
from netting_speech.adapters.tts import FakeTts
from netting_speech.adapters.vad import FakeVad
from netting_speech.config import SpeechConfig

TTS_BODY_CAP = 16 * 1024  # (A) NR6 item 6


def make_app():
    return create_app(SpeechConfig(stt=FakeStt(), tts=FakeTts(), vad=FakeVad(), gpu=FakeGpu(None)))


# --- item 4: bind 127.0.0.1, never localhost ----------------------------------------------------------------------
@pytest.mark.parametrize("argv,expected", [([], "127.0.0.1"), (["--host", "localhost"], "127.0.0.1"), (["--host", "127.0.0.1"], "127.0.0.1"),
                                           (["--host", "127.5.6.7"], "127.5.6.7"), (["--host", "::1"], "::1")])
def test_uvicorn_is_given_a_literal_loopback_address_never_localhost(monkeypatch, tmp_path, argv, expected):
    """`localhost` is resolved by the system resolver (/etc/hosts, nsswitch); the service must bind a literal address."""
    import uvicorn

    from netting_speech.__main__ import main

    monkeypatch.setenv("NETTING_SPEECH_MODELS_DIR", str(tmp_path / "empty-models"))
    seen = {}
    monkeypatch.setattr(uvicorn, "run", lambda app, **kw: seen.update(kw))
    assert main(argv) == 0
    assert seen["host"] == expected
    assert seen["host"] != "localhost"


def test_localhost_is_still_accepted_as_an_argument():
    """Existing contract (test_cli): validate_host("localhost") passes; only the address handed to uvicorn changes."""
    from netting_speech.config import validate_host

    assert validate_host("localhost") == "localhost"


# --- item 6: POST /tts body cap -----------------------------------------------------------------------------------
async def asgi_post(app, path, headers, chunks):
    """Drives the ASGI app by hand so the test can see how much of the body the handler asked for."""
    stats = {"receive_calls": 0, "bytes": 0}
    it = iter(chunks)
    sent = []

    async def receive():
        stats["receive_calls"] += 1
        try:
            c = next(it)
        except StopIteration:
            return {"type": "http.request", "body": b"", "more_body": False}
        stats["bytes"] += len(c)
        return {"type": "http.request", "body": c, "more_body": True}

    async def send(msg):
        sent.append(msg)

    scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST", "path": path, "raw_path": path.encode(),
             "query_string": b"", "root_path": "", "scheme": "http", "server": ("127.0.0.1", 8765), "client": ("127.0.0.1", 50000),
             "headers": [(k.lower().encode(), v.encode()) for k, v in headers.items()], "state": {}}
    await asyncio.wait_for(app(scope, receive, send), 10)
    status = next(m["status"] for m in sent if m["type"] == "http.response.start")
    body = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    return status, body, stats


def endless(chunk=1024, limit=10 * 1024 * 1024):
    sent = 0
    while sent < limit:
        yield b" " * chunk
        sent += chunk


def test_declared_content_length_over_cap_is_413_without_reading_the_body():
    app = make_app()
    status, body, stats = asyncio.run(asgi_post(app, "/tts", {"content-type": "application/json", "content-length": str(TTS_BODY_CAP + 1)},
                                                [b" " * 1024] * 20))
    assert status == 413
    assert json.loads(body)["code"]
    assert stats["bytes"] == 0, "read the body although Content-Length already exceeded the cap"


def test_huge_declared_content_length_is_413_without_reading_the_body():
    app = make_app()
    status, _body, stats = asyncio.run(asgi_post(app, "/tts", {"content-type": "application/json", "content-length": str(500 * 1024 * 1024)}, endless()))
    assert status == 413
    assert stats["bytes"] == 0


def test_streamed_body_without_content_length_is_cut_at_the_cap():
    """Chunked upload: no Content-Length to check, so the read itself stops at the cap (A: 16 KiB, plus at most one chunk)."""
    app = make_app()
    status, body, stats = asyncio.run(asgi_post(app, "/tts", {"content-type": "application/json", "transfer-encoding": "chunked"}, endless()))
    assert status == 413
    assert json.loads(body)["code"]
    assert stats["bytes"] <= TTS_BODY_CAP + 4096, f"consumed {stats['bytes']} bytes before refusing"


def test_a_lying_content_length_cannot_get_past_the_cap():
    """Content-Length says 100 bytes, the client keeps sending: still cut at the cap."""
    app = make_app()
    status, _body, stats = asyncio.run(asgi_post(app, "/tts", {"content-type": "application/json", "content-length": "100"}, endless()))
    assert status == 413
    assert stats["bytes"] <= TTS_BODY_CAP + 4096


def test_body_exactly_at_the_cap_is_accepted_and_one_byte_over_is_413():
    c = TestClient(make_app())
    base = json.dumps({"text": "Issue three: which door hardware?"}).encode()
    at = base + b" " * (TTS_BODY_CAP - len(base))
    over = at + b" "
    ok = c.post("/tts", content=at, headers={"content-type": "application/json"})
    assert ok.status_code == 200 and ok.headers["content-type"] == "audio/wav"
    no = c.post("/tts", content=over, headers={"content-type": "application/json"})
    assert no.status_code == 413


def test_normal_and_existing_error_paths_are_unchanged():
    c = TestClient(make_app())
    assert c.post("/tts", json={"text": "Hello there."}).status_code == 200
    assert c.post("/tts", content=b"{not json", headers={"content-type": "application/json"}).status_code == 400
    assert c.post("/tts", json={"text": "x" * 2001}).status_code == 413
