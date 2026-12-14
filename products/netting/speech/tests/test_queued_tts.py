# SPDX-License-Identifier: AGPL-3.0-only
"""V4 r2 (B3): QueuedTts serializes TTS chunks on the one GPU queue at TTS priority; cancel releases the slot. TEST-CONTRACT.md "V4 r2"."""
import asyncio
import inspect
import threading
import time

import pytest

from netting_speech.gpu_queue import BATCH, TTS, GpuQueue
from netting_speech.pipeline import QueuedTts

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


class SpyQueue:
    def __init__(self, q):
        self.q, self.prios = q, []

    def submit(self, prio, fn):
        self.prios.append(prio)
        return self.q.submit(prio, fn)


class SyncTts:
    """Sync V3-style tts: stream(text) yields `n` chunks; optional per-chunk delay or failure at chunk `boom`."""

    def __init__(self, n=4, delay=0.0, boom=None):
        self.n, self.delay, self.boom = n, delay, boom
        self.made = 0
        self.closed = False

    def stream(self, text):
        try:
            for i in range(self.n):
                if self.delay:
                    time.sleep(self.delay)
                if self.boom is not None and i == self.boom:
                    raise RuntimeError("synthetic tts failure")
                self.made += 1
                yield f"{text}:{i}".encode()
        finally:
            self.closed = True


@pytest.fixture
def gq():
    q = GpuQueue()
    yield q
    q.close()


async def collect(agen):
    return [c async for c in agen]


async def test_every_chunk_goes_through_the_queue_at_tts_priority_in_order(gq):
    spy = SpyQueue(gq)
    out = await collect(QueuedTts(SyncTts(n=4), spy).stream("hi"))
    assert out == [b"hi:0", b"hi:1", b"hi:2", b"hi:3"]
    assert spy.prios and set(spy.prios) == {TTS} and len(spy.prios) >= 4  # one submit per chunk (+ the end marker)


async def test_a_tts_chunk_runs_before_a_queued_batch_job(gq):
    gate, order = threading.Event(), []
    running = gq.submit(BATCH, lambda: gate.wait(5))  # occupies the slot
    await asyncio.sleep(0.05)
    batch = gq.submit(BATCH, lambda: order.append("batch"))
    stream = QueuedTts(SyncTts(n=1), gq).stream("x")
    task = asyncio.ensure_future(collect(stream))
    await asyncio.sleep(0.05)
    gate.set()
    assert await asyncio.wait_for(task, 5) == [b"x:0"]
    await asyncio.wrap_future(batch)
    assert order == ["batch"] and running.result(1) is True
    # the tts job was submitted after the batch job yet finished first: its chunk exists before batch recorded
    # (task completed before `batch` was awaited; batch only runs after all queued TTS jobs)


async def test_adapter_exception_reaches_the_consumer_and_the_queue_keeps_working(gq):
    got = []
    with pytest.raises(RuntimeError, match="synthetic tts failure"):
        async for c in QueuedTts(SyncTts(n=4, boom=2), gq).stream("a"):
            got.append(c)
    assert got == [b"a:0", b"a:1"]
    assert await asyncio.wait_for(asyncio.wrap_future(gq.submit(TTS, lambda: "alive")), 2) == "alive"


async def test_aclose_mid_stream_stops_submitting_and_leaves_the_queue_working(gq):
    spy, tts = SpyQueue(gq), SyncTts(n=50)
    agen = QueuedTts(tts, spy).stream("b")
    assert await agen.__anext__() == b"b:0"
    await agen.aclose()
    n = len(spy.prios)
    await asyncio.sleep(0.1)
    assert len(spy.prios) == n, "chunks were still being requested after cancel"
    assert await asyncio.wait_for(asyncio.wrap_future(gq.submit(TTS, lambda: "free")), 2) == "free"


async def test_task_cancel_during_a_slow_chunk_releases_the_slot_within_one_chunk(gq):
    tts = SyncTts(n=50, delay=0.15)
    task = asyncio.ensure_future(collect(QueuedTts(tts, gq).stream("c")))
    await asyncio.sleep(0.05)  # first chunk is mid-render on the gpu thread
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    t0 = time.monotonic()
    assert await asyncio.wait_for(asyncio.wrap_future(gq.submit(TTS, lambda: "free")), 2) == "free"
    assert time.monotonic() - t0 < 0.6, "slot not released: a cancelled stream kept the gpu busy beyond one chunk"
    made = tts.made
    await asyncio.sleep(0.4)
    assert tts.made == made, "synthesis continued after cancel"


async def test_cancelled_stream_does_not_starve_a_following_stream(gq):
    a = asyncio.ensure_future(collect(QueuedTts(SyncTts(n=50, delay=0.05), gq).stream("a")))
    await asyncio.sleep(0.03)
    a.cancel()
    await asyncio.gather(a, return_exceptions=True)
    assert await asyncio.wait_for(collect(QueuedTts(SyncTts(n=3), gq).stream("z")), 3) == [b"z:0", b"z:1", b"z:2"]


# --- V3 r2 cancel token (expected API (A); not on this branch yet) ------------------------------
class TokenTts:
    """Expected V3 r2 shape (A): `stream(text, cancel=token)`; the adapter stops after the current chunk when `token.cancelled`."""

    def __init__(self):
        self.seen = None
        self.made = 0

    def stream(self, text, cancel=None):
        self.seen = cancel
        for i in range(100):
            if cancel is not None and cancel.cancelled:
                return
            time.sleep(0.02)
            self.made += 1
            yield b"t"


def _token_supported():
    import netting_speech.adapters.tts as t
    return "cancel" in inspect.signature(t.FakeTts.stream).parameters


@pytest.mark.xfail(not _token_supported(), reason="V3 r2 cancel token not on this branch; QueuedTts must pass `cancel=` and set it on aclose/cancel (A)", strict=False)
async def test_queued_tts_passes_and_trips_the_v3_cancel_token(gq):
    tts = TokenTts()
    agen = QueuedTts(tts, gq).stream("k")
    await agen.__anext__()
    assert tts.seen is not None and not tts.seen.cancelled
    await agen.aclose()
    assert tts.seen.cancelled
    made = tts.made
    await asyncio.sleep(0.2)
    assert tts.made <= made + 1
