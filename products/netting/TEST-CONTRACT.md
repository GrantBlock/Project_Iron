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

## NT05 (Lydia, tests first; Hrongar implements, never edits these tests)

Tests: `core/test/events/feed.test.ts`; `helpers.ts` there opens a real streaming `fetch` against `core.listen()` (port 0) because `inject` cannot stream SSE, and reuses the NT03 fakes, `addUser` and `pairDevice`. Fixtures are synthetic. Depends on NT03 auth and revoke.

- **In-process publisher:** `core.events.publish({ topic, type, userId, subject: { kind, id }, payload }): FeedEvent` on the object `createCore` returns. It returns `FeedEvent { id, topic, type, at, userId, subject, payload }` (SPEC 4): `id` a **string of decimal digits, strictly increasing** (compared with `BigInt`), global per core; `at` ISO from the injected `clock`. Synchronous from the caller's view: when it returns the event is stored. Always available (no test hook needed); later tickets call it.
- **`createCore` options added** (optional, backward compatible): `sseHeartbeatMs?: number` (default 15000, must be <= 25000); `eventRetention?: { maxEvents?: number }` (default 1000).
- **Stream:** `GET /api/v1/events?topics=a,b` with `Authorization: Bearer`; 401 as everywhere (no or unknown token, revoked device). Topics are the SPEC 3.2 table (`devices files clips sessions ports runs speech remote core`). Unknown or missing/empty topic: 400 `{ code, message }`. Success: 200 `content-type: text/event-stream`, then frames `id: <id>\nevent: <type>\ndata: <FeedEvent JSON>\n\n`. Only subscribed topics, only the token's own user (`userId`), live events within 1 s.
- **Resume:** `Last-Event-ID: <id>` back-fills every stored event with id greater than it, for the subscribed topics and the user, in id order, then goes live with no gap and no duplicate (events published during the back-fill are delivered once, in order). `Last-Event-ID: 0` means from the start of the retained backlog. A non-numeric value is 400 (A). Ids stay monotonic after a restart on the same `dataDir`, so the backlog is persisted (A: a SQLite table).
- **Retention (A):** the newest 1000 events per core are kept (count based, not 24 h); older ones are dropped and a resume from before the window gets only what is kept.
- **Heartbeat:** a comment frame (`: ping\n\n`) every `sseHeartbeatMs`, never carrying an `id:`.
- **Revoke (A, needs NT03):** `DELETE /devices/{id}` closes that device's open streams within 5 s; other devices' streams stay open.
- **Not tested here:** the agent-link WebSocket, the Agent-local streams (`clips`, `core`), per-topic scope checks (A: any `status` token may subscribe to any topic), event producers other than the test publisher.

### NT05 r2 (review r1: B1, N1; Lydia)

Tests: `core/test/events/events-r2.test.ts`.

- **Name the Coder provides:** `core.events.openStreams(): number` on the object `createCore` returns, the count of currently open SSE streams (subscriptions). Always available. The test also relies on `sseHeartbeatMs` being honoured at small values (>= 10).
- **B1:** `Last-Event-ID` is a decimal integer in `0..9223372036854775807` (2^63-1). A larger value (e.g. `9999999999999999999`) is 400 `{ code, message }`, JSON, not `text/event-stream`, decided before `hijack()`/`writeHead(200)` and before any timer is created. After such requests `openStreams()` is 0 and stays 0 over several heartbeat periods (no leaked timer or stream). `9223372036854775807` itself is 200; on client disconnect `openStreams()` returns to 0 within 1 s.
- **N1 (A):** a `Last-Event-ID` greater than the newest stored id is treated as "from now": 200, nothing back-filled, and events published afterwards are delivered in order (the server clamps the cursor to the current max id).
