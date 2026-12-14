# H11 build report — Hrongar (Coder, Team A), 2026-12-14

Branch `hoard/H11-audio-notes` (from `hoard/run`, H1–H7 and H9). Ticket `tickets/H11.md`, contract `app/TEST-CONTRACT.md` (H11), tests `e2e/h11-audio.spec.ts` and `e2e/helpers/audio.ts` (not edited). H11 is Stretch and Draft (not yet approved by Grant) (ISSUES 6).

## What was built
- **Record** (`src/frag/recorder.ts`, `src/components/MobileComposer.tsx`): `composer-record` (a 44 px mic button next to Add photo) shows only in Note mode and only when `MediaRecorder` exists. It also shows offline. You tap to start and tap to stop (A). It calls `getUserMedia({ audio: true })`, then `new MediaRecorder(stream, { mimeType })`, choosing webm/opus or else mp4/aac with `isTypeSupported`. The clip is the `dataavailable` data, and the tracks are stopped at Stop. While recording, `composer-recording` shows the elapsed time (`m:ss`) and a Stop button, and `state().frag.recording` is true. On Stop the clip waits in `composer-audio` (an `<audio>` player plus a remove button), and nothing is uploaded until Send. If permission is refused or the recorder will not start, `composer-record-error` says "Microphone not allowed…".
- **Send** (`src/frag/store.ts`): the clip goes into the H6 `note` outbox item after any photos, with `transcribe: [index]`, under the name `note-<yyyymmdd-hhmmss>.webm|.m4a`.
- **Transcription queue** (`packages/netting-client/src/outbox.ts`): once the note is stored, the outbox queues one `transcribe` item. Its key is `<note key>:t<n>` and its path is `/Frag/uploads/<uploadId>/<name>`. It is queued before the note leaves the queue and is replayed with its own key, so there is one job, even offline and after reconnect. The client also gains the `transcribe()` and `job()` helpers.
- **Thread** (`src/screens/FragScreen.tsx`):
  - `frag-item-audio` shows a player. A sent clip plays from the phone's copy; other clips are fetched as bytes from `GET /uploads/{id}` with the bearer token into a `blob:` URL.
  - Under the player: `frag-transcript-offline` ("Transcription needs Netting") while the note or job waits offline, then `frag-transcribing` once the job exists.
  - When `transcript.done` arrives for this clip's path, the app reads the Jolt file (`/jolt/shared` listing, then `/jolt/files/{id}`) and shows it in `frag-transcript` as text only. Other paths are ignored. On every stream (re)open the app also polls `GET /jobs/{id}`, in case the event was missed.
- **Contract** (Draft, from VOICE.md):
  - zod: `TranscribeRequest`, `TranscribeAccepted`, `TranscribeJob`, `TranscriptDone`, and the `transcript.done` SSE event.
  - `openapi.yaml`: `POST /transcribe`, `GET /jobs/{jobId}`, and `GET /uploads/{id}` (bytes, needed to play a sent clip).
- **Fake** (`fake/routes/transcribe.mjs`): the API routes above, plus the controls `/__fake/transcribe`, `/__fake/transcribe/finish` and `GET /__fake/transcribe`. It writes transcripts at `/Shared/Hoard/Transcripts/<name>.txt`, and its effect kind is `transcribe`. `/__fake/uploads/{id}` gains `mime` and `path`.
- **Outbox while offline** (`src/App.tsx`): when the host is known to be unreachable, the outbox loop stops. It starts again when Netting answers (ISSUES 47, A).
- Unit tests: `packages/netting-client/test/transcribe.test.ts` and `src/frag/audio.test.ts`.

## Test results (HOARD_FAKE_PORT=4318)
- `pnpm lint`: passes. `pnpm build`: passes (through the e2e webServer).
- `pnpm test`: 309/311. The 2 failures are Tester tests that the contract additions break (ISSUES 46).
- `e2e/h11-audio.spec.ts`: 26/30. The 4 failures are a test counting bug (ISSUES 45). A scratch copy with only that fix passed 30/30 and was deleted.
- `e2e/h6-frag.spec.ts`: all pass except "tab state" (2), which conflicts with the H11 `recording` key (ISSUES 48).
- Full e2e: 443 passed, 1 skipped, 6 failed (20.5 min). The 6 failures are exactly ISSUES 45 (4) and 48 (2).

## Issues
45 (upload count includes `/complete`), 46 (openapi path table and SSE count), 47 (A: offline outbox, UI choices), 48 (H6 exact `frag` keys vs H11 `recording`).

## After the Planner's approval (ISSUES 45, 46, 48; 47 confirmed)
The test edits were applied exactly as proposed in ISSUES 45, 46 and 48, each marked "Planner, ISSUES <n>", and the rows are marked Resolved. On that tree: `pnpm lint` passes, `pnpm test` passes 315/315, `pnpm build` passes, and the full e2e has 449 passed, 1 skipped, 0 failed (19.3 min).
