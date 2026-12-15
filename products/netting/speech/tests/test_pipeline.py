# SPDX-License-Identifier: AGPL-3.0-only
"""V4: live pipeline core (VAD -> streaming STT -> llm -> TTS, barge-in, modes, captions, cleanup). TEST-CONTRACT.md "V4". Fake models, fake clock, fake transport."""
import asyncio
import importlib
import importlib.util
import sys

import pytest

from netting_speech.pipeline import Pipeline
from pipeline_fakes import FakeLlmV4, FakeSttV4, FakeTransport, FakeTtsV4, FakeVadV4, VClock

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"  # (A) anyio plugin ships with the test deps; no pytest-asyncio needed


def build(mode="call", stt_delay=0.2, llm_delay=0.4, tts_first=0.05, tts_n=5, tts_gap=0.1, texts=("what is the first issue",), eot=300, **llm_kw):
    clock = VClock()
    parts = dict(
        stt=FakeSttV4(clock, texts=texts, delay=stt_delay), vad=FakeVadV4(eot),
        llm=FakeLlmV4(clock, delay=llm_delay, **llm_kw), tts=FakeTtsV4(clock, first=tts_first, gap=tts_gap, n=tts_n),
        transport=FakeTransport(clock), clock=clock,
    )
    p = Pipeline(mode=mode, **parts)
    return p, clock, parts


async def started(**kw):
    p, clock, parts = build(**kw)
    await p.start()
    return p, clock, parts


# --- latency: reply starts under 1.5 s ---------------------------------------------------------
async def test_first_reply_audio_under_1500ms_from_end_of_speech():
    p, clock, x = await started()
    await x["transport"].speak(1000)
    t_end = clock.now()
    await x["transport"].silence(300)  # VAD end-of-turn
    await clock.advance(2.0)
    assert x["transport"].audio, "no reply audio"
    first = x["transport"].audio[0][0]
    latency = first - t_end
    assert 0.65 <= latency < 1.5, latency  # 300 vad + 200 stt + 400 llm + 50 tts = 0.95 s; fake delays are honoured
    assert x["stt"].streams[0].finished and x["llm"].calls[0][1] == "what is the first issue"
    await p.end()


async def test_slow_llm_is_measured_as_slow():
    p, clock, x = await started(llm_delay=1.2)
    await x["transport"].speak(500)
    t_end = clock.now()
    await x["transport"].silence(300)
    await clock.advance(3.0)
    assert x["transport"].audio[0][0] - t_end >= 1.5
    await p.end()


async def test_speech_streams_out_in_chunks_and_replies_per_llm_chunk():
    p, clock, x = await started()
    await x["transport"].speak(500)
    await x["transport"].silence(300)
    await clock.advance(3.0)
    assert x["tts"].calls == ["Issue one is doors.", "Which hardware did you pick?"]  # tts per llm chunk, in order
    assert len(x["transport"].audio) == 10  # 2 chunks x 5 frames
    assert [t for t, _ in x["transport"].audio] == sorted(t for t, _ in x["transport"].audio)
    await p.end()


async def test_no_turn_without_speech_and_a_pause_inside_a_sentence_does_not_end_it():
    p, clock, x = await started()
    await x["transport"].silence(2000)
    assert x["llm"].calls == []
    await x["transport"].speak(400)
    await x["transport"].silence(200)  # shorter than end_of_turn_ms (300)
    await x["transport"].speak(400)
    await x["transport"].silence(300)
    await clock.advance(2.0)
    assert len(x["llm"].calls) == 1 and len(x["stt"].streams) == 1
    await p.end()


