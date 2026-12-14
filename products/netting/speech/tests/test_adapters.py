# SPDX-License-Identifier: AGPL-3.0-only
"""V1: adapter interfaces, fakes and the real adapters' presence checks. TEST-CONTRACT.md "V1"."""
import os
import subprocess

import pytest

from netting_speech.adapters.gpu import FakeGpu, NvidiaSmiGpu
from netting_speech.adapters.stt import FakeStt, ParakeetStt
from netting_speech.adapters.tts import FakeTts, KokoroTts
from netting_speech.adapters.vad import FakeVad, SileroVad

IDS = {"stt": "parakeet-tdt-0.6b-v3", "tts": "kokoro-82m", "vad": "silero"}


def test_fakes_report_their_id_or_none():
    assert FakeStt().model_id() == IDS["stt"] and FakeStt(available=False).model_id() is None
    assert FakeTts().model_id() == IDS["tts"] and FakeTts(available=False).model_id() is None
    assert FakeVad().model_id() == IDS["vad"] and FakeVad(available=False).model_id() is None


@pytest.mark.parametrize("cls,key", [(ParakeetStt, "stt"), (KokoroTts, "tts"), (SileroVad, "vad")])
def test_real_adapters_are_null_when_the_model_dir_is_empty_or_missing(tmp_path, cls, key):
    """(A) Presence check only: <models_dir>/<id>/ holding at least one file (STT/VAD); TTS is fail-closed per V3 r2 (all of weights, config, voice, G2P). Loading the model is V2/V3/V4. Importing the adapter must not import torch or any model library."""
    assert cls(models_dir=tmp_path / "does-not-exist").model_id() is None
    assert cls(models_dir=tmp_path).model_id() is None
    (tmp_path / IDS[key]).mkdir()
    assert cls(models_dir=tmp_path).model_id() is None  # dir exists but empty
    if key == "tts":
        # V3 r2 fail-closed: one stray file is not enough; weights, config, voice and G2P data must all be installed.
        (tmp_path / IDS[key] / "model.bin").write_bytes(b"synthetic")
        assert cls(models_dir=tmp_path).model_id() is None
        d = tmp_path / IDS[key]
        (d / "kokoro-v1_0.pth").write_bytes(b"w")
        (d / "config.json").write_text("{}")
        (d / "voices").mkdir()
        (d / "voices" / "af_heart.pt").write_bytes(b"v")
        (d / "g2p").mkdir()
        (d / "g2p" / "en_core_web_sm.bin").write_bytes(b"g")
    else:
        (tmp_path / IDS[key] / "model.bin").write_bytes(b"synthetic")
    assert cls(models_dir=tmp_path).model_id() == IDS[key]


def test_real_adapters_do_not_import_heavy_model_libraries():
    import sys
    for heavy in ("torch", "nemo", "kokoro", "pipecat", "onnxruntime"):
        assert heavy not in sys.modules, f"{heavy} imported by the scaffold"


# --- GPU check: fake nvidia-smi output, never the real binary ------------------------------------
# Query form (A): nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits  -> "<name>, <MiB>" per GPU.
def test_gpu_parses_nvidia_smi_csv_output():
    gpu = NvidiaSmiGpu(runner=lambda: "NVIDIA RTX A4000, 16376\n")
    assert gpu.info() == {"name": "NVIDIA RTX A4000", "vramTotal": 16376}  # (A) vramTotal is MiB as nvidia-smi prints it


def test_gpu_with_several_cards_reports_the_first():
    assert NvidiaSmiGpu(runner=lambda: "[gpu-1], 8192\n[gpu-2], 24576\n").info() == {"name": "[gpu-1]", "vramTotal": 8192}


def test_gpu_name_with_a_comma_keeps_the_whole_name():
    assert NvidiaSmiGpu(runner=lambda: "Fake GPU, Ti Edition, 4096\n").info() == {"name": "Fake GPU, Ti Edition", "vramTotal": 4096}


@pytest.mark.parametrize("output", ["", "\n", "No devices were found\n", "garbage", "name only\n", "[gpu-1], not-a-number\n", "[gpu-1], -5\n"])
def test_gpu_unusable_output_means_no_gpu(output):
    assert NvidiaSmiGpu(runner=lambda: output).info() is None


@pytest.mark.parametrize("exc", [FileNotFoundError("nvidia-smi"), subprocess.CalledProcessError(9, "nvidia-smi"), subprocess.TimeoutExpired("nvidia-smi", 5), OSError("boom"), PermissionError("x")])
def test_gpu_runner_failure_means_no_gpu_not_a_crash(exc):
    def runner():
        raise exc
    assert NvidiaSmiGpu(runner=runner).info() is None


def test_gpu_default_runner_with_no_nvidia_smi_on_path_is_none(monkeypatch, tmp_path):
    monkeypatch.setenv("PATH", str(tmp_path))  # empty dir: no binary
    assert NvidiaSmiGpu().info() is None


def test_gpu_default_runner_has_a_timeout():
    """A hung nvidia-smi must not hang /status (A: <= 10 s)."""
    import inspect
    from netting_speech.adapters import gpu
    assert "timeout" in inspect.getsource(gpu)


def test_fake_gpu_returns_what_it_was_given():
    assert FakeGpu(None).info() is None
    assert FakeGpu({"name": "[gpu-1]", "vramTotal": 1}).info() == {"name": "[gpu-1]", "vramTotal": 1}
