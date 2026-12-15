# SPDX-License-Identifier: AGPL-3.0-only
"""V3 r2 (review r1 blocking item B1, V4 dependencies). TEST-CONTRACT.md "V3 r2". Fakes only; no model, GPU or network."""
import os
import sys
import threading
import types

import pytest

from netting_speech.adapters import tts as tts_mod
from netting_speech.adapters.tts import MODEL_ID, VOICE, FakeTts, KokoroTts
from netting_speech.gpu_queue import BATCH, TTS, GpuQueue
from netting_speech.install import MODELS

OFFLINE = ("HF_HUB_OFFLINE", "TRANSFORMERS_OFFLINE", "HF_DATASETS_OFFLINE")


# --- B1: offline flags, install-time data only, fail closed -----------------
def make_models(root, g2p=True, voice=True):
    d = root / MODEL_ID
    (d / "g2p").mkdir(parents=True)
    (d / "kokoro-v1_0.pth").write_bytes(b"w")
    (d / "config.json").write_text("{}")
    if voice:
        (d / "voices").mkdir()
        (d / "voices" / f"{VOICE}.pt").write_bytes(b"v")
    if g2p:
        (d / "g2p" / "en_core_web_sm.bin").write_bytes(b"g")
    return root


@pytest.fixture
def fake_kokoro(monkeypatch):
    rec = types.SimpleNamespace(env_at_import=None, imports=0, pipelines=[], models=[])
    mod = types.ModuleType("kokoro")
    rec.env_at_import = None

    class KModel:
        def __init__(self, config=None, model=None):
            rec.models.append((config, model))

        def eval(self):
            return self

        def to(self, d):
            return self

    class KPipeline:
        def __init__(self, lang_code=None, model=None, **kw):
            rec.pipelines.append((lang_code, model, kw))

    mod.KModel, mod.KPipeline = KModel, KPipeline
    rec.mod = mod

    class Finder:  # runs the module body "at import": records the environment then
        pass

    def install():
        sys.modules.pop("kokoro", None)
        # a loader-less stand-in: the env is recorded the moment the adapter imports `kokoro`
        import importlib.abc, importlib.machinery

        class L(importlib.abc.Loader):
            def create_module(self, spec):
                return None

            def exec_module(self, m):
                rec.imports += 1
                rec.env_at_import = {k: os.environ.get(k) for k in OFFLINE}
                m.KModel, m.KPipeline = KModel, KPipeline

        class F(importlib.abc.MetaPathFinder):
            def find_spec(self, name, path, target=None):
                if name == "kokoro":
                    return importlib.machinery.ModuleSpec("kokoro", L())

        f = F()
        sys.meta_path.insert(0, f)
        monkeypatch.setattr(sys, "meta_path", sys.meta_path[:])  # restored (without f) at teardown
        return f

    install()
    monkeypatch.delitem(sys.modules, "kokoro", raising=False)
    for k in OFFLINE:
        monkeypatch.delenv(k, raising=False)
    yield rec
    sys.modules.pop("kokoro", None)
    for k in OFFLINE:  # the adapter sets these on purpose and the test must not leak them
        os.environ.pop(k, None)


def test_offline_flags_are_set_before_kokoro_is_imported(tmp_path, fake_kokoro):
    t = KokoroTts(models_dir=make_models(tmp_path))
    t._load()
    assert fake_kokoro.imports == 1
    assert fake_kokoro.env_at_import == {k: "1" for k in OFFLINE}
    assert fake_kokoro.pipelines and fake_kokoro.pipelines[0][0] == "a"


def test_offline_flags_are_forced_not_setdefault(tmp_path, fake_kokoro, monkeypatch):
    for k in OFFLINE:
        monkeypatch.setenv(k, "0")
    KokoroTts(models_dir=make_models(tmp_path))._load()
    assert fake_kokoro.env_at_import == {k: "1" for k in OFFLINE}


def test_loads_only_from_the_install_dir(tmp_path, fake_kokoro):
    KokoroTts(models_dir=make_models(tmp_path))._load()
    (cfg, weights), = fake_kokoro.models
    assert str(tmp_path) in cfg and str(tmp_path) in weights  # no hub id, only local paths


@pytest.mark.parametrize("kw", [{"g2p": False}, {"voice": False}])
def test_missing_g2p_or_voice_fails_closed_and_never_imports(tmp_path, fake_kokoro, kw):
    t = KokoroTts(models_dir=make_models(tmp_path, **kw))
    assert t.model_id() is None  # status: tts null
    with pytest.raises(RuntimeError, match="model file missing"):
        t._load()
    with pytest.raises(RuntimeError, match="model file missing"):
        list(t.stream("hello"))
    assert fake_kokoro.imports == 0 and fake_kokoro.pipelines == []  # nothing loaded, so nothing fetched


