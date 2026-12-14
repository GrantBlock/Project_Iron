# V7 review r2 (Farengar, Reviewer Team A)

Branch `netting/V7-session-record`, head 11ecea86. Verdict: **PASS**.

Clean worktree: `pnpm install`, `pnpm test` (102 files passed, 1806 tests passed, 16 todo), `pnpm build`, `pnpm test:speech` (283 passed) all green.

## r1 blockers

- **B1 fixed.** `voice_calls` and `voice_chains` tables (`ensureVoiceTables`, called at core start) hold the call, its agent snapshot (answers, deferred, order, PendingWrites) and the chain (transcript, confirmedAt, record/`.jolt` ids, audio legs, no audio). `persist()` runs on create, after every turn, on end, after record and on resume. `find()` reloads a call from SQLite after a restart, owner-checked by `own()` and resume (404 for another user or an unknown id).
  - `r2.test.ts` closes and reopens core on the same `dataDir` mid-walk with an unwritten PendingWrite. Resume restarts at issue 3, the pending answer is flushed, each answer is in the file exactly once, and a second restart works.
  - No `console` or logger calls in `core/src/voice`, so no transcript text goes to logs. The transcript sits in local SQLite only.
- **B2 fixed.** `Pipeline` sets `dropped` when the reader ends without `/end` (it closes the transport). `GET /voice/sessions/{id}` returns `dropped` or `ended` for an ended pipeline, and `live` otherwise. `/audio` serves once for dropped and ended calls (409 only while live), keeping the partial recording until fetched. A clean `/end` stays `ended`. New `test_voice_drop.py` covers all of this, including 409 while live and the single serve.
- **Audio legs.** One call keeps `assets/audio.opus`. Two legs give `assets/audio-1.opus` and `assets/audio-2.opus` in call order, and the manifest lists both. After a restart, earlier legs are read back from the existing `.jolt` (`unzip`). A failed fetch of one leg leaves the other leg's asset.

## Lydia's edits to old tests

They match the new contract and do not weaken it.
- `test_voice_routes.py`: the hang-up test is renamed and now expects `dropped` (no `/end` sent).
- `resume.test.ts`: the audio test now expects `audio-1.opus` and `audio-2.opus`.
- TEST-CONTRACT "V7 r2" records both, and PLAN.md records the V6/V7 split, marked (A, Planner 2026-12-14).

## Nits (not blocking, carried over)

- N1 (open). `writeRecord`, `voiceAudio` and `persist` failures are still swallowed with no code-only log line.
- N2 (open). No audio size cap or ZIP64 guard in `zip.ts`.
- N3 (open). `zip()` does not validate entry names. The names are core constants today.
- N4 (open). A dropped call that is never resumed is never recorded.
- N5 (new, (A)). `unzip` trusts the central directory sizes of a `.jolt` core wrote itself. Fine for now, but add bounds checks if it is reused on foreign files.
- N6 (new, (A)). Real transport `recording()` and `drop_recording()` are only exercised by fakes, as in r1. Real Opus is out of scope until the host test.

No secrets found.
