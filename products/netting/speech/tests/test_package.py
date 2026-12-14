# SPDX-License-Identifier: AGPL-3.0-only
"""V1: package layout, licence and no-vendor rules. TEST-CONTRACT.md "V1"."""
import re
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]  # products/netting/speech
SKIP = {"__pycache__", ".venv", "venv", ".pytest_cache", "build", "dist", "node_modules", ".git"}


def py_files():
    return [p for p in ROOT.rglob("*.py") if not (set(p.relative_to(ROOT).parts) & SKIP) and not any(x.endswith(".egg-info") for x in p.parts)]


def test_pyproject_declares_the_package_licence_and_dependencies():
    d = tomllib.loads((ROOT / "pyproject.toml").read_text())
    p = d["project"]
    assert p["name"] in ("netting-speech", "netting_speech")
    assert p["license"] == "AGPL-3.0-only" or p["license"].get("text") == "AGPL-3.0-only"
    assert p["requires-python"].startswith(">=3.")
    deps = " ".join(p["dependencies"]).lower()
    assert "fastapi" in deps and "uvicorn" in deps
    for heavy in ("torch", "nemo", "kokoro", "pipecat", "onnxruntime"):
        assert heavy not in deps, f"{heavy} belongs to the model tickets (V2-V4), not the scaffold"
    test_extra = " ".join(p.get("optional-dependencies", {}).get("test", [])).lower()
    assert "pytest" in test_extra and "httpx" in test_extra


def test_package_layout():
    for rel in ["netting_speech/__init__.py", "netting_speech/__main__.py", "netting_speech/app.py", "netting_speech/config.py", "netting_speech/install.py",
                "netting_speech/adapters/__init__.py", "netting_speech/adapters/stt.py", "netting_speech/adapters/tts.py", "netting_speech/adapters/vad.py", "netting_speech/adapters/gpu.py"]:
        assert (ROOT / rel).is_file(), rel
    import netting_speech
    assert callable(netting_speech.create_app)


def test_every_python_file_starts_with_the_spdx_line():
    files = py_files()
    assert len(files) >= 14
    bad = [str(p.relative_to(ROOT)) for p in files if p.read_text().splitlines()[:1] != ["# SPDX-License-Identifier: AGPL-3.0-only"]]
    assert bad == []


def test_no_voice_vendor_and_no_outbound_http_client_in_the_service_source():
    """VOICE.md Rules: self-hosted only. The service imports no HTTP client and names no voice vendor; model download takes an injected fetcher."""
    src = [p for p in (ROOT / "netting_speech").rglob("*.py")]
    forbidden_vendor = re.compile(r"elevenlabs|deepgram|assemblyai|openai|anthropic|azure|polly|google\.cloud|cartesia|speechmatics", re.I)
    forbidden_import = re.compile(r"^\s*(?:import|from)\s+(requests|httpx|aiohttp|urllib3|urllib\.request|http\.client|websockets|boto3)\b", re.M)
    for p in src:
        t = p.read_text()
        assert not forbidden_vendor.search(t), f"{p.name}: voice vendor named"
        assert not forbidden_import.search(t), f"{p.name}: HTTP client import (use the injected fetcher; the default fetcher lives behind a function-local import in install.py only)"


def test_no_model_weights_or_audio_committed():
    banned = {".bin", ".onnx", ".pt", ".pth", ".safetensors", ".nemo", ".wav", ".mp3", ".m4a", ".webm", ".opus", ".flac", ".ogg", ".gguf"}
    found = [str(p.relative_to(ROOT)) for p in ROOT.rglob("*") if p.is_file() and not (set(p.relative_to(ROOT).parts) & SKIP) and p.suffix.lower() in banned]
    assert found == []


def test_the_test_guard_itself_blocks_non_loopback(no_outbound_network, monkeypatch):
    """The autouse fixture: a non-loopback connect raises. Its own record is cleared so this test can attempt one."""
    import socket
    s = socket.socket()
    try:
        try:
            s.connect(("203.0.113.9", 9))  # TEST-NET-3
            raise AssertionError("connect was not blocked")
        except OSError as e:
            assert "blocked" in str(e)
    finally:
        s.close()
    assert no_outbound_network.blocked == [("203.0.113.9", 9)]
    no_outbound_network.blocked.clear()  # expected here; the fixture's teardown would otherwise fail this test
