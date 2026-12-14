# SPDX-License-Identifier: AGPL-3.0-only
"""V7 r2 (review r1 B2): the real speech service marks a session `dropped` when its transport disconnects without /end,
keeps the partial audio, and serves it on GET /voice/sessions/{id}/audio for `dropped` as well as `ended`. Fakes only."""
from fastapi.testclient import TestClient

from netting_speech import create_app
from voice_http_fakes import Factory, wait_for
from test_voice_routes import cfg, parts

PARTIAL = b"OggS[[partial opus bytes]]"


class RecFactory(Factory):
    def __call__(self, session_id, kind):
        t = super().__call__(session_id, kind)
        t.gone = False
        t.recording = lambda: None if t.gone else PARTIAL
        t.drop_recording = lambda: setattr(t, "gone", True)
        return t


def _client(f):
    return TestClient(create_app(cfg(), voice=dict(transport_factory=f, **parts())))


def _make(c):
    return c.post("/voice/sessions", json={"kind": "talkthrough", "mode": "push_to_talk"}).json()["sessionId"]


def test_transport_disconnect_without_end_marks_the_session_dropped_and_releases_the_transport():
    f = RecFactory()
    with _client(f) as c:
        sid = _make(c)
        assert c.get(f"/voice/sessions/{sid}").json()["state"] == "live"
        f.made[0].hang_up()  # injected transport disconnect, no /end
        assert wait_for(lambda: c.get(f"/voice/sessions/{sid}").json()["state"] == "dropped")
        assert f.made[0].closed


def test_clean_end_stays_ended_not_dropped():
    f = RecFactory()
    with _client(f) as c:
        sid = _make(c)
        assert c.post(f"/voice/sessions/{sid}/end").status_code == 204
        assert c.get(f"/voice/sessions/{sid}").json()["state"] == "ended"
        f.made[0].hang_up()  # a late disconnect does not turn it into dropped
        assert c.get(f"/voice/sessions/{sid}").json()["state"] == "ended"


def test_dropped_session_serves_the_partial_audio_once_then_it_is_gone():
    f = RecFactory()
    with _client(f) as c:
        sid = _make(c)
        assert c.get(f"/voice/sessions/{sid}/audio").status_code == 409  # still live
        f.made[0].hang_up()
        assert wait_for(lambda: c.get(f"/voice/sessions/{sid}").json()["state"] == "dropped")
        r = c.get(f"/voice/sessions/{sid}/audio")
        assert r.status_code == 200 and r.content == PARTIAL and r.headers["content-type"].startswith("audio/ogg")
        assert c.get(f"/voice/sessions/{sid}/audio").status_code == 404
        assert f.made[0].gone is True


def test_dropped_session_keeps_its_audio_until_fetched_and_ended_sessions_still_serve():
    f = RecFactory()
    with _client(f) as c:
        a, b = _make(c), _make(c)
        f.made[0].hang_up()
        assert wait_for(lambda: c.get(f"/voice/sessions/{a}").json()["state"] == "dropped")
        assert c.get(f"/voice/sessions/{a}").json()["state"] == "dropped"  # the audio is not deleted by merely dropping
        assert c.post(f"/voice/sessions/{b}/end").status_code == 204
        assert c.get(f"/voice/sessions/{b}/audio").content == PARTIAL
        assert c.get(f"/voice/sessions/{a}/audio").content == PARTIAL


def test_dropped_session_rejects_answer_and_mode_like_an_ended_one():
    f = RecFactory()
    with _client(f) as c:
        sid = _make(c)
        f.made[0].hang_up()
        assert wait_for(lambda: c.get(f"/voice/sessions/{sid}").json()["state"] == "dropped")
        assert c.post(f"/voice/sessions/{sid}/mode", json={"mode": "call"}).status_code == 409
