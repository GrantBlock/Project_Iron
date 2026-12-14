# SPDX-License-Identifier: AGPL-3.0-only
"""V4 llm adapter: one voice turn through core's AI route (`POST /api/v1/ai/run`, action `voice.turn`). Text only, never audio.
The transport is an injected `post(path, body)` async generator of text chunks; there is no built-in host (A)."""

PATH = "/api/v1/ai/run"
ACTION = "voice.turn"


class CoreLlm:
    def __init__(self, *, post):
        if not callable(post):
            raise ValueError("post must be callable")
        self._post = post

    async def turn(self, history, text):
        body = {
            "action": ACTION,
            "input": {"history": [{"role": h["role"], "text": h["text"]} for h in history], "text": text},
            "stream": True,
        }
        async for chunk in self._post(PATH, body):
            if chunk:
                yield chunk
