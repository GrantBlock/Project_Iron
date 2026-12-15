# SPDX-License-Identifier: AGPL-3.0-only
"""V4 llm adapter: one voice turn through core's AI route (`POST /api/v1/ai/run`, action `voice.turn`). Text only, never audio.
Either an injected `post(path, body)` async generator of text chunks, or `base_url` + `token` for the real call: plain
HTTP/1.1 over an asyncio stream to a loopback IP literal only (no HTTP client library, no redirects). The token (core scope
`ai`) comes from config or env, never argv, and never appears in errors, logs or repr. There is no built-in host (A)."""
import asyncio
import codecs
import ipaddress
import json
import re

PATH = "/api/v1/ai/run"
ACTION = "voice.turn"
_BASE = re.compile(r"http://(\[[0-9A-Fa-f:.]+\]|[0-9.]+)(?::([0-9]{1,5}))?/?")
MAX_HEADER = 64 * 1024


class CoreLlmError(RuntimeError):
    """A failed voice turn. Carries only a short generic message (no token, history or text)."""


def _loopback_base(base_url):
    m = _BASE.fullmatch(base_url) if isinstance(base_url, str) else None
    if not m:
        raise ValueError("core base URL must be http://<loopback IP literal>[:port]")
    host = m.group(1).strip("[]")
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        raise ValueError("core base URL must use a loopback IP literal") from None
    if not ip.is_loopback or (m.group(1).startswith("[") != (ip.version == 6)):
        raise ValueError("core base URL must be on loopback")
    port = int(m.group(2) or 80)
    if not 1 <= port <= 65535:
        raise ValueError("core base URL has a bad port")
    return str(ip), port, m.group(1)


class CoreLlm:
    def __init__(self, *, post=None, base_url=None, token=None):
        if post is not None:
            if base_url is not None or token is not None:
                raise ValueError("give either post or base_url + token, not both")
            if not callable(post):
                raise ValueError("post must be callable")
            self._post = post
            return
        if base_url is None:
            raise ValueError("CoreLlm needs post or base_url + token")
        if not isinstance(token, str) or not token.strip() or any(c in token for c in "\r\n"):
            raise ValueError("CoreLlm needs a non-empty token")
        self._host, self._port, self._hosthdr = _loopback_base(base_url)
        self._token = token
        self._post = self._http_post

    @classmethod
    def from_env(cls, env=None):
        """NR2: the real client. NETTING_CORE_URL (required, loopback IP-literal http) + the credential file token."""
        import os

        from ..config import read_core_token

        env = os.environ if env is None else env
        base = env.get("NETTING_CORE_URL")
        if not base:
            raise ValueError("NETTING_CORE_URL is not set")
        _loopback_base(base)  # checked before the token is read
        return cls(base_url=base, token=read_core_token(env))

    def __repr__(self):
        return "CoreLlm()"

    __str__ = __repr__

    async def turn(self, history, text):
        body = {
            "action": ACTION,
            "input": {"history": [{"role": h["role"], "text": h["text"]} for h in history], "text": text},
            "stream": True,
        }
        gen = self._post(PATH, body)
        try:
            async for chunk in gen:
                if chunk:
                    yield chunk
        finally:
            aclose = getattr(gen, "aclose", None)
            if aclose is not None:
                await aclose()

    async def _http_post(self, path, body):
        data = json.dumps(body).encode("utf-8")
        try:
            reader, writer = await asyncio.open_connection(self._host, self._port)
        except OSError:
            raise CoreLlmError("core is not reachable") from None
        try:
            head = (
                f"POST {path} HTTP/1.1\r\nHost: {self._hosthdr}:{self._port}\r\nAuthorization: Bearer {self._token}\r\n"
                f"Content-Type: application/json\r\nContent-Length: {len(data)}\r\nAccept: text/plain\r\nConnection: close\r\n\r\n"
            )
            writer.write(head.encode("latin-1") + data)
            await writer.drain()
            status, headers = await self._read_head(reader)
            if status != 200:
                raise CoreLlmError(f"core answered {status}")
            dec = codecs.getincrementaldecoder("utf-8")("replace")
            async for raw in self._body(reader, headers):
                s = dec.decode(raw)
                if s:
                    yield s
            tail = dec.decode(b"", final=True)
            if tail:
                yield tail
        except (OSError, asyncio.IncompleteReadError, ValueError):
            raise CoreLlmError("core connection failed") from None
        finally:
            writer.close()
            try:
                await asyncio.shield(writer.wait_closed())
            except BaseException:
                pass

    @staticmethod
    async def _read_head(reader):
        blob = await reader.readuntil(b"\r\n\r\n")
        if len(blob) > MAX_HEADER:
            raise CoreLlmError("core sent an oversized header")
        lines = blob.decode("latin-1").split("\r\n")
        parts = lines[0].split(" ", 2)
        if len(parts) < 2 or not parts[0].startswith("HTTP/1.") or not parts[1].isdigit():
            raise CoreLlmError("core sent a bad response")
        headers = {}
        for ln in lines[1:]:
            if ":" in ln:
                k, v = ln.split(":", 1)
                headers[k.strip().lower()] = v.strip()
        return int(parts[1]), headers

    @staticmethod
    async def _body(reader, headers):
        if "chunked" in headers.get("transfer-encoding", "").lower():
            while True:
                size_line = await reader.readuntil(b"\r\n")
                n = int(size_line.split(b";", 1)[0].strip() or b"0", 16)
                if n == 0:
                    return
                chunk = await reader.readexactly(n)
                await reader.readexactly(2)
                yield chunk
        elif "content-length" in headers:
            left = int(headers["content-length"])
            while left > 0:
                chunk = await reader.read(min(left, 65536))
                if not chunk:
                    raise CoreLlmError("core closed the stream early")
                left -= len(chunk)
                yield chunk
        else:
            while True:
                chunk = await reader.read(65536)
                if not chunk:
                    return
                yield chunk
