# SPDX-License-Identifier: AGPL-3.0-only
"""V4 live pipeline core: VAD end-of-turn -> streaming STT -> llm turn -> streamed TTS, with barge-in, captions,
push-to-talk vs call mode and clean shutdown. Pure Python and transport-agnostic (VOICE.md "Architecture").
All delays go through the injected `clock` (TEST-CONTRACT.md "V4")."""
import asyncio
import threading

MODES = ("call", "push_to_talk")
BYTES_PER_MS = 32  # 16 kHz mono pcm16 (A)


class Pipeline:
    def __init__(self, *, stt, vad, llm, tts, transport, clock, mode="call"):
        if mode not in MODES:
            raise ValueError(f"unknown mode: {mode!r}")
        self.stt, self.vad, self.llm, self.tts = stt, vad, llm, tts
        self.transport, self.clock, self.mode = transport, clock, mode
        self.history: list[dict] = []
        self._stream = None  # open user stt stream
        self._heard = False  # a speech frame went into the open stream
        self._silence_ms = 0.0
        self._holding = False  # push to talk: between start and stop
        self._reader: asyncio.Task | None = None
        self._reply: asyncio.Task | None = None
        self._ended = False
        self._dropped = False  # V7 r2: the transport went away without /end

    @property
    def ended(self) -> bool:
        return self._ended

    @property
    def dropped(self) -> bool:
        return self._dropped

    # --- lifecycle -------------------------------------------------------------------------------
    async def start(self):
        if self._reader is None and not self._ended:
            self._reader = asyncio.create_task(self._read())

    async def end(self):
        if self._ended:
            return
        self._ended = True
        reader, self._reader = self._reader, None
        if reader is not None and reader is not asyncio.current_task():
            reader.cancel()
            await asyncio.gather(reader, return_exceptions=True)
        await self._cancel_reply()
        await self._drop_stream()
        try:
            await self.transport.close()
        except Exception:
            pass

    async def set_mode(self, mode):
        if mode not in MODES:
            raise ValueError(f"unknown mode: {mode!r}")
        if mode == self.mode:
            return
        if mode == "push_to_talk" and self._reply is not None and not self._reply.done():
            await self._interrupt()  # stop speaking now
        await self._drop_stream()
        self._holding = False
        self.mode = mode

    # --- input -------------------------------------------------------------------------------------
    async def _read(self):
        try:
            while not self._ended:
                ev = await self.transport.recv()
                if ev is None:  # peer hung up
                    break
                if ev.get("type") == "audio":
                    await self._on_audio(ev.get("pcm") or b"")
                elif ev.get("type") == "mark":
                    await self._on_mark(ev.get("mark"))
        finally:
            if not self._ended:
                self._dropped = True  # V7 r2: no /end came first; the partial recording stays on the transport
                self._reader = None
                await self.end()

    async def _on_mark(self, mark):
        if self.mode != "push_to_talk":
            return  # call mode ignores marks
        if mark == "start" and not self._holding:
            self._holding = True
        elif mark == "stop" and self._holding:
            self._holding = False
            if self._stream is not None and self._heard:
                self._end_turn()
            else:
                await self._drop_stream()

    async def _on_audio(self, pcm):
        speech = bool(self.vad.is_speech(pcm))
        if self.mode == "push_to_talk":
            if not self._holding:
                return
            await self._feed(pcm, speech)
            return
        # call mode: hands-free VAD
        if speech:
            if self._reply is not None and not self._reply.done():
                await self._interrupt()  # barge-in
            await self._feed(pcm, True)
            self._silence_ms = 0.0
        elif self._stream is not None:
            await self._feed(pcm, False)
            self._silence_ms += len(pcm) / BYTES_PER_MS
            if self._heard and self._silence_ms + 1e-6 >= self.vad.end_of_turn_ms:
                self._end_turn()

    async def _feed(self, pcm, speech):
        if self._stream is None:
            if not speech:
                return
            self._stream, self._heard, self._silence_ms = self.stt.open_stream(), False, 0.0
        self._heard = self._heard or speech
        partial = await self._stream.feed(pcm)
        if partial:
            await self._caption("user", partial, False)

    def _end_turn(self):
        stream, self._stream, self._heard, self._silence_ms = self._stream, None, False, 0.0
        self._reply = asyncio.create_task(self._turn(stream))

    async def _drop_stream(self):
        stream, self._stream, self._heard = self._stream, None, False
        if stream is not None:
            try:
                await stream.cancel()
            except Exception:
                pass

    async def _interrupt(self):
        await self._cancel_reply()
        try:
            await self.transport.clear_audio()
        except Exception:
            pass

    async def _cancel_reply(self):
        task, self._reply = self._reply, None
        if task is not None and not task.done():
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)

    # --- one turn -------------------------------------------------------------------------------------
    async def _turn(self, stream):
        try:
            text = (await stream.finish() or "").strip()
        except asyncio.CancelledError:
            try:
                await stream.cancel()
            except Exception:
                pass
            raise
        except Exception:
            return
        if not text:
            return
        await self._caption("user", text, True)
        prior = [dict(h) for h in self.history]
        self.history.append({"role": "user", "text": text})
        speak = self.mode == "call"
        said: list[str] = []
        gen = None
        try:
            gen = self.llm.turn(prior, text)
            async for chunk in gen:
                if not chunk:
                    continue
                said.append(chunk)
                await self._caption("agent", " ".join(said), False)
                if speak:
                    await self._speak(chunk)
        except asyncio.CancelledError:
            await self._close_gen(gen)
            await self._agent_done(said)
            raise
        except Exception:
            await self._close_gen(gen)  # model failure: no internals reach the caller (A)
            await self._agent_done(said)
            return
        await self._agent_done(said)

    async def _speak(self, chunk):
        tg = self.tts.stream(chunk)
        try:
            async for pcm in tg:
                await self.transport.send_audio(pcm)
        finally:
            await self._close_gen(tg)

    async def _agent_done(self, said):
        if not said:
            return
        text = " ".join(said)
        self.history.append({"role": "agent", "text": text})
        await self._caption("agent", text, True)

    @staticmethod
    async def _close_gen(gen):
        aclose = getattr(gen, "aclose", None)
        if aclose is not None:
            try:
                await aclose()
            except BaseException:
                pass

    async def _caption(self, speaker, text, final):
        try:
            await self.transport.send_caption({"speaker": speaker, "text": text, "final": bool(final)})
        except Exception:
            pass


