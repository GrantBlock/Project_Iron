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
