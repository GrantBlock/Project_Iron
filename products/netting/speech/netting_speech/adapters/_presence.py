# SPDX-License-Identifier: AGPL-3.0-only
"""Shared presence check for the real model adapters: <models_dir>/<id>/ holds at least one file."""
from pathlib import Path
from typing import Optional


def present(models_dir, model_id: str) -> Optional[str]:
    d = Path(models_dir) / model_id
    try:
        if d.is_dir() and any(p.is_file() for p in d.rglob("*")):
            return model_id
    except OSError:
        pass
    return None


def default_models_dir() -> Path:
    import os
    return Path(os.environ.get("NETTING_SPEECH_MODELS_DIR", "./models"))
