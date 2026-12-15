# SPDX-License-Identifier: AGPL-3.0-only
"""V4 test doubles: virtual clock and in-memory models/transport for the pipeline core. Synthetic data only. TEST-CONTRACT.md "V4"."""
import asyncio
import heapq

FRAME_MS = 20
FRAME_BYTES = 640  # 16 kHz mono pcm16, 20 ms
SPEECH = b"\x01\x02" * (FRAME_BYTES // 2)
SILENCE = b"\x00" * FRAME_BYTES


class VClock:
    """Virtual time. `sleep` parks until `advance` reaches it; `advance` yields to the loop between wake-ups so awakened code runs first."""

    def __init__(self):
        self.t = 0.0
        self._heap, self._n = [], 0

    def now(self) -> float:
        return self.t

    async def sleep(self, s: float) -> None:
        if s <= 0:
            await asyncio.sleep(0)
            return
        fut = asyncio.get_running_loop().create_future()
        self._n += 1
        heapq.heappush(self._heap, (self.t + s, self._n, fut))
        await fut

    async def settle(self):
        for _ in range(30):
            await asyncio.sleep(0)

    async def advance(self, s: float):
        end = self.t + s
        await self.settle()
        while self._heap and self._heap[0][0] <= end + 1e-9:
            when, _, fut = heapq.heappop(self._heap)
            self.t = max(self.t, when)
            if not fut.done():
                fut.set_result(None)
            await self.settle()
        self.t = end
        await self.settle()


class FakeVadV4:
    """A frame is speech iff it has a non-zero byte. `end_of_turn_ms` of silence after speech ends the user's turn."""

    def __init__(self, end_of_turn_ms=300):
        self.end_of_turn_ms = end_of_turn_ms

    def model_id(self):
        return "silero"

    def is_speech(self, frame: bytes) -> bool:
        return any(frame)


class FakeStream:
    def __init__(self, stt):
        self.stt, self.fed, self.finished = stt, 0, False

    async def feed(self, pcm: bytes):
        self.fed += len(pcm)
        return None  # a partial text, or None

    async def finish(self) -> str:
        await self.stt.clock.sleep(self.stt.delay)
        self.finished = True
        return self.stt.next_text()

    async def cancel(self):
        self.stt.cancelled += 1


class FakeSttV4:
    def __init__(self, clock, texts=("what is the first issue",), delay=0.2):
        self.clock, self.delay, self._texts, self.streams, self.cancelled = clock, delay, list(texts), [], 0

    def next_text(self):
        return self._texts.pop(0) if len(self._texts) > 1 else self._texts[0]

    def open_stream(self):
        s = FakeStream(self)
        self.streams.append(s)
        return s


class FakeLlmV4:
    """turn(history, text) async-generates text chunks; first chunk after `delay`."""

    def __init__(self, clock, chunks=("Issue one is doors.", "Which hardware did you pick?"), delay=0.4, gap=0.0):
        self.clock, self.chunks, self.delay, self.gap = clock, list(chunks), delay, gap
        self.calls, self.cancelled, self.completed = [], 0, 0

    async def turn(self, history, text):
        self.calls.append(([dict(h) for h in history], text))
        try:
            await self.clock.sleep(self.delay)
            for i, c in enumerate(self.chunks):
                if i and self.gap:
                    await self.clock.sleep(self.gap)
                yield c
            self.completed += 1
        except asyncio.CancelledError:
            self.cancelled += 1
            raise
        except GeneratorExit:
            self.cancelled += 1
            raise


class FakeTtsV4:
    """stream(text) async-generates pcm chunks: first after `first`, then every `gap`; `n` chunks per call."""

    def __init__(self, clock, first=0.05, gap=0.1, n=5):
        self.clock, self.first, self.gap, self.n = clock, first, gap, n
        self.calls, self.cancelled, self.completed = [], 0, 0

    async def stream(self, text):
        self.calls.append(text)
        try:
            for i in range(self.n):
                await self.clock.sleep(self.first if i == 0 else self.gap)
                yield (b"\x05\x00" * 160)
            self.completed += 1
        except (asyncio.CancelledError, GeneratorExit):
            self.cancelled += 1
            raise


class FakeTransport:
    """In-memory transport: tests push input events; the pipeline reads `recv()` and writes audio and captions out."""

    def __init__(self, clock):
        self.clock, self.q = clock, asyncio.Queue()
        self.audio, self.captions, self.cleared, self.closed = [], [], [], False

    # input side (test)
    def push_frame(self, frame: bytes):
        self.q.put_nowait({"type": "audio", "pcm": frame})

    def push_mark(self, mark: str):
        self.q.put_nowait({"type": "mark", "mark": mark})

    def hang_up(self):
        self.q.put_nowait(None)

    async def speak(self, ms: int, frame=SPEECH):
        """Push `ms` of frames, one per virtual 20 ms."""
        for _ in range(ms // FRAME_MS):
            self.push_frame(frame)
            await self.clock.advance(FRAME_MS / 1000)

    async def silence(self, ms: int):
        await self.speak(ms, SILENCE)

    # pipeline side
    async def recv(self):
        return await self.q.get()

    async def send_audio(self, pcm: bytes):
        if self.closed:
            raise RuntimeError("transport closed")
        self.audio.append((self.clock.now(), pcm))

    async def send_caption(self, msg: dict):
        if self.closed:
            raise RuntimeError("transport closed")
        self.captions.append((self.clock.now(), dict(msg)))

    async def clear_audio(self):
        self.cleared.append(self.clock.now())

    async def close(self):
        self.closed = True

    def finals(self, speaker):
        return [m["text"] for _, m in self.captions if m["speaker"] == speaker and m["final"]]
