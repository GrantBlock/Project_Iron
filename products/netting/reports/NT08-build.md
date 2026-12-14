# NT08 build (Hrongar)

- Branch `netting/NT08-sessions`: merged `origin/netting/run` (NT01-05, 09, 13, NT04) and `origin/netting/NT06-shared-store`. `server.ts` conflicts combined (files store + devices + AI router); md files keep both sides.
- New: `core/src/sessions/store.ts` (routes, SQLite tables `sessions`, `session_idempotency`); `packages/netting-api/src/sessions.ts` (`FragSessionBody`, `ShatterSessionBody`, exported from index). Registration: 4 lines in `server.ts`.
- `core/src/ai/router.ts` gains an in-process `run()`/`hasConfig()` (same per-user queue and request log) used by `POST /sessions/{id}/messages` (action `frag.ask`, app `hoard`).
- Build choices (A): ids `ses-<uuid>`; offset cursor; `limit` default 50, max 200; merge change times kept per field and per item in the row; on AI failure no assistant message is stored and `frag.done.payload.error` is a fixed text; messages returns 202 `{ messageId, userMessageId, version }`.
- Tests: all 44 NT08 tests pass; `pnpm build` green. `pnpm test`: 6 failures, all in `core/test/files/r2.test.ts` (NT06 r2, not yet built on the NT06 branch; not NT08).
- Not done: `openapi.yaml` components for the two body schemas (no test checks them).
