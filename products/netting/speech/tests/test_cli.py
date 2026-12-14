# SPDX-License-Identifier: AGPL-3.0-only
"""V1: python -m netting_speech --host H --port N. Loopback only. TEST-CONTRACT.md "V1"."""
import json
import os
import signal
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

import pytest

from netting_speech.config import validate_host

ROOT = Path(__file__).resolve().parents[1]  # products/netting/speech


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def run(args, tmp_path, **kw):
    env = {**os.environ, "NETTING_SPEECH_MODELS_DIR": str(tmp_path / "empty-models"), "PYTHONPATH": str(ROOT)}
    return subprocess.Popen([sys.executable, "-m", "netting_speech", *args], cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, **kw)


@pytest.mark.parametrize("host", ["127.0.0.1", "127.5.6.7", "::1", "localhost"])
def test_validate_host_accepts_loopback(host):
    assert validate_host(host) == host


@pytest.mark.parametrize("host", ["0.0.0.0", "::", "[::]", "", "0", "0x0", "192.168.1.20", "10.0.0.5", "100.64.0.1", "8.8.8.8", "example.com", "::ffff:0.0.0.0", "*"])
def test_validate_host_refuses_everything_else(host):
    with pytest.raises(ValueError):
        validate_host(host)


@pytest.mark.parametrize("host", ["0.0.0.0", "192.168.1.20", "::", ""])
def test_cli_refuses_a_non_loopback_host_without_listening(host, tmp_path):
    port = free_port()
    p = run(["--host", host, "--port", str(port)], tmp_path)
    try:
        out, err = p.communicate(timeout=10)
    finally:
        if p.poll() is None:
            p.kill()
    assert p.returncode != 0
    assert "loopback" in (out + err).lower()
    with socket.socket() as s:  # nothing is listening on the port
        s.settimeout(0.5)
        assert s.connect_ex(("127.0.0.1", port)) != 0


def test_cli_without_a_host_defaults_to_loopback_only(tmp_path):
    port = free_port()
    p = run(["--port", str(port)], tmp_path)
    try:
        wait_ready(port, p)
        # listening on 127.0.0.1 only: not reachable through a non-loopback local address
        non_loopback = [a for a in local_addresses() if not a.startswith("127.")]
        for addr in non_loopback:
            with socket.socket() as s:
                s.settimeout(0.5)
                assert s.connect_ex((addr, port)) != 0
    finally:
        stop(p)


def local_addresses():
    try:
        return {i[4][0] for i in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET)}
    except OSError:
        return set()


def wait_ready(port, p, secs=15):
    t0 = time.time()
    while time.time() - t0 < secs:
        if p.poll() is not None:
            raise AssertionError("service exited early: " + p.stderr.read())
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/status", timeout=1) as r:
                return json.loads(r.read())
        except OSError:
            time.sleep(0.1)
    raise AssertionError("service did not start")


def stop(p):
    if p.poll() is None:
        p.send_signal(signal.SIGTERM)
        try:
            p.wait(timeout=10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


def test_cli_serves_status_with_all_models_null_when_none_are_installed(tmp_path):
    port = free_port()
    p = run(["--host", "127.0.0.1", "--port", str(port)], tmp_path)
    try:
        s = wait_ready(port, p)
        assert set(s) == {"stt", "tts", "vad", "agent", "gpu"}
        assert s["stt"] is None and s["tts"] is None and s["vad"] is None and s["agent"] is False
    finally:
        stop(p)


def test_cli_exits_cleanly_on_sigterm_frees_the_port_and_restarts(tmp_path):
    port = free_port()
    for _ in range(2):  # restart on the same port
        p = run(["--host", "127.0.0.1", "--port", str(port)], tmp_path)
        wait_ready(port, p)
        p.send_signal(signal.SIGTERM)
        assert p.wait(timeout=10) in (0, -signal.SIGTERM)
        assert "Traceback" not in p.stderr.read()
