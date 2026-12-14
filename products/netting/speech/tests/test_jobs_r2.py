# SPDX-License-Identifier: AGPL-3.0-only
"""V2 r2 (review r1 B1, B2, N1, N2): ffmpeg hardening, size caps, file modes. Synthetic data only. TEST-CONTRACT.md "V2 r2"."""
import asyncio
import os
import stat
import subprocess
import time

import pytest
from fastapi.testclient import TestClient

from netting_speech import create_app
from netting_speech import app as app_mod
from netting_speech.adapters import convert as conv
from netting_speech.adapters.convert import ConvertError, FfmpegConvert, silent_wav

from test_jobs import M4A, WEBM, SpyStt, cfg, post_bytes, wait_state

MB = 1024 * 1024
KNOWN = {  # (A) declared format -> acceptable forced demuxer names
    "m4a": {"mov", "mp4", "m4a", "mov,mp4,m4a,3gp,3g2,mj2"},
    "mp4": {"mov", "mp4", "mov,mp4,m4a,3gp,3g2,mj2"},
    "webm": {"webm", "matroska", "matroska,webm"},
    "wav": {"wav"}, "mp3": {"mp3"}, "ogg": {"ogg"}, "flac": {"flac"},
}
BAD_DEMUXERS = {"hls", "concat", "ffconcat", "tcp", "http", "rtp", "sdp", "image2", "lavfi"}


def capture(fmt, data=M4A):
    seen = []
    def runner(argv, stdin):
        seen.append(list(argv)); return silent_wav()
    FfmpegConvert(runner=runner).convert(data, fmt)
    return seen[0]


# --- B1 --------------------------------------------------------------------------------------------
@pytest.mark.parametrize("fmt", sorted(KNOWN))
def test_argv_has_protocol_whitelist_before_input(fmt):
    a = capture(fmt)
    assert "-protocol_whitelist" in a and a[a.index("-protocol_whitelist") + 1] == "file,pipe"
    assert a.index("-protocol_whitelist") < a.index("-i")
    assert a.count("-protocol_whitelist") == 1 and "-i" in a and a.count("-i") == 1


@pytest.mark.parametrize("fmt", sorted(KNOWN))
def test_input_demuxer_is_forced_by_declared_format(fmt):
    a = capture(fmt); i = a.index("-i")
    before = a[:i]
    assert "-f" in before, "input demuxer must be forced before -i (A)"
    assert before[before.index("-f") + 1] in KNOWN[fmt]
    assert before[before.index("-f") + 1] not in BAD_DEMUXERS
    assert a[i + 1] != "-f" and "-f" in a[i + 2:], "output -f wav stays after the input"


def test_format_is_never_taken_from_client_bytes_or_unsafe_names():
    for fmt in ("hls", "concat", "x y", "m4a;rm", "../m4a", ""):
        with pytest.raises(ConvertError):
            FfmpegConvert(runner=lambda a, s: silent_wav()).convert(M4A, fmt)
    # an "m4a" that holds playlist text still gets the m4a demuxer, not a sniffed one
    a = capture("m4a", b"#EXTM3U\nhttp://198.51.100.7/x.ts\n")
    assert a[a.index("-f") + 1] in KNOWN["m4a"]


FAKE_FFMPEG = r"""#!/bin/sh
# Fake ffmpeg: honours -protocol_whitelist like the real one. Without it, a playlist input would "connect" (marker file).
log="$FAKE_FFMPEG_DIR"
printf '%s\n' "$@" > "$log/argv.txt"
wl=""; inp=""; prev=""
for a in "$@"; do
  [ "$prev" = "-protocol_whitelist" ] && wl="$a"
  [ "$prev" = "-i" ] && inp="$a"
  prev="$a"
done
if grep -qiE '^(#EXTM3U|ffconcat)' "$inp" 2>/dev/null && grep -qE '(https?|tcp)://' "$inp"; then
  case "$wl" in
    file,pipe) echo "Protocol not on whitelist" >&2; exit 1 ;;
    *) : > "$log/NETWORK_CONNECT"; exit 1 ;;
  esac
fi
exit 1
"""


@pytest.mark.parametrize("playlist", [
    b"#EXTM3U\n#EXT-X-VERSION:3\n#EXTINF:1,\nhttp://198.51.100.7/seg.ts\n",
    b"ffconcat version 1.0\nfile 'tcp://203.0.113.9:80'\n",
])
def test_disguised_playlist_never_connects_and_job_fails_cleanly(tmp_path, monkeypatch, playlist, no_outbound_network):
    d = tmp_path / "fake"; d.mkdir()
    fake = d / "ffmpeg"; fake.write_text(FAKE_FFMPEG); fake.chmod(0o755)
    monkeypatch.setenv("FAKE_FFMPEG_DIR", str(d))
    monkeypatch.setenv("PATH", f"{d}{os.pathsep}{os.environ['PATH']}")
    stt = SpyStt()
    with TestClient(create_app(cfg(tmp_path, stt, convert=FfmpegConvert()))) as c:
        jid = post_bytes(c, playlist, "evil.m4a").json()["id"]
        j = wait_state(c, jid, {"failed", "done"})
    assert j["state"] == "failed" and "convert" in j["error"].lower()
    assert "198.51.100" not in str(j) and "203.0.113" not in str(j) and "Traceback" not in str(j)
    assert not (d / "NETWORK_CONNECT").exists(), "ffmpeg ran without the protocol whitelist"
    assert "file,pipe" in (d / "argv.txt").read_text().split("\n")
    assert stt.received == []
    assert no_outbound_network.blocked == []


