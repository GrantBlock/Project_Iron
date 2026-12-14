# H8 build report — Hrongar (Coder, Team A), 2026-12-14

Branch `hoard/H8-markdown` (from `hoard/run` with H1–H5). Ticket `tickets/H8.md`, contract `app/TEST-CONTRACT.md` "H8 test contract", design `design/screens/Markdown.dc.html`. No acceptance test edited.

## What was built
- **S2b editor** (`app/src/screens/jolt/MdEditorScreen.tsx`): opened from `preview-edit` on a `.md` (now enabled) or from New `.md`. Back (to the preview, or to the folder for a new file), title and folder, Preview / Edit tabs, Save (disabled while clean), a five-button toolbar (heading, bold, list, checkbox, link; no callouts) and a plain textarea. Preview renders the current, unsaved text with H5's in-house renderer (`src/jolt/markdown.tsx`, PLAN), so raw HTML stays text.
- **Toolbar** (`src/jolt/mdEdit.ts` `applyTool`): works on the textarea's selection. Bold and link wrap the selection, or insert a selected placeholder at the caret. Heading, list and checkbox prefix the caret's line.
- **Save**: `PUT /jolt/files/{id}` with `If-Match` set to the etag of the loaded version (read from the GET's `ETag`), then to the etag each save returns. On a 412 it does `POST /jolt/files { folder, name: "<base> (phone conflict).md", body }` in the same folder, idempotency key `<key>:conflict`. The message says "Nothing was overwritten: yours is saved as …", and the editor goes on editing the copy.
- **Offline**: when the connection is server-down or no-tailnet (or a save fails transiently), the save is queued as `outbox.enqueue("md-save", { fileId, body, etag, folder, name })` and `md-queued` shows. The outbox (`packages/netting-client/src/outbox.ts`) now turns a 412 on an md-save into the same conflict copy and drops the item, so it is not left `rejected` (ISSUES 12). New `onSettled` tells the editor what happened. New `wake()` is called by the app when Netting answers again, so queued items go at once instead of after the backoff sleep.
- **Out of date**: `file.changed` for the open file with an etag that is neither the base nor one of the phone's own saves shows the banner with Reload. While a save is in flight or queued, events wait until it settles, so the echo of the phone's own save never shows the banner.
- **New `.md`**: an inline prompt (`new-md-name`, Create, Cancel). `.md` is added unless the name already ends in it. The file is created at once (`body: ""`) and opens in the editor.
- **Fake**:
  - `POST /__fake/file-edit { path | id, text }`.
  - `GET /__fake/files` now returns `etag` and `modifiedBy`.
  - The id counter starts at 1000: a created file used to get `file-2`, a seed's id.

## Decisions (A): ISSUES 30
- After a conflict, the editor edits the copy.
- A second save made while one is still queued becomes a conflict copy on replay.
- The outbox maps a 412 only for items that carry folder and name.
- The design's "No callouts on the phone…" footer is left out, because the spec forbids the word "callout" in the editor.

## Tests and counts
- New unit tests: `app/src/jolt/mdEdit.test.ts`, `packages/netting-client/test/h8-outbox.test.ts`.
- `pnpm lint` pass. `pnpm build` pass. `pnpm test`: 284 passed (32 files).
- `HOARD_FAKE_PORT=4328`:
  - `h8-markdown.spec.ts`: 28/28 passed.
  - `h5-*.spec.ts`: 86/86 passed.
  - Full e2e: 297 passed, 1 skipped (ref, by design), 0 failed (12.5 min).

## Review r1 fixes (2026-12-14, `reviews/H8-review-r1.md`)
- **Must-fix 1, coalesce:** the outbox has new calls: `queuedMdSave(fileId)`, `updateMdSave(id, body)` (same item id, key and base etag; refused once the item is being sent) and `settled(id)`. A pass re-reads each item just before sending it, so it always sends the newest body.
  - A save made while one is queued replaces that one's body and wakes the queue. No direct PUT is sent while one is queued.
  - If the queued item is already on its way, the app waits for it and then saves from its result (new etag, or the copy).
  - Reopening a file with a save queued shows the queued text and "Waiting to send".
- **Must-fix 2, MdDraft:** the draft is kept in the client storage, which Forget wipes. It is written 500 ms after the last change, and at once on Back.
  - It is restored on reopen or reload, with "Restored unsaved changes" and Discard. If the draft's base etag is stale, the out-of-date banner shows.
  - It is cleared after a 2xx, a conflict copy, a queued save of that text, or Discard.
  - Back and Reload do not ask, because the asked-for dialogs break two of Lydia's tests (**ISSUES 31, Open**). Nothing is lost without them: the preview shows `preview-draft-note`, and Reload has an Undo button.
- **Must-fix 3, tests:**
  - New file `e2e/h8r1-coder.spec.ts` (7 tests × 2 projects): collision → `(phone conflict 2)`, two offline saves → one PUT, queued text on reopen, draft across a reload with Discard, Back keeps the draft, Reload/Undo, New .md names.
  - `h8-outbox.test.ts` adds coalescing and collision cases. `mdEdit.test.ts` adds names and the toolbar.
- **Nits:**
  1. Names: `checkMdName` refuses bad names with a message. A taken name gets a message too.
  2. New .md: the prompt says the file is created now. Cancel creates nothing.
  3. Conflict copies never get a repeated suffix.
  4. The toolbar marks every selected line and toggles a marker off.
  5. ISSUES 30 (9) is marked fake-only.
  6. Reload has Undo.
  ISSUES 30 is updated to match.
- **r1 counts:**
  - Lint and build pass. `pnpm test`: 288 passed.
  - H8 specs (Lydia's and mine): 42/42.
  - H5 specs: 86/86.
  - Full e2e: 311 passed, 1 skipped (ref), 0 failed.
