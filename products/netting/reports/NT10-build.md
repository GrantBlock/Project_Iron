# NT10 build — Agent (Hrongar)

**Result:** NT10 tests 43/43 (agent project, 3 runs, no flakes); full suite 693/693; `pnpm build` green. Lydia's tests not edited.

- `agent/src/server.ts`: `createAgent` — 127.0.0.1 only (default port 3800), enrol (`POST /agent/enrol`, CA trust only with `trustCa: true`), device token and app tokens only in the credentials adapter (dataDir holds device id, app-token SHA-256 hashes, filter settings), app registration with OS approval, 401 `{ code, message }` for bad tokens, forwarding of other `/api/v1/*` with the device token, 502 when core is down, core 401 -> `core: "revoked"` and no further calls.
- `agent/src/link.ts`: WebSocket agent link, heartbeat at `heartbeatMs` or the core `cadence`, commands `clips.list` / `clips.pull` / `fs.list`, 401 on upgrade -> revoked, else jittered backoff.
- `agent/src/metrics.ts`: nvidia-smi CSV -> GPUs (MiB -> bytes); any failure -> `[]`.
- `agent/src/clips.ts` + `agent/src/clipFilter.ts` (`clip-filter/` is an attributed Apache-2.0 copy of `products/jolt/clip-filter`): Windows flags -> `osFlags`, denylist, secret patterns, size limit; 10 unpinned (5-15), 250 MiB cap, oldest evicted; content in memory only.
- `ws` moved to agent `dependencies`.
- Merge of `netting/run`: core conflicts resolved (NT04 + NT05 r2 + NT09), core suite 113/113. Assumptions: `ISSUES.md` row 17.

## r2 (review r1: B1-B3, N1-N3)
**Result:** agent 69/71, full suite 719/721, `pnpm build` green. The 2 failures are test defects (ISSUES row 19); Lydia's tests not edited.
- Merge of `netting/run`: core conflicts resolved (NT04 + NT05 r2 + NT09), core suite 113/113. Assumptions: `ISSUES.md` row 23 (renumbered at merge).

## r2 (review r1: B1-B3, N1-N3)
**Result:** agent 69/71, full suite 719/721, `pnpm build` green. The 2 failures are test defects (ISSUES row 24, renumbered at merge); Lydia's tests not edited.
- **B1:** `checkPath` refuses (400) `.`/`..` segments, backslash, NUL, encoded slashes and empty middle segments, across repeated percent-decoding, before routing; the forwarder also requires `/api/v1/<x>`, answers 404 for `agent` in any case or encoding, and checks that `new URL` keeps core's origin and the path unchanged. Query strings go byte for byte.
- **B2:** `onRequest` hook: `Host` must be exactly `127.0.0.1:<port>` or `localhost:<port>`, else 421.
- **B3 (A):** any `Origin` header is 403; `OPTIONS` is 405 with no CORS headers; JSON routes need `application/json` (415).
- **N2:** `redirect: "manual"`; core 3xx -> 502, no `location`. **N3:** `cookie`, `origin`, `referer` not forwarded.
- **N1:** enrol after revoke is allowed (201), replaces the device token and restarts the link (`AgentLink.restart()`); app tokens kept.
