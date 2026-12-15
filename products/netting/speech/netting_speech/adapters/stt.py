# SPDX-License-Identifier: AGPL-3.0-only
"""Speech-to-text (Parakeet TDT 0.6B v3). transcribe(wav, language) -> [{startMs, endMs, text}]."""
import os
import tempfile
import threading
from pathlib import Path
from typing import List, Optional, Protocol

from ._presence import default_models_dir, present

MODEL_ID = "parakeet-tdt-0.6b-v3"
DEFAULT_SEGMENTS = [{"startMs": 0, "endMs": 1000, "text": "[fake transcript]"}]


class SttAdapter(Protocol):
    def model_id(self) -> Optional[str]: ...
    def transcribe(self, wav: bytes, language: Optional[str] = None) -> List[dict]: ...


class FakeStt:
    """Test fake: reports the model id while `available` is true; transcribe returns `segments`."""

    def __init__(self, available: bool = True, segments=None):
        self.available = available
        self.segments = DEFAULT_SEGMENTS if segments is None else segments
        self.calls = []

    def model_id(self) -> Optional[str]:
        return MODEL_ID if self.available else None

    def transcribe(self, wav: bytes, language: Optional[str] = None) -> List[dict]:
        if not self.available:
            raise RuntimeError("stt model not available")
        self.calls.append((len(wav), language))
        return [dict(s) for s in self.segments]


class ParakeetStt:
    """Real adapter. Status checks only that the model files are present; the model library loads on the first transcription (host check)."""

    def __init__(self, models_dir=None, device: Optional[str] = None):
        self.models_dir = models_dir if models_dir is not None else default_models_dir()
        self.device = device
        self._model = None
        self._lock = threading.Lock()

    def model_id(self) -> Optional[str]:
        return present(self.models_dir, MODEL_ID)

    def _load(self):
        with self._lock:
            if self._model is None:
                files = sorted((Path(self.models_dir) / MODEL_ID).rglob("*.nemo"))
                if not files:
                    raise RuntimeError("model file missing")
                from nemo.collections.asr.models import ASRModel  # lazy: never imported in the cloud tests
                m = ASRModel.restore_from(str(files[0]), map_location=self.device)
                m.eval()
                self._model = m
            return self._model

    def transcribe(self, wav: bytes, language: Optional[str] = None) -> List[dict]:
        # Parakeet v3 detects the language itself (A); `language` is accepted for the API and not forced.
        model = self._load()
        fd, path = tempfile.mkstemp(prefix="netting-stt-", suffix=".wav")
        try:
            with os.fdopen(fd, "wb") as f:
                f.write(wav)
            out = model.transcribe([path], timestamps=True)
        finally:
            try:
                os.unlink(path)
            except OSError:
                pass
        hyp = out[0][0] if isinstance(out, tuple) else out[0]
        segs = (getattr(hyp, "timestamp", None) or {}).get("segment") or []
        result = []
        for s in segs:
            text = str(s.get("segment", "")).strip()
            if text:
                result.append({"startMs": int(round(float(s["start"]) * 1000)), "endMs": int(round(float(s["end"]) * 1000)), "text": text})
        if not result:
            text = str(getattr(hyp, "text", hyp) or "").strip()
            if text:
                result.append({"startMs": 0, "endMs": 0, "text": text})
        return result
