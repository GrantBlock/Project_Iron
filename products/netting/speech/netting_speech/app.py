# SPDX-License-Identifier: AGPL-3.0-only
"""FastAPI app: GET /status read live from the adapters on every call."""
from contextlib import asynccontextmanager
from typing import Optional

from fastapi import FastAPI

from .config import SpeechConfig

PARTS = ("stt", "tts", "vad", "gpu")


def _model(adapter) -> Optional[str]:
    try:
        v = adapter.model_id()
        return v if isinstance(v, str) else None
    except Exception:
        return None


def _gpu(adapter) -> Optional[dict]:
    try:
        i = adapter.info()
    except Exception:
        return None
    if not isinstance(i, dict) or not isinstance(i.get("name"), str) or not isinstance(i.get("vramTotal"), int) or isinstance(i.get("vramTotal"), bool):
        return None
    return {"name": i["name"], "vramTotal": i["vramTotal"]}


def read_status(config: SpeechConfig) -> dict:
    stt = _model(config.stt)
    return {
        "stt": stt,
        "tts": _model(config.tts),
        "vad": _model(config.vad),
        "agent": bool(config.agent) and stt is not None,
        "gpu": _gpu(config.gpu),
    }


def create_app(config: Optional[SpeechConfig] = None) -> FastAPI:
    cfg = config if config is not None else SpeechConfig()

    @asynccontextmanager
    async def lifespan(_app):
        try:
            yield
        finally:
            for name in PARTS:
                close = getattr(getattr(cfg, name), "close", None)
                if callable(close):
                    try:
                        close()
                    except Exception:
                        pass

    app = FastAPI(title="netting-speech", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

    @app.get("/status")
    def status() -> dict:
        return read_status(cfg)

    return app
