# SPDX-License-Identifier: AGPL-3.0-only
"""Text-to-speech (Kokoro-82M), one fixed voice (A). synthesize(text, voice=None) -> (pcm16 mono LE bytes, rate); stream(text) -> bytes chunks."""
import hashlib
import os
import sys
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
    def stream(self, text: str, voice: Optional[str] = None, cancel: Optional[threading.Event] = None) -> Iterator[bytes]: ...


def check_voice(voice: Optional[str]) -> str:
    if voice is None or voice == VOICE:
        return VOICE
    raise ValueError("unknown voice")


def _pieces(text: str):
    return [w for w in re.split(r"\s+", text) if w]


def _cancelled(cancel) -> bool:
    return cancel is not None and cancel.is_set()


class FakeTts:
    """Test fake: deterministic square-wave tones, one per word (10 ms of audio per character); `delay_s` sleeps before the first audio,
    `chunk_delay_s` before each chunk (through `sleep`, so tests can use a fake clock). A set `cancel` event stops the stream between chunks."""

    rate = SAMPLE_RATE

    def __init__(self, available: bool = True, delay_s: float = 0.0, chunk_delay_s: float = 0.0, sleep=time.sleep):
        self.available = available
        self.delay_s = delay_s
        self.chunk_delay_s = chunk_delay_s
        self.sleep = sleep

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

    def stream(self, text: str, voice: Optional[str] = None, cancel: Optional[threading.Event] = None) -> Iterator[bytes]:
        check_voice(voice)
        if _cancelled(cancel):
            return
        if self.delay_s:
            self.sleep(self.delay_s)
        for p in _pieces(text):
            if _cancelled(cancel):
                return
            if self.chunk_delay_s:
                self.sleep(self.chunk_delay_s)
                if _cancelled(cancel):
                    return
            yield self._tone(p)

    def synthesize(self, text: str, voice: Optional[str] = None) -> Tuple[bytes, int]:
        return b"".join(self.stream(text, voice)), SAMPLE_RATE


OFFLINE_ENV = ("HF_HUB_OFFLINE", "TRANSFORMERS_OFFLINE", "HF_DATASETS_OFFLINE")


def _refuse_download(*_a, **_k):
    raise RuntimeError("model file missing")


class KokoroTts:
    """Real adapter, offline only: weights, config, the fixed voice and the G2P data (spaCy English model, `g2p/`) come from the
    install-time models dir (V1 `install.py`); if any is missing, `model_id()` is None and loading fails closed. The `kokoro`
    library is imported lazily on the first render with the Hugging Face offline flags forced (host check)."""

    rate = SAMPLE_RATE

    def __init__(self, models_dir=None, device: Optional[str] = None):
        self.models_dir = models_dir if models_dir is not None else default_models_dir()
        self.device = device
        self._pipe = None
        self._voice = None
        self._lock = threading.Lock()

    def _files(self):
        """(weights, config, voice, g2p dir) under the install dir, or None when anything is missing."""
        root = Path(self.models_dir) / MODEL_ID
        try:
            weights = sorted(p for p in root.glob("*.pth") if p.is_file())
            config = next((p for p in (root / "config.json", root / "config" / "config.json") if p.is_file()), root / "config.json")
            voice = next((p for p in sorted(root.rglob(f"{VOICE}.pt")) if p.is_file()), None)
            g2p = root / "g2p"
            has_g2p = g2p.is_dir() and any(p.is_file() for p in g2p.rglob("*"))
        except OSError:
            return None
        if not weights or not config.is_file() or voice is None or not has_g2p:
            return None
        return weights[0], config, voice, g2p

    def model_id(self) -> Optional[str]:
        return MODEL_ID if present(self.models_dir, MODEL_ID) and self._files() else None

    @staticmethod
    def _g2p_path(g2p: Path) -> str:
        """The spaCy English model as a local package: install.py downloads its wheel into g2p/; it is unpacked once to g2p/site."""
        site = g2p / "site"
        if not site.is_dir():
            import zipfile
            wheels = sorted(g2p.glob("*.whl"))
            if wheels:
                with zipfile.ZipFile(wheels[0]) as z:
                    z.extractall(site)
        return str(site if site.is_dir() else g2p)

    def _load(self):
        with self._lock:
            if self._pipe is None:
                files = self._files()
                if files is None:
                    raise RuntimeError("model file missing")
                weights, config, voice, g2p = files
                for k in OFFLINE_ENV:  # forced, not setdefault: nothing is fetched at runtime (VOICE.md self-hosted)
                    os.environ[k] = "1"
                path = self._g2p_path(g2p)
                if path not in sys.path:
                    sys.path.insert(0, path)
                try:  # a missing spaCy model must fail closed, never `spacy download`
                    import spacy.cli as _cli  # lazy, host only
                    _cli.download = _refuse_download
                except Exception:
                    pass
                from kokoro import KModel, KPipeline  # lazy: never imported in the cloud tests
                model = KModel(config=str(config), model=str(weights)).eval()
                if self.device:
                    model = model.to(self.device)
                self._pipe = KPipeline(lang_code="a", model=model)
                self._voice = str(voice)
            return self._pipe

    def stream(self, text: str, voice: Optional[str] = None, cancel: Optional[threading.Event] = None) -> Iterator[bytes]:
        check_voice(voice)
        pipe = self._load()
        if _cancelled(cancel):
            return
        for result in pipe(text, voice=self._voice):
            if _cancelled(cancel):  # checked between sentence chunks (one Kokoro chunk is well under 300 ms on the host GPU, A)
                return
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
