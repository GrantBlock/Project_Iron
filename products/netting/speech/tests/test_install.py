# SPDX-License-Identifier: AGPL-3.0-only
"""V1: model download step netting_speech.install.download(models, dest, fetcher). TEST-CONTRACT.md "V1".
fetcher(url: str) -> bytes is injected; there is no real network. A model is ModelSpec(name, url, sha256, filename)."""
import hashlib
import os

import pytest

from netting_speech.install import ChecksumError, ModelSpec, download


def spec(name="stt", data=b"synthetic-weights-1", url=None, filename=None):
    return ModelSpec(name=name, url=url or f"https://models.invalid/{name}.bin", sha256=hashlib.sha256(data).hexdigest(), filename=filename if filename is not None else f"{name}.bin")


class Fetcher:
    def __init__(self, blobs):
        self.blobs, self.calls = blobs, []

    def __call__(self, url):
        self.calls.append(url)
        return self.blobs[url]


def tree(root):
    return sorted(str(p.relative_to(root)) for p in root.rglob("*"))


def test_downloads_each_model_into_dest_and_returns_the_paths(tmp_path):
    a, b = spec("stt", b"aaa"), spec("tts", b"bbb")
    f = Fetcher({a.url: b"aaa", b.url: b"bbb"})
    dest = tmp_path / "models"
    out = download([a, b], dest, f)
    assert (dest / "stt.bin").read_bytes() == b"aaa" and (dest / "tts.bin").read_bytes() == b"bbb"
    assert {k: v for k, v in out.items()} == {"stt": dest / "stt.bin", "tts": dest / "tts.bin"}
    assert tree(dest) == ["stt.bin", "tts.bin"]  # no temp or partial files left


def test_creates_dest_and_nested_filenames(tmp_path):
    s = spec("vad", b"v", filename="silero/model.onnx")
    download([s], tmp_path / "a" / "b", Fetcher({s.url: b"v"}))
    assert (tmp_path / "a" / "b" / "silero" / "model.onnx").read_bytes() == b"v"


def test_checksum_is_verified_and_a_mismatch_leaves_nothing(tmp_path):
    s = spec("stt", b"expected")
    f = Fetcher({s.url: b"tampered"})
    dest = tmp_path / "models"
    with pytest.raises(ChecksumError) as e:
        download([s], dest, f)
    assert "stt" in str(e.value)
    assert not dest.exists() or tree(dest) == []


def test_checksum_compare_accepts_upper_case_hex(tmp_path):
    s = spec("stt", b"x")
    s = ModelSpec(s.name, s.url, s.sha256.upper(), s.filename)
    download([s], tmp_path, Fetcher({s.url: b"x"}))
    assert (tmp_path / "stt.bin").exists()


def test_a_bad_model_does_not_remove_models_already_installed(tmp_path):
    good, bad = spec("stt", b"good"), spec("tts", b"expected")
    f = Fetcher({good.url: b"good", bad.url: b"tampered"})
    with pytest.raises(ChecksumError):
        download([good, bad], tmp_path, f)
    assert (tmp_path / "stt.bin").read_bytes() == b"good"
    assert not (tmp_path / "tts.bin").exists()


def test_idempotent_second_run_fetches_nothing_and_changes_nothing(tmp_path):
    a = spec("stt", b"aaa")
    f = Fetcher({a.url: b"aaa"})
    download([a], tmp_path, f)
    before = (tmp_path / "stt.bin").stat().st_mtime_ns
    assert len(f.calls) == 1
    download([a], tmp_path, f)
    assert len(f.calls) == 1, "a verified file is not downloaded again"
    assert (tmp_path / "stt.bin").stat().st_mtime_ns == before
    assert tree(tmp_path) == ["stt.bin"]


def test_a_corrupt_or_partial_existing_file_is_replaced(tmp_path):
    a = spec("stt", b"aaa")
    (tmp_path / "stt.bin").write_bytes(b"half")
    f = Fetcher({a.url: b"aaa"})
    download([a], tmp_path, f)
    assert (tmp_path / "stt.bin").read_bytes() == b"aaa" and len(f.calls) == 1


