# NT07 review r1 (Farengar)

**Verdict: PASS**

Branch `netting/NT07-clips` at a7dcddf. Clean worktree: `pnpm install`, `pnpm test` (35 files, 678 tests passed), `pnpm build` green. Read `core/src/clips/**` and the `devices/registry.ts` change against NT07.md, TEST-CONTRACT NT07, SPEC 2.4, 3.2 Clips, 4, HANDOFF NA7, the build report and ISSUES 17.

## Checks
- **Core re-checks the filter:** `cleanBytes` requires the agent's `filter.status === "clean"` (missing = not clean) and, for text and markdown, runs core's own `filterClip` on the content; masked there gives 403 `not_clean`. Used by both pin and pull. Image and file bytes cannot be pattern-scanned, so for them core relies on the agent status (see nit 2).
- **Relayed listing:** `metadata()` is a whitelist (id, deviceId, sourceApp, capturedAt, type, preview, size, sha256, filter). `content`, `contentBase64`, `blobRef` never pass; `preview` is `""` unless the filter is clean; non-clean entries stay as stubs.
- **Pull never persisted:** pull returns the clip and writes nothing (no DB write, no pin, no event). Logger is off (`Fastify({ logger: false })`), the error handler returns fixed messages and never echoes bodies. The only stored content is the pin body in SQLite (A, ISSUES 17), which is the specified pin storage.
- **Events:** `clip.pinned` and `clip.unpinned` carry `{ id, clipId }` only, topic `clips`, `userId` = owner. Nothing is published on refusal or pull.
- **Per-user isolation:** `ownDevice` requires `devices.user_id = caller` and not revoked, so another user's or unknown device is 404, before any relay. `getPin` filters by `user_id`, so blob, delete and list cannot cross users. `GET /pins` lists only the caller's pins.
- **Scope:** `need()` gives 401 without a token and 403 without `clips` on every route, before any command is sent.
- **Vendored filter:** all five files diff against `products/jolt/clip-filter/src/*` as one added comment line each (the attribution, Apache-2.0 URL, "Edit there first"). Line 1 is `// SPDX-License-Identifier: Apache-2.0` in all five. Everything else in `clips/` is AGPL-3.0-only. `products/jolt` is untouched.
- **registry.ts:** exports `relay` and `RelayResult` only (2 lines).
- **Text pin:** 1 MiB cap (A) and core filter before store; 400 for empty text.

## Blocking
None.

## Nits (follow-ups, not blocking)
1. **`GET /pins/{id}/blob` headers:** no `X-Content-Type-Options: nosniff` and no `Content-Disposition: attachment`. The type is fixed by core (`text/plain; charset=utf-8` or `application/octet-stream`), so the risk is low, but add both, as already noted for `fs/file` in ISSUES 18.
2. **Image and file pins:** core cannot scan bytes, so it trusts the agent's `filter.status` and does not re-check `sourceApp` against the denylist, nor compare the decoded byte length with the agent's `size`. Add a `filterClip({ type, size: bytes.length, sourceApp })` call (size and denylist only) and a decoded-size check.
3. **Size caps are implicit for device pins and pulls:** only `POST /pins/text` has an explicit cap (1 MiB). Pulled and pinned content is bounded by the 1 MiB agent-link frame (`MAX_FRAME_BYTES`, A), i.e. about 768 KB decoded for images and files. Make this an explicit named cap with a 413 or 400 so it does not silently depend on the frame size, and note it in ISSUES 17.
4. **Deleted pins** leave the body in SQLite free pages and WAL until a checkpoint. Consider `PRAGMA secure_delete=ON` (SPEC "Never syncs" 3 concerns unpinned content).
5. `GET /pins` returns every pin with inline text content and no paging (contract excludes paging); fine for now.
6. No `LICENSE` file for the vendored Apache-2.0 code (none in `products/jolt/clip-filter` either); attribution is in the headers only.
