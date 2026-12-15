# SPDX-License-Identifier: AGPL-3.0-only
"""NR3: real model checksums; a placeholder or malformed hash is refused BEFORE any network request; downloads stream.
Contract (tickets/NR3.md): download(models, dest, fetcher=None, *, opener=None). `fetcher(url)->bytes` stays for old tests.
`opener(url)` returns a context manager whose object has read(n) (n bytes max); read() without a size is never called.
When fetcher is None the opener is used (default: urllib, https only). PLACEHOLDER_SHA256 == "[placeholder]"."""
import hashlib
import re

import pytest

from netting_speech import install
from netting_speech.install import MODELS, PLACEHOLDER_SHA256, ChecksumError, ModelSpec, download

HEX64 = re.compile(r"^[0-9a-f]{64}$")


def sha(b):
    return hashlib.sha256(b).hexdigest()


class FakeResponse:
    def __init__(self, body):
        self.body, self.pos, self.reads, self.closed = body, 0, [], False

    def read(self, n=None):
        if n is None or n < 0:
            raise AssertionError("whole-body read(): downloads must stream in chunks")
        self.reads.append(n)
        chunk = self.body[self.pos:self.pos + n]
        self.pos += len(chunk)
        return chunk

    def __enter__(self):
        return self

    def __exit__(self, *a):
        self.closed = True
        return False


class Opener:
    def __init__(self, blobs):
        self.blobs, self.calls, self.responses = blobs, [], []

    def __call__(self, url):
        self.calls.append(url)
        r = FakeResponse(self.blobs[url])
        self.responses.append(r)
        return r


class Fetcher:
    def __init__(self):
        self.calls = []

    def __call__(self, url):
        self.calls.append(url)
        raise AssertionError("fetcher must not be called")


def spec(name="stt", data=b"weights", sha256=None, filename=None):
    return ModelSpec(name, f"https://models.invalid/{name}.bin", sha256 if sha256 is not None else sha(data), filename or f"{name}.bin")


def tree(root):
    return sorted(str(p.relative_to(root)) for p in root.rglob("*")) if root.exists() else []


# --- the shipped MODELS table ---

def test_placeholder_marker_is_explicit_not_zeros():
    assert PLACEHOLDER_SHA256 == "[placeholder]"


@pytest.mark.parametrize("m", MODELS, ids=lambda m: m.name)
def test_no_model_has_an_all_zero_hash(m):
    assert not re.fullmatch(r"0+", m.sha256)


@pytest.mark.parametrize("m", MODELS, ids=lambda m: m.name)
def test_each_model_hash_is_64_lowercase_hex_or_the_placeholder_marker(m):
    assert HEX64.match(m.sha256) or m.sha256 == PLACEHOLDER_SHA256


def test_the_three_named_models_are_still_present():
    names = {m.name for m in MODELS}
    assert "parakeet-tdt-0.6b-v3" in names and "kokoro-82m" in names and "silero" in names


# --- refuse before any network request ---

@pytest.mark.parametrize("bad", [PLACEHOLDER_SHA256, "0" * 64, "", "abc", "g" * 64, "a" * 63, "a" * 65, "not a hash"])
def test_placeholder_or_malformed_hash_is_refused_before_any_request(tmp_path, bad):
    s = spec("stt", sha256=bad)
    f, o = Fetcher(), Opener({s.url: b"x"})
    with pytest.raises(ChecksumError) as e:
        download([s], tmp_path / "m", f)
    assert "stt" in str(e.value)
    with pytest.raises(ChecksumError):
        download([s], tmp_path / "m", None, opener=o)
    assert f.calls == [] and o.calls == []
    assert tree(tmp_path / "m") == []


def test_one_bad_hash_stops_the_run_before_fetching_the_good_models_too(tmp_path):
    good, bad = spec("good", b"g"), spec("bad", sha256=PLACEHOLDER_SHA256)
    o = Opener({good.url: b"g", bad.url: b"b"})
    with pytest.raises(ChecksumError):
        download([good, bad], tmp_path / "m", None, opener=o)
    assert o.calls == [] and tree(tmp_path / "m") == []