def test_complete_install_reports_the_model(tmp_path):
    assert KokoroTts(models_dir=make_models(tmp_path)).model_id() == MODEL_ID


def test_status_is_null_when_g2p_is_missing(tmp_path):
    from fastapi.testclient import TestClient
    from netting_speech import create_app
    from netting_speech.adapters.gpu import FakeGpu
    from netting_speech.adapters.stt import FakeStt
    from netting_speech.adapters.vad import FakeVad
    from netting_speech.config import SpeechConfig
    cfg = SpeechConfig(stt=FakeStt(), tts=KokoroTts(models_dir=make_models(tmp_path, g2p=False)), vad=FakeVad(), gpu=FakeGpu(None))
    r = TestClient(create_app(cfg)).get("/status")
    assert r.status_code == 200 and r.json()["tts"] is None


def test_install_download_list_includes_g2p_data():
    g2p = [m for m in MODELS if m.filename.startswith(f"{MODEL_ID}/g2p/")]  # (A) G2P data lives under the kokoro dir
    assert g2p, "no G2P (spaCy English) entry in install.MODELS"
    assert all(m.url.startswith("https://") and len(m.sha256) == 64 for m in g2p)  # real hash is a host item (ISSUES 43)
    assert len({m.name for m in MODELS}) == len(MODELS)


# --- V4 dependency: cancel tokens --------------------------------------------
class Clock:
    def __init__(self):
        self.now = 0.0

    def __call__(self):
        return self.now

    def sleep(self, dt):
        self.now += dt


WORDS = "one two three four five six seven eight nine ten"


def test_stream_stops_within_300ms_of_cancel_fake_clock():
    clock, cancel, got = Clock(), threading.Event(), []
    t = FakeTts(chunk_delay_s=0.1, sleep=clock.sleep)
    cancelled_at = None
    for chunk in t.stream(WORDS, cancel=cancel):
        got.append(chunk)
        if len(got) == 2:
            cancel.set()
            cancelled_at = clock.now
    assert len(got) == 2 or len(got) == 3  # at most the chunk in flight; never the other seven
    assert clock.now - cancelled_at <= 0.3


def test_uncancelled_stream_is_unchanged_by_the_token():
    t = FakeTts()
    assert list(t.stream(WORDS, cancel=threading.Event())) == list(t.stream(WORDS))


def test_pre_cancelled_stream_yields_nothing():
    ev = threading.Event()
    ev.set()
    assert list(FakeTts().stream(WORDS, cancel=ev)) == []


def test_cancelling_a_running_render_frees_the_queue():
    q, ev, started = GpuQueue(), threading.Event(), threading.Event()
    clock = Clock()
    slow = FakeTts(chunk_delay_s=0.1, sleep=lambda dt: (started.set(), ev.wait(2)) and None)

    def render():
        return list(slow.stream(WORDS, cancel=ev))

    f1 = q.submit(TTS, render, cancel=ev)
    assert started.wait(2)
    f2 = q.submit(TTS, lambda: "next")
    ev.set()
    f1.result(timeout=2)  # the cancelled job ends (result or cancellation, no hang)
    assert f2.result(timeout=2) == "next"
    q.close()


def test_cancel_token_removes_a_queued_item():
    q, gate, ran = GpuQueue(), threading.Event(), []
    first = q.submit(TTS, lambda: gate.wait(2))
    ev = threading.Event()
    queued = q.submit(BATCH, lambda: ran.append("x"), cancel=ev)
    ev.set()
    gate.set()
    first.result(timeout=2)
    assert queued.cancelled() or queued.result(timeout=2) is None
    assert ran == []
    assert q.submit(TTS, lambda: 1).result(timeout=2) == 1
    q.close()


# --- aging (A): a BATCH job waiting > 30 s runs before new TTS items --------
def order_with_batch_wait(wait_s):
    clock, order, gate = Clock(), [], threading.Event()
    q = GpuQueue(clock=clock)
    first = q.submit(TTS, lambda: (gate.wait(2), order.append("first")))
    b = q.submit(BATCH, lambda: order.append("batch"))
    clock.now += wait_s
    t = q.submit(TTS, lambda: order.append("tts"))
    gate.set()
    for f in (first, b, t):
        f.result(timeout=2)
    q.close()
    return order


def test_batch_waiting_over_30s_is_served_before_new_tts():
    assert order_with_batch_wait(31) == ["first", "batch", "tts"]


def test_batch_waiting_under_30s_still_yields_to_tts():
    assert order_with_batch_wait(29) == ["first", "tts", "batch"]
