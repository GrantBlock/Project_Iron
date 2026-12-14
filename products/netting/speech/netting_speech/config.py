# SPDX-License-Identifier: AGPL-3.0-only
"""Service config and the loopback-only host check."""
import ipaddress
from dataclasses import dataclass
from typing import Any


@dataclass
class SpeechConfig:
    stt: Any = None
    tts: Any = None
    vad: Any = None
    gpu: Any = None
    agent: bool = False  # the talk-through agent is V6 (A)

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
