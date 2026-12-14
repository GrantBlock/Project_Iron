# SPDX-License-Identifier: AGPL-3.0-only
"""V1: the service restarts cleanly: create/shutdown twice, no leaked threads or files. TEST-CONTRACT.md "V1"."""
import gc
import os
import threading

from fastapi.testclient import TestClient

from netting_speech import create_app


def open_fds():
    return {fd for fd in os.listdir("/proc/self/fd")}


def cycle(config):
    with TestClient(create_app(config)) as c:
        assert c.get("/status").status_code == 200


def settle():
    gc.collect()


def test_create_and_shutdown_twice_leaks_no_threads(full_config):
    cycle(full_config)  # warm-up: lazy imports, event-loop helper threads owned by the test client library
    settle()
    before = {t.ident for t in threading.enumerate()}
    cycle(full_config)
    cycle(full_config)
    settle()
    after = {t.ident for t in threading.enumerate()}
    assert after <= before, [t.name for t in threading.enumerate() if t.ident not in before]


def test_create_and_shutdown_twice_leaks_no_file_descriptors(full_config):
    cycle(full_config)
    settle()
    before = len(open_fds())
    cycle(full_config)
    cycle(full_config)
    settle()
    assert len(open_fds()) <= before


def test_second_instance_from_the_same_config_gives_the_same_status(full_config):
    with TestClient(create_app(full_config)) as c1:
        first = c1.get("/status").json()
    with TestClient(create_app(full_config)) as c2:
        assert c2.get("/status").json() == first


def test_two_apps_at_once_are_independent(full_config):
    from netting_speech.adapters.stt import FakeStt
    from netting_speech.config import SpeechConfig
    a = TestClient(create_app(full_config))
    b = TestClient(create_app(SpeechConfig(stt=FakeStt(available=False))))
    with a, b:
        assert a.get("/status").json()["stt"] == "parakeet-tdt-0.6b-v3"
        assert b.get("/status").json()["stt"] is None


def test_adapters_are_closed_on_shutdown_when_they_have_close(full_config):
    """(A) Adapters may define close(); the app calls it once per adapter on shutdown, never at startup (the Coder's real adapters free GPU memory there)."""
    closed = []

    class Closing:
        def __init__(self, name):
            self.name = name

        def model_id(self):
            return None

        def info(self):
            return None

        def close(self):
            closed.append(self.name)

    from netting_speech.config import SpeechConfig
    cfg = SpeechConfig(stt=Closing("stt"), tts=Closing("tts"), vad=Closing("vad"), gpu=Closing("gpu"))
    with TestClient(create_app(cfg)) as c:
        c.get("/status")
        assert closed == []
    assert sorted(closed) == ["gpu", "stt", "tts", "vad"]
