# NT08 build (Hrongar)

- Branch `netting/NT08-sessions`: merged `origin/netting/run` (NT01-05, 09, 13, NT04) and `origin/netting/NT06-shared-store`. `server.ts` conflicts combined (files store + devices + AI router); md files keep both sides.
- New: `core/src/sessions/store.ts` (routes, SQLite tables `sessions`, `session_idempotency`); `packages/netting-api/src/sessions.ts` (`FragSessionBody`, `ShatterSessionBody`, exported from index). Registration: 4 lines in `server.ts`.
- `core/src/ai/router.ts` gains an in-process `run()`/`hasConfig()` (same per-user queue and request log) used by `POST /sessions/{id}/messages` (action `frag.ask`, app `hoard`).
- Build choices (A): ids `ses-<uuid>`; offset cursor; `limit` default 50, max 200; merge change times kept per field and per item in the row; on AI failure no assistant message is stored and `frag.done.payload.error` is a fixed text; messages returns 202 `{ messageId, userMessageId, version }`.
- Tests: all 44 NT08 tests pass; `pnpm build` green. `pnpm test`: 6 failures, all in `core/test/files/r2.test.ts` (NT06 r2, not yet built on the NT06 branch; not NT08).
- Not done: `openapi.yaml` components for the two body schemas (no test checks them).

## r2 (review r1 B1-B3, Lydia's `r2.test.ts`)

- Merged `origin/netting/run` again (NT01-07, 09, 10, 13-15). `server.ts`: every registration from both sides; `files/store.ts`, `adapters/disk.ts`, `reports/NT06-build.md` from netting/run; duplicate NT06 r2 block in TEST-CONTRACT dropped.
- B1: PUT needs `messages`, `notes`, `shots` deep-equal to the stored ones, else 409 `append_only` (no change, removal, reorder or addition; items only via `/items`).
- B2 (A): item text max 64 KB, body max 5 MB -> 413 `body_too_large` on create, PUT, merge, append; route `bodyLimit` 6 MB. An append needs 64 KB headroom, so a full session refuses small appends too (the test's "still full").
- B3 (A): `image`, `dataUrl`, `localImagePath` refused at any depth of Frag and Shatter bodies (zod refine in `@netting/api`); Frag messages and notes strict.
- Non-blocking: `changedAt` over 5 min ahead clamped to now; merge skips `__proto__` and body `ownerDevice`, reads change times with `Object.hasOwn`; `frag.delta` is live only (new `live` flag on `events.publish`: id reserved, row deleted); `frag.done` is `{ sessionId, messageId, version }`.
- Tests: 1084 pass, 16 todo, 1 fail: `crud.test.ts` line 210 still expects 400 (r2 says 409); ISSUES 31. `pnpm build` green.
