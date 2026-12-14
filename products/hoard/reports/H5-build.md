# H5 build report — Hrongar (Coder, Team A), 2026-12-14

Branch `hoard/H5-jolt`. Ticket `tickets/H5.md`, contract `app/TEST-CONTRACT.md` "H5 test contract". No acceptance test edited (own `e2e/h3r1-coder.spec.ts:89` now reads `HOARD_FAKE_PORT`).

## What was built
- S2 Jolt (`src/screens/jolt/JoltScreen.tsx`): segmented Files / Clipboard; breadcrumb, search in folder (`q`, 200 ms debounce), Upload photo, New `.md` (disabled until H8); rows folders first, `.jolt`/`.zip` open like folders. Folder, segment and queue live in `src/jolt/store.ts` (survive tab switches; wiped on Forget/revoke). No rename/move/delete.
- Clipboard: Pinned / Recent with "[pc] · app"; tap or Copy → `navigator.clipboard.writeText`. A masked clip's `preview` is dropped when it arrives (`safeClip`), so it never reaches the DOM, state hook, console or cache.
- S2a preview: image / PDF / Markdown / text from `blob:` URLs (bearer header, LRU body cache keyed id@etag); Download; Share (`navigator.share` with the file, else Download); Edit on `.md` disabled; Collide note on images.
- S2c upload: camera (`capture`) / library inputs, folder picker, queue with progress and Retry; `uploadFile` (key, 3 retries) then `POST /jolt/files` with `<key>:place`; Retry resumes the same key.
- Location: in-house JPEG Exif edit (`src/jolt/exif.ts`), no dependency.
- Markdown renderer: **in-house** (`src/jolt/markdown.tsx`, recorded in PLAN). It builds React elements, never HTML strings.
- `__hoard.state().jolt`. Settings shows the photo rule.
- Fake: `/__fake/files`, `/__fake/archive`, `/__fake/clips` (`fake/routes/joltFake.mjs`); `POST /jolt/files` creates missing folders under `/Shared`.

## Decisions (A)
- GPS: the 0x8825 entry is removed from IFD0 (later entries shift up, the same length) and the GPS IFD and its values are zeroed. XMP packets that mention GPS are dropped whole. A JPEG whose metadata cannot be read is **not uploaded** (row fails, no Retry). HEIC/PNG are uploaded unchanged; HEIC gets a console note and a "HEIC sent as is" row note.
- Upload bytes stay in memory only. A reload loses unsent rows, but the saved part progress stays under the key.
- PDF: an iframe only where `navigator.pdfViewerEnabled`, else Open/Download (headless Chromium gets the fallback).
- Listings seen this session open at once, and the folders inside a shown listing are read ahead (≤ 12). The as-of copy is written in the background.
- Fake: `res.shouldKeepAlive = false` for every answer. Chromium silently re-sends a request whose reused keep-alive socket closes before any answer, so a `/__fake/drop` was counted twice, and the "4 drops → Failed" test passed by accident.

## Counts
- `pnpm build` pass; `pnpm lint` pass; `pnpm test` 230 passed (24 files; new `exif.test.ts`, `markdown.test.tsx`).
- `HOARD_FAKE_PORT=4328 pnpm e2e`: 193 passed, 1 skipped (ref), **2 failed**: `shell.spec.ts:66` in both projects. It expects `empty-state` on the Jolt tab (H1 placeholder era). ISSUES 17, Open. All 86 H5 e2e pass.
