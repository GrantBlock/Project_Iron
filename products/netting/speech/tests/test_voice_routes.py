# SPDX-License-Identifier: AGPL-3.0-only
"""V4 r2 (B1): speech-service /voice/sessions routes wired to Pipeline through an injected transport factory, plus an end-to-end
session against the real FastAPI app. TEST-CONTRACT.md "V4 r2". Fakes only; the lazy real transport is never loaded."""
import subprocess
import sys

import pytest
from fastapi.testclient import TestClient

from netting_speech import create_app
from netting_speech.adapters.gpu import FakeGpu
from netting_speech.adapters.llm import CoreLlm
from netting_speech.adapters.stt import FakeStt
from netting_speech.adapters.tts import FakeTts
from netting_speech.adapters.vad import FakeVad
from netting_speech.config import SpeechConfig
from pipeline_fakes import FakeLlmV4, FakeSttV4, FakeTtsV4, FakeVadV4, SILENCE, SPEECH
from voice_http_fakes import Factory, RealClock, StubCore, wait_for

ID = "11111111-2222-3333-4444-555555555555"


def cfg():
    return SpeechConfig(stt=FakeStt(), tts=FakeTts(), vad=FakeVad(), gpu=FakeGpu(None), agent=True)


def parts(clock=None, llm=None, eot=60):
    clock = clock or RealClock()
    return dict(
        stt=FakeSttV4(clock, delay=0.01), vad=FakeVadV4(eot), llm=llm or FakeLlmV4(clock, delay=0.01, chunks=("Issue one is doors.",)),
        tts=FakeTtsV4(clock, first=0.005, gap=0.005, n=2), clock=clock,
    )


def client(factory=None, **kw):
    factory = factory if factory is not None else Factory()
    return TestClient(create_app(cfg(), voice=dict(transport_factory=factory, **{**parts(), **kw}))), factory


def make(c, **body):
    b = {"kind": "talkthrough", "path": "plans/a.pdf", "mode": "call", **body}
    return c.post("/voice/sessions", json=b)


# --- create -----------------------------------------------------------------------------------------
def test_create_returns_session_id_and_offer_and_builds_one_transport():
    c, f = client()
    with c:
        r = make(c)
        assert r.status_code in (200, 201)
        b = r.json()
        assert set(b) == {"sessionId", "webrtcOffer"} and isinstance(b["sessionId"], str) and b["sessionId"]
        assert b["webrtcOffer"] == {"type": "offer", "sdp": f"v=0 fake-offer-{b['sessionId']}"}
        assert len(f.made) == 1 and f.made[0].session_id == b["sessionId"] and f.made[0].kind == "talkthrough"


def test_create_accepts_issues_and_optional_path_and_both_modes():
    c, f = client()
    with c:
        assert make(c, issues=[{"id": "i1", "text": "doors"}], mode="push_to_talk").status_code in (200, 201)
        assert c.post("/voice/sessions", json={"kind": "talkthrough", "mode": "call"}).status_code in (200, 201)


@pytest.mark.parametrize("body", [
    {"kind": "nope", "mode": "call"}, {"mode": "call"}, {"kind": "talkthrough", "mode": "walkie"}, {"kind": "talkthrough"},
    {"kind": "talkthrough", "mode": "call", "path": 5}, {"kind": "talkthrough", "mode": "call", "issues": "x"},
])
def test_create_validates_body_without_building_a_transport(body):
    c, f = client()
    with c:
        assert c.post("/voice/sessions", json=body).status_code == 400
        assert c.post("/voice/sessions", content=b"nope", headers={"content-type": "application/json"}).status_code == 400
        assert f.made == []


def test_distinct_sessions_get_distinct_ids():
    c, f = client()
    with c:
        assert make(c).json()["sessionId"] != make(c).json()["sessionId"]


# --- answer / mode / state / end ----------------------------------------------------------------
def test_answer_reaches_the_transport_and_validates():
    c, f = client()
    with c:
        sid = make(c).json()["sessionId"]
        assert c.post(f"/voice/sessions/{sid}/answer", json={}).status_code == 400
        assert c.post(f"/voice/sessions/{sid}/answer", json={"sdp": 5}).status_code == 400
        assert c.post(f"/voice/sessions/{sid}/answer", json={"sdp": "v=0 fake-answer"}).status_code in (200, 204)
        assert f.made[0].answers == ["v=0 fake-answer"]


def test_mode_switches_the_pipeline_and_state_reports_it():
    c, f = client()
    with c:
        sid = make(c).json()["sessionId"]
        assert c.get(f"/voice/sessions/{sid}").json()["mode"] == "call"
        assert c.post(f"/voice/sessions/{sid}/mode", json={"mode": "push_to_talk"}).status_code in (200, 204)
        s = c.get(f"/voice/sessions/{sid}").json()
        assert s["mode"] == "push_to_talk" and s["state"] == "live" and s["sessionId"] == sid
        assert c.post(f"/voice/sessions/{sid}/mode", json={"mode": "bogus"}).status_code == 400
        assert c.post(f"/voice/sessions/{sid}/mode", json={}).status_code == 400
        assert c.get(f"/voice/sessions/{sid}").json()["mode"] == "push_to_talk"  # unchanged by the bad calls


def test_end_closes_the_transport_once_is_idempotent_and_later_calls_conflict():
    c, f = client()
    with c:
        sid = make(c).json()["sessionId"]
        assert c.post(f"/voice/sessions/{sid}/end").status_code in (200, 204)
        assert c.post(f"/voice/sessions/{sid}/end").status_code in (200, 204)
        t = f.made[0]
        assert t.closed and t.close_calls == 1
        assert c.get(f"/voice/sessions/{sid}").json()["state"] == "ended"
        assert c.post(f"/voice/sessions/{sid}/mode", json={"mode": "call"}).status_code == 409
        assert c.post(f"/voice/sessions/{sid}/answer", json={"sdp": "x"}).status_code == 409


