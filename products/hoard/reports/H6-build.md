# H6 build (Hrongar)

Branch `hoard/H6-frag`, with `origin/hoard/run` (H5) merged in. The ticket is `tickets/H6.md` and the contract is `app/TEST-CONTRACT.md` "H6 test contract". No acceptance test was edited.

## What changed
- `src/frag/store.ts` holds the Frag data:
  - The session list comes from `GET /frag/sessions`, cached. Threads come from `GET /frag/sessions/{id}`, cached per session under `frag/thread/<id>`.
  - SSE events keep it live. `frag.session.updated` re-sorts the list. `frag.note.added` and `frag.done` add items once each, by id. `frag.delta` builds the streaming text for each session.
  - Every time the stream opens, the list and the open thread are read again.
  - The last-used session is saved in kv as `frag/last`. When there isn't one, the store uses the session with the latest activity.
- `src/screens/FragScreen.tsx` is S3:
  - The list has title and last activity.
  - The thread lives at `/hoard/frag/<id>` and survives a reload. It shows Back, title, summary and items with the newest at the bottom, scrolled to the end. It also shows `frag-streaming`.
  - An unknown id shows the list. There is no New session (OPEN-18).
- `MobileComposer` is shared by Home and the thread:
  - It has Ask and Note, Add photo with previews and remove, and a "To session" line.
  - Ask is **removed** while no host is reachable, and the mode is then Note.
  - Home sends to the last-used session, then opens its thread.
- Note: the text and photos go into **one** outbox `note` item. The photos upload first, resumable under the keys `<key>:p<n>`, then `POST .../notes` is sent with their ids.
  - The note shows `pending` at once and becomes the server's item (`sent`) through the new `outbox.onSettled`. A refused note shows "not sent".
  - Queued notes are shown again after a reload. On reconnect, the outbox is flushed.
- Ask: the photos go through `uploadFile`, then `POST .../messages` is sent with an idempotency key. The answer streams in.
- Photos all go through `src/frag/photos.ts` `preparePhoto(file)`, which uses H5's `stripLocation`:
  - JPEG, PNG and WebP show "Location removed".
  - HEIC is sent as it is and shows "Location not removed (HEIC)" (ISSUES 19).
  - Other formats are refused, with a message.
- `netting-client` outbox changes: `NotePayload.photos`, `onSettled`, and `send` now returns the parsed reply.
- The fake (`fake/routes/frag.mjs`):
  - The answer streamer runs on timers, set with `/__fake/frag/answer`, and the timers are cleared on reset.
  - Two new controls: `/__fake/frag/sessions` (replaces all sessions) and `/__fake/frag/note` (a note from a PC).
  - A phone note or message bumps `updatedAt` and broadcasts `frag.session.updated`. The fake never calls an AI.
- `__hoard.state().frag = { sessionId, mode, streaming }`.
- New unit tests: `src/frag/store.test.ts` and `packages/netting-client/test/h6-outbox-note.test.ts`.

## Decisions (A)
- A thread item this phone wrote is `sent` if this session confirmed it, or if its `fromDevice` equals the phone's name. A failed Ask or a refused note shows `data-state="failed"` ("not sent").
- Ask is hidden only for `server-down`, `no-tailnet` or no browser network. While the connection is still `unknown` at start, Ask shows.
- Photos are cleaned when they are picked, so the notice shows before sending. Bytes of queued notes are kept in the outbox (IndexedDB) until they are confirmed.

## Results
- `pnpm build` and `pnpm lint` pass. `pnpm test`: 278 passed.
- Full `pnpm e2e` (port 4318): **331 passed, 1 skipped** (ref, by design), **4 failed**. The 4 failures are 2 tests that can't pass as written, each in both projects:
  - `h6-frag.spec.ts:289` (ISSUES 25)
  - `shell.spec.ts:66` (ISSUES 26)
- Scratch copy of the H6 spec with only the ISSUES 25 timeout added (deleted after): it passes in both projects.
- Every other H6 test passes (31 of 33 per project), and all H4 tests pass.

## For the Planner
- ISSUES 25: `h6-frag.spec.ts:289` can't pass: `innerText()` has no timeout once `frag-streaming` is removed. The proposed fix is `{ timeout: 250 }`, checked with a scratch copy.
- ISSUES 26: `shell.spec.ts:66` expects an empty state on Frag. This is the same as 17; the proposed fix is to add `frag` to its exception.

## Review r1 fixes (2026-12-14)
- **Must-fix 1, streams finalised by `frag.done` or a resync.** Every SSE (re)open re-reads the open thread, plus every session with an answer still streaming. A host coming back does the same.
  - `loadThread` drops any stream whose answer the server already has, so the server's item replaces the partial text, and it shows once.
  - `state().frag.streaming` is false when nothing is in flight.
  - Fake: `/__fake/events/forget` drops the event log (a lost `frag.done`). Event ids now keep counting after it.
- **Must-fix 2, streams keyed by answer item id.** Two answers in one session stream as two `frag-streaming` rows (with `data-item-id`) and never mix.
- **Must-fix 3, tests.** `src/frag/stream.test.ts` has 5 unit tests: the pure `reduceEvent`, `applyDelta`, `finishStreams` and `noteRefusal`. `e2e/h6r1-coder.spec.ts` has 8 tests per project:
  - reconnect mid-stream with `frag.done` lost
  - replayed events on resume (overlap)
  - two Asks at once
  - switching sessions mid-stream
  - a refused photo upload: no note is posted, the note says why, Retry sends it once
  - a failed Ask, removed
  - script and HTML in the thread text, title and summary stay inert
  - a GPS JPEG on a Frag note reaches the fake with no GPS pointer or GPS bytes (fake: `GET /__fake/uploads/{id}/bytes`)
- Nits:
  - Thread bodies render with H5's Markdown renderer, so raw HTML stays text.
  - Failed notes and Asks show why, with Retry and Remove. Retry uses a new idempotency key; a refused note is discarded from the outbox and queued again.
  - The phone's own note coming back over SSE replaces its pending row.
  - The thread cache stores the merged list.
  - Ask is also hidden until the first connection check answers.
  - The streaming text is `aria-live="off"`, with a hidden "Frag is answering" status line.
- Merged `origin/hoard/run` (H7):
  - The `shell.spec` skip list is now jolt, frag, ports.
  - ISSUES rows run 18, 19, 20, 25, 26.
  - `app.css` is hoard/run's file plus H6's additions.
  - `PlaceholderScreens.tsx` is removed, since nothing imports it.
- Not done: nit 5 (another device with this phone's name also shows `sent`).
- Results: lint and build pass. `pnpm test`: 296 passed. Full `pnpm e2e` (port 4318, after the H7 merge): **397 passed, 1 skipped** (ref, by design), 0 failed. That includes all H6 acceptance tests and the 16 r1 regression tests.
