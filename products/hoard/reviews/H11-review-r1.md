# H11 review r1 — Farengar (Reviewer, Team A), 2026-12-14

**Verdict: PASS.** No blockers. H11 is Stretch and Draft (not yet approved by Grant), so only real blockers are must-fix; items below are advisory.

Checked on `hoard/H11-audio-notes` (port 4318): `pnpm lint` passes, `pnpm test` 315/315, `pnpm build` passes, `e2e/h11-audio.spec.ts` 30/30 (both phone projects). The diff against `origin/hoard/run` was reviewed for `products/hoard` (H8 and H13 ignored).

## Checked and fine
1. **Microphone released.** `recorder.ts` stops every track on the recorder's `stop` event (covers Stop, and the browser ending the recorder when permission is revoked), on `cancel()`, and when `MediaRecorder` construction or `start()` throws. The composer cancels on unmount (leaving Home or Frag, Settings, Computer), and a `getUserMedia` that resolves after unmount is cancelled at once. No hot mic found.
2. **Transcribe exactly once, after the upload.** The outbox queues one `transcribe` item only after the note is stored. It is queued before the note row is deleted, with the stable key `<note key>:t<n>`, and a replay skips a key that is already queued. The request is sent with that `Idempotency-Key`. Order on the wire is upload, note, transcribe. Offline, the outbox pauses and nothing reaches the host; after reconnect there is one of each (tests pass, including two offline clips).
3. **Transcript is text.** It renders as `{a.text}` in a `<p>`, with no `dangerouslySetInnerHTML`; the "text only" e2e passes. `transcript.done` is ignored unless its `path` is a clip this phone knows. `GET /jobs/{id}` polls as a fallback on each stream reopen.
4. **Draft contract matches `VOICE.md`** (Transcription row): `POST /transcribe { path, language? }` returns `{ jobId }`; `GET /jobs/{jobId}` returns `queued | running | done | failed`; `transcript.done { path, transcriptPath }`. All are marked Draft in zod and `openapi.yaml`. `GET /uploads/{id}` is not in `VOICE.md`; it is marked Draft and confirmed by the Planner in ISSUES 47.
5. **Playback URL.** A sent clip plays from the phone's `blob:` copy; others are fetched with `Authorization: Bearer` via `client.request({ as: "bytes" })` into a `blob:` URL. No token in any URL.
6. **Planner-approved test edits** (ISSUES 45, 46, 48) are exactly as proposed, each tagged "Planner, ISSUES <n>": the exact `POST /api/v1/uploads` count, the three openapi table rows plus the `transcript.done` fixture with count 12, and the `recording` key in the H6 tab-state test. No other test was weakened.
7. **Lane and secrets.** Changes are only under `products/hoard`; no secrets or personal data.

## Advisory (not blocking; for Grant or the next pass)
1. **No audio size or length cap.** A long recording is held whole in memory (chunks, then a `Uint8Array` copy, then IndexedDB in the outbox). No spec number exists. Suggest Grant sets a maximum clip length or size (for example a minutes or MB cap that auto-stops the recorder). I did not invent one.
2. **Revoked permission mid-recording.** The mic is released, but the "Recording" indicator keeps counting until the person taps Stop (the clip then saves as recorded so far). A `stop`/`ended` hook that flips the UI would be tidier.
3. **Blob URLs from `loadAudio` are revoked only on `stopFrag`**, so they persist while the app runs. Fine for notes at this scale.

Questions for Grant: (1) the clip size or length cap in advisory 1; (2) approval of the Draft contract (`/transcribe`, `/jobs/{id}`, `transcript.done`, `GET /uploads/{id}`) into SPEC's API table.
