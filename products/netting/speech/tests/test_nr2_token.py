# SPDX-License-Identifier: AGPL-3.0-only
"""NR2 (RUN2): the speech service reads its core `ai` token from systemd's $CREDENTIALS_DIRECTORY/speech-ai.token and the core URL
from NETTING_CORE_URL; a revoked token (core answers 401) fails the turn cleanly. Fakes only; placeholder token. tickets/NR2.md."""
import logging
import os
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from netting_speech import create_app
from netting_speech.adapters.llm import CoreLlm, CoreLlmError
from netting_speech.config import SpeechConfig
from netting_speech.adapters.gpu import FakeGpu
from netting_speech.adapters.stt import FakeStt
from netting_speech.adapters.tts import FakeTts
from netting_speech.adapters.vad import FakeVad
from pipeline_fakes import FakeSttV4, FakeTtsV4, FakeVadV4, SILENCE, SPEECH
from voice_http_fakes import Factory, RealClock, StubCore, wait_for

TOKEN = "nt_placeholder-SECRET-0123456789abcdefghijklmnopqrstuv"
HIST = [{"role": "user", "text": "private user words"}]
ROOT = Path(__file__).resolve().parents[2]


def creds(tmp_path, content=TOKEN + "\n", name="speech-ai.token"):
    d = tmp_path / "creds"
    d.mkdir(exist_ok=True)
    if content is not None:
        (d / name).write_text(content)
    return {"CREDENTIALS_DIRECTORY": str(d)}


async def collect(agen):
    return [c async for c in agen]


@pytest.fixture
def anyio_backend():
    return "asyncio"


# --- reading the token -------------------------------------------------------------------------
def test_read_core_token_reads_the_credential_file_and_strips_the_newline(tmp_path):
    from netting_speech.config import read_core_token
    assert read_core_token(creds(tmp_path)) == TOKEN
    assert read_core_token(creds(tmp_path, content=f"  {TOKEN}\r\n\n")) == TOKEN


@pytest.mark.parametrize("env_kind", ["no_dir_var", "dir_missing", "file_missing", "empty", "blank", "multiline"])
def test_read_core_token_fails_closed_without_leaking(tmp_path, env_kind):
    from netting_speech.config import read_core_token
    env = {
        "no_dir_var": {},
        "dir_missing": {"CREDENTIALS_DIRECTORY": str(tmp_path / "nope")},
        "file_missing": creds(tmp_path, content=None),
        "empty": creds(tmp_path, content=""),
        "blank": creds(tmp_path, content="  \n"),
        "multiline": creds(tmp_path, content=f"{TOKEN}\nsecond-line-SECRET\n"),
    }[env_kind]
    with pytest.raises(ValueError) as e:
        read_core_token(env)
    blob = repr(e.value) + str(e.value)
    assert TOKEN not in blob and "second-line-SECRET" not in blob


def test_the_token_is_not_taken_from_other_env_vars_or_other_file_names(tmp_path):
    from netting_speech.config import read_core_token
    env = {**creds(tmp_path, content=None), "NETTING_CORE_TOKEN": TOKEN, "NETTING_SPEECH_AI_TOKEN": TOKEN, "TOKEN": TOKEN}
    (Path(env["CREDENTIALS_DIRECTORY"]) / "other.token").write_text(TOKEN)
    with pytest.raises(ValueError):
        read_core_token(env)


def test_from_env_builds_a_working_corellm_and_needs_core_url(tmp_path):
    env = {**creds(tmp_path), "NETTING_CORE_URL": "http://127.0.0.1:3800"}
    llm = CoreLlm.from_env(env)
    assert isinstance(llm, CoreLlm) and TOKEN not in repr(llm) + str(llm)
    with pytest.raises(ValueError):
        CoreLlm.from_env(creds(tmp_path))  # no NETTING_CORE_URL
    for bad in ("http://100.64.0.7:3800", "http://example.com", "https://127.0.0.1:3800", "http://localhost:3800"):
        with pytest.raises(ValueError) as e:
            CoreLlm.from_env({**creds(tmp_path), "NETTING_CORE_URL": bad})
        assert TOKEN not in str(e.value)
    with pytest.raises(ValueError):
        CoreLlm.from_env({"NETTING_CORE_URL": "http://127.0.0.1:3800"})  # no credentials directory


@pytest.mark.anyio
async def test_speech_calls_core_with_the_file_token_as_a_bearer_header(tmp_path):
    with StubCore(pieces=("Hello ", "there.")) as core:
        llm = CoreLlm.from_env({**creds(tmp_path), "NETTING_CORE_URL": core.base})
        out = await collect(llm.turn(HIST, "next question"))
    assert "".join(out) == "Hello there."
    r = core.requests[0]
    assert r["path"] == "/api/v1/ai/run" and r["headers"]["authorization"] == f"Bearer {TOKEN}"