class CancelToken(threading.Event):
    """V3 r2 cancel token (a `threading.Event`); `cancelled` reads the same flag."""

    @property
    def cancelled(self) -> bool:
        return self.is_set()


class QueuedTts:
    """Wraps a sync V3 tts adapter (`stream(text, cancel=)` yielding pcm) so each chunk is made on the one GPU queue at TTS
    priority. Closing or cancelling the stream (barge-in, mode switch, end) sets the cancel token: a queued chunk never runs and
    the adapter stops after the chunk in flight; no further chunk is submitted."""

    def __init__(self, tts, queue):
        from .gpu_queue import TTS

        self._tts, self._queue, self._prio = tts, queue, TTS

    def _submit(self, fn, token):
        try:
            return self._queue.submit(self._prio, fn, cancel=token)
        except TypeError:  # a queue without cancel tokens
            return self._queue.submit(self._prio, fn)

    async def stream(self, text):
        token = CancelToken()
        try:
            it = iter(self._tts.stream(text, cancel=token))
        except TypeError:  # an adapter without cancel tokens
            it = iter(self._tts.stream(text))
        done = object()
        fut = None
        try:
            while not token.is_set():
                fut = self._submit(lambda: next(it, done), token)
                pcm = await asyncio.wrap_future(fut)
                fut = None
                if pcm is done:
                    return
                yield pcm
        finally:
            token.set()
            if fut is not None:
                fut.cancel()
