# NT10 review r1 (Farengar)

Branch `netting/NT10-agent` @ ac1ebc7. `pnpm install && pnpm test && pnpm build`: 693/693, build green. Probed with throwaway tests (removed).

**Verdict: CHANGES** (3 blocking).

## Blocking
- **B1. Forwarding escapes `/api/v1` (open-proxy to any core path with the device token).** `fetch(coreUrl + req.url)` does not normalise. Probe: `/api/v1/../../admin` and `/api/v1/%2e%2e/admin` reached core as `/admin` and `/api/admin` with `Authorization: Bearer <device token>`. `//evil` is harmless (prefix fixed). Fix: parse `req.url`, reject (400) any path whose decoded segments contain `.`/`..`, backslash or NUL, require the result to start with `/api/v1/` and not `/api/v1/agent`, build with `new URL` and assert `origin === coreUrl origin`. Add tests.
- **B2. No Host-header check on the loopback API (DNS rebinding).** Probe: `POST /agent/apps/register` with `Host: evil.example:3800` answered 201 with a token. Allow only `127.0.0.1:<port>`, `localhost:<port>`, else 421 (as SPEC §2.1/NA2 does for core). Add test.
- **B3. Cross-origin browser requests are not refused.** The body parser accepts any content type, so `POST /agent/enrol` as `text/plain` with `Origin: http://evil.example` returned 201 (a simple request, no preflight). No CORS headers are sent (good: no allow-origin), but unauthenticated POSTs (`enrol`, `apps/register`) still execute. Fix: reject any request carrying an `Origin` header that is not an allowed local one (403), and require `application/json` on the JSON routes. Add test.

## Non-blocking (follow-ups)
- N1. Revoked is a dead end: after `setRevoked` the link has `stopped = true` (so `link.start()` is a no-op) and `enrolled` stays true, so `/agent/enrol` answers 409 while forwarding says "enrol again". Reset `enrolled`/credentials on revoke (or allow re-enrol) and make `AgentLink` restartable.
- N2. `fetch` follows redirects with the device token; use `redirect: "manual"` and pass the 3xx through. Also no timeout on forwarded calls.
- N3. Forwarded request headers pass `cookie`, `origin`, `referer`; strip them. Response passes only content-type, etag, location, cache-control (fine; `set-cookie` not forwarded).
- N4. ISSUES row 18 (Windows roots `C:\Users` -> `/c/Users`) is not on this branch and there is no root code (`fs.list` always `root_not_authorized`): follow-up with roots (NT04/NT11), not a regression.
- N5. `PUT /settings/filter` compiles nothing, but `extraPatterns` regexes from an app are stored unchecked; make sure `extra.ts` guards invalid or catastrophic patterns (not probed).
- N6. Credentials not set in `dataDir` is satisfied; `agent-state.json` holds only device id, app-token hashes, filter. Write with mode 0600.

## Checked, OK
- Binds `127.0.0.1` only (`HOST` constant; `listen` ignores any option).
- Device token only via `credentials.get/set`; not in logs (log lines are fixed strings), errors or forwarded responses; app tokens stored hashed (SHA-256) with `timingSafeEqual`; 401 `{code,message}` otherwise; registration needs enrolment and `approveApp` (default deny).
- Hop-by-hop headers, `host`, `content-length`, `authorization` stripped on forward; app token not forwarded; unknown `/agent/*` is 404 and not forwarded.
- Clip filter runs in `ClipStore.capture` before anything is stored; blocked/masked stubs have no content, preview text or hash; content memory-only; link `clips.list` omits preview/content; `clips.pull` clean only. Eviction: count clamp 5-15, byte cap, oldest first.
- `parseNvidiaSmi`: CRLF, blanks, wrong column count, non-numeric -> `[]`; errors -> `[]`.
- Link: 401 on upgrade -> revoked, no retry; other failures jittered backoff.
- Vendored `clip-filter/` keeps `SPDX Apache-2.0` and a "Copied from products/jolt/clip-filter" header (the Jolt package has no NOTICE file to carry).