# --- barge-in: stops speech under 300 ms, cancels llm and tts in flight ------------------------
async def test_barge_in_stops_agent_audio_within_300ms_and_cancels_tts_and_llm():
    p, clock, x = await started(tts_n=20, tts_gap=0.1)
    await x["transport"].speak(500)
    await x["transport"].silence(300)
    await clock.advance(1.5)  # agent is speaking
    n_before = len(x["transport"].audio)
    assert n_before >= 3
    t_barge = clock.now()
    await x["transport"].speak(100)  # user talks over the agent
    await clock.advance(0.3)
    late = [t for t, _ in x["transport"].audio if t > t_barge + 0.3]
    assert late == [], "agent audio continued past 300 ms after the interruption"
    assert x["transport"].cleared and x["transport"].cleared[0] - t_barge <= 0.3  # queued output flushed
    assert x["tts"].cancelled >= 1 and x["tts"].completed == 0
    n_after = len(x["transport"].audio)
    await clock.advance(3.0)
    assert len(x["transport"].audio) == n_after, "agent kept speaking after barge-in"
    await p.end()


async def test_barge_in_during_llm_wait_cancels_the_llm_call():
    p, clock, x = await started(llm_delay=1.0)
    await x["transport"].speak(500)
    await x["transport"].silence(300)
    await clock.advance(0.5)  # stt done, llm waiting
    assert x["llm"].calls and x["llm"].completed == 0
    await x["transport"].speak(100)
    await clock.advance(0.1)
    assert x["llm"].cancelled == 1 and x["transport"].audio == []
    await p.end()


async def test_after_barge_in_the_new_turn_gets_its_own_reply_and_history_keeps_both():
    p, clock, x = await started(tts_n=20, texts=("first question", "second question"))
    await x["transport"].speak(500)
    await x["transport"].silence(300)
    await clock.advance(1.5)
    await x["transport"].speak(500)  # barge-in, continues as a new turn
    await x["transport"].silence(300)
    await clock.advance(3.0)
    assert [c[1] for c in x["llm"].calls] == ["first question", "second question"]
    users = [h["text"] for h in x["llm"].calls[1][0] if h["role"] == "user"]
    assert "first question" in users
    assert x["transport"].audio[-1][0] > x["transport"].cleared[0]  # speaks again after the interruption
    await p.end()


# --- captions -------------------------------------------------------------------------------------
async def test_captions_for_both_speakers_with_final_flags():
    p, clock, x = await started()
    await x["transport"].speak(500)
    await x["transport"].silence(300)
    await clock.advance(3.0)
    caps = [m for _, m in x["transport"].captions]
    assert all(set(m) == {"speaker", "text", "final"} and m["speaker"] in ("user", "agent") and isinstance(m["final"], bool) for m in caps)
    assert x["transport"].finals("user") == ["what is the first issue"]
    assert x["transport"].finals("agent") == ["Issue one is doors. Which hardware did you pick?"]
    # a final caption is the last one of its speaker's turn; non-final ones come before it
    for sp in ("user", "agent"):
        flags = [m["final"] for m in caps if m["speaker"] == sp]
        assert flags[-1] is True and flags.count(True) == 1
    # the user's caption lands before the agent's first caption
    first = {sp: min(t for t, m in x["transport"].captions if m["speaker"] == sp) for sp in ("user", "agent")}
    assert first["user"] <= first["agent"]
    await p.end()


async def test_interrupted_reply_gets_a_final_caption_of_what_was_said_only():
    p, clock, x = await started(tts_n=20, gap=0.3)
    await x["transport"].speak(500)
    await x["transport"].silence(300)
    await clock.advance(1.0)
    await x["transport"].speak(100)
    await clock.advance(0.5)
    fin = x["transport"].finals("agent")
    assert len(fin) == 1 and "Issue one is doors." in fin[0] and "Which hardware" not in fin[0]
    await p.end()


# --- push to talk ---------------------------------------------------------------------------------
async def test_push_to_talk_marks_bound_the_turn_and_the_reply_is_text_only():
    p, clock, x = await started(mode="push_to_talk")
    t = x["transport"]
    t.push_mark("start")
    await t.speak(400)
    await t.silence(1000)  # long silence inside the hold does not end the turn
    assert x["llm"].calls == []
    t.push_mark("stop")
    await clock.advance(2.0)
    assert len(x["llm"].calls) == 1 and x["llm"].calls[0][1] == "what is the first issue"
    assert x["tts"].calls == [] and t.audio == []  # no tts frames at all
    assert t.finals("user") == ["what is the first issue"]
    assert t.finals("agent") == ["Issue one is doors. Which hardware did you pick?"]
    await p.end()


