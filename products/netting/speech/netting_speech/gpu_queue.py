# SPDX-License-Identifier: AGPL-3.0-only
"""The one GPU queue (VOICE.md "one GPU, one queue"). One job at a time; a running job is never preempted (A);
queued TTS jobs run before queued BATCH (transcription) jobs; FIFO within a priority.
r2: aging (A) - a BATCH job queued longer than `aging_s` runs before TTS items submitted after it;
cancel tokens - a queued item whose `cancel` event is set never runs (its future is cancelled); a running
job gets no preemption, it must check the token itself (`tts.stream(..., cancel=)`) and return."""
import itertools
import threading
import time
from concurrent.futures import Future
from typing import Callable, Optional

TTS = 0  # interactive speech first
BATCH = 1  # V2 transcription jobs
AGING_S = 30.0  # (A)


class GpuQueue:
    def __init__(self, clock: Callable[[], float] = time.monotonic, aging_s: float = AGING_S):
        self.clock = clock
        self.aging_s = aging_s
        self._items = []  # (priority, seq, enqueued_at, future, fn, cancel); small, so a list scan is enough
        self._seq = itertools.count()
        self._cv = threading.Condition()
        self._closed = False
        self._worker = None  # started on the first submit

    def submit(self, priority: int, fn: Callable, cancel: Optional[threading.Event] = None) -> Future:
        if priority not in (TTS, BATCH):
            raise ValueError("unknown priority")
        fut = Future()
        with self._cv:
            if self._closed:
                raise RuntimeError("GPU queue is closed")
            self._items.append((priority, next(self._seq), self.clock(), fut, fn, cancel))
            if self._worker is None:
                self._worker = threading.Thread(target=self._run, name="netting-speech-gpu", daemon=True)
                self._worker.start()
            self._cv.notify()
        return fut

    def close(self):
        with self._cv:
            self._closed = True
            pending, self._items = self._items, []
            self._cv.notify_all()
        for item in pending:
            item[3].cancel()

    def _pick(self):
        """Index of the next item: (priority, seq) order, except that the oldest aged BATCH item goes before any later-submitted item."""
        best = min(range(len(self._items)), key=lambda i: self._items[i][:2])
        now = self.clock()
        aged = [i for i, it in enumerate(self._items) if it[0] == BATCH and now - it[2] > self.aging_s]
        if aged:
            oldest = min(aged, key=lambda i: self._items[i][1])
            if self._items[oldest][1] < self._items[best][1]:
                return oldest
        return best

    def _run(self):
        while True:
            with self._cv:
                while not self._items and not self._closed:
                    self._cv.wait()
                if not self._items:
                    return
                _, _, _, fut, fn, cancel = self._items.pop(self._pick())
            if cancel is not None and cancel.is_set():
                fut.cancel()
                continue
            if not fut.set_running_or_notify_cancel():
                continue
            try:
                fut.set_result(fn())
            except BaseException as e:  # the job's error lands on its future; the queue keeps working
                fut.set_exception(e)
