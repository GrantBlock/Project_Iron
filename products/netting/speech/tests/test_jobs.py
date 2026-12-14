# SPDX-License-Identifier: AGPL-3.0-only
"""V2: transcription job queue in the speech service. Synthetic audio only (tiny sine/silence generated at test time).
TEST-CONTRACT.md "V2". Test doubles are duck-typed so the Coder only implements the documented interfaces."""
import http.client
import io
import json
import re
import socket
import threading
import time
import wave

import pytest
from fastapi.testclient import TestClient

from netting_speech import create_app
from netting_speech.adapters.convert import ConvertError, FakeConvert, FfmpegConvert
from netting_speech.config import SpeechConfig


def make_wav(seconds=0.1, rate=16000, channels=1, freq=440) -> bytes:
    import math
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(channels); w.setsampwidth(2); w.setframerate(rate)
        n = int(rate * seconds)
        w.writeframes(b"".join(int(8000 * math.sin(2 * math.pi * freq * i / rate)).to_bytes(2, "little", signed=True) * channels for i in range(n)))
    return buf.getvalue()


M4A = b"\x00\x00\x00\x18ftypM4A [synthetic m4a bytes]"  # invented; the fake convert never decodes
WEBM = b"\x1a\x45\xdf\xa3 [synthetic webm bytes]"
SEGMENTS = [{"startMs": 0, "endMs": 1250, "text": "Hello from the invented fixture."},
            {"startMs": 1250, "endMs": 3600, "text": "Second invented sentence."}]


class SpyStt:
    """Duck-typed STT: model_id(), transcribe(wav: bytes, language: str | None) -> [{startMs, endMs, text}]. Optional gate blocks inside transcribe."""
    def __init__(self, segments=SEGMENTS, gate=None, fail=None):
        self.segments, self.gate, self.fail = segments, gate, fail
        self.received, self.languages, self.active, self.max_active = [], [], 0, 0
        self.entered = threading.Event()
        self._lock = threading.Lock()

    def model_id(self):
        return "parakeet-tdt-0.6b-v3"

    def transcribe(self, wav, language=None):
        with self._lock:
            self.active += 1; self.max_active = max(self.max_active, self.active)
            self.received.append(wav); self.languages.append(language)
        self.entered.set()
        try:
            if self.gate is not None:
                assert self.gate.wait(10), "test gate never released"
            if self.fail:
                raise RuntimeError(self.fail)
            return [dict(s) for s in self.segments]
        finally:
            with self._lock:
                self.active -= 1


def cfg(tmp_path, stt=None, convert=None, **kw):
    media = tmp_path / "media"; media.mkdir(exist_ok=True)
    return SpeechConfig(stt=stt or SpyStt(), convert=convert or FakeConvert(), jobs_dir=tmp_path / "jobs", media_dir=media, **kw)


def wait_state(client, job_id, want, timeout=5.0):
    end = time.time() + timeout
    while time.time() < end:
        r = client.get(f"/jobs/{job_id}")
        assert r.status_code == 200, r.text
        if r.json()["state"] in want:
            return r.json()
        time.sleep(0.01)
    raise AssertionError(f"job {job_id} never reached {want}; last {r.json()}")


def post_bytes(client, data, name="rec.m4a", language=None):
    q = {"name": name, **({"language": language} if language else {})}
    return client.post("/jobs", params=q, content=data, headers={"content-type": "application/octet-stream"})


# --- create + states -----------------------------------------------------------------------------
def test_post_bytes_returns_id_and_job_goes_queued_running_done(tmp_path):
    gate = threading.Event(); stt = SpyStt(gate=gate)
    with TestClient(create_app(cfg(tmp_path, stt))) as c:
        r = post_bytes(c, M4A)
        assert r.status_code in (200, 201, 202)
        jid = r.json()["id"]
        assert re.fullmatch(r"[A-Za-z0-9_-]{8,64}", jid)
        assert stt.entered.wait(5)
        assert c.get(f"/jobs/{jid}").json()["state"] == "running"
        gate.set()
        done = wait_state(c, jid, {"done"})
        assert done["state"] == "done" and not done.get("error")


