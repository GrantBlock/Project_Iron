# SPDX-License-Identifier: AGPL-3.0-only
"""Service config and the loopback-only host check."""
import ipaddress
from dataclasses import dataclass
from pathlib import Path
from typing import Any


@dataclass
class SpeechConfig:
    stt: Any = None
    tts: Any = None
    vad: Any = None
    gpu: Any = None
    agent: bool = False  # the talk-through agent is V6 (A)
    convert: Any = None  # V2: default FfmpegConvert()
    jobs_dir: Any = "./jobs"  # V2 (A): one small JSON file per job
    media_dir: Any = "./media"  # V2 (A): root for the `path` form of POST /jobs
    queue: Any = None  # V3: the one GpuQueue (TTS before BATCH); default a new one, closed with the app

    def __post_init__(self):
        from .adapters.gpu import NvidiaSmiGpu
        from .adapters.stt import ParakeetStt
        from .adapters.tts import KokoroTts
        from .adapters.vad import SileroVad
        if self.stt is None:
            self.stt = ParakeetStt()
        if self.tts is None:
            self.tts = KokoroTts()
        if self.vad is None:
            self.vad = SileroVad()
        if self.gpu is None:
            self.gpu = NvidiaSmiGpu()
        if self.convert is None:
            from .adapters.convert import FfmpegConvert
            self.convert = FfmpegConvert()
        self.owns_queue = self.queue is None
        if self.queue is None:
            from .gpu_queue import GpuQueue
            self.queue = GpuQueue()
        self.jobs_dir = Path(self.jobs_dir)
        self.media_dir = Path(self.media_dir)


def validate_host(host: str) -> str:
    """Returns host if it is loopback (127.0.0.0/8, ::1, localhost); else ValueError."""
    if host == "localhost":
        return host
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        raise ValueError(f"speech service binds loopback only, not {host!r}") from None
    if not ip.is_loopback:
        raise ValueError(f"speech service binds loopback only, not {host!r}")
    return host
