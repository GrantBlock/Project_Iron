<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B08 review r1, part 1 (Farengar)

Branch `burst/B08-live`, diff `cfeb26b..HEAD` (f65b913). Checked against `tickets/B08.md` and `app/e2e/CONTRACT-B08.md`.

**Verdict: CHANGES REQUESTED** (one real data-loss bug in the client, one crash risk in the fake; both small).

## Checks
- `pnpm test` 11 files / 124 tests pass; `pnpm lint` clean; `pnpm build` ok. `e2e/b08-live.spec.ts` not run (part 2, expected).
- `fake/b08-live.test.ts` and `e2e/`: no diff since b106c3d (tests not weakened). vitest split keeps the same include globs.
- SPDX headers present on all new files. Lane: only `products/burst/**`. No secrets; token is the public fake `test-token`.
- Framing: accept key (sha1 + GUID, base64) correct; client masking handled; 7-bit/126/127 lengths correct in both directions; ping answered with pong; close handled; token and path checked before the 101; bound to 127.0.0.1 by default; `closeAll` on shutdown; client set cleaned on close/error.

## Must-fix
1. **Back-fill can lose events permanently** (`src/data/live.ts:119`, `:109`, `:49-57`). On reconnect `hello.now` advances `lastSeen` immediately, but `backfill()` swallows failures (non-ok response, fetch throw, or `closed`) and does not retry. If the socket then drops again, the next `since` is the new `hello.now`, so events missed during the first outage are never fetched. Fix: have `backfill` report success and keep `since` at the pre-reconnect value until it succeeds (e.g. do not advance `lastSeen` from `hello` while a back-fill is pending, or retry the back-fill with the old `since`). Also advance `lastSeen` from back-filled data only via `at`/hello after success.
2. **Unhandled socket error can crash the fake** (`fake/live.ts:45-49`, `:108-112`). Node removes http's error listener from an upgraded socket; `refuse()` (404/401/503/400) attaches none, so an ECONNRESET/EPIPE from a client that hangs up mid-refusal is an unhandled `error` event and kills the process. Add `socket.on("error", () => {})` at the start of `upgrade()` (before any refuse).

## Nits
- `fake/live.ts:82-95`: no cap on frame length (`readBigUInt64BE` up to 2^64); a huge declared length makes the buffer grow unbounded. Close with 1009 above e.g. 1 MiB. Loopback fake only.
- `fake/live.ts:94`: unmasked client frames, fragmented/continuation frames and reserved bits are not rejected (protocol says close 1002). Ignored silently; fine for a fake, say so in the header comment.
- `fake/live.ts:112`: no `Sec-WebSocket-Version: 13` check; `connection: upgrade` header not checked.
- `fake/live.ts:60`: close does not echo the client's close code; harmless.
- `src/data/live.ts:109`: no back-fill on the first open. Events applied between the caller's initial `GET /api/runs` and the first WS open are missed (and nothing reconciles if the first connect only succeeds after earlier failures). Part 2 should either GET after the socket opens or always back-fill from the initial GET's time. Raise before part 2.
- `src/data/live.ts:95`: `since` is captured at `open()`; correct (superset, duplicates harmless) but worth a comment.
- `src/data/live.ts:52-54`: back-fill ignores `res.ok === false` silently; fine once must-fix 1 is done.
- `live.test.ts` has no test for a failed back-fill; add one with must-fix 1.

Signed: Farengar (Reviewer)