def test_path_form_reads_a_file_under_media_dir(tmp_path):
    conf = cfg(tmp_path)
    (conf.media_dir / "sub").mkdir()
    (conf.media_dir / "sub" / "clip.webm").write_bytes(WEBM)
    with TestClient(create_app(conf)) as c:
        r = c.post("/jobs", json={"path": "sub/clip.webm", "language": "en"})
        assert r.status_code in (200, 201, 202)
        assert wait_state(c, r.json()["id"], {"done"})["state"] == "done"
        assert conf.convert.calls[0][0] == "webm" and conf.stt.languages == ["en"]


@pytest.mark.parametrize("path", ["../x.m4a", "/etc/x.m4a", "a/../../x.m4a", "a\\b.m4a", "%2e%2e/x.m4a", "", "nope.m4a"])
def test_path_form_refuses_traversal_and_missing_files(tmp_path, path):
    with TestClient(create_app(cfg(tmp_path))) as c:
        r = c.post("/jobs", json={"path": path})
        assert r.status_code in (400, 404) and "Traceback" not in r.text


def test_bad_requests(tmp_path):
    with TestClient(create_app(cfg(tmp_path))) as c:
        assert post_bytes(c, b"", "rec.m4a").status_code == 400            # empty body
        assert post_bytes(c, M4A, "notes.txt").status_code == 400          # unsupported format (A: m4a, webm, wav, mp3, ogg, opus, flac, mp4)
        assert c.post("/jobs", json={}).status_code in (400, 422)
        assert c.post("/jobs", content=b"{").status_code in (400, 415, 422)
        assert c.get("/jobs/does-not-exist").status_code == 404
        assert c.get("/jobs/..%2f..%2fetc").status_code == 404


def test_stt_model_missing_refuses_new_jobs(tmp_path):
    from netting_speech.adapters.stt import FakeStt
    with TestClient(create_app(cfg(tmp_path, FakeStt(available=False)))) as c:
        r = post_bytes(c, M4A)
        assert r.status_code == 503 and r.json()["code"] == "stt_unavailable"


# --- conversion (m4a, webm -> 16 kHz mono wav) ---------------------------------------------------
@pytest.mark.parametrize("name,fmt,data", [("a.m4a", "m4a", M4A), ("b.webm", "webm", WEBM), ("C.M4A", "m4a", M4A)])
def test_m4a_and_webm_are_converted_before_stt_and_stt_gets_16k_mono_wav(tmp_path, name, fmt, data):
    conf = cfg(tmp_path)
    with TestClient(create_app(conf)) as c:
        jid = post_bytes(c, data, name).json()["id"]
        wait_state(c, jid, {"done"})
    assert conf.convert.calls == [(fmt, len(data))]  # FakeConvert records (input format from the extension, lower-cased, input size)
    with wave.open(io.BytesIO(conf.stt.received[0])) as w:
        assert (w.getframerate(), w.getnchannels(), w.getsampwidth()) == (16000, 1, 2)


def test_fake_convert_contract():
    f = FakeConvert()
    out = f.convert(M4A, "m4a")
    assert f.calls == [("m4a", len(M4A))] and len(out) < 50_000
    with wave.open(io.BytesIO(out)) as w:
        assert (w.getframerate(), w.getnchannels()) == (16000, 1)
    with pytest.raises(ConvertError):
        FakeConvert(fail="bad data").convert(M4A, "m4a")


def test_ffmpeg_convert_builds_a_shell_free_command_and_maps_failures():
    seen = []
    def runner(argv, stdin):
        seen.append((argv, stdin)); return make_wav()
    out = FfmpegConvert(runner=runner).convert(M4A, "webm")
    argv, stdin = seen[0]
    assert isinstance(argv, list) and argv[0].split("/")[-1] == "ffmpeg" and stdin == M4A and out == make_wav()
    joined = " ".join(argv)
    for needle in ("-ar 16000", "-ac 1", "-f wav", "pipe:0", "pipe:1"):
        assert needle in joined
    def boom(argv, stdin): raise OSError("/usr/bin/ffmpeg: not found")
    def nonzero(argv, stdin): raise ConvertError("ffmpeg exited 1")
    for r in (boom, nonzero):
        with pytest.raises(ConvertError):
            FfmpegConvert(runner=r).convert(M4A, "m4a")
    with pytest.raises(ConvertError):  # never pass an odd format string to a command line
        FfmpegConvert(runner=runner).convert(M4A, "m4a; rm -rf /")


