# SPDX-License-Identifier: AGPL-3.0-only
"""V4 r2 (B2): CoreLlm's real post: loopback-only, Bearer token (scope `ai`), token never logged, streamed text consumed
incrementally, cancel closes the request. Tested against a local stub server. TEST-CONTRACT.md "V4 r2"."""
import asyncio
import json
import logging
import threading
import time

import pytest

from netting_speech.adapters.llm import ACTION, PATH, CoreLlm
from voice_http_fakes import StubCore

pytestmark = pytest.mark.anyio
TOKEN = "tok-SECRET-abc123"
HIST = [{"role": "user", "text": "private user words"}, {"role": "agent", "text": "private agent words"}]


@pytest.fixture
def anyio_backend():
    return "asyncio"


async def collect(agen):
    return [c async for c in agen]


@pytest.mark.parametrize("base", [
    "http://example.com", "http://192.168.1.5:3000", "http://10.0.0.1:80", "http://localhost:3000", "http://0.0.0.0:3000",
    "http://[::2]:3000", "https://127.0.0.1:3000", "http://127.0.0.1.evil.com:3000", "http://127.0.0.1@evil.com:3000",
    "ftp://127.0.0.1:3000", "127.0.0.1:3000", "", "http://", "http://127.0.0.1:99999", "http://127.0.0.1:3000/x?y=1",
])
def test_non_loopback_or_odd_bases_are_refused_at_construction(base):
    with pytest.raises(ValueError) as e:
        CoreLlm(base_url=base, token=TOKEN)
    assert TOKEN not in str(e.value)


@pytest.mark.parametrize("base", ["http://127.0.0.1:3000", "http://127.0.0.1:3000/", "http://[::1]:3000", "http://127.5.5.5:8080"])
def test_loopback_literals_are_accepted(base):
    CoreLlm(base_url=base, token=TOKEN)


def test_a_token_is_required_and_post_and_base_are_exclusive():
    with pytest.raises((ValueError, TypeError)):
        CoreLlm(base_url="http://127.0.0.1:3000")
    with pytest.raises((ValueError, TypeError)):
        CoreLlm(base_url="http://127.0.0.1:3000", token="")
    with pytest.raises((ValueError, TypeError)):
        CoreLlm()
    async def p(path, body):
        yield "x"
    CoreLlm(post=p)  # the injected form (V4 r1 tests) still works
    with pytest.raises((ValueError, TypeError)):
        CoreLlm(post=p, base_url="http://127.0.0.1:3000", token=TOKEN)


async def test_posts_voice_turn_with_bearer_token_and_exact_body():
    with StubCore(pieces=("Hello ", "there.")) as core:
        out = await collect(CoreLlm(base_url=core.base, token=TOKEN).turn(HIST, "next question"))
    assert "".join(out) == "Hello there."
    r = core.requests[0]
    assert r["path"] == PATH == "/api/v1/ai/run"
    assert r["headers"]["authorization"] == f"Bearer {TOKEN}" and "json" in r["headers"]["content-type"]
    assert json.loads(r["body"]) == {"action": ACTION, "input": {"history": HIST, "text": "next question"}, "stream": True}
    assert ACTION == "voice.turn"


async def test_text_is_consumed_incrementally_not_after_the_body_ends():
    with StubCore(pieces=("first ", "second ", "third"), gap=0.3) as core:
        t0, firsts = time.monotonic(), None
        got = []
        async for c in CoreLlm(base_url=core.base, token=TOKEN).turn([], "q"):
            got.append(c)
            firsts = firsts or time.monotonic() - t0
        total = time.monotonic() - t0
    assert "".join(got) == "first second third" and len(got) >= 2
    assert firsts < total - 0.3, (firsts, total)  # the first chunk arrived while the stub was still sending


async def test_multibyte_text_split_across_chunks_is_decoded_whole():
    with StubCore(pieces=("café — ok", " 你好")) as core:
        assert "".join(await collect(CoreLlm(base_url=core.base, token=TOKEN).turn([], "q"))) == "café — ok 你好"


async def test_cancelling_the_consumer_closes_the_request():
    hold = threading.Event()
    with StubCore(pieces=("one ", "two ", "three ", "four"), gap=0.2, hold=hold) as core:
        agen = CoreLlm(base_url=core.base, token=TOKEN).turn([], "q")
        assert await agen.__anext__() == "one "
        await agen.aclose()
        hold.set()
        for _ in range(100):
            if core.disconnects:
                break
            await asyncio.sleep(0.05)
        assert core.disconnects == 1 and core.finished == 0, "the stub kept streaming to a cancelled client"


async def test_task_cancel_closes_the_request_too():
    hold = threading.Event()
    with StubCore(pieces=("a ", "b ", "c ", "d ", "e"), gap=0.2, hold=hold) as core:
        llm = CoreLlm(base_url=core.base, token=TOKEN)
        started = asyncio.Event()

        async def run():
            async for _ in llm.turn([], "q"):
                started.set()
        task = asyncio.ensure_future(run())
        await asyncio.wait_for(started.wait(), 3)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        hold.set()
        for _ in range(100):
            if core.disconnects:
                break
            await asyncio.sleep(0.05)
        assert core.disconnects == 1 and core.finished == 0


@pytest.mark.parametrize("status", [401, 403, 429, 500, 503])
async def test_http_errors_raise_without_token_or_history_in_the_message_or_log(status, caplog):
    caplog.set_level(logging.DEBUG)
    with StubCore(status=status) as core:
        with pytest.raises(Exception) as e:
            await collect(CoreLlm(base_url=core.base, token=TOKEN).turn(HIST, "a private question"))
    blob = repr(e.value) + str(e.value) + "".join(repr(getattr(e.value, a, "")) for a in ("args", "__cause__", "__context__"))
    for secret in (TOKEN, "private user words", "private agent words", "a private question"):
        assert secret not in blob


async def test_no_log_line_ever_holds_the_token_history_or_text(caplog):
    caplog.set_level(logging.DEBUG)  # root, every logger
    with StubCore(pieces=("model reply words",)) as core:
        await collect(CoreLlm(base_url=core.base, token=TOKEN).turn(HIST, "a private question"))
    with StubCore(status=500) as core:
        with pytest.raises(Exception):
            await collect(CoreLlm(base_url=core.base, token=TOKEN).turn(HIST, "a private question"))
    text = "\n".join(r.getMessage() + " " + str(r.args) + " " + repr(r.__dict__.get("exc_info")) for r in caplog.records)
    for secret in (TOKEN, "private user words", "private agent words", "a private question", "model reply words"):
        assert secret not in text
    assert TOKEN not in repr(CoreLlm(base_url="http://127.0.0.1:3000", token=TOKEN)) + str(CoreLlm(base_url="http://127.0.0.1:3000", token=TOKEN))


async def test_connection_refused_is_an_error_without_the_token(caplog):
    caplog.set_level(logging.DEBUG)
    with StubCore() as core:
        base = core.base
    with pytest.raises(Exception) as e:  # stub is gone: nothing listens
        await collect(CoreLlm(base_url=base, token=TOKEN).turn([], "q"))
    assert TOKEN not in repr(e.value) and TOKEN not in caplog.text


async def test_redirects_are_not_followed():
    with StubCore() as other:
        with StubCore(status=302) as core:
            with pytest.raises(Exception):
                await collect(CoreLlm(base_url=core.base, token=TOKEN).turn([], "q"))
        assert other.requests == []
