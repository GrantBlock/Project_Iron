<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T16 review, round 2 (Farengar, Reviewer Team A)

Scope: `git diff 4ae3f9ea HEAD` (17 files): Lydia's e0c4a9d0, 5df97737, 9a96001c (round-1 tests) and Hrongar's cb5276d0, 603e5188, c43edb09. Run by me in `products/distill/app`: `pnpm test` 1369/1369 (79 files); `pnpm lint` clean; `pnpm e2e` on the three T16 browser files (`t16-audio-r1`, `t16-audio-web`, `t16-audio`) 34/34. I did not run the Electron or reference suites. The tree is unchanged apart from this file.

## Verdict: APPROVE

Both round-1 must-fix items are fixed and tested, and the should-fix items are fixed or logged. The points below are should-fix or nits for Grant; none blocks the merge.

## Round-1 items, one by one

**Must-fix 1, the microphone is released on every end (fixed).** `finish()` ends a recording (stops the recorder and every track, then keeps the bytes) from each of these: the recording's tab leaving `ws.tabs` (the controller's workspace subscription, so the last tab too); `visibilitychange` to hidden and `pagehide`; a track `ended` event; the recorder's `error` event; the recorder stopping by itself; the duration or size cap; Stop; and the app's flush (below). `finish` runs once per recording (`rec.finishing`), `end()` clears `this.rec` first so the recorder's own `stop` event cannot loop, and it waits at most 1.5 s for the final chunk (`Promise.race`), so a recorder that never says it stopped can no longer hang Stop. Cancel stops the tracks and drops the bytes on purpose. Lydia's tests drive each case through hooks on the real streams and check each track's `readyState`: tab closed with another tab left, last tab closed, `pagehide`, hidden, a track ending, a recorder error, a recorder that stops by itself and then Stop.

**Must-fix 2, a recording is kept and can be uploaded slowly (fixed).**
- *Keep and retry:* the recorded bytes are held in a `pending` object until a save succeeds; a failed save shows `rec-error` with `rec-retry`; from the second failure `rec-download` is offered, a blob link named like the file. A retry picks a fresh name from the folder's listing, and a success drops the pending recording and revokes its URL (`dropPending`). The recording of a closed tab is saved into the note's `.assets/` without an embed (ISSUES 100 (1)), which is better than dropping it.
- *Upload deadline:* `uploadDeadlineMs(bytes)` = 10 s plus the size at 256 KB/s, at most an hour; the Shared store's `create` uses it only for paths ending `.m4a`, `.webm` or `.ogg`; every other file, and every `write`, keeps the 10 s (Lydia's store test checks both: a 5 MB audio upload taking 25 s is saved, a host that never answers is offline after the scaled deadline and not before 10 s, a PNG or a note still gives up at 10 s). It reaches no other request.
- *Caps:* `MAX_RECORDING_MS` (60 min) and `MAX_RECORDING_BYTES` (100 MB) are checked every 250 ms; at either the recording ends, is saved, and `rec-error` says which limit and that it is saved. Both are labelled `[cap]` in the code and in ISSUES 99 and 101 as placeholders for Grant, with Farengar's suggested values named as such; ISSUES 99 states "Not decided by Grant". Not presented as decided.

**Should-fix 1, polling (fixed).** `pollDelayMs`: 150 ms for the first 2 s (so a quick job still shows `running`), then from 500 ms growing to 5 s, and after three errors in a row at least 2 s, doubling to 30 s; a job is followed at most 20 min (`POLL_LIMIT_MS`, then the chip shows failed), and a job whose note has no open tab is dropped and not polled. The poll stays serial (the next is scheduled after the reply), so a slow host cannot pile up requests. Lydia's tests: the delay table, fewer than 30 requests in the first 20 s and fewer than 400 for the whole limit, and a 12 s job asked about fewer than 30 times with the chip showing queued, running, done, and no requests for a closed note. At about one request per 5 s after the first 20 s, this is no load problem against a real host.

