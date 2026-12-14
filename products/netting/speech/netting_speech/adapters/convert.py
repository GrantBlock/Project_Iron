# SPDX-License-Identifier: AGPL-3.0-only
"""Audio conversion to 16 kHz mono 16-bit wav (ffmpeg, no shell). Fake for tests."""
import io
import os
import re
import subprocess
import tempfile
import wave
from typing import Callable, List, Optional

_FMT = re.compile(r"[A-Za-z0-9]{1,10}")
TIMEOUT_S = 600  # (A) a long recording still converts well inside this


class ConvertError(Exception):
    """Conversion failed. The message is for logs only; the job error stays generic."""


def silent_wav(seconds: float = 0.05, rate: int = 16000) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate)
        w.writeframes(b"\x00\x00" * int(rate * seconds))
    return buf.getvalue()


class FakeConvert:
    """Test fake: records (fmt, input size), returns a tiny synthetic wav, raises ConvertError(fail) when `fail` is set."""

    def __init__(self, fail: Optional[str] = None):
        self.fail = fail
        self.calls = []

    def convert(self, data: bytes, fmt: str) -> bytes:
        self.calls.append((fmt, len(data)))
        if self.fail:
            raise ConvertError(self.fail)
        return silent_wav()


def _run_ffmpeg(argv: List[str], stdin: bytes) -> bytes:
    """Default runner. The input goes to a private temp file (m4a needs a seekable input), which replaces `pipe:0`."""
    fd, path = tempfile.mkstemp(prefix="netting-in-")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(stdin)
        args = [path if a == "pipe:0" else a for a in argv]
        try:
            p = subprocess.run(args, stdin=subprocess.DEVNULL, capture_output=True, timeout=TIMEOUT_S, check=False)
        except (OSError, subprocess.SubprocessError) as e:
            raise ConvertError("ffmpeg could not run") from e
        if p.returncode != 0 or not p.stdout:
            raise ConvertError(f"ffmpeg exited {p.returncode}")
        return p.stdout
    finally:
        try:
            os.unlink(path)
        except OSError:
            pass


class FfmpegConvert:
    """Real adapter: fixed argv, no shell; `runner(argv, stdin) -> bytes` is injectable."""

    def __init__(self, runner: Optional[Callable[[List[str], bytes], bytes]] = None, binary: str = "ffmpeg"):
        self.runner = runner or _run_ffmpeg
        self.binary = binary

    def argv(self) -> List[str]:
        return [self.binary, "-nostdin", "-hide_banner", "-loglevel", "error", "-i", "pipe:0",
                "-vn", "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", "-f", "wav", "pipe:1"]

    def convert(self, data: bytes, fmt: str) -> bytes:
        if not isinstance(fmt, str) or not _FMT.fullmatch(fmt):
            raise ConvertError("unsupported format")
        try:
            out = self.runner(self.argv(), data)
        except ConvertError:
            raise
        except Exception as e:
            raise ConvertError("ffmpeg failed") from e
        if not isinstance(out, (bytes, bytearray)) or not out:
            raise ConvertError("ffmpeg gave no output")
        return bytes(out)
