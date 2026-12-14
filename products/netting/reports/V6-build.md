# V6 build: talk-through agent (Hrongar)

**Built**
- `core/src/voice/agent.ts`: `createTalkthrough({ issues, ai, clock, store, mode?, snapshot? })`. Deterministic state machine: list confirm (yes / no / "skip number N"), ordered walk, "You chose X, save that?", writes only after a yes word. Commands (skip, next, defer, come back to this, go back, repeat, stop) never reach the AI and drop an unconfirmed answer. AI `voice.turn` gets only the current issue, text and stage; only `option` (must be in the list) and `note` intents count.
- PendingWrite per confirmed answer until the store write succeeds. Each write reads, runs V5 `writeAnswers`, writes with If-Match; 412 → re-read, retry once; store down → one attempt per turn; retried on later turns and `flush()`. Lines of an earlier Answers section are kept.
- Modes change only `delivery`; snapshot is JSON-safe and resumes at the next open issue.
- Route `POST /api/v1/voice/sessions/{id}/turn { text }` in `core/src/voice/sessions.ts`: agent built on first use (V5 extract, NT06 file with If-Match via new `files.readVersionByPath` / `writeIfMatch`, NT09 AI). `/mode` keeps agent state; GET reports answered/deferred.

**Results:** `pnpm test` 1761 passed, 1 failed (ISSUES 51, test bug); `pnpm build` green; `pnpm test:speech` 276 passed.

**Open:** ISSUES 51 (route test passes `undefined` token, default param turns it into a valid token: 404 is correct). ISSUES 52 (contract says Deferred lines go with the next write; a modes test wants them only in the final write; built to the test).

## r2 (review r1 B1)
- `/end` now calls the agent's `flush()` first. This is best effort: end still answers 204 and the speech session is still ended. It runs on every end, also after the session has ended, so a write that keeps failing stays a PendingWrite and is retried on the next end. It is never dropped and never duplicated. Turns after end stay 409.
- `GET /voice/sessions/{id}` now returns `pending`: the unwritten PendingWrites, without the answer text.
- N1 (two attempts per turn when the store is down) was not changed: the `failNext = 1` test expects no write in that turn. N2–N5 are left as notes.
- Results: `pnpm test` 1767 passed (16 todo); `pnpm build` green.