**Should-fix 2, the player cache (fixed).** `player()` looks up `this.urls` first and returns the cached blob URL without reading the file; the file is read once per tab (Lydia's test: at most two reads of the audio file while a job runs to done and the status changes). The Transcribe check now reads only the small transcript sidecar, and not at all while a job for that file is queued, running or done.

**Should-fix 3, audio-only start (fixed).** `distill:transcribe:start`'s `path` must also pass `isAudioEmbed` (a `.m4a`, `.mp3`, `.wav`, `.ogg`, `.webm`, `.aac` or `.flac`), in main, after the clean-path checks and the Shared-library check; a note or any other file is refused before any request (a new case in `t16-ipc`).

**Should-fix 4, `allowGrantsMicrophone` (fixed).** It reads the frame's `allow` attribute directive by directive: no attribute grants; an empty one, no `microphone` directive, or `microphone 'none'` refuses; `microphone`, `microphone *`, `microphone 'self'` grant; `microphone-extra` does not. Lydia's table has twelve cases, including `camera 'none'; microphone` (grants) and `camera; microphone 'none'` (refuses). It is still a courtesy and not a boundary (as I wrote in round 1).

**Should-fix 5, `audioEmbeds` cleared (fixed).** `stop()` calls `clearAudioEmbeds()`. (Not observable from outside, so no test, as ISSUES 100 (5) says.)

## The other checks

- **No desktop regression: the closing window saves the recording.** `App` now passes `onFlushRequest(() => audio.finishAll().then(() => ws.flushAll()))`, so the main process's close hold (and the web build's `unmount()`, which awaits the flush) ends a running recording, saves it, and then flushes the tabs. `stop()` also calls `finishAll()`. For a Local note the save is quick. See nit 1 for a slow Shared upload against the main process's 5 s hold.
- **Lydia's tests are sound and not weak.** Each fix has a test that fails on the old behaviour: the store test uses fake timers and a fake `fetch` that honours the abort signal; the track tests read the real `MediaStreamTrack.readyState` through a wrapper installed before the app; the failing-create hook rejects only audio paths, and the Retry and Download tests check the bytes and the name of the downloaded file; the polling test counts real `GET /jobs` requests. Nothing passes trivially that I could find. Two looser spots: the three `[1c]` tests accept "the recording is kept **or** a message is shown", so they would also pass if a device error lost the recording; the app does keep it, and the test should say so (`audioFiles` must be 1). And the size cap is tested only as the pure `recordingLimit` (the fake device makes too few bytes; ISSUES 100 (4)); the duration cap runs on a fake clock. Acceptable.
- **No test was removed or skipped**; the earlier T16 tests still pass in my run.

## The (A) items in ISSUES 99 to 101

- **99 (caps and deadlines as `[cap]` placeholders):** right; the values are Grant's.
- **100 (1) a closed tab's recording saved without an embed:** accepted. **(2) a hidden page stops the recording:** see should-fix 2; the reason (a phone locks the screen) is sound but the rule is the same on a desktop. **(3) `rec-retry`, `rec-download`:** fine. **(4) size cap tested as the pure function only; (5) no test for `audioEmbeds`; (6) deadline tests on fake timers:** accepted.
- **101 (1) the caps; (2) 256 KB/s upload rate:** fine placeholders. **(3) polling schedule and the 20 min limit:** accepted. **(4) every end point listed, embed only if the tab is open:** accepted. **(5) retry, download from the second failure, name chosen at the save:** accepted. **(6) a cap saves and says so:** accepted. **(7), (8):** done as listed.

## Should-fix (for Grant; not blocking)

1. **Starting a new recording silently drops a kept, unsaved one.** `record()` calls `dropPending()` first, which revokes the download link and forgets the bytes, so a user who did not notice the failed save (the message is on the active tab only) loses the recording on the next Record. Keep it until it is saved or the user chooses to discard it (refuse a new recording while one is kept, with a clear message, or offer Discard). The kept recording is also lost at unmount, and its download URL is not revoked by `stop()`.
2. **A hidden page stops the recording on a desktop too.** `visibilitychange` to hidden fires when a browser tab is switched away from or a window is minimised, so someone recording a meeting and switching to another window ends it (it is saved, not lost). On a phone that is the right call; on a desktop, record on until `pagehide`. Apply the hidden rule only on a touch layout (or say so in the product notes).
3. **The `[1c]` tests are looser than the behaviour** (above): make them require the recording to be kept.

## Nits

1. A Shared recording can take longer to upload than the main process holds a closing window (5 s), so a window closed during a large upload may not finish it; the recording of a Local note is quick. A closed-while-uploading recording is not kept in memory past the window.
2. A job whose note has no open tab is dropped without importing its transcript (the watcher's `transcript.done` is not used by the page, only the poll), so a transcript that finishes after the note is closed does not reach AI notes until the Transcribe button is offered again (it is not, because the sidecar exists). Import a finished transcript when the note is next opened, or keep following a closed note's job for the limit.
3. `rec-error` and Retry live in the active tab's editor; with no tab open a kept recording has no visible control.
4. `store/shared.ts` now imports `uploadDeadlineMs` from `audio/model`; a small `uploadDeadline` helper in the store layer would keep the layers apart.

## Questions for Grant

1. The caps: 60 minutes, 100 MB, 256 KB/s upload rate, 20 minute job limit (all `[cap]`).
2. Should a hidden page stop a recording on a desktop (should-fix 2)?
3. Should a kept, unsaved recording survive starting a new one (should-fix 1)?