async def test_push_to_talk_ignores_audio_outside_marks_and_vad_end_of_turn():
    p, clock, x = await started(mode="push_to_talk")
    t = x["transport"]
    await t.speak(500)
    await t.silence(600)
    await clock.advance(2.0)
    assert x["llm"].calls == [] and x["stt"].streams == []
    await p.end()


async def test_push_to_talk_stop_without_start_and_empty_hold_are_ignored():
    p, clock, x = await started(mode="push_to_talk")
    t = x["transport"]
    t.push_mark("stop")
    t.push_mark("start")
    t.push_mark("stop")  # held with no audio
    await clock.advance(2.0)
    assert x["llm"].calls == []
    await p.end()


# --- call mode / mode switch ------------------------------------------------------------------
async def test_call_mode_ignores_marks_and_is_hands_free():
    p, clock, x = await started(mode="call")
    t = x["transport"]
    t.push_mark("start")
    await t.speak(400)
    await t.silence(300)
    await clock.advance(2.0)
    assert len(x["llm"].calls) == 1 and t.audio
    await p.end()


async def test_mode_switch_mid_session_keeps_conversation_state():
    p, clock, x = await started(mode="call", texts=("first question", "second question", "third question"))
    t = x["transport"]
    await t.speak(400)
    await t.silence(300)
    await clock.advance(3.0)
    n_audio = len(t.audio)
    await p.set_mode("push_to_talk")
    assert p.mode == "push_to_talk"
    t.push_mark("start")
    await t.speak(400)
    t.push_mark("stop")
    await clock.advance(2.0)
    assert len(t.audio) == n_audio  # text only now
    await p.set_mode("call")
    await t.speak(400)
    await t.silence(300)
    await clock.advance(3.0)
    assert len(t.audio) > n_audio  # spoken again
    assert [c[1] for c in x["llm"].calls] == ["first question", "second question", "third question"]
    last_hist = x["llm"].calls[2][0]
    assert [h["role"] for h in last_hist] == ["user", "agent", "user", "agent"]
    assert last_hist[0]["text"] == "first question" and last_hist[2]["text"] == "second question"
    assert p.history[-2:] == [{"role": "user", "text": "third question"}, {"role": "agent", "text": "Issue one is doors. Which hardware did you pick?"}]
    await p.end()


async def test_switching_to_push_to_talk_while_speaking_stops_the_speech():
    p, clock, x = await started(tts_n=20)
    await x["transport"].speak(400)
    await x["transport"].silence(300)
    await clock.advance(1.5)
    await p.set_mode("push_to_talk")
    n = len(x["transport"].audio)
    await clock.advance(3.0)
    assert len(x["transport"].audio) == n and x["tts"].cancelled >= 1
    await p.end()


async def test_invalid_mode_is_rejected_and_state_unchanged():
    p, clock, x = await started()
    with pytest.raises(ValueError):
        await p.set_mode("walkie")
    assert p.mode == "call"
    with pytest.raises(ValueError):
        Pipeline(mode="walkie", **{k: v for k, v in x.items()})
    await p.end()


# --- end of session ---------------------------------------------------------------------------------
async def test_end_mid_reply_cancels_everything_closes_transport_and_leaks_no_tasks():
    before = set(asyncio.all_tasks())
    p, clock, x = await started(tts_n=20)
    await x["transport"].speak(400)
    await x["transport"].silence(300)
    await clock.advance(1.5)  # speaking
    await p.end()
    await clock.settle()
    assert x["transport"].closed and x["tts"].cancelled >= 1
    assert {t for t in asyncio.all_tasks() if not t.done()} <= before | {asyncio.current_task()}
    n = len(x["transport"].audio)
    await clock.advance(3.0)
    assert len(x["transport"].audio) == n
    await p.end()  # idempotent


