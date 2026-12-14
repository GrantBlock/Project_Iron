# NT06 review r1 (Farengar)

Branch `netting/NT06-shared-store` @ bbd32fc. `pnpm install && pnpm test && pnpm build`: 643/643 pass (34 files), build green. Reviewed `core/src/files/{store,paths,db}.ts`, `adapters/disk.ts`, `server.ts` against NT06 ticket, TEST-CONTRACT NT06, SPEC 2.5/3.2/4, NA6/NA15, the build report and ISSUES rows 10 and 12.

**Verdict: CHANGES (2 blocking).**

## Blocking

**B1. Downloads are served inline with an active-content type and no `nosniff`.** `GET /files/:id` sets `Content-Type` from the file extension (`mimeOf`: `html` -> `text/html`, `svg` -> `image/svg+xml`) with no `X-Content-Type-Options: nosniff`, no `Content-Disposition`, no CSP. A user-uploaded `.html`/`.svg` runs as script on the core origin when opened in a browser (the Browser/hub device). Fix: add `X-Content-Type-Options: nosniff` on every download; send `Content-Disposition: attachment` (or `Content-Security-Policy: sandbox`) for `text/html` and `image/svg+xml`, or serve them as `application/octet-stream`. Add a test.

**B2. Abandoned uploads are never cleaned up, and open uploads are not counted against quota.** `maintenance()` only purges Trash. An `open` upload and its parts under `.netting/uploads/<id>` live forever. Quota is checked per upload at `POST /uploads` and again at complete, but part bytes are written with no reservation, so one user can open many uploads (each at most the quota) and fill the host disk with parts. Fix: in `maintenance()` delete uploads in state `open` older than an (A) TTL (suggest 24 h, by `created_at` and the injected clock): rm the dir, delete the row (or set `failed`). Also count open uploads' declared size in the `POST /uploads` quota check, or cap open uploads per user (A). Record the TTL in ISSUES. Add a test with the fake clock.

## Checked, no finding
- **Traversal / symlink:** bytes are stored by `randomUUID` item id and version under `shared/<userId>/.netting/objects/`; user paths are DB metadata only, never joined onto the filesystem. Upload parts are keyed by upload id plus a numeric `n` (`/^\d{1,6}$/`). `userRoot` rejects ids outside `[A-Za-z0-9_-]`. Move, copy, create, by-path, list and upload `targetPath` all go through `checkPath` (`..`, empty segment, leading `/`, `\`, drive letter, NUL, control chars, `%2e/%2f/%5c/%00`). No symlink is ever followed or created from user input.
- **Atomic writes:** temp + `renameSync` for blobs and parts; assembled uploads are renamed into place (same filesystem).
- **If-Match race:** check and write are synchronous with no `await` between them, so two PUTs with the same version give one 200 and one 412 (also covered by `writes.test.ts` `Promise.all`). Upload complete is also synchronous (one winner).
- **Versions:** newest 10 kept, pruned rows and blobs deleted together; restore copies the blob as a new version.
- **Trash:** 30 days from the injected clock, `expires_ms <= now` purged, bytes and version rows removed, hourly timer unref'd and stopped on close.
- **Uploads:** part number 1..count, every part exactly 5 MiB except the last (exact remainder), so total equals the declared size; SHA-256 computed over the assembled bytes and compared to both the request and the declared hash; mismatch leaves no item. Complete is idempotent.
- **Quota:** per user, checked before write on create, PUT, copy, restore-version and upload; Trash counts, old versions do not (contract).
- **Range:** `bytes=a-b`, `a-`, `-n` handled; `-0`, `a>=size`, `b<a` give 416 with `Content-Range: bytes */size`; suffix longer than the file clamps; multi-range and malformed values fall back to 200.
- **Isolation:** every query is scoped by `user_id`; foreign ids, uploads, Trash and versions give 404.
- **Events:** `file.changed|deleted|restored` on the `files` topic, per user, nothing on rejected writes.
- **Secrets / hosts:** none in the diff. `adapters/disk.ts` is a plain `statfsSync` reader with a fake-friendly interface.

## Non-blocking (nits)
- N1: no `fsync` of temp file or directory before rename; a power loss can leave a zero-length blob under the final name. Worth doing for the data disk (A).
- N2: a Trash entry past `expiresAt` can still be restored until the next hourly tick; return 404 once expired.
- N3: multi-step writes (move, trash, new version, complete) are not wrapped in a DB transaction; a crash mid-way leaves a blob without a row or a half-moved folder. Orphan blobs are never swept.
- N4: `GET /files/:id` reads the whole blob into memory (`readFileSync`) before slicing the Range; a missing blob gives a 500. Stream with `createReadStream({start,end})`.
- N5: old versions (up to 10x) are on disk but outside quota; fine per contract, note it for the Storage tab.
- N6: `GET /versions` and `GET /trash` require `files:write`; the contract text says `files:read` for GETs. Pick one and record it.
- N7: `localDisk` returns `total: 0, mirror: "ok"` when `statfs` fails; that hides a failing disk as green. Prefer `degraded`.
- N8: `uploadId` in the create body is accepted and ignored. Implicit parent folders and moved children emit no events.
- N9: `Idempotency-Key` returns the prior item even when the path differs from the new request.
- N10: the 20 MiB `bodyLimit` on the raw parser also applies to `PUT /files/:id`; larger files must use uploads. State that in the API notes.
