# H6 review r1 (Farengar, Team A reviewer)

**Verdict: CHANGES** (3 must-fix, 7 nits).
Scope: `git diff origin/hoard/run...hoard/H6-frag -- products/hoard` (H7 differences ignored). Read: ticket, SPEC "Frag sessions" / S3 / criterion 6 / OPEN-15 / OPEN-18, PLAN AI rule, ISSUES 25 and 26 (both Planner-approved, test edits match what the ISSUES rows say), TEST-CONTRACT H6, design, build report. `pnpm lint` clean; `pnpm test` passes. I did not run e2e (machine busy).

## Checked and fine
- **XSS:** thread bodies, titles, summary, attachment names and streaming text are all React text children (`white-space: pre-wrap`); there is no `dangerouslySetInnerHTML` or `innerHTML` in the diff. Safe.
- **Notes with photos:** the outbox uploads each photo first (`<key>:p<n>`, resumable, `retries: 0`), then posts the note once, with an idempotency key. A permanent upload failure rejects the whole item, so no note posts without its photos. A transient failure keeps it queued. Upload progress is forgotten on settle or discard.
- **Photo stripping:** every photo goes through `preparePhoto` -> H5 `stripLocation`; HEIC is labelled (ISSUES 19); other formats are refused.
- **Ask hidden:** it is removed (not disabled) when the connection is `server-down` or `no-tailnet`, or the browser is offline, in both composers, and returns on reconnect. The mode shown is forced to Note.
- **Labelling:** "Note · from <fromDevice>"; the phone's own notes use the phone name.
- **Live notes merge:** `addToThread` merges by id, and it does not write the cache while the thread is `fromCache`, so a cached partial copy is not overwritten. A cached list never replaces a live one.
- **SSE reconnect:** the client resumes with Last-Event-ID and drops ids it has seen. The thread and list are re-read when the stream opens.
- **Last-used session:** kept in kv, falls back to the latest activity, and survives a reload. No New session (OPEN-18).

## Must-fix
1. **A streaming answer can get stuck, or show twice, after a reconnect or missed `frag.done`.** `frag.done` is the only thing that clears `streams[sessionId]` (`store.ts`, `frag.done` case). `refreshAll` on stream open merges the thread, which now contains the finished answer, but never touches `streams`. If `frag.done` is lost (replay gap, or the fake's `overlap` config, or the phone being offline for longer than the server keeps events), the partial text stays on screen next to the real answer item, `state().frag.streaming` stays `true` forever, and `aria-live` keeps announcing. Fix: in `loadThread`, drop any stream whose `itemId` is now in the thread's items; and clear or mark a stream when the connection drops, so a half answer is not shown as live indefinitely. Add a unit test for the stream clearing and an e2e that drops the SSE mid-answer.
2. **Two Asks in flight in one session overwrite each other.** `streams` holds one `{itemId, text}` per session; a `frag.delta` with a different `itemId` replaces the text (`cur.itemId === e.data.itemId ? ... : e.data.delta`). With two answers streaming (the contract lists "two Asks in flight"), the display flips between them and loses the earlier answer's text. Fix: key streams by `itemId` (list per session) and render one streaming row each; `streaming` is true while any exist. Add a test that streams two answers at the same time in one session.
3. **Test strength for the risky parts is missing.** `h6-frag.spec.ts` and the unit tests have no case for: SSE reconnect mid-stream (missed or duplicated deltas, `frag.done` finalising once), two Asks at once, switching sessions while one streams, a note with a photo whose upload fails (no note must post), or script and HTML in server text staying inert. The only store tests cover three pure helpers. Add the above (the store's delta/done logic is easy to unit test). The note says GPS stripping is "H5's and not tested here"; at least one assertion that a photo with GPS bytes reaches the fake's upload without them would show the wiring works.

## Nits
1. Server Markdown (answers from Frag) is shown as raw text: `jolt/markdown.tsx` (H5) is not reused, so `**bold**` and code fences appear literally. Safe, but confirm with Grant that plain text is intended for Run 1.
2. A failed Ask stays as "not sent" with no retry or discard, and the draft was already cleared. Offer retry or remove, or restore the text to the composer.
3. Failed notes (rejected in the outbox) show "not sent" with no way to retry or discard; `restoreQueued` brings them back after every reload.
4. The phone's own pending note can appear twice for a moment: `frag.note.added` merges the server item before `outbox.onSettled` removes the local row. Dedupe by idempotency key or by `fromDevice` + body, or remove the local row on the SSE item.
5. `mine` (`state="sent"`) also matches any other device that has the same name as this phone.
6. `loadThread` caches only the server's items, not the merged list, and `addToThread` writes the cache without awaiting; the two writes can race. Minor.
7. While the connection is `unknown` at start, Ask shows (a documented assumption). The PLAN rule says hidden with no host reachable; consider hiding until the first check finishes. Also the attachment chips show file names only, no thumbnails; fine for Run 1.
8. Accessibility: the new controls have labels, 44px targets and focus styles on the input; the mode switch uses `aria-pressed`. The streaming row has `aria-live="polite"` but each delta re-announces the whole row text; consider `aria-live` on a status line ("Frag is answering") with the text `aria-live="off"` until done. The remove-photo `×` button is fine (labelled).
