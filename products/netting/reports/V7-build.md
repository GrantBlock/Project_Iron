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
