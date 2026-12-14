# NT07 build — Clips (Hrongar)

**Result:** NT07 tests 27/27; full suite 678/678; `pnpm build` green. Lydia's tests not edited.

## What
- `core/src/clips/clips.ts`: `POST /pins` (one `clips.pull`, clean only, 403 `not_clean`), `POST /pins/text` (core filter), `GET /pins`, `GET /pins/{id}/blob`, `DELETE /pins/{id}` (204), `GET /nodes/{id}/clips` (whitelisted metadata; no content/contentBase64/blobRef; no preview unless clean), `POST /nodes/{id}/clips/{clipId}/pull` (content once, never stored). Events `clip.pinned`/`clip.unpinned` on `clips` with `{ id, clipId }` only.
- `core/src/clips/filter.ts` + `jolt-filter/`: copy of `@netting/clip-filter` (Apache-2.0, notice kept).
- `devices/registry.ts`: exports `relay` and `RelayResult` (2 lines). `server.ts`: 3 registration lines.
- Merged `netting/NT04-devices` (conflicts with the NT05 squash resolved keeping both sides; ISSUES NT04 row renumbered 16).

## Notes (A)
See `ISSUES.md` row 17 (storage in SQLite, 404/502/504 mapping); copied filter keeps its Apache-2.0 header (Planner, A).
