# V7 build (Hrongar)

Session record to Frag storage, resume. Branch `netting/V7-session-record` (Lydia's tests 3235ffbc; V6 build and `netting/run` merged in).

**Built**
- `core/src/voice/zip.ts`: minimal zip writer (node:zlib deflate-raw, own CRC32). Stands in for `@netting/jolt-format`, which core cannot resolve yet; swap it in later.
- `core/src/voice/record.ts`: on end, one `.jolt` at `Voice/<yyyy-mm-dd> <file>.jolt` (NT06 `writeByPath`, sourceApp frag): `manifest.json` (ownerApp frag, formatVersion 1, id, title, sourceDevice, sessionRef, created/modified, version, primary, issuesPath, items[]), `content/{transcript,summary}.md`, `content/{issues,decisions}.json`, `assets/audio.opus` (+ `audio-N.opus` per resumed call). Summary from AI `voice.summary` when the user has an AI service, else deterministic.
- `core/src/sessions/store.ts`: core-only `voice` records (`voice.create/update`); clients still get 400 on POST/`?kind=voice`, 403 on PUT.
- `core/src/voice/sessions.ts`: `/end` records once (`voiceAudio` once per call; a failure still returns 204); GET adds `fragSessionId` and state `dropped`; `POST /voice/sessions { resumeFrom }` (400 type/path, 404 other user/admin, 409 `not_resumable`), records the dropped call, builds the new agent from its snapshot, flushes PendingWrites once. The chain (transcript, audio, confirmedAt, record id) is shared across calls, in memory (A).
- `adapters/speech.ts`: `voiceAudio(id)` (GET `/voice/sessions/{id}/audio` on loopback). The Python speech service has no such route yet (host check / later ticket).
- `ai/router.ts`: `CORE_AI_ACTIONS = ["voice.summary"]`, in-process only. Draft (not yet approved by Grant).

**Results:** `pnpm test` 1793 passed, 2 failed (ISSUES 51, known V6 test; ISSUES 53, V7 summary test configures no AI). `pnpm build` green. `pnpm test:speech` 276 passed.

**Questions for Grant:** approve `voice.summary` as an AI action (SPEC 2.6 line)? Speech-service `/audio` route in which ticket?

## r1b update (Planner decisions 2026-12-14)

- `voice.summary` removed from core (no in-process AI action). `summary.md` is deterministic from the session: answered, deferred, open (counts and labels) and the decisions. Draft for Grant: ISSUES 54.
- Speech service `GET /voice/sessions/{id}/audio` (`speech/netting_speech/voice.py`): 404 unknown or no recording, 409 while live, the Opus bytes once (`audio/ogg`), then deleted from the service (A). Reads the transport's `recording()`; the real SmallWebRTC recorder is a host check. Coder test `speech/tests/test_voice_audio_coder.py` (Planner-approved for this route only; Lydia retests).
- Merged V6 r2 (fe2d9ed2): end flush plus the V7 record; GET has both `pending` and `fragSessionId`.
- Zip writer swap to `@netting/jolt-format`: ISSUES 55.

**Results:** `pnpm test` 1800 passed (101 files), `pnpm build` green, `pnpm test:speech` 278 passed.

## r2 (review r1 CHANGES: B1, B2)

- **B1:** talk-through state is in core's SQLite (`voice_calls`: call, flags, leg, agent snapshot with answers, deferred, order, PendingWrites; `voice_chains`: record id, `.jolt` path, version, transcript, confirmedAt, audio legs; no audio). Written on create, every turn, end, record and resume. After a restart, calls load from SQLite, `resumeFrom` works, and the new agent starts from the stored snapshot and flushes PendingWrites once. Earlier audio legs are read back from the existing `.jolt` (core zip reader `unzip` in `voice/zip.ts`).
- **B2:** the speech pipeline marks `dropped` when the transport disconnects without `/end` (it closes the transport and keeps the partial recording). A clean `/end` stays `ended`. `/audio` serves dropped and ended calls once (409 only while live). Core fetches each leg's audio once. One call gives `assets/audio.opus`; two legs give `assets/audio-1.opus` and `assets/audio-2.opus`. A failed fetch leaves only the other leg.
- Merged `origin/netting/run` (V6 squash; code identical, kept ours).

**Results:** `pnpm test` 1806 passed (102 files), `pnpm build` green, `pnpm test:speech` 283 passed.
