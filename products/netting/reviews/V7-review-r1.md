# V7 review r1 (Farengar, Reviewer Team A)

Branch `netting/V7-session-record`, head c99e047f. Verdict: **CHANGES**.

Run in a clean worktree: `pnpm install`, `pnpm test` (101 files passed, 1800 tests passed, 16 todo), `pnpm build`, and `pnpm test:speech` (278 passed) all green.

## Blocking

B1. **PendingWrites and the talk-through snapshot do not survive a core restart.**
PLAN V6/V7 split and TEST-CONTRACT line 536 say persistence across a core restart (snapshot stored in the Frag session) belongs to V7.
- `sessions.ts` keeps `Session`, `Chain` and the agent snapshot only in a `Map`. `record.ts` writes no snapshot or pending list into the `.jolt` or the NT08 record body.
- After a restart `resumeFrom` returns 404, and unwritten confirmed answers are lost. This is the V7 acceptance line "no lost confirmed answer".
- Fix: store the snapshot (answers, deferred, skipped, pending, chain transcript and confirmedAt) durably, for example in the `voice` record body or a core-only file. Rebuild the chain from it on `resumeFrom`, then flush once. Add a restart test, which Lydia owns.
- The contract's "not tested: core restart (A)" does not remove the PLAN requirement. Planner to confirm if the intent differs.

B2. **The real speech service never reports `dropped` and never serves a dropped call's audio.**
- `voice.py` `GET /voice/sessions/{id}` returns only `ended` or `live` (line 162).
- The audio route returns 409 `session_live` unless `s.ended` (line 171).
- So with the real service, `resumeFrom` always gets 409 `not_resumable`. Only the fakes ever produce `dropped`.
- A dropped call's audio cannot be fetched, so "audio of every call kept" fails. `record(prev)` runs while the call is not ended, so the fetch is swallowed and the call is recorded without audio.
- Fix: the speech side marks a call `dropped` when the peer vanishes, and serves its recording once in that state (or finalises it).
- Coder test `test_voice_audio_coder.py` covers only ended sessions. It never covers `dropped`.

## Checked and OK

- **Audio route test** (`test_voice_audio_coder.py`): it does exercise the real route through `TestClient(create_app(...))`. It checks 409 while live, 200 with `audio/ogg` bytes after end, 404 on the second fetch with `drop_recording` called, and 404 for an unknown session or no recording. It does not check loopback (that is covered elsewhere) or the dropped state (see B2).
- **Loopback:** the core adapter refuses a non-loopback base URL, uses `redirect: "error"`, and validates the session id (`sid`). The speech CLI refuses a non-loopback host. The source scan holds, and audio goes only into `assets/` of the `.jolt`.
- **Zip writer:** a valid local header, central directory and end record. CRC32 is computed over the raw data. Sizes and offsets are correct. The UTF-8 flag is set. Deflate falls back to stored.
  - Entry names are core-generated constants (`content/*`, `assets/audio[-n].opus`), so there is no traversal path. The `.jolt` path uses a `day` + `baseName` function, and `writeByPath` goes through the NT06 path checks.
  - Manifest has `formatVersion`, `id`, `ownerApp frag`, `title`, `sourceDevice`, `sessionRef`, `created`, `modified`, `version`, and `items[]`.
- **`voice` kind:** `POST /sessions` accepts only `shatter` and `frag`. A client `PUT` on a `voice` record gets 403. Only `sessionStore.voice` (create/update) is passed to the voice code. The `?kind=voice` filter is rejected.
- **AI actions:** the list is still the 8 SPEC actions, with no `voice.summary`. `summaryText` is deterministic and makes no AI call.
- **Isolation:** `own()` checks `userId`, and resume checks the caller's session (404 otherwise). The record carries the user id.
- **ISSUES 54 and 55** are correctly logged as Open (the `voice.summary` draft needs Grant's approval; the zip swap to `@netting/jolt-format` is a later item).
- **Secrets:** none found.

## Nits (not blocking)

- N1. `writeRecord` and `voiceAudio` failures are swallowed silently (`catch {}`). Log a code-only line so a missing `.jolt` is diagnosable.
- N2. `zip.ts` has no size cap and no ZIP64 guard. A part over 4 GB would throw inside the swallowed `catch`, giving no record. Audio is held whole in memory in `Chain.audio`. Add a cap, for example a maximum audio size, and fail with a clear message.
- N3. `zip()` does not validate entry names. Add a guard that rejects `..`, a leading `/`, and backslashes, for when the writer is reused.
- N4. A dropped call that is never resumed is never recorded. Consider recording it after a timeout.
