# SPDX-License-Identifier: AGPL-3.0-only
"""Text-to-speech (Kokoro-82M), one fixed voice (A). synthesize(text, voice=None) -> (pcm16 mono LE bytes, rate); stream(text) -> bytes chunks."""
import hashlib
import re
import threading
import time
from pathlib import Path
from typing import Iterator, Optional, Protocol, Tuple

from ._presence import default_models_dir, present

MODEL_ID = "kokoro-82m"
VOICE = "af_heart"  # (A) the one fixed voice: a Kokoro-82M built-in voice id, downloaded at install (V1), never in the repo
MAX_TEXT_CHARS = 2000  # (A)
SAMPLE_RATE = 24000  # Kokoro's output rate


class TtsAdapter(Protocol):
    def model_id(self) -> Optional[str]: ...
    def synthesize(self, text: str, voice: Optional[str] = None) -> Tuple[bytes, int]: ...
    def stream(self, text: str) -> Iterator[bytes]: ...


def check_voice(voice: Optional[str]) -> str:
    if voice is None or voice == VOICE:
        return VOICE
    raise ValueError("unknown voice")


def _pieces(text: str):
    return [w for w in re.split(r"\s+", text) if w]


class FakeTts:
    """Test fake: deterministic square-wave tones, one per word (10 ms of audio per character); `delay_s` sleeps before the first audio."""

    rate = SAMPLE_RATE

    def __init__(self, available: bool = True, delay_s: float = 0.0):
        self.available = available
        self.delay_s = delay_s

    def model_id(self) -> Optional[str]:
        return MODEL_ID if self.available else None

    @staticmethod
    def _tone(piece: str) -> bytes:
        h = hashlib.sha256(piece.encode("utf-8")).digest()
        half = 10 + h[0] % 40  # half period in samples
        n = SAMPLE_RATE // 100 * len(piece)
        hi, lo = (8000).to_bytes(2, "little", signed=True), (-8000).to_bytes(2, "little", signed=True)
        period = hi * half + lo * half
        return (period * (n // (2 * half) + 1))[: n * 2]

    def stream(self, text: str, voice: Optional[str] = None) -> Iterator[bytes]:
        check_voice(voice)
        if self.delay_s:
            time.sleep(self.delay_s)
        for p in _pieces(text):
            yield self._tone(p)

    def synthesize(self, text: str, voice: Optional[str] = None) -> Tuple[bytes, int]:
        return b"".join(self.stream(text, voice)), SAMPLE_RATE


class KokoroTts:
    """Real adapter. Status checks only that the model files are present; the `kokoro` library loads lazily on the first render (host check)."""

    rate = SAMPLE_RATE

    def __init__(self, models_dir=None, device: Optional[str] = None):
        self.models_dir = models_dir if models_dir is not None else default_models_dir()
        self.device = device
        self._pipe = None
        self._voice = None
        self._lock = threading.Lock()

    def model_id(self) -> Optional[str]:
        return present(self.models_dir, MODEL_ID)

    def _load(self):
        with self._lock:
            if self._pipe is None:
                root = Path(self.models_dir) / MODEL_ID
                weights = sorted(root.rglob("*.pth"))
                config = next(iter(sorted(root.rglob("config.json"))), None)
                voice = next(iter(sorted(root.rglob(f"{VOICE}.pt"))), None)
                if not weights or config is None or voice is None:
                    raise RuntimeError("model file missing")
                from kokoro import KModel, KPipeline  # lazy: never imported in the cloud tests
                model = KModel(config=str(config), model=str(weights[0])).eval()
                if self.device:
                    model = model.to(self.device)
                self._pipe = KPipeline(lang_code="a", model=model)
                self._voice = str(voice)
            return self._pipe

    def stream(self, text: str, voice: Optional[str] = None) -> Iterator[bytes]:
        check_voice(voice)
        pipe = self._load()
        for result in pipe(text, voice=self._voice):
            audio = getattr(result, "audio", None)
            if audio is None and isinstance(result, tuple):
                audio = result[-1]
            if audio is None:
                continue
            import numpy as np  # lazy, host only
            a = np.clip(np.asarray(audio.detach().cpu() if hasattr(audio, "detach") else audio, dtype=np.float32), -1.0, 1.0)
            chunk = (a * 32767.0).astype("<i2").tobytes()
            if chunk:
                yield chunk

    def synthesize(self, text: str, voice: Optional[str] = None) -> Tuple[bytes, int]:
        return b"".join(self.stream(text, voice)), SAMPLE_RATE