async def test_end_during_stt_and_during_llm_wait_leaves_no_tasks():
    for wait in (0.1, 0.5):
        before = set(asyncio.all_tasks())
        p, clock, x = await started(llm_delay=1.0)
        await x["transport"].speak(400)
        await x["transport"].silence(300)
        await clock.advance(wait)
        await p.end()
        await clock.settle()
        assert {t for t in asyncio.all_tasks() if not t.done()} <= before | {asyncio.current_task()}
        assert x["transport"].closed


async def test_peer_hang_up_ends_the_session_cleanly():
    before = set(asyncio.all_tasks())
    p, clock, x = await started(tts_n=20)
    await x["transport"].speak(400)
    await x["transport"].silence(300)
    await clock.advance(1.5)
    x["transport"].hang_up()
    await clock.advance(0.1)
    assert x["transport"].closed
    assert {t for t in asyncio.all_tasks() if not t.done()} <= before | {asyncio.current_task()}
    await p.end()


async def test_model_failure_does_not_kill_the_session_or_leak():
    p, clock, x = await started(texts=("first question", "second question"))

    class Boom(FakeLlmV4):
        async def turn(self, history, text):
            self.calls.append((history, text))
            if len(self.calls) == 1:
                raise RuntimeError("llm down")
            yield "recovered"

    p.llm = x["llm"] = Boom(clock)
    await x["transport"].speak(400)
    await x["transport"].silence(300)
    await clock.advance(2.0)
    await x["transport"].speak(400)
    await x["transport"].silence(300)
    await clock.advance(2.0)
    assert "recovered" in x["tts"].calls
    assert not any("llm down" in m["text"] for _, m in x["transport"].captions)  # no internals in captions
    await p.end()


# --- core llm adapter (calls core's /api/v1/ai/run, action voice.turn) -----------------------------
async def test_core_llm_posts_voice_turn_and_streams_chunks_without_other_network():
    from netting_speech.adapters.llm import CoreLlm

    seen = []

    async def post(path, body):
        seen.append((path, body))
        for chunk in ("Hello. ", "Second sentence."):
            yield chunk

    llm = CoreLlm(post=post)
    out = [c async for c in llm.turn([{"role": "user", "text": "hi"}, {"role": "agent", "text": "hello"}], "next")]
    assert "".join(out) == "Hello. Second sentence."
    path, body = seen[0]
    assert path == "/api/v1/ai/run"
    assert body["action"] == "voice.turn" and body["stream"] is True
    assert body["input"]["text"] == "next" and body["input"]["history"][0] == {"role": "user", "text": "hi"}
    assert set(body) <= {"action", "input", "stream"}  # no audio, no extra fields


async def test_core_llm_has_no_default_remote_target():
    from netting_speech.adapters.llm import CoreLlm

    with pytest.raises((TypeError, ValueError)):
        CoreLlm()  # base url or post required; no built-in host


# --- privacy and lazy transport ------------------------------------------------------------------
async def test_pipeline_modules_import_without_pipecat_or_webrtc():
    for m in [m for m in sys.modules if m.split(".")[0] in ("pipecat", "aiortc")]:
        del sys.modules[m]
    importlib.reload(importlib.import_module("netting_speech.pipeline"))
    importlib.import_module("netting_speech.transport")
    assert not [m for m in sys.modules if m.split(".")[0] in ("pipecat", "aiortc")]


async def test_real_transport_is_lazy_and_fails_clearly_when_absent():
    transport = importlib.import_module("netting_speech.transport")
    if importlib.util.find_spec("pipecat"):
        pytest.skip("pipecat installed: real transport is a host check")
    with pytest.raises(RuntimeError, match="(?i)pipecat"):
        transport.make_transport("smallwebrtc")
    with pytest.raises(ValueError):
        transport.make_transport("carrier-pigeon")


async def test_a_whole_session_makes_no_network_connection(no_outbound_network):
    p, clock, x = await started()
    await x["transport"].speak(400)
    await x["transport"].silence(300)
    await clock.advance(3.0)
    await p.end()
    assert list(no_outbound_network) == []  # nothing, loopback included
