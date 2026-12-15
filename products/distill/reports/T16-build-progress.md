<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T16 Audio recorder and fake transcription: build progress (Hrongar, 2026-12-15 09:31Z)

Branch `distill/T16-audio`. Spec: `app/test/T16-CONTRACT.md`, ISSUES 94–96. My choices are in ISSUES 97 (A); the T13 flake is ISSUES 98; ISSUES 93 is fixed.

## Done
- `src/audio/model.ts`, with the contract's names.
- `transcript` is an AI-notes action: entry only, label "Transcript", not in the menu.
- `platform.audio` and `platform.transcribe` (checked with zod), with the web stub.
- IPC `distill:transcribe:status|start|job` (`src/native/transcribe.ts`), sender- and zod-checked:
  - Netting core only; with no host nothing is sent;
  - the direct Claude connection never transcribes;
  - no token in any reply.
- `transcript.done` is accepted in the change feed.
- Preload: `audio` and `transcribe`. Desktop CSP: `media-src 'self' blob:`.
- Recording:
  - the page's `MediaRecorder`, saved to `<note>.assets/audio-YYYY-MM-DD-HHMM.<ext>`;
  - the embed goes in at the cursor, and an inline player shows it;
  - `rec-bar`, `rec-time`, `rec-stop`, `rec-cancel`, and `rec-error` in words.
- Transcription:
  - the job starts at Stop, and the "Transcribe" button covers earlier recordings;
  - the chip shows queued, running, done (gone after 3 s) or failed;
  - the transcript becomes an AI notes entry through T10's write path, and the body is never written.
- Web build: `audio` and `transcribe` come from the web platform, not the bridge (ISSUES 97 (1)). A same-origin frame whose `allow` does not name the microphone gets `rec-error` (ISSUES 97 (2)).
- `state().audio`; `reference/HOOK.md` and `app/CLAUDE.md` updated.
- ISSUES 93 fixed: `InkController.save()` returns at once while nothing was touched (16 of 16 under load).

## Suites (after the last code commit)
- Vitest: 1342/1342 (77 files). Lint: clean. Build and build:web: OK.
- Browser e2e: 487/487. Electron e2e: 102/102. Ref: 79 + 79.

## Open
- ISSUES 97 (1): the T13 pin tests still list seven bridge members. Should `audio` and `transcribe` move onto the bridge (and the pins be updated)?
- ISSUES 97 (2): `allow=""` does not block the microphone in a same-origin frame. Distill refuses on its own there.
- ISSUES 98: the T13 unmount flake. No app race found.
