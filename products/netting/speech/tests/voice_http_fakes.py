# SPDX-License-Identifier: AGPL-3.0-only
"""V4 r2 doubles for the speech-service /voice routes: a real-time clock, a thread-safe fake transport with the offer/answer
hooks the routes call, and a loopback stub of core's POST /api/v1/ai/run. Synthetic data only. TEST-CONTRACT.md "V4 r2"."""
import asyncio
import queue
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from pipeline_fakes import SPEECH, SILENCE  # noqa: F401 (re-exported for the tests)


class RealClock:
    def now(self) -> float:
        return time.monotonic()

    async def sleep(self, s: float) -> None:
        await asyncio.sleep(max(0.0, s))


class ThreadTransport:
    """In-memory transport the route tests drive from the test thread (the app runs on TestClient's loop thread)."""

    def __init__(self, session_id=None, kind=None):
        self.session_id, self.kind = session_id, kind
        self.q = queue.Queue()
        self.audio, self.captions, self.cleared = [], [], 0
        self.closed, self.close_calls, self.answers = False, 0, []

    # route hooks (A): the real transport maps these onto SmallWebRTC
    async def create_offer(self):
        return {"type": "offer", "sdp": f"v=0 fake-offer-{self.session_id}"}

    async def accept_answer(self, sdp):
        self.answers.append(sdp)

    # test side
    def push_frame(self, frame):
        self.q.put({"type": "audio", "pcm": frame})

    def hang_up(self):
        self.q.put(None)

    def finals(self, speaker):
        return [m["text"] for m in self.captions if m["speaker"] == speaker and m["final"]]

    # pipeline side
    async def recv(self):
        while True:
            try:
                return self.q.get_nowait()
            except queue.Empty:
                await asyncio.sleep(0.003)

    async def send_audio(self, pcm):
        self.audio.append(pcm)

    async def send_caption(self, msg):
        self.captions.append(dict(msg))

    async def clear_audio(self):
        self.cleared += 1

    async def close(self):
        self.close_calls += 1
        self.closed = True


class Factory:
    """Injected `transport_factory(session_id, kind) -> transport`; records every call."""

    def __init__(self):
        self.made = []

    def __call__(self, session_id, kind):
        t = ThreadTransport(session_id, kind)
        self.made.append(t)
        return t


def wait_for(pred, timeout=5.0):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if pred():
            return True
        time.sleep(0.01)
    return bool(pred())


class StubCore:
    """Loopback stand-in for core's `POST /api/v1/ai/run` (streams plain text, chunked). Records requests; never logs."""

    def __init__(self, pieces=("Issue one ", "is doors. ", "Which hardware?"), gap=0.05, status=200, hold=None):
        self.pieces, self.gap, self.status = list(pieces), gap, status
        self.hold = hold  # threading.Event: when set, the stub waits on it after the first piece (for cancel tests)
        self.requests, self.disconnects, self.finished = [], 0, 0
        outer = self

        class H(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, *a):
                pass

            def do_POST(self):
                n = int(self.headers.get("content-length") or 0)
                body = self.rfile.read(n)
                outer.requests.append({"path": self.path, "headers": {k.lower(): v for k, v in self.headers.items()}, "body": body})
                if outer.status != 200:
                    self.send_response(outer.status)
                    self.send_header("content-length", "0")
                    self.end_headers()
                    return
                self.send_response(200)
                self.send_header("content-type", "text/plain; charset=utf-8")
                self.send_header("transfer-encoding", "chunked")
                self.end_headers()
                try:
                    for i, p in enumerate(outer.pieces):
                        b = p.encode()
                        self.wfile.write(b"%x\r\n%s\r\n" % (len(b), b))
                        self.wfile.flush()
                        if i == 0 and outer.hold is not None:
                            outer.hold.wait(5)
                        time.sleep(outer.gap)
                    self.wfile.write(b"0\r\n\r\n")
                    self.wfile.flush()
                    outer.finished += 1
                except (BrokenPipeError, ConnectionResetError):
                    outer.disconnects += 1

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.server.daemon_threads = True
        self.port = self.server.server_address[1]
        self.base = f"http://127.0.0.1:{self.port}"
        self._t = threading.Thread(target=self.server.serve_forever, daemon=True)

    def __enter__(self):
        self._t.start()
        return self

    def __exit__(self, *a):
        self.server.shutdown()
        self.server.server_close()
