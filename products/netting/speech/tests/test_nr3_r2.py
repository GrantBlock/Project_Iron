# SPDX-License-Identifier: AGPL-3.0-only
"""NR3 r2 (Hrongar): https-only redirects, commit-pinned silero url, 0644 final files, per-model size cap,
one error type for transfer failures. No real network: a fake urllib transport handler serves every response."""
import email.message
import hashlib
import io
import os
import stat
import urllib.request
import urllib.response

import pytest

from netting_speech import install
from netting_speech.install import ChecksumError, DownloadError, ModelSpec, download


def sha(b):
    return hashlib.sha256(b).hexdigest()


def spec(name="stt", data=b"w", **kw):
    return ModelSpec(name=name, url=f"https://models.invalid/{name}.bin", sha256=sha(data), filename=f"{name}.bin", **kw)


class FakeTransport(urllib.request.HTTPSHandler):
    """Replaces urllib's HTTPS transport. routes: url -> (status, location or body). Records every url opened."""

    def __init__(self, routes):
        super().__init__()
        self.routes, self.opened = routes, []

    def https_open(self, req):
        url = req.full_url
        self.opened.append(url)
        code, val = self.routes[url]
        hdrs = email.message.Message()
        if code in (301, 302, 303, 307, 308):
            hdrs["Location"] = val
            body = b""
        else:
            body = val
        r = urllib.response.addinfourl(io.BytesIO(body), hdrs, url, code)
        r.msg = "fake"
        return r

    def http_open(self, req):  # would only be reached if a non-https redirect were followed
        self.opened.append(req.full_url)
        raise AssertionError("plain http must never be opened")


@pytest.fixture
def transport(monkeypatch):
    def install_routes(routes):
        t = FakeTransport(routes)
        real = install._build_https_opener
        monkeypatch.setattr(install, "_build_https_opener", lambda *h: real(t, *h))
        return t
    return install_routes


# --- must-fix: redirects off https are refused ---

@pytest.mark.parametrize("target", ["http://models.invalid/x", "ftp://models.invalid/x", "file:///etc/passwd"])
def test_default_opener_refuses_a_redirect_to_non_https(transport, target):
    t = transport({"https://models.invalid/a": (302, target)})
    with pytest.raises(ValueError):
        install.default_opener("https://models.invalid/a")
    assert t.opened == ["https://models.invalid/a"]


def test_default_fetcher_refuses_a_redirect_to_non_https(transport):
    t = transport({"https://models.invalid/a": (301, "http://models.invalid/x")})
    with pytest.raises(ValueError):
        install.default_fetcher("https://models.invalid/a")
    assert t.opened == ["https://models.invalid/a"]


def test_default_opener_follows_an_https_redirect(transport):
    t = transport({"https://models.invalid/a": (302, "https://cdn.invalid/b"), "https://cdn.invalid/b": (200, b"body")})
    with install.default_opener("https://models.invalid/a") as r:
        assert r.read(10) == b"body"
    assert t.opened == ["https://models.invalid/a", "https://cdn.invalid/b"]


def test_download_with_the_default_opener_refuses_a_downgrade_and_writes_nothing(transport, tmp_path):
    s = spec("stt", b"w")
    transport({s.url: (302, "http://evil.invalid/stt.bin")})
    with pytest.raises(ValueError):
        download([s], tmp_path)
    assert list(tmp_path.iterdir()) == []


def test_default_opener_still_refuses_a_non_https_first_url():
    with pytest.raises(ValueError):
        install.default_opener("http://models.invalid/x")
    with pytest.raises(ValueError):
        install.default_fetcher("http://models.invalid/x")


# --- silero url pinned to the hashed commit ---

def test_silero_url_is_pinned_to_the_hashed_commit():
    s = next(m for m in install.MODELS if m.name == "silero")
    assert len(install.SILERO_COMMIT) == 40 and install.SILERO_COMMIT.startswith("446da2ad")
    assert f"/raw/{install.SILERO_COMMIT}/" in s.url and "/master/" not in s.url


