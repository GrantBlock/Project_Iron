# H5 review r1 (Farengar, Reviewer, Team A), 2026-12-14

Branch `hoard/H5-jolt` vs `hoard/run`. **Verdict: CHANGES.** Four Must-fix items, one of them a real token-theft path.

Run here: `pnpm lint` pass; `pnpm test` 230 pass; `pnpm build` pass; e2e `h5-files`, `h5-preview`, `h5-clipboard`, `shell` (80 pass) and `h5-upload` (22 pass), `HOARD_FAKE_PORT=4328`. Lane OK (only `products/hoard`). The tests are not weakened. The `shell.spec.ts` change matches the Planner's ISSUES 17 resolution. The `h3r1-coder.spec.ts` change is a port fix only. No secrets found.

## Must-fix

1. **An image preview can run script in the app's origin and read the device token.** `src/jolt/files.ts` `blobType()` gives an image blob the **server's `f.mime`** whenever it starts with `image/`. `viewKind()` only excludes the exact string `image/svg+xml`. So:
   - a file named `x.png` whose mime is `image/svg+xml` (or `image/svg+xml; charset=utf-8`, which passes the exact-match check) becomes a `blob:` SVG typed `image/svg+xml`. It shows in an `<img>`, where scripts do not run.
   - "Open image in new tab" (long-press on a phone, or desktop) navigates top-level to that same-origin blob. Its script runs with the app's origin and can read IndexedDB `hoard/kv` `device/token` (`pairing/session.ts`).
   - Fix: never use server mime for the blob type. Map the extension to a fixed allowlist (png, jpeg, gif, webp, avif, bmp, heic) and sniff magic bytes. Anything else goes to "none" with Download only. Also compare `mime` after stripping parameters and lowercasing. Add an e2e/unit test: `x.png` + `image/svg+xml` + `<svg onload=...>` gives a blob of type `image/png`, or no preview.
2. **Copying a clip copies the truncated `preview`.** `ClipRow.copy` writes `c.text`, which is `Clip.preview`. The fake itself cuts phone-posted clips to 200 characters (`jolt.mjs` POST /jolt/clips: `preview: b.body.slice(0,200)`). A longer clip is silently copied cut short. This is a contract gap (the TEST-CONTRACT "decided" line says preview is the full text). Needs a Planner/Lydia decision recorded in ISSUES: a full-text field or a `GET /jolt/clips/{id}`, or a `truncated` flag with the row showing "Preview only" and Copy fetching the body. Do not ship Copy as silent truncation.
3. **"Location removed" is claimed for every photo, but only JPEG is stripped.** `UploadScreen` always shows `upload-location-note` "Location removed · date, camera…". For HEIC the row later says "HEIC sent as is", which contradicts the banner. PNG (eXIf chunk), WebP (EXIF chunk), AVIF and TIFF are sent untouched and unflagged. Fix: make the banner conditional ("Location removed from JPEG photos; other formats are sent as they are"), and put the per-file note on every non-JPEG, not only HEIC. Better: strip PNG eXIf and WebP EXIF (small chunk edits), or refuse them with a clear message. Record the HEIC choice (A) in the build report as "not removed", not "removed".
4. **EXIF stripping does not fail closed.** `exif.ts stripTiff`:
   - If the GPS IFD offset is valid but `n` is too large (`ok(gps, 2+n*12)` false), or a value's `count*size` is out of range, the zeroing is skipped. The pointer is still removed and the GPS bytes stay in the file, unreachable by pointer but present in a byte scan. Throw `ExifError` instead.
   - Extended XMP (`http://ns.adobe.com/xmp/extension/` APP1 segments) is not dropped, and an XMP that holds the location outside "gps" text is kept (for example `photoshop:City`, `Iptc4xmpExt:LocationShown`). At least drop extension segments whenever the main XMP is dropped; consider dropping XMP location fields too.
   - IFD1 (thumbnail) is not scanned. An embedded thumbnail JPEG with its own Exif/GPS is kept. Handle or throw.
   - Add unit tests for each case.
   - Checked and correct: the offset shifting (entries and next-IFD offset move up 12 bytes; length unchanged), zeroing of out-of-line values and the GPS IFD, both byte orders, single-entry IFD0, and picture bytes from SOS on. A damaged JPEG throws and is not sent.

## Nits

