# SPDX-License-Identifier: AGPL-3.0-only
"""Text-to-speech (Kokoro-82M; loading is V3)."""
from typing import Optional, Protocol

from ._presence import default_models_dir, present

MODEL_ID = "kokoro-82m"


class TtsAdapter(Protocol):
    def model_id(self) -> Optional[str]: ...


class FakeTts:
    """Test fake: reports the model id while `available` is true."""

    def __init__(self, available: bool = True):
        self.available = available

    def model_id(self) -> Optional[str]:
        return MODEL_ID if self.available else None


class KokoroTts:
    """Real adapter. V1 checks only that the model files are present; the model library is imported lazily when loading lands."""

    def __init__(self, models_dir=None):
        self.models_dir = models_dir if models_dir is not None else default_models_dir()

    def model_id(self) -> Optional[str]:
        return present(self.models_dir, MODEL_ID)