def test_fetcher_error_propagates_and_leaves_no_partial_file(tmp_path):
    a = spec("stt", b"aaa")

    def boom(url):
        raise ConnectionError("offline")

    with pytest.raises(ConnectionError):
        download([a], tmp_path / "m", boom)
    assert not (tmp_path / "m").exists() or tree(tmp_path / "m") == []


def test_fetcher_is_only_called_with_the_spec_url(tmp_path):
    a = spec("stt", b"aaa", url="https://models.invalid/path/stt.bin")
    f = Fetcher({a.url: b"aaa"})
    download([a], tmp_path, f)
    assert f.calls == ["https://models.invalid/path/stt.bin"]


@pytest.mark.parametrize("filename", ["../escape.bin", "a/../../escape.bin", "/abs/escape.bin", "", ".", "a/..", "C:\\x.bin", "..\\x.bin"])
def test_filenames_that_leave_dest_are_refused_before_any_fetch(tmp_path, filename):
    dest = tmp_path / "dest"
    s = spec("stt", b"aaa", filename=filename)
    f = Fetcher({s.url: b"aaa"})
    with pytest.raises(ValueError):
        download([s], dest, f)
    assert f.calls == []
    assert tree(tmp_path) in ([], ["dest"])  # nothing written anywhere else


def test_a_symlink_inside_dest_cannot_redirect_a_write_outside(tmp_path):
    dest, outside = tmp_path / "dest", tmp_path / "outside"
    dest.mkdir(); outside.mkdir()
    os.symlink(outside, dest / "link")
    s = spec("stt", b"aaa", filename="link/stt.bin")
    with pytest.raises(ValueError):
        download([s], dest, Fetcher({s.url: b"aaa"}))
    assert tree(outside) == []


def test_writes_only_under_dest_and_touches_no_other_directory(tmp_path, monkeypatch):
    home, cwd = tmp_path / "home", tmp_path / "cwd"
    home.mkdir(); cwd.mkdir()
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.chdir(cwd)
    dest = tmp_path / "dest"
    a = spec("stt", b"aaa")
    download([a], dest, Fetcher({a.url: b"aaa"}))
    assert tree(home) == [] and tree(cwd) == []
    assert tree(dest) == ["stt.bin"]


def test_duplicate_names_are_a_value_error(tmp_path):
    a = spec("stt", b"aaa")
    f = Fetcher({a.url: b"aaa"})
    with pytest.raises(ValueError):
        download([a, a], tmp_path, f)


def test_empty_model_list_is_a_no_op(tmp_path):
    assert download([], tmp_path / "m", Fetcher({})) == {}


def test_download_uses_the_fetcher_not_the_network(tmp_path, no_outbound_network):
    a = spec("stt", b"aaa")
    download([a], tmp_path, Fetcher({a.url: b"aaa"}))
    assert no_outbound_network == []


def test_default_model_list_names_the_three_models_and_holds_no_weights():
    """netting_speech.install.MODELS (A): the three pinned models; each has an https url and a sha256 that is either 64 lowercase hex or exactly PLACEHOLDER_SHA256 (RUN2 NR3 (A); never all zeros). The package ships no weight files."""
    import pathlib
    import netting_speech
    import re
    from netting_speech.install import MODELS, PLACEHOLDER_SHA256
    names = [m.name for m in MODELS]
    assert {"parakeet-tdt-0.6b-v3", "kokoro-82m", "silero"} <= set(names)  # V3 r2 adds kokoro-82m/{config,voices,g2p} entries
    assert len(names) == len(set(names))
    for m in MODELS:
        assert m.url.startswith("https://")
        assert m.sha256 == PLACEHOLDER_SHA256 or re.fullmatch(r"[0-9a-f]{64}", m.sha256)
        assert m.sha256 != "0" * 64
    big = [p for p in pathlib.Path(netting_speech.__file__).parent.rglob("*") if p.is_file() and p.stat().st_size > 1_000_000]
    assert big == []


def test_default_models_land_where_the_adapters_look():
    """MODELS filenames are '<model id>/<file>' so ParakeetStt/KokoroTts/SileroVad(models_dir=dest) find them after download()."""
    from netting_speech.install import MODELS
    for m in MODELS:
        assert m.filename.startswith(m.name + "/") and len(m.filename) > len(m.name) + 1
