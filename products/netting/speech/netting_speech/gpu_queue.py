# SPDX-License-Identifier: AGPL-3.0-only
"""The one GPU queue (VOICE.md "one GPU, one queue"). One job at a time; a running job is never preempted (A);
queued TTS jobs run before queued BATCH (transcription) jobs; FIFO within a priority."""
import heapq
import itertools
import threading
from concurrent.futures import Future
from typing import Callable

TTS = 0  # interactive speech first
BATCH = 1  # V2 transcription jobs


class GpuQueue:
    def __init__(self):
        self._heap = []
        self._seq = itertools.count()
        self._cv = threading.Condition()
        self._closed = False
        self._worker = None  # started on the first submit

    def submit(self, priority: int, fn: Callable) -> Future:
        if priority not in (TTS, BATCH):
            raise ValueError("unknown priority")
        fut = Future()
        with self._cv:
            if self._closed:
                raise RuntimeError("GPU queue is closed")
            heapq.heappush(self._heap, (priority, next(self._seq), fut, fn))
            if self._worker is None:
                self._worker = threading.Thread(target=self._run, name="netting-speech-gpu", daemon=True)
                self._worker.start()
            self._cv.notify()
        return fut

    def close(self):
        with self._cv:
            self._closed = True
            pending, self._heap = self._heap, []
            self._cv.notify_all()
        for _, _, fut, _ in pending:
            fut.cancel()

    def _run(self):
        while True:
            with self._cv:
                while not self._heap and not self._closed:
                    self._cv.wait()
                if not self._heap:
                    return
                _, _, fut, fn = heapq.heappop(self._heap)
            if not fut.set_running_or_notify_cancel():
                continue
            try:
                fut.set_result(fn())
            except BaseException as e:  # the job's error lands on its future; the queue keeps working
                fut.set_exception(e)
