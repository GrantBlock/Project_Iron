# NT09 build — AI router (Hrongar)

**Result:** `pnpm test` 28 files / 582 tests green; `pnpm build` green.

## What was built
- `core/src/ai/adapters.ts`: `AiAdapter`, `SecretsAdapter` (TEST-CONTRACT NT09); defaults `noopAi()` (refuses) and `memorySecrets()` (A).
- `core/src/ai/queue.ts`: per-user FIFO limiter, 2 in flight; the 3rd waits, other users unaffected.
- `core/src/ai/router.ts`: `GET /ai/actions` (exactly the 8 SPEC 2.6 actions), `GET/PUT /ai/config` (per user; key only in the secrets adapter, SQLite keeps the opaque `credentialRef`; omitted `apiKey` keeps the key), `POST /ai/config/test`, `POST /ai/run` (chunked `text/plain`, `x-request-id`, `ai_not_configured` 409, 502 on service failure), request log `{id,userId,deviceId,app,action,service,startedAt,endedAt,tokensIn?,tokensOut?,status}` to `aiLog` and SQLite `ai_requests`, test hook `GET /__netting/ai-requests`. No bodies or keys in logs, errors or `dataDir`.
- `core/src/server.ts`: registration lines only; `@netting/api` added to core dependencies (`AiServiceConfig`).

## Open
- ISSUES 10: Lydia's test files need `vitest` imports and the `closeCores` re-export fix; core config works around both (globals; `test/ai` excluded from `tsc`). Revert the exclude when fixed.
- ISSUES 11: (A) choices. Real Claude/OpenAI/local clients, host secret store and cancel via `signal` are later tickets.
