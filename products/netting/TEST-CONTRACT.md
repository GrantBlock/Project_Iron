# Test contract

## NT01 (Lydia, tests first; Hrongar implements, never edits these tests)

- **Workspace:** `products/netting/pnpm-workspace.yaml` lists `core`, `agent`, `app`. Root `package.json` has script `test` (`vitest run` across all packages); `build`, `lint` optional. Node 22, TypeScript, ESM. Test deps: vitest, jsdom, @testing-library/react.
- **core:** `core/src/server.ts` exports `createCore(opts: { dataDir: string; host?: string; port?: number; testHook?: boolean })` returning `{ app, listen(): Promise<{ url: string }>, close(): Promise<void> }` (Fastify 5).
  - `GET /api/v1/health` -> 200 JSON `{ ok: true, version: string, uptimeS: number }`.
  - `core/src/db.ts` exports `openDb(file)` (`node:sqlite`, returns a `DatabaseSync`). Starting core creates `<dataDir>/netting.db` with table `meta` (`key`, `value`) holding `schema_version`.
  - `GET /__netting/state` -> 200 only when `testHook: true`, else 404.
- **agent:** `agent/src/server.ts` exports `createAgent(opts: { port?: number; coreUrl: string })` returning `{ app, listen(): Promise<{ url: string }>, close() }`. `GET /api/v1/agent/status` -> `{ ok: true, version, core: "unknown" | "reachable" | "unreachable" }`. Binds 127.0.0.1 only; `listen().url` starts with `http://127.0.0.1:`.
- **app:** React + Vite. `app/src/App.tsx` default-exports a component rendering `data-testid="netting-shell"`. `app/electron/main.ts` exports pure `createMainWindowOptions()` returning an object with `title: "Netting"` (no top-level Electron import needed by the test).
- **SPDX:** first line of every `.ts`/`.tsx` under `core/` and `app/` is `// SPDX-License-Identifier: AGPL-3.0-only`; under `agent/` `// SPDX-License-Identifier: Apache-2.0` (node_modules, dist skipped; tests included).

## NT03 (Lydia, tests first; Hrongar implements, never edits these tests)

Tests: `core/test/identity/{users,pairing,tokens,revoke}.test.ts`; `helpers.ts` there holds the fakes. They use `createCore(...)`, `await core.listen()` (opens the db) and Fastify `app.inject`. Fixtures are synthetic (`[pc-1]`, `[member-1]`, `node-42`). NT03 builds on NT02: zod bodies come from `@netting/api` where it has them; paths are fixed under `/api/v1`.

- **`createCore` options the Coder adds** (all optional; `CoreOptions` stays backward compatible):
  - `bootstrapAdmin?: boolean`: on first start, creates one `admin` user and one `host`-less bootstrap device with every scope (incl. `admin`). Honoured only with `testHook: true`. `GET /__netting/bootstrap` (no `/api/v1`, no auth) -> 200 `{ userId, token }` with that device's plaintext token; 404 unless both `testHook` and `bootstrapAdmin` are true. Without the hook there is no way to get a first token (the real first-run flow is a later ticket (A)).
  - `adapters?: { headscale?: HeadscaleAdapter }`, with `interface HeadscaleAdapter { expireNode(nodeId: string): Promise<void> }` in `core/src/adapters/headscale.ts` (plus a default no-op fake there). The tests inject their own recording fake.
  - `clock?: { now(): number }` (ms since epoch). Every timestamp (`expiresAt`, `pairedAt`, `revokedAt`, `createdAt`, `lastUsedAt`) and the 10 min code expiry read it. Default `Date.now`. The brute-force delay uses real timers, not the clock.
