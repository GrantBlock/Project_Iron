# SPDX-License-Identifier: AGPL-3.0-only
"""Model download at install (V1, NR3): download(models, dest, fetcher=None, *, opener=None) with SHA-256 checks;
every hash is validated before any request; bodies stream in bounded chunks; idempotent; writes only under dest."""
import hashlib
import os
import re
import tempfile
from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from typing import Callable, Dict, Iterable, Optional

PLACEHOLDER_SHA256 = "[placeholder]"  # not a hash: download() refuses it before any request (ISSUES.md 43)
CHUNK = 1 << 20  # 1 MiB reads (<= 16 MiB, NR3)
_HEX64 = re.compile(r"^[0-9a-fA-F]{64}$")


@dataclass(frozen=True)
class ModelSpec:
    name: str
    url: str
    sha256: str
    filename: str


class ChecksumError(Exception):
    pass


# (A) Pinned models. Real sha256 where confirmed from the publisher (NR3, ISSUES.md 43); [placeholder] otherwise.
# silero: computed from snakers4/silero-vad master @ 446da2ad (2026-11-26); the url tracks master, so a later
# upstream change fails closed (ChecksumError) until re-pinned. g2p wheel: computed from the GitHub release asset.
SILERO_SHA256 = "f6f4407b41e05e277e7f5cfd9b9ae957b1dfe763c6076a934734c0b448e09b31"
SPACY_EN_SM_380_SHA256 = "1932429db727d4bff3deed6b34cfc05df17794f4a52eeb26cf8928f7c1a0fb85"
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
              SPACY_EN_SM_380_SHA256, "kokoro-82m/g2p/en_core_web_sm-3.8.0-py3-none-any.whl"),  # misaki G2P data (V3 r2), local only
    ModelSpec("silero", "https://github.com/snakers4/silero-vad/raw/master/src/silero_vad/data/silero_vad.onnx",
              SILERO_SHA256, "silero/silero_vad.onnx"),
)


def default_fetcher(url: str) -> bytes:
    """Real download (host only; never reached in tests). Imported inside the function so the package carries no HTTP-client import."""
    if not url.startswith("https://"):
        raise ValueError("model urls must be https")
    req = __import__("importlib").import_module("urllib.request")
    with req.urlopen(url, timeout=60) as r:
        return r.read()


def default_opener(url: str):
    """Real streaming download (host only; never reached in tests): urllib response, https only."""
    if not isinstance(url, str) or not url.startswith("https://"):
        raise ValueError("model urls must be https")
    req = __import__("importlib").import_module("urllib.request")
    return req.urlopen(url, timeout=60)


def _check_hash(m: ModelSpec) -> str:
    h = m.sha256
    if not isinstance(h, str) or h == PLACEHOLDER_SHA256 or not _HEX64.match(h) or re.fullmatch(r"0+", h):
        raise ChecksumError(f"model {m.name} has no pinned sha256 ({h!r}); refusing to download")
    return h.lower()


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


def _write_atomic(target: Path, m: ModelSpec, want: str, write) -> None:
    """write(f, h) fills the temp file and updates the hash; verify, then os.replace. Temp removed on any failure."""
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".partial-", dir=target.parent)
    try:
        h = hashlib.sha256()
        with os.fdopen(fd, "wb") as f:
            write(f, h)
            f.flush()
            os.fsync(f.fileno())
        if h.hexdigest() != want:
            raise ChecksumError(f"checksum mismatch for model {m.name}")
        os.replace(tmp, target)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def download(models: Iterable[ModelSpec], dest, fetcher: Optional[Callable[[str], bytes]] = None, *,
             opener: Optional[Callable[[str], object]] = None) -> Dict[str, Path]:
    models = list(models)
    dest = Path(dest)
    names = [m.name for m in models]
    if len(set(names)) != len(names):
        raise ValueError("duplicate model names")
    targets = [(m, _target(dest, m.filename)) for m in models]  # all checked before any fetch
    wants = {m.name: _check_hash(m) for m in models}  # NR3: every hash validated before any request
    if fetcher is None and opener is None:
        opener = default_opener
    out: Dict[str, Path] = {}
    for m, target in targets:
        want = wants[m.name]
        if target.is_file() and not target.is_symlink() and _file_sha(target) == want:
            out[m.name] = target
            continue
        if fetcher is not None:
            data = fetcher(m.url)
            if _sha(data) != want:
                raise ChecksumError(f"checksum mismatch for model {m.name}")

            def write(f, h, data=data):
                f.write(data)
                h.update(data)
            _write_atomic(target, m, want, write)
        else:
            with opener(m.url) as r:  # closed on every path
                def write(f, h, r=r):
                    while True:
                        chunk = r.read(CHUNK)
                        if not chunk:
                            break
                        h.update(chunk)
                        f.write(chunk)
                _write_atomic(target, m, want, write)
        out[m.name] = target
    return out
