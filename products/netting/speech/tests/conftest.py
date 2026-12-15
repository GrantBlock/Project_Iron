# SPDX-License-Identifier: AGPL-3.0-only
"""Shared fixtures for the V1 speech tests. Synthetic data only; no real model, GPU or network. See TEST-CONTRACT.md "V1"."""
import ipaddress
import socket

import pytest

from netting_speech.adapters.gpu import FakeGpu
from netting_speech.adapters.stt import FakeStt
from netting_speech.adapters.tts import FakeTts
from netting_speech.adapters.vad import FakeVad
from netting_speech.config import SpeechConfig


def _is_loopback(address) -> bool:
    if isinstance(address, (str, bytes)):  # AF_UNIX path
        return True
    host = address[0]
    if isinstance(host, bytes):
        host = host.decode()
    if host == "localhost":
        return True
    try:
        return ipaddress.ip_address(host.split("%")[0]).is_loopback
    except ValueError:
        return False


@pytest.fixture(autouse=True)
def no_outbound_network(monkeypatch):
    """Every test: any connect to a non-loopback address raises, and is recorded so a swallowed error still fails the test."""
    class Attempts(list):
        """All connect attempts (loopback too); .blocked holds the refused ones. A test that attempts one on purpose clears .blocked."""
        blocked: list = []

    attempts = Attempts()
    blocked = attempts.blocked = []
    real_connect, real_connect_ex = socket.socket.connect, socket.socket.connect_ex

    def guard(real):
        def inner(self, address):
            attempts.append(address)
            if not _is_loopback(address):
                blocked.append(address)
                raise OSError(f"outbound network blocked in tests: {address!r}")
            return real(self, address)
        return inner

    monkeypatch.setattr(socket.socket, "connect", guard(real_connect))
    monkeypatch.setattr(socket.socket, "connect_ex", guard(real_connect_ex))
    real_gai = socket.getaddrinfo

    def gai(host, *a, **k):
        if host not in (None, "localhost", "127.0.0.1", "::1", socket.gethostname()) and not _is_loopback((host,)):
            blocked.append(("dns", host))
            raise OSError(f"DNS blocked in tests: {host!r}")
        return real_gai(host, *a, **k)

    monkeypatch.setattr(socket, "getaddrinfo", gai)
    yield attempts
    assert attempts.blocked == [], f"outbound network attempted: {attempts.blocked}"


@pytest.fixture
def full_config():
    return SpeechConfig(
        stt=FakeStt(), tts=FakeTts(), vad=FakeVad(),
        gpu=FakeGpu({"name": "[gpu-1]", "vramTotal": 16376}), agent=True,
    )
