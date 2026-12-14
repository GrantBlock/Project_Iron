# SPDX-License-Identifier: AGPL-3.0-only
"""GPU check through nvidia-smi (never a shell). vramTotal is MiB as nvidia-smi prints it (A)."""
import subprocess
from typing import Callable, Optional, Protocol

QUERY = ["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"]
TIMEOUT_S = 5  # (A) <= 10 s so a hung nvidia-smi never hangs /status


class GpuAdapter(Protocol):
    def info(self) -> Optional[dict]: ...


class FakeGpu:
    def __init__(self, info: Optional[dict] = None):
        self._info = info

    def info(self) -> Optional[dict]:
        return self._info


def _default_runner() -> str:
    return subprocess.run(QUERY, capture_output=True, text=True, check=True, timeout=TIMEOUT_S, shell=False).stdout


def parse(output: str) -> Optional[dict]:
    for line in (output or "").splitlines():
        line = line.strip()
        if not line:
            continue
        name, sep, mib = line.rpartition(",")
        name, mib = name.strip(), mib.strip()
        if not sep or not name or not mib.isdigit():
            return None
        return {"name": name, "vramTotal": int(mib)}
    return None


class NvidiaSmiGpu:
    def __init__(self, runner: Optional[Callable[[], str]] = None):
        self.runner = runner or _default_runner

    def info(self) -> Optional[dict]:
        try:
            return parse(self.runner())
        except (OSError, subprocess.SubprocessError, ValueError, UnicodeError):
            return None