# --- revoked token: core answers 401 -----------------------------------------------------------
@pytest.mark.anyio
async def test_a_revoked_token_gets_401_and_the_error_is_clean(tmp_path, caplog):
    caplog.set_level(logging.DEBUG)
    with StubCore(status=401) as core:
        llm = CoreLlm.from_env({**creds(tmp_path), "NETTING_CORE_URL": core.base})
        with pytest.raises(CoreLlmError) as e:
            await collect(llm.turn(HIST, "a private question"))
    assert "401" in str(e.value)
    blob = repr(e.value) + str(e.value) + "".join(r.getMessage() + str(r.args) for r in caplog.records)
    for secret in (TOKEN, "private user words", "a private question"):
        assert secret not in blob


def _client(tmp_path, monkeypatch, core_base, with_token=True):
    monkeypatch.setenv("NETTING_CORE_URL", core_base)
    monkeypatch.delenv("CREDENTIALS_DIRECTORY", raising=False)
    if with_token:
        monkeypatch.setenv("CREDENTIALS_DIRECTORY", creds(tmp_path)["CREDENTIALS_DIRECTORY"])
    clock, f = RealClock(), Factory()
    cfg = SpeechConfig(stt=FakeStt(), tts=FakeTts(), vad=FakeVad(), gpu=FakeGpu(None), agent=True)
    voice = dict(stt=FakeSttV4(clock, delay=0.01), vad=FakeVadV4(60), tts=FakeTtsV4(clock, first=0.005, gap=0.005, n=2), clock=clock, transport_factory=f)  # no llm
    return TestClient(create_app(cfg, voice=voice)), f


def _make(c):
    return c.post("/voice/sessions", json={"kind": "talkthrough", "path": "plans/a.pdf", "mode": "call"})


def _talk(t):
    for _ in range(20):
        t.push_frame(SPEECH)
    for _ in range(10):
        t.push_frame(SILENCE)


def test_the_real_llm_is_built_from_the_credential_file_and_the_turn_reaches_core_with_it(tmp_path, monkeypatch):
    with StubCore() as core:
        c, f = _client(tmp_path, monkeypatch, core.base)
        with c:
            sid = _make(c).json()["sessionId"]
            c.post(f"/voice/sessions/{sid}/answer", json={"sdp": "x"})
            _talk(f.made[0])
            assert wait_for(lambda: f.made[0].finals("agent"))
    assert core.requests and core.requests[0]["headers"]["authorization"] == f"Bearer {TOKEN}"


def test_without_the_credential_file_a_session_is_a_clean_503_not_a_crash(tmp_path, monkeypatch):
    with StubCore() as core:
        c, _ = _client(tmp_path, monkeypatch, core.base, with_token=False)
        with c:
            r = _make(c)
            assert r.status_code == 503 and r.json()["code"] == "voice_unavailable"
            assert c.get("/status").status_code == 200
    assert core.requests == []


def test_a_revoked_token_mid_session_fails_the_turn_cleanly_and_leaks_nothing(tmp_path, monkeypatch, caplog):
    caplog.set_level(logging.DEBUG)
    with StubCore(status=401) as core:
        c, f = _client(tmp_path, monkeypatch, core.base)
        with c:
            sid = _make(c).json()["sessionId"]
            c.post(f"/voice/sessions/{sid}/answer", json={"sdp": "x"})
            t = f.made[0]
            _talk(t)
            assert wait_for(lambda: core.requests)  # the turn reached core and got 401
            wait_for(lambda: False, timeout=0.5)
            assert c.get(f"/voice/sessions/{sid}").status_code == 200  # no crash: the session is still there
            assert c.post(f"/voice/sessions/{sid}/end").status_code in (200, 204)
    texts = [m["text"] for m in t.captions if m["speaker"] == "agent"]
    assert not texts or all(TOKEN not in x and "401" not in x for x in texts)
    log = "\n".join(r.getMessage() + str(r.args) + repr(r.__dict__.get("exc_info")) for r in caplog.records)
    assert TOKEN not in log


# --- the unit hands the file to the service ----------------------------------------------------
def test_the_speech_unit_loads_the_credential_and_names_the_core_url():
    unit = (ROOT / "install/host/systemd/netting-speech.service").read_text()
    assert re.search(r"^LoadCredential=speech-ai\.token:/etc/netting/secrets/speech-ai\.token\s*$", unit, re.M)
    m = re.search(r"^Environment=\"?NETTING_CORE_URL=(http://127\.0\.0\.1:\d+)\"?\s*$", unit, re.M)
    assert m, "the unit must set NETTING_CORE_URL to a loopback http URL"
    assert not re.search(r"(?i)token=|nt_[A-Za-z0-9_-]{20,}", unit.replace("speech-ai.token", ""))
