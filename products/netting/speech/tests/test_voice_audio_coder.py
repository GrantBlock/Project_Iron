# SPDX-License-Identifier: AGPL-3.0-only
"""V7 (Coder test, Planner-approved for this route only; Lydia retests): GET /voice/sessions/{id}/audio serves an ended
session's recording once, then it is gone. Fakes only; the audio is a few synthetic bytes."""
from fastapi.testclient import TestClient

from netting_speech import create_app
from voice_http_fakes import Factory
from test_voice_routes import cfg, parts

OPUS = b"OggS[[synthetic opus bytes]]"


class RecFactory(Factory):
    def __call__(self, session_id, kind):
        t = super().__call__(session_id, kind)
        t.dropped = False
        t.recording = lambda: None if t.dropped else OPUS
        t.drop_recording = lambda: setattr(t, "dropped", True)
        return t


def _client(factory):
    return TestClient(create_app(cfg(), voice=dict(transport_factory=factory, **parts())))


def test_audio_of_an_ended_session_is_served_once_then_deleted():
    f = RecFactory()
    with _client(f) as c:
        sid = c.post("/voice/sessions", json={"kind": "talkthrough", "mode": "push_to_talk"}).json()["sessionId"]
        assert c.get(f"/voice/sessions/{sid}/audio").status_code == 409  # still live
        assert c.post(f"/voice/sessions/{sid}/end").status_code == 204
        r = c.get(f"/voice/sessions/{sid}/audio")
        assert r.status_code == 200 and r.content == OPUS and r.headers["content-type"].startswith("audio/ogg")
        assert c.get(f"/voice/sessions/{sid}/audio").status_code == 404  # deleted after the fetch
        assert f.made[0].dropped is True


def test_audio_unknown_session_or_no_recording_is_404():
    with _client(Factory()) as c:
        assert c.get("/voice/sessions/11111111-2222-3333-4444-555555555555/audio").status_code == 404
        sid = c.post("/voice/sessions", json={"kind": "talkthrough", "mode": "call"}).json()["sessionId"]
        c.post(f"/voice/sessions/{sid}/end")
        assert c.get(f"/voice/sessions/{sid}/audio").status_code == 404
