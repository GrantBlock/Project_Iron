# H2 build report — Hrongar (Coder, Team A), 2026-12-14

Branch `hoard/H2-client`. Ticket `tickets/H2.md`, contract `app/TEST-CONTRACT.md` "H2 test contract". No acceptance test edited.

## What was built
- `packages/netting-api/src/index.ts`: zod 4 schemas for the data model (Device, NodeStatus, FileEntry, Clip, FragSession, FragItem, MobilePort, Health, ApiError, Scope), `Page(schema)`, the 11-event `SseEvent` union and `SseEventTypes`, plus request/response bodies of every SPEC row (pair, file save/create, clip create, notes/messages, uploads, port open).
- `packages/netting-api/openapi.yaml`: hand-written OpenAPI 3.1, the 22 SPEC paths (Run 1 rows incl. Stretch `POST /jolt/clips`), bearer scheme, `Idempotency-Key` on every POST, `If-Match`/412/428 on `PUT /jolt/files/{id}`, ETag + 304 on lists, `Last-Event-ID` + `text/event-stream` on `/events`.
- `packages/netting-client/src/`: `core.ts` (auth header, retry of network/502/503/504 with backoff, 401/403 never retried, 401 → `revoked`, every call refused locally until `setToken`, flat `NettingError` with no cause/URL/headers/token), `backoff.ts` (equal jitter, 1 s → 60 s), `events.ts` (fetch-based SSE parser, `Last-Event-ID`, duplicate drop, backoff reconnect), `cache.ts` (as-of stamps, ETag/304, body LRU 100 MB), `outbox.ts` (persisted, ordered, single-flight flush, replay loop), `upload.ts` (5 MB parts, SHA-256 via `crypto.subtle`, resume from storage with a key), `storage.ts` (memory adapter).
- App: `src/client/` (IndexedDB storage, database `hoard`, memory fallback; `getClient()` singleton on the page origin, no token, so no API request); `__hoard.state()` gains `connection` (`unknown`) and `outbox.pending`. UI unchanged (status-dot labels for the other states only).
- Fake: `api.mjs` pipeline (log → faults → auth → idempotency → route), `faults.mjs`, `fixtures.mjs` (invented seeds, `FAKE_TOKEN`), one route module per area (`devices`, `nodes`, `events`, `jolt`, `frag`, `uploads`, `ports`, `lists`), all `/__fake/*` controls of the contract, flat `{ code, message }` errors.
- Wiring: `zod@^4.6.7` (same major as Distill), `aliases.ts` in `vite.config.ts`, `tsconfig` `paths` + package `include`, `pnpm lint` also lints `../packages` with `no-restricted-globals` for DOM names.

## Decisions (A)
- Concurrent `flush()` calls share the running pass: the second resolves after it with `sent: 0` (the contract test needs `x.sent + y.sent = 1`).
- Outbox: a non-auth 4xx keeps the item like a network failure (attempts + 1, backoff); H8 decides conflicts.
- Locally refused calls: `revoked` has status 401; with no token, `no_token` status 0. Both count as `blocked: "auth"`.
- Keyed upload progress stays in storage after completion (so a replay whose `place` step failed does not re-send parts); the outbox deletes it when the item is confirmed.
- SSE: a first connect gets live events only; a non-retryable 4xx on the stream closes it. Malformed or unknown events are skipped.
- Fake: wrong/used pairing code is 400 `invalid_code` (not 401, so it does not count for fail2ban); idempotent answers stored for status < 500; parts PUT need no key. Notes, clips and file changes also emit their SSE events; messages answer with a canned reply (no AI).
- The 1 MB "mid-body" drop cuts at the end of a smaller body.
- Lint for packages runs from the parent folder (`eslint -c app/eslint.config.js packages`): ESLint 10 ignores files outside the config's folder.

## Counts
- `pnpm build`: pass (JS 271 kB, 84 kB gzip; zod adds most of the growth). `pnpm lint`: pass, 0 problems.
- `pnpm test`: 178 passed (15 files): netting-api schemas 50, openapi 28; netting-client auth 15, backoff 9, cache 11, events 7, fake 12, outbox 15, soak 1, upload 7; app H1 22, h2-hook 1. Five repeat runs green.
- `pnpm e2e`: 35 passed, 1 skipped (ref, phone-390 only by design), incl. `client.spec.ts` 3 × 2.
- ISSUES 11 (Open): `fake.test.ts` has two type errors, excluded from `tsc` only; fix proposed for the Tester.

## Review r1 fixes (2026-12-14)
- Must-fix 1: each SSE subscription keeps its own last id (a late subscriber starts live).
- Must-fix 2 (Planner decision): a non-auth 4xx other than 408/425/429 marks the item `rejected` (persisted with `{ status, code, conflict }`, 412 = `conflict: true` until H8, A), skipped so the queue drains; `outbox.rejectedCount`, `outbox.discard(id)`; `__hoard.state().outbox` = `{ pending, rejected }`.
- Must-fix 3 (Planner decision): 404/410 (or 422 `incomplete`/`checksum_mismatch`) for a known upload restarts it from part 1 with a new id (keys `<key>:g<n>:create|complete`; outbox `:place` key unchanged), at most 2 restarts, then `upload_lost`. The fake stores only 2xx answers against idempotency keys.
- Must-fix 4 (Planner decision): `request` requires a `schema` (or `as: "text" | "bytes" | "none"`); outbox note/clip/md-save/place and part PUT are zod-checked; a 2xx with the wrong shape is retried by the outbox like a network failure.
- Should-fix 5: 408/425/429 are retried (requests and SSE); 429/503 honour a numeric `Retry-After` (capped at 60 s; HTTP-date ignored, A).
- Should-fix 6: `stop(); start()` chains a new replay loop after the old one unwinds.
- Nits done: 7 (non-numeric ids never dropped as duplicates), 8 (BOM, trailing CR flushed at end, `retry:` ignored, documented), 10 (cache wiped on `revoked`), 11 (index written before evicted bodies are deleted), 12 (`forgetUpload` exported, documented), 13 (`partCount` checked against the size), 15 (openapi `required` lists compared with zod, in my test file).
- Not done: nit 9 (reset backoff only after an event) contradicts Lydia's `events.test.ts` (expects 1 s after an open with no event); nit 14 (mask `authorization` in the fake log) contradicts `auth.test.ts`/`fake.test.ts`, which read it; nit 11 body key by `id + etag` waits for H5 (the `putBody(id)` API is the contract's); soak tightening is Lydia's file.
- Counts: `pnpm test` 202 passed (16 files; `review-r1.test.ts` 24 new). `pnpm e2e` 35 passed, 1 skipped. Lint and build pass.
