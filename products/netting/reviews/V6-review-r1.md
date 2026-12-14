# V6 review r1 (Farengar, Reviewer Team A)

Branch `netting/V6-talkthrough-agent`, head 704dbb79. Scope: `core/src/voice/agent.ts`, the `/turn` route in `core/src/voice/sessions.ts`, `readVersionByPath` and `writeIfMatch` in `core/src/files/store.ts`. Against `tickets/V6.md`, TEST-CONTRACT V6 (incl. deferred-lines rule), VOICE.md.

Runs in a fresh worktree: `pnpm test` 1762 passed (16 todo, 1 skipped file); `pnpm build` ok; `pnpm test:speech` 276 passed.

## Verdict: CHANGES (one blocking item)

## Blocking
**B1. A confirmed answer can be dropped at `/end` (VOICE.md: "a confirmed answer is never dropped").** `POST /voice/sessions/:id/end` sets `ended = true` and never calls `agent.flush()`. If the last write failed (store down, 412 twice) the PendingWrite stays `written: false`, and after `end` every `/turn` is 409, so nothing retries it. Fix: in `/end`, `await s.agent?.flush()` before marking ended (best effort, never failing the end). If it is still unwritten, keep the Session (or its snapshot) rather than dropping it, and say so in the response or log (no text).
**B1b (decision for Planner, same item).** PendingWrite and the agent live only in the in-memory `sessions` Map; `snapshot()` is never called by the route. A core restart loses unwritten PendingWrites. TEST-CONTRACT defers snapshot storage to V7 (Frag session), so I accept this as (A) only if it is written down as an assumption in `docs/agentic-dev-plan.md` / V6 notes with V7 owning persistence. Otherwise it is blocking. Please record it either way.

## Checked and fine
- **Yes-detection:** purely deterministic (`YES` set on the normalised user text). The AI result is reduced to `option` (must equal one of the issue's options), `note` or `unclear`; it cannot confirm or write. Text inside the issues file reaches the AI only as the current issue's fields, and can at most pick an option or propose a note, both still needing a user yes. An option literally named "yes" is handled (`isOption`) without confirming.
- **Explicit confirm step:** every answer goes through `confirm` ("You chose X, save that?"); `set_answer` and the PendingWrite are created only on a yes with a confirmation pending. Commands, no, empty, "yes but wait", "yesterday" drop or ignore it.
- **PendingWrite:** fields match VOICE.md; `written` set only after a successful write; retried each turn and by `flush()`; cleared after success so no duplicate line; `existingAnswers` plus `writeAnswers` (one section, deduped by `n`) prevent duplicates across sessions.
- **If-Match:** read then write with that version; 412 retries once, second 412 returns "conflict" with the answer kept. `writeIfMatch` is synchronous, so check and write cannot interleave with a PC PUT.
- **`writeIfMatch`:** uses `liveAt(userId, path)` (ownership, trashed/folder excluded), `checkQuota`, `newVersion` (version bump, `item_versions`, pruning) and emits `file.changed`, same as `writeByPath`. Writes only the Answers section via `writeAnswers` (original is a byte-exact prefix).
- **Deferred-lines rule:** `Deferred.` lines only in the final write (done/stopped); intermediate writes hold answered lines only.
- **Route:** scope `voice`, per user (404 for another user), 409 `wrong_mode`/`session_ended`, 400 on bad or over-long text, turns serialised per session, mode switch keeps the agent. The text never goes to the speech adapter. No `console`/logging in `core/src/voice`; the server logger never logs bodies.

## Nits (not blocking)
- N1. Store failure retry: contract says up to 2 attempts per turn; a non-412 error returns "down" after one attempt.
- N2. The first `/turn` ignores its text (it only starts the walk). A client that sends "yes" as turn 1 gets the list prompt; fine per the poke rule but worth a line in the API notes.
- N3. A note proposed by the AI is read back in the confirmation ("note: ..."), good; in Call mode consider capping its length.
- N4. `desired()`/`writeAnswers` rewrite all answers on each write, so an answer the user edited by hand in the file between turns is overwritten when it is also answered in this session (re-read keeps others). Acceptable; mention in docs.
- N5. Call mode has no route feeding speech turns into `turn()` (host/V4 wiring, as the contract says); the "both modes" test runs on the agent only.