def test_placeholder_is_refused_even_if_the_target_file_already_exists(tmp_path):
    s = spec("stt", sha256=PLACEHOLDER_SHA256)
    (tmp_path / "stt.bin").write_bytes(b"old")
    o = Opener({s.url: b"new"})
    with pytest.raises(ChecksumError):
        download([s], tmp_path, None, opener=o)
    assert o.calls == [] and (tmp_path / "stt.bin").read_bytes() == b"old"


def test_the_shipped_models_never_reach_the_network_while_any_is_a_placeholder(tmp_path):
    if all(HEX64.match(m.sha256) for m in MODELS):
        pytest.skip("all hashes pinned")
    o = Opener({})
    with pytest.raises(ChecksumError):
        download(MODELS, tmp_path / "m", None, opener=o)
    assert o.calls == []


# --- wrong but well-formed hash: stream, fail, keep the old file ---

def test_wrong_hash_streams_then_fails_without_replacing_the_target(tmp_path):
    s = spec("stt", sha256=sha(b"expected"))
    (tmp_path / "stt.bin").write_bytes(b"old-good")
    o = Opener({s.url: b"tampered" * 1000})
    with pytest.raises(ChecksumError) as e:
        download([s], tmp_path, None, opener=o)
    assert "stt" in str(e.value)
    assert o.calls == [s.url]  # it did go to the network: the check is on the body
    assert (tmp_path / "stt.bin").read_bytes() == b"old-good"
    assert tree(tmp_path) == ["stt.bin"]  # no .partial left


def test_wrong_hash_on_a_fresh_dest_leaves_no_file(tmp_path):
    s = spec("stt", sha256=sha(b"expected"))
    with pytest.raises(ChecksumError):
        download([s], tmp_path / "m", None, opener=Opener({s.url: b"tampered"}))
    assert tree(tmp_path / "m") == []


def test_response_is_closed_after_success_and_after_failure(tmp_path):
    ok, bad = spec("ok", b"fine"), spec("bad", sha256=sha(b"x"))
    o = Opener({ok.url: b"fine", bad.url: b"y"})
    with pytest.raises(ChecksumError):
        download([ok, bad], tmp_path, None, opener=o)
    assert all(r.closed for r in o.responses) and len(o.responses) == 2


# --- streaming ---

def test_download_reads_in_bounded_chunks_never_the_whole_body(tmp_path):
    body = b"z" * (5 * 1024 * 1024 + 123)
    s = spec("big", body)
    o = Opener({s.url: body})
    out = download([s], tmp_path, None, opener=o)
    assert out["big"].read_bytes() == body
    reads = o.responses[0].reads
    assert len(reads) >= 2 and all(0 < n <= 16 * 1024 * 1024 for n in reads)


def test_a_midstream_error_leaves_no_partial_file_and_keeps_the_old_one(tmp_path):
    s = spec("stt", b"whole")
    (tmp_path / "stt.bin").write_bytes(b"old-good")

    class Boom(FakeResponse):
        def read(self, n=None):
            if self.pos:
                raise OSError("connection reset")
            return super().read(2)

    with pytest.raises(OSError):
        download([s], tmp_path, None, opener=lambda url: Boom(b"whole"))
    assert (tmp_path / "stt.bin").read_bytes() == b"old-good" and tree(tmp_path) == ["stt.bin"]


def test_idempotent_rerun_with_a_valid_file_opens_nothing(tmp_path):
    s = spec("stt", b"w")
    download([s], tmp_path, None, opener=Opener({s.url: b"w"}))
    o = Opener({})
    download([s], tmp_path, None, opener=o)
    assert o.calls == []


def test_default_opener_refuses_non_https(tmp_path):
    assert callable(install.default_opener)
    with pytest.raises(ValueError):
        install.default_opener("http://models.invalid/x")
    with pytest.raises(ValueError):
        install.default_opener("file:///etc/passwd")