# --- B2 --------------------------------------------------------------------------------------------
def test_caps_exist_and_match_the_assumptions():
    assert 500 * 10**6 <= app_mod.MAX_AUDIO <= 500 * MB            # (A) 500 MB input
    assert conv.MAX_OUT_BYTES <= 500 * MB                           # (A) 4 h of 16 kHz mono 16-bit ~ 460 MB


def test_argv_caps_output_size_and_duration():
    a = capture("m4a")
    assert "-fs" in a and 0 < int(a[a.index("-fs") + 1]) <= conv.MAX_OUT_BYTES
    assert "-t" in a and 0 < float(a[a.index("-t") + 1]) <= 4 * 3600
    assert a.index("-fs") > a.index("-i") and a.index("-t") > a.index("-i")  # output options


def test_oversize_output_from_the_runner_is_rejected():
    big = lambda argv, stdin: b"\0" * (conv.MAX_OUT_BYTES + 1)
    with pytest.raises(ConvertError):
        FfmpegConvert(runner=big).convert(M4A, "m4a")


def test_default_runner_streams_to_a_file_sink_not_capture_output(monkeypatch, tmp_path):
    calls = []
    def fake_run(args, **kw):
        calls.append((list(args), kw))
        out = kw.get("stdout")
        if hasattr(out, "write"):
            out.write(silent_wav()); out.flush()
        else:  # runner may pass an output path in argv instead of pipe:1
            open(args[-1], "wb").write(silent_wav())
        return subprocess.CompletedProcess(args, 0, b"", b"")
    monkeypatch.setattr(conv.subprocess, "run", fake_run)
    assert FfmpegConvert().convert(M4A, "m4a") == silent_wav()
    argv, kw = calls[0]
    assert not kw.get("capture_output"), "capture_output buffers everything in memory"
    assert kw.get("stdout") not in (None, subprocess.PIPE), "stdout must go to a temp file"
    assert kw.get("stderr") != subprocess.PIPE, "stderr must be discarded or sent to a file"
    assert kw.get("timeout")


def test_default_runner_rejects_oversize_file_output_and_cleans_temp_files(monkeypatch):
    made = []
    real_mkstemp = conv.tempfile.mkstemp
    def spy(*a, **k):
        fd, p = real_mkstemp(*a, **k); made.append(p); return fd, p
    monkeypatch.setattr(conv.tempfile, "mkstemp", spy)
    monkeypatch.setattr(conv, "MAX_OUT_BYTES", 1000)
    def fake_run(args, **kw):
        out = kw.get("stdout")
        if hasattr(out, "write"):
            out.write(b"\0" * 5000); out.flush()
        else:
            open(args[-1], "wb").write(b"\0" * 5000)
        return subprocess.CompletedProcess(args, 0, b"", b"")
    monkeypatch.setattr(conv.subprocess, "run", fake_run)
    with pytest.raises(ConvertError):
        FfmpegConvert().convert(M4A, "m4a")
    assert all(not os.path.exists(p) for p in made)


def test_service_rejects_oversize_input_413(tmp_path, monkeypatch):
    monkeypatch.setattr(app_mod, "MAX_AUDIO", 1000)
    conf = cfg(tmp_path)
    with TestClient(create_app(conf)) as c:
        r = post_bytes(c, b"\0" * 1001)
        assert r.status_code == 413 and r.json()["code"] == "too_large"
        assert post_bytes(c, b"\0" * 1000).status_code in (200, 201, 202)
        (conf.media_dir / "big.m4a").write_bytes(b"\0" * 1001)
        assert c.post("/jobs", json={"path": "big.m4a"}).status_code == 413
    assert conf.convert.calls == [] or all(n <= 1000 for _, n in conf.convert.calls)


def test_oversize_content_length_is_refused_without_reading_the_body(tmp_path, monkeypatch):
    monkeypatch.setattr(app_mod, "MAX_AUDIO", 1000)
    app = create_app(cfg(tmp_path))
    sent, reads = [], []
    async def receive():
        reads.append(1)
        return {"type": "http.request", "body": b"\0" * 10, "more_body": True}
    async def send(m): sent.append(m)
    scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST", "scheme": "http", "path": "/jobs",
             "raw_path": b"/jobs", "query_string": b"name=a.m4a", "root_path": "", "server": ("127.0.0.1", 1), "client": ("127.0.0.1", 2),
             "headers": [(b"content-type", b"application/octet-stream"), (b"content-length", b"1001")]}
    async def go():
        await asyncio.wait_for(app(scope, receive, send), 5)
    asyncio.run(go())
    start = next(m for m in sent if m["type"] == "http.response.start")
    assert start["status"] == 413
    assert reads == [], "the body must not be read when Content-Length is over the cap"


def test_job_dir_0700_and_job_files_0600(tmp_path):
    conf = cfg(tmp_path)
    with TestClient(create_app(conf)) as c:
        jid = post_bytes(c, M4A).json()["id"]
        wait_state(c, jid, {"done"})
    d = conf.jobs_dir
    assert stat.S_IMODE(os.stat(d).st_mode) == 0o700
    files = list(d.iterdir())
    assert files and all(stat.S_IMODE(os.stat(p).st_mode) == 0o600 for p in files)