# --- transcript ----------------------------------------------------------------------------------
def test_result_has_timed_segments_and_markdown_with_timestamps(tmp_path):
    with TestClient(create_app(cfg(tmp_path))) as c:
        jid = post_bytes(c, M4A).json()["id"]
        job = wait_state(c, jid, {"done"})
    assert job["segments"] == SEGMENTS
    md = job["transcript"]
    # (A) one line per segment: "[HH:MM:SS.mmm] text", in order, under a "# Transcript" heading
    lines = [l for l in md.splitlines() if l.startswith("[")]
    assert lines == ["[00:00:00.000] Hello from the invented fixture.", "[00:00:01.250] Second invented sentence."]
    assert md.lstrip().startswith("# Transcript")


def test_long_timestamps_roll_over_to_hours(tmp_path):
    segs = [{"startMs": 3_723_004, "endMs": 3_725_000, "text": "late"}]
    with TestClient(create_app(cfg(tmp_path, SpyStt(segments=segs)))) as c:
        md = wait_state(c, post_bytes(c, M4A).json()["id"], {"done"})["transcript"]
    assert "[01:02:03.004] late" in md


def test_language_is_passed_through_and_defaults_to_auto(tmp_path):
    conf = cfg(tmp_path)
    with TestClient(create_app(conf)) as c:
        wait_state(c, post_bytes(c, M4A, language="de").json()["id"], {"done"})
        wait_state(c, post_bytes(c, M4A).json()["id"], {"done"})
    assert conf.stt.languages == ["de", None]  # None = auto


# --- one GPU queue -------------------------------------------------------------------------------
def test_one_job_runs_at_a_time_in_submission_order(tmp_path):
    gate = threading.Event(); stt = SpyStt(gate=gate)
    with TestClient(create_app(cfg(tmp_path, stt))) as c:
        ids = [post_bytes(c, M4A, f"r{i}.m4a").json()["id"] for i in range(3)]
        assert stt.entered.wait(5)
        time.sleep(0.15)
        assert [c.get(f"/jobs/{i}").json()["state"] for i in ids] == ["running", "queued", "queued"]
        gate.set()
        for i in ids:
            wait_state(c, i, {"done"})
    assert stt.max_active == 1 and len(stt.received) == 3


# --- failures ------------------------------------------------------------------------------------
def test_failing_conversion_fails_the_job_without_leaking_paths_or_traces(tmp_path):
    secret = "/srv/secret-dir/in.m4a: Invalid data found when processing input"
    conf = cfg(tmp_path, convert=FakeConvert(fail=secret))
    with TestClient(create_app(conf)) as c:
        jid = post_bytes(c, M4A).json()["id"]
        job = wait_state(c, jid, {"failed", "done"})
        assert job["state"] == "failed" and job["error"]
        blob = json.dumps(job)
        assert "Traceback" not in blob and 'File "' not in blob and "/srv" not in blob and "secret-dir" not in blob and str(tmp_path) not in blob
        assert "convert" in job["error"].lower()
        assert "transcript" not in job or job["transcript"] is None
        assert conf.stt.received == []
        # the queue keeps going after a failure
        conf.convert.fail = None
        assert wait_state(c, post_bytes(c, M4A).json()["id"], {"done", "failed"})["state"] == "done"


def test_stt_error_fails_the_job_with_a_generic_message(tmp_path):
    with TestClient(create_app(cfg(tmp_path, SpyStt(fail="CUDA OOM at /opt/nemo/x.py line 9")))) as c:
        job = wait_state(c, post_bytes(c, M4A).json()["id"], {"failed", "done"})
    assert job["state"] == "failed" and job["error"]
    assert "/opt" not in job["error"] and "Traceback" not in job["error"]


