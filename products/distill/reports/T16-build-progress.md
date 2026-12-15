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

## Review r1 (2026-12-15 10:16Z)
- Must-fix 1: the microphone is released when:
  - the recording's tab closes (also the last tab);
  - the page fires `pagehide` or is hidden;
  - a track ends, or the recorder errors or stops by itself;
  - the app's flush runs (the web build's `unmount()`).
  In every case the recording is kept: saved to `.assets/`, and embedded when its tab is still open.
- Must-fix 2:
  - a failed save keeps the bytes with `rec-error` and `rec-retry`; a second failure adds `rec-download`;
  - audio creates get `uploadDeadlineMs(bytes)`;
  - `MAX_RECORDING_MS` (60 min) and `MAX_RECORDING_BYTES` (100 MB) are [cap] placeholders.
- Should-fix 1 to 5:
  - `pollDelayMs` back-off and `POLL_LIMIT_MS`, with no polling for a closed note;
  - the player uses its cached URL first;
  - `start` takes audio files only (checked in the main process);
  - `allowGrantsMicrophone` treats `'none'` as a refusal;
  - `audioEmbeds` is cleared in `stop()`.
- (A) choices: ISSUES 101.
- Suites, one at a time after the last code commit: Vitest 1369/1369 (79 files), lint clean, build and build:web OK, browser e2e 504/504, Electron e2e 102/102, ref 79 + 79.

## Review r2 (2026-12-15 11:04Z)
- A kept recording is dropped only by its own successful save or by `rec-discard`. Several kept recordings can coexist, each with its own Retry, Download and Discard.
- `visibilitychange` to hidden ends and saves a recording only under 1100 px (`layoutFor`); `pagehide` ends it at every width.
- The `[1c]` tests save the file.
- (A) choices: ISSUES 103.
- Suites, one at a time after the last code commit:
  - Vitest 1369/1369 (79 files); lint clean; build and build:web OK.
  - Browser e2e 511/512. The one failure was "[1d] unmount while recording", only "Tearing down stub exceeded the test timeout" after its assertions passed. Run alone it passed 3 of 3; recorded under ISSUES 98.
  - Electron e2e 102/102; ref 79 + 79.
