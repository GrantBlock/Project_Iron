# SPDX-License-Identifier: AGPL-3.0-only
"""Model download at install (V1): download(models, dest, fetcher) with SHA-256 checks; idempotent; writes only under dest."""
import hashlib
import os
import re
import tempfile
from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from typing import Callable, Dict, Iterable

PLACEHOLDER_SHA256 = "0" * 64  # [placeholder] until the host check pins the real hash (ISSUES.md)


@dataclass(frozen=True)
class ModelSpec:
    name: str
    url: str
    sha256: str
    filename: str


class ChecksumError(Exception):
    pass


# (A) Pinned models; urls and hashes are [placeholders] until the host check (TESTER-NOTES.md).
MODELS = (
    ModelSpec("parakeet-tdt-0.6b-v3", "https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3/resolve/main/parakeet-tdt-0.6b-v3.nemo",
              PLACEHOLDER_SHA256, "parakeet-tdt-0.6b-v3/parakeet-tdt-0.6b-v3.nemo"),
    ModelSpec("kokoro-82m", "https://huggingface.co/hexgrad/Kokoro-82M/resolve/main/kokoro-v1_0.pth",
              PLACEHOLDER_SHA256, "kokoro-82m/kokoro-v1_0.pth"),
    ModelSpec("kokoro-82m/config", "https://huggingface.co/hexgrad/Kokoro-82M/resolve/main/config.json",
              PLACEHOLDER_SHA256, "kokoro-82m/config/config.json"),
    ModelSpec("kokoro-82m/voices", "https://huggingface.co/hexgrad/Kokoro-82M/resolve/main/voices/af_heart.pt",
              PLACEHOLDER_SHA256, "kokoro-82m/voices/af_heart.pt"),  # the one fixed voice (A), adapters.tts.VOICE
    ModelSpec("kokoro-82m/g2p", "https://github.com/explosion/spacy-models/releases/download/en_core_web_sm-3.8.0/en_core_web_sm-3.8.0-py3-none-any.whl",
              PLACEHOLDER_SHA256, "kokoro-82m/g2p/en_core_web_sm-3.8.0-py3-none-any.whl"),  # misaki G2P data (V3 r2), local only
    ModelSpec("silero", "https://github.com/snakers4/silero-vad/raw/master/src/silero_vad/data/silero_vad.onnx",
              PLACEHOLDER_SHA256, "silero/silero_vad.onnx"),
)


def default_fetcher(url: str) -> bytes:
    """Real download (host only; never reached in tests). Imported inside the function so the package carries no HTTP-client import."""
    if not url.startswith("https://"):
        raise ValueError("model urls must be https")
    req = __import__("importlib").import_module("urllib.request")
    with req.urlopen(url, timeout=60) as r:
        return r.read()


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _file_sha(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _target(dest: Path, filename: str) -> Path:
    if not isinstance(filename, str) or filename.strip() == "":
        raise ValueError("model filename is empty")
    if "\\" in filename or re.match(r"^[A-Za-z]:", filename) or filename.startswith("/"):
        raise ValueError(f"model filename {filename!r} is not a relative posix path")
    parts = PurePosixPath(filename).parts
    if any(p in ("..", ".") for p in filename.split("/")) or not parts:
        raise ValueError(f"model filename {filename!r} has '.' or '..' segments")
    root = dest.resolve()
    t = (dest / filename).resolve()
    if t == root or root not in t.parents:
        raise ValueError(f"model filename {filename!r} resolves outside dest")
    return dest / filename


def download(models: Iterable[ModelSpec], dest, fetcher: Callable[[str], bytes]) -> Dict[str, Path]:
    models = list(models)
    dest = Path(dest)
    names = [m.name for m in models]
    if len(set(names)) != len(names):
        raise ValueError("duplicate model names")
    targets = [(m, _target(dest, m.filename)) for m in models]  # all checked before any fetch
    out: Dict[str, Path] = {}
    for m, target in targets:
        want = m.sha256.lower()
        if target.is_file() and not target.is_symlink() and _file_sha(target) == want:
            out[m.name] = target
            continue
        data = fetcher(m.url)
        if _sha(data) != want:
            raise ChecksumError(f"checksum mismatch for model {m.name}")
        target.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(prefix=".partial-", dir=target.parent)
        try:
            with os.fdopen(fd, "wb") as f:
                f.write(data)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, target)
        except BaseException:
            try:
                os.unlink(tmp)
            except OSError:
                pass
            raise
        out[m.name] = target
    return out
