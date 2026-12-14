# SPDX-License-Identifier: AGPL-3.0-only
"""V3: text-to-speech adapter, POST /tts, latency metric, shared GPU queue. VOICE.md V3; TEST-CONTRACT.md "V3". Fakes only."""
import io
import threading
import time
import wave

import pytest
from fastapi.testclient import TestClient

from netting_speech import create_app
from netting_speech.adapters.gpu import FakeGpu
from netting_speech.adapters.stt import FakeStt
from netting_speech.adapters.tts import MAX_TEXT_CHARS, VOICE, FakeTts
from netting_speech.adapters.vad import FakeVad
from netting_speech.config import SpeechConfig
from netting_speech.gpu_queue import BATCH, TTS, GpuQueue

SENTENCE = "Issue three: which door hardware did you pick?"


def client(tts=None, **kw):
    cfg = SpeechConfig(stt=FakeStt(), tts=tts or FakeTts(), vad=FakeVad(), gpu=FakeGpu(None), **kw)
    return TestClient(create_app(cfg))


def wav_info(data: bytes):
    with wave.open(io.BytesIO(data)) as w:
        return w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes()


# --- adapter interface ---------------------------------------------------
def test_synthesize_returns_pcm16_and_rate():
    pcm, rate = FakeTts().synthesize(SENTENCE)
    assert isinstance(pcm, bytes) and len(pcm) > 0 and len(pcm) % 2 == 0
    assert isinstance(rate, int) and rate > 0


def test_synthesize_is_deterministic_and_text_dependent():
    t = FakeTts()
    assert t.synthesize("one") == t.synthesize("one")
    assert t.synthesize("one") != t.synthesize("a much longer second sentence")


def test_one_fixed_voice():
    t = FakeTts()
    assert isinstance(VOICE, str) and VOICE
    assert t.synthesize(SENTENCE, voice=VOICE) == t.synthesize(SENTENCE)
    with pytest.raises(ValueError):
        t.synthesize(SENTENCE, voice="[other-voice]")


def test_stream_chunks_concatenate_to_synthesize():
    t = FakeTts()
    chunks = list(t.stream(SENTENCE))
    assert len(chunks) >= 2 and all(isinstance(c, bytes) and c and len(c) % 2 == 0 for c in chunks)
    assert b"".join(chunks) == t.synthesize(SENTENCE)[0]


def test_real_adapter_exposes_same_interface():
    from netting_speech.adapters.tts import KokoroTts
    assert callable(getattr(KokoroTts, "synthesize", None)) and callable(getattr(KokoroTts, "stream", None))


# --- POST /tts -----------------------------------------------------------
def test_post_tts_returns_wav():
    with client() as c:
        r = c.post("/tts", json={"text": SENTENCE})
    assert r.status_code == 200
    assert r.headers["content-type"].split(";")[0] == "audio/wav"
    ch, width, rate, frames = wav_info(r.content)
    assert (ch, width) == (1, 2) and rate == FakeTts().synthesize(SENTENCE)[1] and frames > 0
    with wave.open(io.BytesIO(r.content)) as w:
        assert w.readframes(frames) == FakeTts().synthesize(SENTENCE)[0]


def test_voice_field_fixed_voice_ok_other_400():
    with client() as c:
        assert c.post("/tts", json={"text": "hi", "voice": VOICE}).status_code == 200
        assert c.post("/tts", json={"text": "hi", "voice": "[other-voice]"}).status_code == 400


@pytest.mark.parametrize("body", [{"text": ""}, {"text": "   \n"}, {}, {"text": 5}, {"text": None}, {"text": ["a"]}])
def test_empty_or_bad_text_is_400(body):
    with client() as c:
        assert c.post("/tts", json=body).status_code == 400


def test_not_json_is_400():
    with client() as c:
        assert c.post("/tts", content=b"nope", headers={"content-type": "application/json"}).status_code == 400


def test_text_cap_boundary():
    assert MAX_TEXT_CHARS == 2000  # (A)
    with client() as c:
        assert c.post("/tts", json={"text": "a" * MAX_TEXT_CHARS}).status_code == 200
        r = c.post("/tts", json={"text": "a" * (MAX_TEXT_CHARS + 1)})
        assert r.status_code == 413


def test_only_post():
    with client() as c:
        assert c.get("/tts").status_code == 405


def test_model_missing_is_503_without_internals():
    with client(tts=FakeTts(available=False)) as c:
        r = c.post("/tts", json={"text": "hi"})
    assert r.status_code == 503 and "Traceback" not in r.text  # (A)