- **Persistence:** SQLite tables `users`, `devices`, `device_tokens` (column `token_hash`), `pairing_codes` (column `code_hash`), created by `migrate`. Tokens and codes are stored as hashes only (e.g. SHA-256 hex): neither plaintext appears in any file of `dataDir` (db, -wal, -shm), and the hash column differs from the plaintext. State survives `close()` and a new `createCore` on the same `dataDir`.
- **Auth:** every `/api/v1` path except `GET /health` and `POST /devices/pair` needs `Authorization: Bearer <token>`. Missing or unknown token, or a revoked device's token, is 401 `{ code, message }` (checked before routing, so unknown paths are 401 too, not 404). A valid token without the needed scope or role is 403. Error bodies are exactly `{ code, message }` and never contain the presented token.
- **Calls** (shapes (A) where SPEC leaves them open):
  - `POST /users { name, role: "admin"|"member" }` (admin) -> 201 `User` (`id`, `name`, `role`); 400 bad body; 409 duplicate name. `GET /users` -> `Page` of users. `PATCH /users/{id} { name?, role? }` -> 200 user; 400 / 404. Never any hash in a body.
  - `POST /pairing-codes { kind: "pc"|"phone"|"browser", userId }` (admin) -> 201 `{ code, expiresAt }` (code at least 6 chars; `expiresAt` = now + 10 min); 400 bad kind, 404 unknown user.
  - `POST /devices/pair { code, name, kind, os, headscaleNodeId? }` (no token) -> 201 `{ deviceId, token (>= 32 chars), scopes }`. The code is single use and valid until `expiresAt` inclusive; expired, used and unknown codes all give the same 401 `{ code, message }`; bad body (missing or empty name, kind or os outside SPEC 4, `kind` differing from the code's kind) 400 and the code stays unused. Without `headscaleNodeId` the core makes one up.
  - **Brute force (SPEC 6):** after 5 wrong codes from one remote address, the next try returns 429 or answers 401 after >= 1 s. Other addresses are unaffected.
  - `GET /me` (`status`) -> `{ user, device }`. `GET /devices` (`status`) -> `Page` of `Device` (SPEC 4 fields; admin sees all, a member only their own (A)). `PATCH /devices/{id} { name?, scopes? }` (admin) -> 200 device, effective at once; bad scope 400, unknown id 404. `DELETE /devices/{id}` (admin) -> 200 or 204, 404 unknown or already revoked.
  - **Revoke:** that token gets 401 on every call at once (the tests allow 5 s); `headscale.expireNode(device.headscaleNodeId)` is called once; the device stays in `GET /devices` for admins with ISO `revokedAt`. If `expireNode` throws, the revoke still succeeds (A).
- **Default scopes (A):** all kinds `status`, never `admin`. `pc`: status, files:read, files:write, clips, sessions, ai, voice, schedules, remote, ports. `phone`: status, files:read, files:write, clips, sessions, ai, voice. `browser`: status, files:read, files:write, sessions, ai, voice. Members get no more than their kind's defaults.
- **Not tested here (later tickets):** closing the agent link on revoke (NA5's second half, NT05/agent link), the Headscale pre-auth key and QR for phones, the OS credential store, the Hoard H3 suite (NA4 "6 steps"; this ticket only covers the pairing calls).
- **(A) items:** all marked above; plus 401 (not 400) for a wrong code, and `GET /__netting/bootstrap` as the admin source.

## NT09 (Lydia, tests first; Hrongar implements, never edits these tests)

Tests: `core/test/ai/{actions-config,run}.test.ts`; `helpers.ts` there holds `FakeAiService` and `FakeSecrets`. Builds on NT03 (reuses `core/test/identity/helpers.ts`). Fixtures are synthetic; keys are `test-key-not-real-*`; tests never call a real AI service.

- **`createCore` options the Coder adds:** `adapters.ai?: AiAdapter` and `adapters.secrets?: SecretsAdapter`, `aiLog?: (entry) => void` (receives each log entry; default no-op/stdout).
  - `interface AiAdapter { run(req: { kind: "claude"|"openai"|"local"; model: string; endpoint?: string; apiKey: string; action: string; input: unknown; signal?: AbortSignal }): AsyncIterable<string> & { usage?: { tokensIn: number; tokensOut: number } }; test(cfg: { kind; model; endpoint?; apiKey }): Promise<{ ok: boolean; message?: string }> }`. Core reads `usage` after the iterable ends (A: real adapters set it; if absent, counts are omitted).
  - `interface SecretsAdapter { get(ref: string): Promise<string | undefined>; put(ref: string, value: string): Promise<void> }`. Core makes the `credentialRef` (opaque string) and keeps only that in SQLite; the key is never in any `dataDir` file.
- **Calls** (all under `/api/v1`, scope `ai`; 401 without a token, 403 without the scope):
  - `GET /ai/actions` -> `Page` or array of exactly the 8 SPEC 2.6 actions (strings or `{ action }`).
  - `PUT /ai/config { kind: "claude"|"openai"|"local", model, endpoint?, apiKey? }` -> 200 (A). Per user. Bad `kind`, missing `model`, non-string key, or an empty `apiKey` string -> 400. Omitting `apiKey` on update keeps the stored key.
  - `GET /ai/config` -> 200 `{ kind, model, endpoint?, credentialRef }`; never the key. With no config: 200 with no `kind`, or 404 (A).
  - `POST /ai/config/test {}` -> 200 `{ ok, message? }` straight from `adapter.test({ kind, model, endpoint?, apiKey })`; no config -> 409/412 `{ code: "ai_not_configured" }`.
  - `POST /ai/run { action, input, stream: true, app? }`: unknown/missing action 400; no config 409 or 412 `{ code: "ai_not_configured" }` (A); else 200 **chunked plain text** (`content-type: text/plain`, not SSE): the body is the adapter's chunks concatenated in order. Response header `x-request-id` (or `x-netting-request-id`). The call goes only to the caller's own user's config. `app` defaults to the action's prefix (A).
- **Queue:** at most 2 in flight per user; later requests wait (no error) and start when one ends; other users are not delayed.
- **Logging:** each request records `{ id, userId, deviceId, app, action, service, startedAt, endedAt, tokensIn?, tokensOut?, status: "ok"|"error" }` to `aiLog` and to `GET /__netting/ai-requests` (test hook only, 404 otherwise, returns array or `{ items }`). Prompt text, response text and keys never appear in the log, that route, error bodies or any `dataDir` file bytes.
- **Not tested here:** real Claude/OpenAI/local HTTP clients, cancel via `signal` (A), the hub AI tab, Agent route and offline CLI fallback (NA8 second half, later tickets).

