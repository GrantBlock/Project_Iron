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
MAX_SECONDS = 4 * 3600  # (A) longest recording converted
MAX_OUT_BYTES = 480_000_000  # (A) 4 h of 16 kHz mono 16-bit is about 461 MB, plus headroom
# Declared format -> forced input demuxer (A). Never sniffed, never hls/concat/network.
DEMUXERS = {"m4a": "mov", "mp4": "mov", "webm": "matroska", "wav": "wav", "mp3": "mp3", "ogg": "ogg", "opus": "ogg", "flac": "flac"}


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
    """Default runner. Input goes to a private temp file (m4a needs a seekable input) that replaces `pipe:0`;
    stdout goes to a private temp file (never buffered in memory by the pipe), stderr is discarded; output size is capped."""
    fd_in, path_in = tempfile.mkstemp(prefix="netting-in-")
    fd_out, path_out = tempfile.mkstemp(prefix="netting-out-", suffix=".wav")
    try:
        with os.fdopen(fd_in, "wb") as f:
            f.write(stdin)
        args = [path_in if a == "pipe:0" else a for a in argv]
        with os.fdopen(fd_out, "w+b") as out:
            try:
                p = subprocess.run(args, stdin=subprocess.DEVNULL, stdout=out, stderr=subprocess.DEVNULL, timeout=TIMEOUT_S, check=False)
            except (OSError, subprocess.SubprocessError) as e:
                raise ConvertError("ffmpeg could not run") from e
            if p.returncode != 0:
                raise ConvertError(f"ffmpeg exited {p.returncode}")
            size = os.fstat(out.fileno()).st_size
            if size == 0 or size > MAX_OUT_BYTES:
                raise ConvertError("ffmpeg output empty or over the cap")
            out.seek(0)
            return out.read()
    finally:
        for p in (path_in, path_out):
            try:
                os.unlink(p)
            except OSError:
                pass


class FfmpegConvert:
    """Real adapter: fixed argv, no shell; `runner(argv, stdin) -> bytes` is injectable."""

    def __init__(self, runner: Optional[Callable[[List[str], bytes], bytes]] = None, binary: str = "ffmpeg"):
        self.runner = runner or _run_ffmpeg
        self.binary = binary

    def argv(self, fmt: str = "wav") -> List[str]:
        return [self.binary, "-nostdin", "-hide_banner", "-loglevel", "error", "-protocol_whitelist", "file,pipe",
                "-f", DEMUXERS[fmt], "-i", "pipe:0", "-vn", "-t", str(MAX_SECONDS), "-ar", "16000", "-ac", "1",
                "-c:a", "pcm_s16le", "-fs", str(MAX_OUT_BYTES), "-f", "wav", "pipe:1"]

    def convert(self, data: bytes, fmt: str) -> bytes:
        if not isinstance(fmt, str) or not _FMT.fullmatch(fmt) or fmt.lower() not in DEMUXERS:
            raise ConvertError("unsupported format")
        try:
            out = self.runner(self.argv(fmt.lower()), data)
        except ConvertError:
            raise
        except Exception as e:
            raise ConvertError("ffmpeg failed") from e
        if not isinstance(out, (bytes, bytearray)) or not out:
            raise ConvertError("ffmpeg gave no output")
        if len(out) > MAX_OUT_BYTES:
            raise ConvertError("ffmpeg output over the cap")
        return bytes(out)