def test_unknown_or_malformed_ids_are_404_and_error_bodies_carry_no_internals():
    c, f = client()
    with c:
        for path in (ID, "nope", "..%2f..%2fetc"):
            for r in (c.get(f"/voice/sessions/{path}"), c.post(f"/voice/sessions/{path}/end"),
                      c.post(f"/voice/sessions/{path}/mode", json={"mode": "call"}), c.post(f"/voice/sessions/{path}/answer", json={"sdp": "x"})):
                assert r.status_code in (404, 400, 405) and "Traceback" not in r.text


def test_peer_hang_up_drops_the_session_and_releases_the_transport():
    c, f = client()
    with c:
        sid = make(c).json()["sessionId"]
        f.made[0].hang_up()
        assert wait_for(lambda: c.get(f"/voice/sessions/{sid}").json()["state"] == "dropped")  # V7 r2: no /end -> dropped
        assert f.made[0].closed


def test_service_shutdown_ends_every_live_session():
    c, f = client()
    with c:
        make(c), make(c)
    assert len(f.made) == 2 and all(t.closed for t in f.made)


def test_transport_factory_failure_is_a_503_without_internals_and_leaves_no_session():
    def boom(session_id, kind):
        raise RuntimeError("secret internal detail /opt/x")
    c, _ = client(factory=boom)
    with c:
        r = make(c)
        assert r.status_code == 503 and r.json()["code"] == "voice_unavailable" and "secret" not in r.text and "/opt" not in r.text


def test_without_a_transport_factory_the_real_one_is_lazy_and_missing_pipecat_is_503():
    with TestClient(create_app(cfg())) as c:  # no voice= : real SmallWebRTC would be built lazily; Pipecat is absent in the cloud
        r = make(c)
        assert r.status_code == 503 and r.json()["code"] == "voice_unavailable" and "pipecat" not in r.text.lower().replace("voice_unavailable", "")
        assert c.get("/status").status_code == 200  # the rest of the service is unaffected


def test_importing_the_app_and_creating_it_never_loads_pipecat_or_aiortc():
    import pathlib
    root = str(pathlib.Path(__file__).resolve().parents[1])
    code = (f"import sys; sys.path.insert(0, {root!r}); import netting_speech, netting_speech.app, netting_speech.pipeline, netting_speech.transport; "
            "bad=[m for m in sys.modules if m.split('.')[0] in ('pipecat','aiortc')]; print(bad); sys.exit(1 if bad else 0)")
    r = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stdout + r.stderr


def test_make_transport_error_paths():
    from netting_speech.transport import make_transport
    with pytest.raises(ValueError):
        make_transport("carrier-pigeon")
    try:
        import pipecat  # noqa: F401
    except ImportError:
        with pytest.raises(RuntimeError, match="(?i)pipecat"):
            make_transport("smallwebrtc")


# --- end to end: client -> speech HTTP app -> Pipeline (fake adapters) -> captions back ----------------
def speak(t, ms=400):
    for _ in range(ms // 20):
        t.push_frame(SPEECH)


def silence(t, ms=200):
    for _ in range(ms // 20):
        t.push_frame(SILENCE)


def test_e2e_session_returns_captions_and_audio_then_ends_clean():
    c, f = client()
    with c:
        sid = make(c).json()["sessionId"]
        assert c.post(f"/voice/sessions/{sid}/answer", json={"sdp": "v=0 fake-answer"}).status_code in (200, 204)
        t = f.made[0]
        speak(t), silence(t)
        assert wait_for(lambda: t.finals("agent")), t.captions
        assert t.finals("user") == ["what is the first issue"] and t.finals("agent") == ["Issue one is doors."]
        assert t.audio, "reply audio not sent to the transport"
        users = [i for i, m in enumerate(t.captions) if m["speaker"] == "user"]
        agents = [i for i, m in enumerate(t.captions) if m["speaker"] == "agent"]
        assert users[0] < agents[0] and set(t.captions[0]) == {"speaker", "text", "final"}
        assert c.post(f"/voice/sessions/{sid}/end").status_code in (200, 204)
        n = len(t.audio)
        speak(t)  # input after end goes nowhere
        assert t.closed and len(t.audio) == n


def test_e2e_two_sessions_do_not_share_state():
    c, f = client()
    with c:
        a, b = make(c).json()["sessionId"], make(c).json()["sessionId"]
        ta, tb = f.made
        speak(ta), silence(ta)
        assert wait_for(lambda: ta.finals("agent"))
        assert tb.captions == [] and tb.audio == []
        c.post(f"/voice/sessions/{a}/end")
        assert not tb.closed and c.get(f"/voice/sessions/{b}").json()["state"] == "live"


def test_e2e_with_the_real_corellm_against_a_loopback_core_stub():
    with StubCore() as core:
        llm = CoreLlm(base_url=core.base, token="tok-e2e-123")
        c, f = client(llm=llm)
        with c:
            sid = make(c).json()["sessionId"]
            c.post(f"/voice/sessions/{sid}/answer", json={"sdp": "x"})
            t = f.made[0]
            speak(t), silence(t)
            assert wait_for(lambda: t.finals("agent"))
        assert t.finals("agent") == ["Issue one  is doors.  Which hardware?".replace("  ", " ")] or "doors" in t.finals("agent")[0]
        assert core.requests and core.requests[0]["path"] == "/api/v1/ai/run"
