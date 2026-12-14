# SPDX-License-Identifier: AGPL-3.0-only
"""V2 transcription jobs: one worker thread (concurrency 1, FIFO), state persisted as one JSON file per job.
Input audio lives in memory only while the job waits or runs. On startup, queued/running jobs fail ("restart"); no resume (A)."""
import json
import os
import queue
import re
import secrets
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from .adapters.convert import ConvertError
from .gpu_queue import BATCH

ID_RE = re.compile(r"[A-Za-z0-9_-]{8,64}")
FORMATS = {"m4a", "webm", "wav", "mp3", "ogg", "opus", "flac", "mp4"}  # (A)
ERR_CONVERT = "Could not convert the audio."
ERR_STT = "Transcription failed."
ERR_RESTART = "Interrupted by a speech service restart; submit it again."
ERR_INTERNAL = "Transcription failed (internal error)."


def ts(ms: int) -> str:
    ms = max(0, int(ms))
    h, rem = divmod(ms, 3_600_000)
    m, rem = divmod(rem, 60_000)
    s, ms = divmod(rem, 1000)
    return f"{h:02d}:{m:02d}:{s:02d}.{ms:03d}"


def to_markdown(segments) -> str:
    """(A) '# Transcript', blank line, one '[HH:MM:SS.mmm] text' line per segment."""
    lines = [f"[{ts(s['startMs'])}] {s['text']}" for s in segments]
    return "# Transcript\n\n" + "".join(l + "\n" for l in lines) if lines else "# Transcript\n"


def clean_segments(raw) -> list:
    out = []
    for s in raw or []:
        out.append({"startMs": int(s["startMs"]), "endMs": int(s["endMs"]), "text": str(s["text"])})
    return out


def fmt_of(name: str) -> Optional[str]:
    if not isinstance(name, str) or "." not in name:
        return None
    ext = name.rsplit(".", 1)[1].lower()
    return ext if ext in FORMATS else None


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


class JobQueue:
    def __init__(self, config):
        self.cfg = config
        self.dir = Path(config.jobs_dir)
        self.jobs = {}
        self.lock = threading.Lock()
        self.q = queue.Queue()
        self.seq = 0
        self.worker = None
        self.stopping = False
        self._recover()

    # --- persistence ---------------------------------------------------------------------------
    def _recover(self):
        if not self.dir.is_dir():
            return
        for p in self.dir.glob("*.json"):
            try:
                j = json.loads(p.read_text("utf-8"))
            except (OSError, ValueError):
                continue
            if not isinstance(j, dict) or not ID_RE.fullmatch(str(j.get("id", ""))) or p.stem != j["id"]:
                continue
            if j.get("state") in ("queued", "running"):
                j["state"], j["error"] = "failed", ERR_RESTART
                self._write(j)
            self.jobs[j["id"]] = j
            self.seq = max(self.seq, int(j.get("seq", 0) or 0))

    def _write(self, job: dict):
        self.dir.mkdir(mode=0o700, parents=True, exist_ok=True)
        os.chmod(self.dir, 0o700)  # transcripts are private (review r1 N2)
        tmp = self.dir / f".{job['id']}.tmp"
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(json.dumps(job))
        os.chmod(tmp, 0o600)
        os.replace(tmp, self.dir / f"{job['id']}.json")

    def _update(self, jid: str, **fields):
        with self.lock:
            job = self.jobs[jid]
            job.update(fields)
            self._write(job)

    # --- API ------------------------------------------------------------------------------------
    def submit(self, data: bytes, fmt: str, language: Optional[str]) -> str:
        jid = secrets.token_urlsafe(16)
        with self.lock:
            self.seq += 1
            job = {"id": jid, "state": "queued", "createdAt": _now(), "seq": self.seq, "format": fmt}
            if language:
                job["language"] = language
            self.jobs[jid] = job
            self._write(job)
            self._ensure_worker()
        self.q.put((jid, data, fmt, language))
        return jid

    def get(self, jid: str) -> Optional[dict]:
        if not isinstance(jid, str) or not ID_RE.fullmatch(jid):
            return None
        with self.lock:
            j = self.jobs.get(jid)
            return public(j) if j else None

    def list(self) -> list:
        with self.lock:
            items = sorted(self.jobs.values(), key=lambda j: (j.get("createdAt", ""), j.get("seq", 0)), reverse=True)
            return [public(j) for j in items]

    def stop(self):
        self.stopping = True
        self.q.put(None)

    # --- worker ---------------------------------------------------------------------------------
    def _ensure_worker(self):
        if self.worker is None or not self.worker.is_alive():
            self.worker = threading.Thread(target=self._run, name="netting-speech-jobs", daemon=True)
            self.worker.start()

    def _run(self):
        while True:
            item = self.q.get()
            if item is None or self.stopping:
                return
            jid, data, fmt, language = item
            try:
                self._process(jid, data, fmt, language)
            except Exception:
                try:
                    self._update(jid, state="failed", error=ERR_INTERNAL)
                except Exception:
                    pass
            finally:
                data = item = None

    def _process(self, jid, data, fmt, language):
        self._update(jid, state="running")
        try:
            wav = self.cfg.convert.convert(data, fmt)
        except (ConvertError, Exception):
            self._update(jid, state="failed", error=ERR_CONVERT)
            return
        try:
            # STT runs on the shared GPU queue at BATCH priority, so TTS can go ahead of it (V3)
            segments = clean_segments(self.cfg.queue.submit(BATCH, lambda: self.cfg.stt.transcribe(wav, language)).result())
        except Exception:
            self._update(jid, state="failed", error=ERR_STT)
            return
        self._update(jid, state="done", segments=segments, transcript=to_markdown(segments))


def public(j: dict) -> dict:
    out = {"id": j["id"], "state": j["state"], "createdAt": j["createdAt"]}
    for k in ("language", "error", "transcript", "segments"):
        if j.get(k) is not None:
            out[k] = j[k]
    return out