def test_adapter_error_is_500_without_internals_and_next_call_recovers():
    class Boom(FakeTts):
        fail = True

        def synthesize(self, text, voice=None):
            if Boom.fail:
                Boom.fail = False
                raise RuntimeError("secret-internal-detail")
            return super().synthesize(text, voice)

    with client(tts=Boom()) as c:
        r = c.post("/tts", json={"text": "hi"})
        assert r.status_code == 500 and "secret-internal-detail" not in r.text
        assert c.post("/tts", json={"text": "hi"}).status_code == 200


def test_no_core_route_and_status_unchanged():
    """(A) TTS is internal to the speech service (used by V4): no /api/v1/tts in core, /status keeps its five keys."""
    with client() as c:
        assert set(c.get("/status").json()) == {"stt", "tts", "vad", "agent", "gpu"}
        assert c.post("/api/v1/tts", json={"text": "hi"}).status_code == 404


# --- latency budget (fake adapter; the real-GPU check is in TESTER-NOTES) --
def test_first_chunk_under_300ms_with_50ms_fake():
    t = FakeTts(delay_s=0.05)
    start = time.perf_counter()
    first = next(iter(t.stream(SENTENCE)))
    ms = (time.perf_counter() - start) * 1000
    assert first and 40 <= ms < 300, f"first chunk {ms:.0f} ms"


def test_route_total_under_300ms_with_50ms_fake():
    with client(tts=FakeTts(delay_s=0.05)) as c:
        c.post("/tts", json={"text": "warm"})
        start = time.perf_counter()
        r = c.post("/tts", json={"text": SENTENCE})
        ms = (time.perf_counter() - start) * 1000
    assert r.status_code == 200 and ms < 300, f"render {ms:.0f} ms"


# --- one GPU queue shared with STT; TTS first -----------------------------
def test_tts_jumps_ahead_of_queued_batch_jobs():
    q = GpuQueue()
    order, gate = [], threading.Event()
    running = q.submit(BATCH, lambda: (gate.wait(5), order.append("batch-0")))
    time.sleep(0.05)  # batch-0 holds the GPU
    futs = [q.submit(BATCH, lambda i=i: order.append(f"batch-{i}")) for i in (1, 2)]
    futs.append(q.submit(TTS, lambda: order.append("tts")))
    gate.set()
    for f in [running, *futs]:
        f.result(timeout=5)
    assert order == ["batch-0", "tts", "batch-1", "batch-2"]  # a running job is never preempted (A)
    q.close()


def test_same_priority_is_fifo_and_results_return():
    q = GpuQueue()
    assert [q.submit(TTS, lambda i=i: i).result(timeout=5) for i in range(3)] == [0, 1, 2]
    order = []
    fs = [q.submit(BATCH, lambda i=i: order.append(i)) for i in range(5)]
    [f.result(timeout=5) for f in fs]
    assert order == [0, 1, 2, 3, 4]
    q.close()


def test_job_exception_surfaces_and_queue_survives():
    q = GpuQueue()
    with pytest.raises(RuntimeError):
        q.submit(TTS, lambda: (_ for _ in ()).throw(RuntimeError("x"))).result(timeout=5)
    assert q.submit(BATCH, lambda: 7).result(timeout=5) == 7
    q.close()


def test_one_job_at_a_time():
    q, live, peak = GpuQueue(), [0], [0]

    def job():
        live[0] += 1
        peak[0] = max(peak[0], live[0])
        time.sleep(0.01)
        live[0] -= 1

    [f.result(timeout=5) for f in [q.submit(p, job) for p in (TTS, BATCH, TTS, BATCH)]]
    assert peak[0] == 1
    q.close()


def test_route_uses_the_shared_queue():
    """POST /tts runs through config.queue at TTS priority, behind a running job and ahead of queued batch work."""
    q, order, gate = GpuQueue(), [], threading.Event()
    q.submit(BATCH, lambda: (gate.wait(5), order.append("batch-0")))
    time.sleep(0.05)
    q.submit(BATCH, lambda: order.append("batch-1"))

    class Rec(FakeTts):
        def synthesize(self, text, voice=None):
            order.append("tts")
            return super().synthesize(text, voice)

    result = {}
    with client(tts=Rec(), queue=q) as c:
        th = threading.Thread(target=lambda: result.update(r=c.post("/tts", json={"text": "hi"})))
        th.start()
        time.sleep(0.1)
        gate.set()
        th.join(5)
    q.submit(BATCH, lambda: None).result(timeout=5)
    assert result["r"].status_code == 200
    assert order == ["batch-0", "tts", "batch-1"]
    q.close()


# --- no network ------------------------------------------------------------
def test_tts_makes_no_outbound_connection(no_outbound_network):
    with client() as c:
        assert c.post("/tts", json={"text": SENTENCE}).status_code == 200
    assert no_outbound_network.blocked == []
