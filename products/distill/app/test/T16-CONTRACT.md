<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T16 contract: what the tests need (Lydia, Team A)

Written before the code, for the Coder. The ticket (`../../tickets/T16.md`), `../../SPEC.md` ("Audio recorder (O19)", "AI > Transcription (O19)", "Netting core APIs Distill needs > Transcription"), ISSUES 9 (no real AI or transcription: everything goes to the fake host), the T10 rules for AI output (the AI notes file, insertable only in AI-enabled notes, a manual note's body untouched) and the T13 web build are the sources. Where they are silent the choice is marked **(A)**, the smallest that fits. If an (A) looks wrong, put a row in `ISSUES.md`; do not edit the tests. Paths are relative to `products/distill/app/`. Invented names only; the "transcript" is the made-up `FAKE-TRANSCRIPT ...` text. No real microphone or model: Chromium's fake audio device records a tone; the fake host "transcribes" by writing invented lines.

## Tests
| File | Runs | Covers |
| --- | --- | --- |
| `test/t16-model.test.ts` | `pnpm test` | pure helpers `src/audio/model.ts`; the `transcript` entry of the AI notes file (`src/ai/model.ts`) |
| `test/t16-platform.test.ts` | `pnpm test` | `platform.audio.status()` and `platform.transcribe` over the bridge, the web stub |
| `test/t16-ipc.test.ts` | `pnpm test` | the main process: `distill:transcribe:*` through `registerIpc` against the fake host; no host, no model, no Claude |
| `test/t16-fakes.test.ts` | `pnpm test` | the fake transcription of the fake Netting host (green from the start: test support) |
| `e2e/t16-audio.spec.ts` | `pnpm e2e` | the UI on the T4 fake bridge plus the T16 members, with **Chromium's fake audio device**: record, embed, player, chip, transcript in the AI sidebar, manual and AI-enabled notes, no host, no model, errors |
| `e2e/t16-audio-web.spec.ts` | `pnpm e2e` | the built web build (T13) in a phone-sized touch browser against the fake host: record, embed, upload, transcribe, in Distill's own page and in the Hoard stub's frame |
| `e2e-electron/t16-audio.spec.ts` | `xvfb-run -a pnpm e2e:electron` | the real app on a real temp library with Chromium's fake audio device and the fake host: the files on disk and on the host |
| helpers, not tests | | `test/t16-fixtures.ts`, `test/t16-fake-bridge.ts`, `test/fake-transcribe.ts` |

Ticket Acceptance, bullet by bullet. **[T16-1]** recording embeds and plays; the job states queued, running, done are shown; the transcript lands in the AI sidebar within one change-feed event: `e2e` "record", "the chip shows the job's states", "the transcript lands ...", `e2e-electron` test 1; **[T16-2]** no host: the recording saves and embeds, no Transcribe button, no network call: `e2e` "no host", "model null", `t16-ipc` "no host", `e2e-electron` test 2; **[T16-3]** a manual note's body is byte-identical except the embed line: `e2e` "manual note", `e2e-electron` test 1; **[T16-4]** the T13 web build on a phone-sized browser: `e2e/t16-audio-web.spec.ts`. Build 1 (the recorder) is `e2e` "record" and `t16-model` "file names and formats"; Build 3 (the UI) "chip" and "AI notes"; Build 4 (the direct Claude connection never transcribes) `t16-ipc` "Claude never transcribes".

## Older tests: none change (one thing to know)
**T5 `e2e/t5-editor.spec.ts` "has the buttons of the design; ..." and T9 `e2e/t9-integrations.spec.ts` "... a disabled one is disabled, not hidden ..."** require `Record audio` to be **disabled** (a new note; a saved note on a bridge with no audio). **(A) As for the pen (T12, ISSUES 77): `Record audio` is enabled only where the bridge declares `audio`** (`window.distill.audio = { version: 1 }`: Electron's preload always, the web build always, the T16 browser fake; no older fake) **and the active note has a file.** No old test changes. Row in ISSUES.

## Names used by Vitest (new module `src/audio/model.ts`)
```ts
export function audioFileName(now: Date, ext: string, taken: Iterable<string>): string   // "audio-YYYY-MM-DD-HHMM.<ext>" in local time; a taken name (case-insensitive) gets "-2", "-3" before the extension
export function pickRecorderFormat(isSupported: (mime: string) => boolean): { mime: string; ext: "m4a" | "webm" | "ogg" } | null
//   the first supported of "audio/mp4" (m4a, the spec's name where the browser records AAC), "audio/webm;codecs=opus" (webm), "audio/ogg;codecs=opus" (ogg); none: null
export const audioEmbed: (name: string) => string          // "![[name]]"
export function isAudioName(name: string): boolean         // exactly audio-YYYY-MM-DD-HHMM[-n].(m4a|webm|ogg), the names Distill makes
export function isAudioEmbed(target: string): boolean      // any target ending .m4a .mp3 .wav .ogg .webm .aac .flac (case-insensitive): Obsidian's own recordings play too
export const transcriptPathOf: (audioPath: string) => string   // "<audio>.transcript.md"
export function canTranscribe(i: { host: boolean; model: string | null; scope: "shared" | "local" }): boolean   // true only with a host, a model AND a Shared note (A: a Local note's audio never leaves the PC, SPEC "Local libraries")
export function parseTranscribeStatus(raw: unknown): { model: string | null } | null     // { model: string | null }; anything else null
export function parseJob(raw: unknown): { id: string; state: "queued" | "running" | "done" | "failed"; path: string; transcriptPath?: string } | null
export function chipText(state: "queued" | "running" | "done" | "failed"): string        // "Transcribing… queued", "Transcribing…", "Transcript ready", "Transcription failed"
export function recorderError(e: { name?: string } | null): string   // NotAllowedError / SecurityError: /microphone/ and /denied|allow/; NotFoundError / OverconstrainedError: /no microphone/i; NotReadableError: /busy|cannot be used/; else /could not start/ (never the browser's own text)
```
**The transcript is an AI note (A):** `src/ai/model.ts`'s `AiAction` gains `"transcript"` (label "Transcript") for entries only, never in the menu (`AI_ACTIONS` stays the five): `addEntry` / `parseAiNotes` / `aiCallout` handle it like the others, the service is `core`.

## Platform and bridge
```ts
Platform.audio: { status(): Promise<{ available: boolean }> }   // { available: true } only when `window.distill.audio` is an object with version 1; else false (no member, a wrong shape, the web stub); never throws
Platform.transcribe: {
  status(): Promise<{ host: boolean; model: string | null }>    // never throws: no bridge member, a rejection or a wrong shape = { host: false, model: null }
  start(req: { library: string; path: string }): Promise<{ jobId: string }>   // library-relative path of the audio file; rejects without a host or model ("unavailable: ..."); no member: "not available" (web stub: "not available on web")
  job(jobId: string): Promise<{ id; state: "queued" | "running" | "done" | "failed"; path: string; transcriptPath?: string }>
}
```
**Bridge:** `window.distill.audio = { version: 1 }` and `window.distill.transcribe = { status(), start(req), job(id) }` (Electron's preload; the web build's bridge (`WEB_BRIDGE_MEMBERS` gains `audio` and `transcribe`, the T13 pin test is updated on purpose; the T13 pinned list is the one place that changes, Planner call, ISSUES); the T16 browser fake). Recording itself is `navigator.mediaDevices.getUserMedia({ audio: true })` and `MediaRecorder` in the page (A), so there is no IPC for it; the app's CSP must allow `blob:` media for the player (A).

## The main process (`src/native/ipc.ts`)
Channels (sender checked as the others, zod-checked arguments; replies `{ ok, value | error }`):
| Channel | Argument | Does |
| --- | --- | --- |
| `distill:transcribe:status` | none | `{ host, model }`: host = the Shared host answers (T3 probe), model = `GET <core>/transcribe/status`'s `model` (null when the host says so, when it fails, or with no host: **then no request is sent**). Never rejects |
| `distill:transcribe:start` | `{ library, path }` (a Shared library, a clean relative path) | `POST <core>/transcribe` with body exactly `{ path: "<library root>/<path>" }` (the host path, as the sync layer uses) -> `{ jobId }`. Refused before any request: an unknown or Local library (`invalid`, A), no host (`unavailable: ... host`), `model: null` (`unavailable: ... model`) |
| `distill:transcribe:job` | `jobId` (1..200 characters) | `GET <core>/jobs/<id>` -> `{ id, state, path, transcriptPath? }` with the host paths turned library-relative; a 404 is `not-found` |
The direct Claude connection **never transcribes** (A, SPEC): with no host and Claude set, `status` is `{ host: false, model: null }`, `start` is refused and the fake Claude gets no request. No reply, error or log holds the token. The same timeouts as T3 (a hung host does not freeze the app).
**The change feed:** the host's event `transcript.done { path, transcriptPath }` (`type` value `"transcript.done"`, host paths) is an accepted type of `changeEvent` in `src/netting/contract.ts` (the sync layer passes it on; the transcript file's own `create` event also arrives, so the library's watcher sees `<audio>.transcript.md` appear).

## The fake host (done, test support)
`test/fake-netting` gains `GET /transcribe/status` (`{ model }`, `setTranscribeModel(null)`), `POST /transcribe { path }` (`{ jobId }`; 409 `no-model`, 404 unknown file), `GET /jobs/{id}` (`queued` for `setJobStepMs` ms, `running` for as long, then `done` with `transcriptPath`, or `failed` after `failNextJob()`), and at `done` writes `<audio>.transcript.md` (`test/fake-transcribe.ts`'s `fakeTranscript`: a heading and three lines `[mm:ss] FAKE-TRANSCRIPT: ...`) and emits `transcript.done` on `/changes`; `transcribeRequests()`, `clearTranscribeRequests()`, `jobs()`. The browser fake `installT16` simulates the same inside the page: it answers `window.distill.transcribe`, advances a job queued -> running -> done and writes the transcript through the fake store's `external` write (a watcher event).

## UI ids and behaviour
| Where | Contract |
| --- | --- |
| toolbar `Record audio` (exact name, T5's) | enabled when `platform.audio.status()` says available **and** the active tab has a file; else `disabled` with a `title`: `/audio\|record\|not available/i`, or `/save\|no file\|empty/i` for a note with no file yet |
| a click | asks for the microphone (`getUserMedia({ audio: true })`) and starts a `MediaRecorder` in the first format `pickRecorderFormat` finds. While recording: `rec-bar` (`role="status"`) with `rec-time` (`m:ss`, counting), `rec-stop` ("Stop") and `rec-cancel` ("Cancel"); `state().audio.recording` true. Nothing is written yet |
| `rec-cancel` | stops the tracks, writes nothing |
| `rec-stop` | the recording is written through the store to `<note>.assets/audio-YYYY-MM-DD-HHMM.<ext>` (`audioFileName`, bytes as recorded, not empty), then `![[name]]` is inserted **at the cursor of the active tab** (no newline fixing, A), then, when `canTranscribe`, the job is started at once (A: pressing Stop is the user's action; for a Shared note the write is also the upload). The microphone is released |
| `audio-player` | in the editor an embed of an audio file (`isAudioEmbed`) is drawn as `audio-player` containing `<audio controls>` (loaded from the store as a blob URL, revoked when the tab closes) in place of the `![[...]]` text while the cursor is not on that line; it plays (`currentTime` advances) |
| `transcribe-chip` | `role="status"`, `data-state` `queued` / `running` / `done` / `failed`, text `chipText(state)`; shown from the start of the job; after `done` it stays 3 s and goes (A), after `failed` it stays until dismissed or a new job. Absent when there is no job. The job is polled every 1 s (A) and the transcript is also taken from the library's watcher event, whichever comes first |
| `audio-transcribe` | a button "Transcribe" beside an `audio-player` of this note whose audio has no `.transcript.md` yet and no running job, **only when `canTranscribe`** (a Shared note, a host, a model); a click starts the job. **Absent otherwise** (no host, `model: null`, a Local note) |
| the transcript | when the job is done the transcript file is read and **added as an AI notes entry** of the note: action `transcript` (`ai-entry` `data-action="transcript"`, `ai-entry-action` "Transcript"), service `core` ("Netting core"), the transcript text as the entry's text, through the T10 write path (`ai-notes.md` with `origin: "ai"`), within 2 s of the host's `transcript.done` (one change-feed event, not a long wait); the AI notes section opens; the note's body is **not** written. In a manual note `ai-insert` stays disabled; in an `ai: enabled` note Insert into note inserts T10's `> [!ai] Transcript · Netting core · <time>` callout. The section exists when T10 shows it (a host or Claude): with a host the AI notes section is there |
| errors | a refused or missing microphone: `rec-error` (`role="alert"`, `recorderError`'s text), `state().audio.recording` false, **nothing written, no embed**; no recorder format: `rec-error` /could not start/ |
| a Local note | records and embeds like any note, **never** transcribed (no chip, no button, no request) |
| no host | records, saves, embeds, plays; no chip, no `audio-transcribe`; **no request of any kind to any host**; the direct Claude connection never transcribes |
| `model: null` | the same as no host for the transcription (the host is still used for the library) |
| manual note | the body differs from before by the embed line only; the transcript never enters it |
| `state().audio` | `{ available, recording, seconds, job, transcribe }`: `job` is `null` or the job's state, `transcribe` is `canTranscribe` for the active note (version stays 1, field added to `refState.ts`, `reference/HOOK.md`) |

## The web build (T13)
The same button and ids in the phone layout (the toolbar scrolls inside itself). `createWebPlatform`'s bridge answers `audio` and `transcribe` through the same host module (fetch with the token). **Hoard's frame (A):** Hoard's iframe has `allow=""`, which blocks the microphone; the Hoard stub's frame gets `allow="microphone"` with `?allow=microphone` and Distill records; with the frame as Hoard has it today (`allow=""`) the click shows `rec-error` with the microphone text and writes nothing. Whether Hoard's frame should get `allow="microphone"` is Grant's call (Hoard's own next-run ticket, ISSUES).

## Design vs spec (ISSUES rows)
1. The spec names `.m4a`; Chromium records WebM/Opus (newer ones also MP4/AAC): the file keeps the extension it was recorded in (ticket (A)).
2. **A Local note's audio is never transcribed** (the SPEC says Local files are never sent anywhere); the ticket does not say.
3. The transcript is an AI-notes entry with action `transcript` (the spec says "in the note's AI sidebar").
4. The mic button was disabled until now; it is enabled only where the bridge declares `audio` (as the pen).

## Not tested (A)
Real Parakeet, real microphones and devices (Grant's checks), the sound itself (only that the file has bytes and plays), AAC recording, background recording, a recording longer than a few seconds, converting Safari's m4a or Chrome's webm to WAV (the host does it), the large Hoard mic button, transcription in another language, offline queueing of a transcription (a job is not queued for later, as AI).

## Review r1 (Lydia, after Farengar's reviews/T16-review-r1.md)
Tests: `test/t16-r1-model.test.ts`, `test/t16-r1-store.test.ts`, `test/t16-ipc.test.ts` ("start accepts audio files only"), `e2e/t16-audio-r1.spec.ts` (13), `e2e/t16-audio-web.spec.ts` ("review r1 on the web build", 4). Hooks: `test/t16-r1-hooks.ts` (watches the page's microphone streams and recorders, counts `getUserMedia` and `store.read`, fails `store.create` of audio files).

**New names in `src/audio/model.ts`** (pure): `MAX_RECORDING_MS`, `MAX_RECORDING_BYTES` (`[cap]` placeholders, ISSUES 99; the tests pin only the order of magnitude), `recordingLimit(ms, bytes)` -> `null | "duration" | "size"`, `limitMessage(kind)` (says a limit was reached and the recording was saved/kept), `AUDIO_UPLOAD_BASE_MS`, `uploadDeadlineMs(bytes)` (at least 10 s, non-decreasing, minutes for 50 MB, at most an hour), `pollDelayMs(elapsedMs, errors = 0)` (at most 200 ms for the first 2 s, never faster later, at most 5 s, fewer than 30 requests in 20 s; 3 errors in a row at least 2 s, at most 30 s), `POLL_LIMIT_MS` (10 min to 2 h), `allowGrantsMicrophone(allow: string | null)` (null grants; `""`, `'none'`, no `microphone` directive refuse).

**Shared store:** `create` of a file ending `.m4a/.webm/.ogg` is given `uploadDeadlineMs(bytes)` instead of 10 s; every other file keeps `REQUEST_TIMEOUT_MS` (T8 rule).

**Must-fix 1, the microphone:** every audio track is `ended`, `state().audio.recording` is false and `rec-bar` is gone when (a) the recording's tab is closed (also the last tab), (b) `pagehide` fires or the page becomes hidden (`visibilitychange`), (c) a track fires `ended`, the recorder fires `error`, or the recorder stopped by itself and Stop is pressed, (d) the web build is unmounted. In every case what was recorded is **kept**: written to the note's `.assets/` (and embedded when the tab is still open), or, for (c), saved or a `rec-error` shown. A recording whose tab is gone is saved without an embed (A, ISSUES 100).

**Must-fix 2, never lost:** a failed save (`store.create` throws) keeps the bytes: `rec-error` ("not saved") and a `rec-retry` button, no `rec-download` yet. Retry saves and embeds, and `rec-retry` / `rec-error` go. If the retry fails too, `rec-download` appears: an `<a download="<audio name>" href="blob:...">` with the recording's bytes; Retry stays available. A recording stops by itself at the duration or size cap: `rec-error` says a limit was reached and the recording was saved; the file is saved and embedded.

**Should-fix:** the job is polled with `pollDelayMs` (fewer than 30 `GET /jobs/<id>` for a 10 to 12 s job, host side and bridge side) and not at all for a note whose tab is closed; `player()` reads the audio file at most twice over a job's life and its redraws; `distill:transcribe:start` refuses a path that is not an audio file (`isAudioEmbed`) before any request; a frame with `allow="microphone 'none'"` is refused with the microphone message and `getUserMedia` is never called.

**Not tested (A):** should-fix 5 (the module-level `audioEmbeds` set cleared on stop): not observable from outside; a size cap on a real recording (the fake device makes too few bytes; the duration cap runs on a fake clock and the size cap is tested as the pure `recordingLimit`); the upload deadline at its real length in a browser (Vitest on fake timers).

## Review r2 (Planner check, Lydia)
- **A kept, unsaved recording** is dropped only when it is saved (Retry) or the user discards it (`rec-discard`, A); starting or finishing a new recording must not drop it (Retry, `rec-download` stay available; two kept recordings are both saved by Retry, the controls are the coder's).
- **A hidden page** (`visibilitychange` to hidden) ends and saves a recording only on a touch layout (`layoutFor(width)` phone or tablet, < 1100 px); on a desktop width it records on. `pagehide` ends and saves on every layout.
- The `[1c]` tests (track ended, recorder error, recorder stopped by itself) require the recording to be saved as a file.