1. **Large and unviewable files are read fully into memory.** `PreviewScreen` calls `fileBytes()` for every file, including "none" kinds (CAD, video, zip) just to show "No preview" and enable Download. The Markdown and text views also have no size cap. Add a cap: above about 25 MB, or for "none", skip the load and show only Download (streaming). Above about 1 MB, show Markdown as plain text.
2. **Markdown renderer cost.** `inline()` rescans from each `**`/`__`/`[` to the end of the paragraph (`[\s\S]*?\S`), which is quadratic on a hostile one-paragraph file (e.g. 100 KB of `**a`) and can freeze the tab. Cap the paragraph length for inline parsing, or use a bounded scan. Otherwise the renderer is sound:
   - it builds React elements and never uses `dangerouslySetInnerHTML`;
   - raw HTML shows as text;
   - the `href` allowlist is `^(https?://|mailto:)` and everything else stays text, so `javascript:`, `data:` and `JaVa…` variants, and leading-space or tab variants, never become links;
   - there are no `<img>`, so `![x](url)` becomes a plain link;
   - the `href` goes through React, so attribute injection by `"` is not possible;
   - links carry `rel="noopener noreferrer"`.
   Add `javascript:` case/whitespace variants, a `![](http://x)` case and an attribute-quote case to `markdown.test.tsx`.
3. **PDF frame (flagged as asked).** `<iframe src=blob:…>` is not sandboxed, but it is only reachable when `blobType` is forced to `application/pdf`, so a file named `.pdf` holding HTML is not parsed as HTML. Same origin as the app, so the risk is the browser's PDF viewer only. Do **not** add `sandbox` (Chromium blocks its PDF viewer in sandboxed frames). Instead check the `%PDF-` magic before framing, else use the fallback. Add a CSP in `index.html` (`object-src 'none'; base-uri 'none'; frame-src blob:`; none exists today). Real isolation is a separate origin; record it in PLAN as a later item. "Open PDF" (`target=_blank` to a blob) is the same case. Contract: the fake's `GET /jolt/files/:id` sends only `content-type`. Have the fake and the OpenAPI doc send `X-Content-Type-Options: nosniff`, `Content-Disposition: attachment; filename*=…`, `Content-Security-Policy: sandbox` so a future navigation to the API URL is safe.
4. **File names and paths.** Names render as React text; `data-name` is an attribute, which is safe. Entries inside `.jolt`/`.zip` are listed by the server and never extracted by the client, so there is no zip-slip on the phone. But the client does not reject odd names: `..`, `.`, names with `/`, `\` or NUL, and `a.download = file.name`. Add a filter in `listFolder` (skip or flag such entries). The fake's `/__fake/archive` only rejects `/`; reject `.`, `..` and `\` too, and add a test entry named `../evil.txt`. The folder-navigation paths come from the server and go back as an encoded `path` query; `/jolt/shared` in the fake does no filesystem access, so there is no traversal there.
5. **The fake's `shouldKeepAlive = false` (server.mjs).** Verdict: justified, but it hides a real client scenario.
   - SSE still works: `events.mjs` sets `connection: keep-alive` itself, which makes Node keep that socket open. No e2e exercises `file.changed` (see Nit 7), so this is unproven; the builder's full run passed.
   - It is not masking a client bug. It removes a Chromium behavior (silent re-send of a request on a closed reused socket) that a real phone will also show. So a part `PUT` or the `POST /jolt/files` can reach the server twice with the client counting one.
   - Add a test or fake control that delivers the same part `PUT` and the same `<key>:place` POST twice, and expects one file and the right checksum. Note the change in `TEST-CONTRACT` (other tickets share this fake).
6. **Upload rows.**
   - A name the server rejects (for example one with `/`) gives a "Retry" that cannot succeed. Sanitize the name before sending.
   - The row shows the picked name, not the final server name (`name (2).jpg`).
   - `prefetchChildren` lists up to 12 child folders and archives on every listing. On mobile data, and where listing an archive means unzipping server-side, limit it to folders and to Wi-Fi/online, or drop archives.
7. **Test strength.**
   - Masked clip: the secret is asserted absent from DOM and state only; add a scan of IndexedDB (`hoard/kv`) and `localStorage` after a reload, since the "never in the cache" claim is untested.
   - Exif: one unit fixture per byte order; the e2e fixture has a single GPS layout. Add the cases from Must-fix 4, plus an Exif + XMP together case.
   - No e2e for the `file.changed` re-read of the open folder (SSE).
   - No e2e for the search-in-archive or a failed place (4xx).
   - The PDF test accepts the fallback in headless, so the frame path is never executed.
   - Add a test for Must-fix 1.
8. `exif.ts`: `ascii()` uses `String.fromCharCode(...subarray)`; a 64 KB XMP is fine, but use `TextDecoder("latin1")` to avoid the spread limit. `stripTiff` handles only the last 0x8825 if the tag is duplicated; throw on duplicates.
