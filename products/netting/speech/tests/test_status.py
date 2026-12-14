# SPDX-License-Identifier: AGPL-3.0-only
"""V1: GET /status from the adapters (fakes). VOICE.md Architecture; TEST-CONTRACT.md "V1"."""
import pytest
from fastapi.testclient import TestClient

from netting_speech import create_app
from netting_speech.adapters.gpu import FakeGpu
from netting_speech.adapters.stt import FakeStt
from netting_speech.adapters.tts import FakeTts
from netting_speech.adapters.vad import FakeVad
from netting_speech.config import SpeechConfig

KEYS = {"stt", "tts", "vad", "agent", "gpu"}
GPU = {"name": "[gpu-1]", "vramTotal": 16376}


def status(config):
    with TestClient(create_app(config)) as c:
        r = c.get("/status")
        assert r.status_code == 200
        assert r.headers["content-type"].startswith("application/json")
        return r.json()


def test_all_models_present_reports_each_model_id():
    s = status(SpeechConfig(stt=FakeStt(), tts=FakeTts(), vad=FakeVad(), gpu=FakeGpu(GPU), agent=True))
    assert s == {"stt": "parakeet-tdt-0.6b-v3", "tts": "kokoro-82m", "vad": "silero", "agent": True, "gpu": GPU}
    assert set(s) == KEYS and isinstance(s["agent"], bool)


@pytest.mark.parametrize("missing", ["stt", "tts", "vad"])
def test_a_missing_model_is_null_and_the_others_stay(missing):
    parts = {"stt": FakeStt(), "tts": FakeTts(), "vad": FakeVad()}
    parts[missing] = type(parts[missing])(available=False)
    s = status(SpeechConfig(gpu=FakeGpu(GPU), agent=False, **parts))
    expected = {"stt": "parakeet-tdt-0.6b-v3", "tts": "kokoro-82m", "vad": "silero"}
    expected[missing] = None
    assert {k: s[k] for k in ("stt", "tts", "vad")} == expected
    assert s["gpu"] == GPU


def test_every_model_missing_is_all_null_and_agent_false():
    s = status(SpeechConfig(stt=FakeStt(available=False), tts=FakeTts(available=False), vad=FakeVad(available=False), gpu=FakeGpu(None), agent=True))
    assert s == {"stt": None, "tts": None, "vad": None, "agent": False, "gpu": None}


def test_agent_is_false_by_default_in_the_v1_scaffold():
    """The talk-through agent is built in V6 (A): the V1 default config never claims it."""
    s = status(SpeechConfig(stt=FakeStt(), tts=FakeTts(), vad=FakeVad(), gpu=FakeGpu(GPU)))
    assert s["agent"] is False


def test_agent_needs_the_agent_flag_and_speech_to_text():
    """(A) agent is true only when the config enables it and stt is present (Push to talk needs STT only; VOICE.md Talk modes)."""
    on = status(SpeechConfig(stt=FakeStt(), tts=FakeTts(available=False), vad=FakeVad(available=False), gpu=FakeGpu(None), agent=True))
    assert on["agent"] is True
    off = status(SpeechConfig(stt=FakeStt(available=False), tts=FakeTts(), vad=FakeVad(), gpu=FakeGpu(None), agent=True))
    assert off["agent"] is False


def test_no_gpu_gives_gpu_null_and_models_may_still_run_on_cpu():
    """(A) No GPU: gpu is null; stt and tts still report their ids if their models are present (CPU run). Status never invents a GPU."""
    s = status(SpeechConfig(stt=FakeStt(), tts=FakeTts(), vad=FakeVad(), gpu=FakeGpu(None), agent=True))
    assert s["gpu"] is None
    assert s["stt"] == "parakeet-tdt-0.6b-v3" and s["tts"] == "kokoro-82m" and s["vad"] == "silero"


def test_gpu_shape_is_name_and_vram_total_only():
    s = status(SpeechConfig(stt=FakeStt(), tts=FakeTts(), vad=FakeVad(), gpu=FakeGpu({**GPU, "driver": "x", "temp": 40})))
    assert set(s["gpu"]) == {"name", "vramTotal"}
    assert isinstance(s["gpu"]["name"], str) and isinstance(s["gpu"]["vramTotal"], int)


def test_status_is_read_live_on_every_call():
    stt = FakeStt(available=False)
    with TestClient(create_app(SpeechConfig(stt=stt, tts=FakeTts(), vad=FakeVad(), gpu=FakeGpu(None)))) as c:
        assert c.get("/status").json()["stt"] is None
        stt.available = True  # model download finished while the service runs
        assert c.get("/status").json()["stt"] == "parakeet-tdt-0.6b-v3"
        stt.available = False
        assert c.get("/status").json()["stt"] is None


class Boom:
    def model_id(self):
        raise RuntimeError("adapter exploded [no-secret]")

    def info(self):
        raise RuntimeError("gpu exploded")


def test_an_adapter_that_raises_reads_as_null_not_a_500():
    s = status(SpeechConfig(stt=Boom(), tts=FakeTts(), vad=Boom(), gpu=Boom(), agent=True))
    assert s["stt"] is None and s["vad"] is None and s["gpu"] is None
    assert s["tts"] == "kokoro-82m"
    assert s["agent"] is False  # stt is null


def test_status_makes_no_network_connection_at_all(no_outbound_network):
    status(SpeechConfig(stt=FakeStt(), tts=FakeTts(), vad=FakeVad(), gpu=FakeGpu(GPU)))
    assert no_outbound_network == []


def test_only_get_is_allowed_and_unknown_paths_are_404(full_config):
    with TestClient(create_app(full_config)) as c:
        assert c.post("/status").status_code == 405
        assert c.get("/nope").status_code == 404
