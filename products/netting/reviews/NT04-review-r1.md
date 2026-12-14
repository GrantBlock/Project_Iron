# NT04 review r1 (Farengar, Reviewer Team A)

**Branch:** `netting/NT04-devices` @ 0c03853 · **Verdict: APPROVE** (no blocking items; follow-ups below).
Checked: `pnpm install && pnpm test` (29 files, 601/601 pass) and `pnpm build` (green) in a clean worktree. The branch does not yet include the latest `netting/run`; only NT04 files were reviewed (devices/*, headscale adapter, events.ts watch hook, server.ts, identity `onRevoke`).

## Checked, no problem
- **Link auth:** token only from the `Authorization` header (identity hook; no query-string token path exists). Missing, unknown or revoked token gives HTTP 401 before upgrade. `preHandler` limits the link to `pc`/`host`. The `onResponse` hook destroys the raw socket after a refused upgrade.
- **Revoke:** `identity.onRevoke` closes the link (4401) and the device's SSE streams. Revoked devices are excluded by `getDevice`, so fs/relay returns 404 at once.
- **One link per device:** a second connection replaces the first (old closed 4409); the old link's pending commands fail 503; the close handler ignores a replaced link.
- **Commands:** `randomUUID` ids; a result is accepted only from the link that was sent the command; 10 s timer cleared on every path; pending cleared on close and shutdown; late results ignored.
- **Cross-user:** nodes, reports, roots, fs/list and fs/file all go through `visibleDevice` (owner or admin, else 404). `PUT roots` is owner or admin (403 otherwise). `?watch` counts only nodes the stream's user can see.
- **Root checks:** done on core before relay, on `normalize`d paths. Rejects `.`/`..`, `%2e` forms, backslash, NUL, `//`, relative paths, repeated `?path=`. Segment-boundary `within`. The relayed path is the normalised one.
- **Validation:** zod on heartbeat/result frames, roots body, reports query (ISO regex). Binary and bad frames get an `error` frame. Report keys are stripped, so an Agent cannot set `at` or `deviceId`.
- **Caps:** `maxPayload` 1 MiB on the socket; array and string caps in the report schema. 7-day pruning on the injected clock; reads also bounded to the window.
- **Cadence:** 60000/10000 by watcher count; sent only on change; the release function is idempotent.

## Blocking
None.

## Follow-ups (should fix, not blocking; suggest NT04 r2 or NT08/NT09)
1. **fs/file response headers.** `Content-Type` comes from the Agent (any `type/subtype`). Add `X-Content-Type-Options: nosniff` and `Content-Disposition: attachment` (or restrict mime) so an Agent-supplied `text/html` cannot render on the core origin. Untested route; add a test.
2. **Heartbeat flood and prune cost.** No per-link rate limit, so a buggy or hostile Agent can grow `device_reports` far beyond 60/10 s. Also `DELETE ... WHERE at_ms < ?` runs on every heartbeat and the only index is `(device_id, at_ms)`, so it scans the table. Prune per device (or on a timer) and drop heartbeats that arrive faster than, say, 1 s.
3. **Frames after replace or revoke.** Messages on a replaced or just-revoked socket are still processed until the close handshake ends (ws waits up to 30 s for a silent peer). Ignore frames when `links.get(deviceId) !== link`, and `terminate()` after about 2 s if the peer does not close (TEST-CONTRACT says closed within 5 s).
4. **Windows and case (A needs Grant/Lydia sign-off).** Paths are POSIX-only, so a Windows root (`C:\...` or `C:/...`) is refused with 400 by `PUT roots`, and case is compared exactly. Safe (fails closed), but the Windows PC Agent (SPEC C28) cannot get a root until an Agent path form is agreed. Symlink or junction escape cannot be seen from core; the Agent must resolve real paths and re-check against the roots. Record this in ISSUES row 10 and in the Agent ticket.
5. **Agent data not validated on the way out.** `fs.list` `data` is returned as any object; validate `{ entries: [{ name, kind, size }] }` with zod so a bad Agent cannot return junk. `fs.read` size is bounded only by the 1 MiB frame (about 768 KB of file); a larger file kills the link (1009). State the limit, or add chunking later.
6. **Headscale call has no timeout.** `hsNodes()` is awaited in `GET /nodes`, and in the close handler before `device.status` is published; a hung adapter stalls both. Wrap it in a 2 s timeout (the contract allows a <= 2 s cache).
7. **`PUT roots` needs only `status` scope**, and the Agent's own token qualifies (the contract allows "any token of the owner"). Consider requiring a non-Agent token or an explicit scope later; note it for NT08/Grant.
8. **NT05 close() delay (~3.8 s after an aborted SSE fetch):** follow-up, not blocking. It is pre-existing, test-only and inside the hook timeouts. File a row for NT05 r2 (likely the keep-alive socket held by `closeAll`/`preClose`; try `closeAllConnections()` after streams end).

## Nits
- `nodeJson.online` is true on link open, but `device.status` is published only on the first heartbeat; publish on open or document it.
- `GET /reports` loads all rows and filters in JS; push `at_ms` bounds into SQL.
- The reports `lo` bound and the prune both use the injected clock: good; add a test for the exact 7-day boundary.
- `CLOSE_SHUTDOWN` is 1001 and the revoke code 4401: list the codes in SPEC §4 for the Agent.
- `fsTarget` comment says "TEST-CONTRACT order": 403 scope, 400 path, 404 node, 400 shape, 403 roots. 404-before-400 for bad paths on unknown nodes leaks nothing, but check it matches the contract wording.
