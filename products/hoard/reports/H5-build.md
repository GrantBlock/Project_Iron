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
- GPS (superseded by r1 below): the 0x8825 entry was removed from IFD0 and the GPS IFD zeroed.
- Upload bytes stay in memory only. A reload loses unsent rows, but the saved part progress stays under the key.
- PDF: an iframe only where `navigator.pdfViewerEnabled`, else Open/Download (headless Chromium gets the fallback).
- Listings seen this session open at once, and the folders inside a shown listing are read ahead (≤ 12). The as-of copy is written in the background.
- Fake: `res.shouldKeepAlive = false` for every answer. Chromium silently re-sends a request whose reused keep-alive socket closes before any answer, so a `/__fake/drop` was counted twice, and the "4 drops → Failed" test passed by accident.

## Counts
- `pnpm build` pass; `pnpm lint` pass; `pnpm test` 230 passed (24 files; new `exif.test.ts`, `markdown.test.tsx`).
- `HOARD_FAKE_PORT=4328 pnpm e2e`: 193 passed, 1 skipped (ref), **2 failed**: `shell.spec.ts:66` in both projects. It expects `empty-state` on the Jolt tab (H1 placeholder era). ISSUES 17, Open. All 86 H5 e2e pass.

## Review r1 fixes (2026-12-14, Planner decisions)
- Must-fix 1: the preview type comes from a fixed extension list (png, jpg/jpeg, gif, webp), and the first bytes must sniff as one of these. The blob gets the sniffed type. SVG, HEIC and unknown types are download only. Text and Markdown blobs are `text/plain`; others are `application/octet-stream`. The server's mime is never used. PDF is framed only if the bytes start with `%PDF-`.
- Must-fix 2: Copy reads `GET /jolt/clips/{id}` (zod `ClipText`, openapi, fake; Draft, A) through a promised `ClipboardItem` (falls back to `writeText`). Masked clips are never fetched. **ISSUES 18**: Lydia's `openapi.test.ts` "no path outside the SPEC table" now fails (1 of 250) until `/jolt/clips/{}` is added to its table.
- Must-fix 3: PNG drops eXIf/tEXt/zTXt/iTXt. WebP drops EXIF and "XMP " (VP8X flags and RIFF size fixed). Rows say "Location removed" only when stripping succeeded. **HEIC is sent with its location**, with a visible "Location not removed (HEIC)" note (**ISSUES 19**, for Grant). TIFF, AVIF, GIF and SVG are refused.
- Must-fix 4 (fails closed): the JPEG Exif is checked strictly first: every offset and count, and no duplicate GPS pointer. Then GPS and IFD1 (with the thumbnail bytes) are zeroed. If any check fails, the segment is **replaced by a minimal Exif with only Orientation and DateTimeOriginal** (dropped if neither can be read). Every XMP (main and extended), other APP1 and APP13 is dropped. A broken marker structure is not sent.
- Nits:
  - The fake now sends `X-Content-Type-Options: nosniff`, `Content-Disposition: attachment` and `CSP: sandbox` on file downloads (also in openapi).
  - The page CSP is `object-src 'none'; base-uri 'none'`. `frame-src` is left open for H7 ports.
  - Inline Markdown is parsed only for blocks of 4000 characters or less.
  - Markdown over 1 MB is shown as plain text.
  - Files of the "none" kind and files over 25 MB are not loaded for a preview.
  - Odd names (`.`, `..`, `/`, `\`, control characters) are filtered from listings and refused by the fake's archive.
  - Upload names are sanitised, and rows show the server's final name.
  - Prefetch covers folders only, and is skipped on cellular or save-data.
  - The separate preview origin is noted in PLAN "Later".
- New tests: `src/jolt/exif-r1.test.ts`, `files-r1.test.ts`, `markdown-r1.test.tsx`, `e2e/h5r1-coder.spec.ts` (7).
- Counts: build and lint pass. `pnpm test` 249 of 250 (ISSUES 18). The H5, h5r1 and shell e2e specs, both projects: 116 passed. The full e2e suite was not run (Planner).