# --- final files readable by the service user ---

def test_final_file_is_0644_and_no_partial_left(transport, tmp_path):
    s = spec("stt", b"weights")
    transport({s.url: (200, b"weights")})
    out = download([s], tmp_path)
    assert stat.S_IMODE(os.stat(out["stt"]).st_mode) == 0o644
    assert sorted(p.name for p in tmp_path.iterdir()) == ["stt.bin"]


def test_temp_file_is_0600_while_writing(tmp_path):
    s = spec("stt", b"ab")
    seen = []

    class R:
        def __init__(self):
            self.chunks = [b"a", b"b"]

        def read(self, n):
            partials = [p for p in tmp_path.iterdir() if p.name.startswith(".partial-")]
            seen.extend(stat.S_IMODE(os.stat(p).st_mode) for p in partials)
            return self.chunks.pop(0) if self.chunks else b""

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    download([s], tmp_path, None, opener=lambda url: R())
    assert seen and all(m == 0o600 for m in seen)


# --- size cap ---

class Endless:
    def __init__(self):
        self.read_total, self.closed = 0, False

    def read(self, n):
        self.read_total += n
        return b"x" * n

    def __enter__(self):
        return self

    def __exit__(self, *a):
        self.closed = True
        return False


def test_default_cap_is_4_gib():
    assert install.MAX_BYTES == 4 * 1024 ** 3 and spec().max_bytes == install.MAX_BYTES


def test_body_over_the_cap_aborts_cleans_up_and_keeps_the_old_file(tmp_path):
    s = spec("stt", b"good", max_bytes=3 * install.CHUNK)
    (tmp_path / "stt.bin").write_bytes(b"old-good")
    r = Endless()
    with pytest.raises(DownloadError) as e:
        download([s], tmp_path, None, opener=lambda url: r)
    assert "stt" in str(e.value)
    assert r.read_total <= 4 * install.CHUNK and r.closed
    assert sorted(p.name for p in tmp_path.iterdir()) == ["stt.bin"]
    assert (tmp_path / "stt.bin").read_bytes() == b"old-good"


def test_body_exactly_at_the_cap_is_accepted(tmp_path):
    body = b"y" * 10
    s = spec("stt", body, max_bytes=10)
    download([s], tmp_path, None, opener=lambda url: io.BytesIO(body))
    assert (tmp_path / "stt.bin").read_bytes() == body


def test_fetcher_body_over_the_cap_is_refused(tmp_path):
    s = spec("stt", b"12345", max_bytes=4)
    with pytest.raises(DownloadError):
        download([s], tmp_path, lambda url: b"12345")
    assert list(tmp_path.iterdir()) == []


# --- one error type for transfer failures ---

def test_midstream_oserror_becomes_download_error_naming_the_model(tmp_path):
    s = spec("stt", b"whole")

    class Boom(Endless):
        def read(self, n):
            if self.read_total:
                raise ConnectionResetError("reset")
            self.read_total += 1
            return b"w"

    with pytest.raises(DownloadError) as e:
        download([s], tmp_path, None, opener=lambda url: Boom())
    assert "stt" in str(e.value) and isinstance(e.value.__cause__, ConnectionResetError)
    assert isinstance(e.value, OSError)  # callers that catch OSError keep working
    assert list(tmp_path.iterdir()) == []


def test_open_failure_becomes_download_error(tmp_path):
    s = spec("stt", b"w")

    def opener(url):
        raise OSError("unreachable")

    with pytest.raises(DownloadError):
        download([s], tmp_path, None, opener=opener)


def test_hash_mismatch_is_still_checksum_error_not_download_error(tmp_path):
    s = spec("stt", b"expected")
    with pytest.raises(ChecksumError) as e:
        download([s], tmp_path, None, opener=lambda url: io.BytesIO(b"tampered"))
    assert not isinstance(e.value, DownloadError)
