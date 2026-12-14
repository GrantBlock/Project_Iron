# SPDX-License-Identifier: AGPL-3.0-only
"""Speech-to-text (Parakeet TDT 0.6B v3; loading is V2)."""
from typing import Optional, Protocol

from ._presence import default_models_dir, present

MODEL_ID = "parakeet-tdt-0.6b-v3"


class SttAdapter(Protocol):
    def model_id(self) -> Optional[str]: ...


class FakeStt:
    """Test fake: reports the model id while `available` is true."""

    def __init__(self, available: bool = True):
        self.available = available

    def model_id(self) -> Optional[str]:
        return MODEL_ID if self.available else None


class ParakeetStt:
    """Real adapter. V1 checks only that the model files are present; the model library is imported lazily when loading lands."""

    def __init__(self, models_dir=None):
        self.models_dir = models_dir if models_dir is not None else default_models_dir()

    def model_id(self) -> Optional[str]:
        return present(self.models_dir, MODEL_ID)