def test_empty_transcript_is_done_not_failed(tmp_path):
    with TestClient(create_app(cfg(tmp_path, SpyStt(segments=[])))) as c:
        job = wait_state(c, post_bytes(c, M4A).json()["id"], {"done", "failed"})
    assert job["state"] == "done" and job["segments"] == []


# --- survives client disconnect and restart ------------------------------------------------------
def test_job_continues_when_the_client_that_created_it_disconnects(tmp_path):
    import uvicorn
    gate = threading.Event(); stt = SpyStt(gate=gate)
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(create_app(cfg(tmp_path, stt)), host="127.0.0.1", port=port, log_level="warning"))
    th = threading.Thread(target=server.run, daemon=True); th.start()
    try:
        end = time.time() + 5
        while not server.started and time.time() < end:
            time.sleep(0.02)
        assert server.started
        body = M4A
        raw = (f"POST /jobs?name=rec.m4a HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/octet-stream\r\nContent-Length: {len(body)}\r\n\r\n").encode() + body
        sock = socket.create_connection(("127.0.0.1", port)); sock.sendall(raw)
        assert stt.entered.wait(5)       # job is running inside STT
        sock.close()                     # client goes away without reading the response
        time.sleep(0.2)
        gate.set()
        h = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
        end = time.time() + 5; state = None
        while time.time() < end:
            h.request("GET", "/jobs"); lst = h.getresponse(); data = json.loads(lst.read())
            items = data["items"] if isinstance(data, dict) else data
            if items and items[0]["state"] in ("done", "failed"):
                state = items[0]["state"]; break
            time.sleep(0.02)
        assert state == "done"
    finally:
        gate.set(); server.should_exit = True; th.join(5)


def test_state_is_persisted_to_the_jobs_dir_and_done_jobs_survive_a_restart(tmp_path):
    conf = cfg(tmp_path)
    with TestClient(create_app(conf)) as c:
        jid = post_bytes(c, M4A).json()["id"]
        before = wait_state(c, jid, {"done"})
    files = list((tmp_path / "jobs").rglob("*"))
    assert files and all(f.stat().st_size < 50_000 for f in files if f.is_file())
    assert not any(M4A in f.read_bytes() for f in files if f.is_file()), "input audio is not kept after the job ends (A)"
    with TestClient(create_app(cfg(tmp_path))) as c2:
        after = c2.get(f"/jobs/{jid}").json()
    assert after["state"] == "done" and after["transcript"] == before["transcript"] and after["segments"] == before["segments"]


def test_restart_marks_running_and_queued_jobs_failed_with_a_restart_error(tmp_path):
    """(A pick) No resume: audio is not persisted past the run, so interrupted jobs fail with error mentioning the restart and the caller resubmits."""
    gate = threading.Event(); stt = SpyStt(gate=gate)
    try:
        app1 = create_app(cfg(tmp_path, stt))
        c1 = TestClient(app1); c1.__enter__()
        running = post_bytes(c1, M4A).json()["id"]; assert stt.entered.wait(5)
        queued = post_bytes(c1, M4A).json()["id"]
        # simulate a crash: the second service reads the same jobs dir while the first never finishes
        with TestClient(create_app(cfg(tmp_path))) as c2:
            for jid in (running, queued):
                j = c2.get(f"/jobs/{jid}").json()
                assert j["state"] == "failed" and "restart" in j["error"].lower()
            # a new job on the restarted service works
            assert wait_state(c2, post_bytes(c2, M4A).json()["id"], {"done"})["state"] == "done"
    finally:
        gate.set()
        try: c1.__exit__(None, None, None)
        except Exception: pass


def test_listing_jobs_is_newest_first(tmp_path):
    with TestClient(create_app(cfg(tmp_path))) as c:
        a = post_bytes(c, M4A).json()["id"]; wait_state(c, a, {"done"})
        b = post_bytes(c, M4A).json()["id"]; wait_state(c, b, {"done"})
        data = c.get("/jobs").json(); items = data["items"] if isinstance(data, dict) else data
    assert [i["id"] for i in items][:2] == [b, a]


# --- no outbound traffic: the autouse conftest guard fails any non-loopback connect or DNS lookup in all tests above.
