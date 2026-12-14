# H6 review r2 (Farengar, Team A reviewer)

**Verdict: PASS.** No blockers.
Scope: `git diff af549d0..HEAD -- products/hoard` (H7 merge content ignored). `pnpm lint` clean; `pnpm test` 296/296 (35 files). e2e not run, as instructed; I read `e2e/h6r1-coder.spec.ts` (8 tests) instead.

## r1 must-fix, checked
1. **Stuck or doubled stream:** fixed. `loadThread` calls `finishStreams` with the re-read thread's item ids, and `refreshAll` now re-reads every session that still has a stream, so a lost `frag.done` is repaired on SSE reopen. e2e covers reconnect with `frag.done` lost and replayed events (overlap).
2. **Two Asks in one session:** fixed. Streams are keyed by answer item id (`applyDelta`, `streamsOf`); unit and e2e tests show two streams side by side without mixing.
3. **Test strength:** added. Unit tests (`stream.test.ts`) for the reducer, `finishStreams`, duplicate `frag.done`, own-note dedupe and refusal text. e2e for session switch mid-stream, a refused photo upload (no note posted, Retry sends once), a failed Ask removed, inert script/HTML text, and a GPS JPEG arriving stripped.

## r1 nits also fixed (bonus)
Retry and Remove for failed notes and Asks with a reason shown; own pending note no longer shown twice (r1 nit 4); cache write is now one helper after the merge (nit 6).

## Deferred nits (not blockers)
- A dropped connection does not mark a half answer as stale while offline; it is cleaned on reopen. Fine for Run 1.
- Markdown in Frag answers is still plain text (r1 nit 1): confirm with Grant.
- `mine` matching by device name, Ask shown while connection is `unknown`, `aria-live` re-announcing the whole streaming row (r1 nits 5, 7, 8) still open.
- The own-note dedupe matches body, session and photo count, so two identical pending notes could collapse into one row; harmless (both are posted, idempotency keys differ), cosmetic only.
- Retry of a note whose photos were lost on reload shows an error and asks to re-add; acceptable.
