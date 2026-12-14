# NT02 build report (Hrongar, Coder)

**Branch:** `netting/NT02-contract` (Lydia's tests at 2125b14, `origin/netting/run` merged; TEST-CONTRACT conflict resolved keeping NT01 from netting/run plus Lydia's NT02 section).

## What
- `packages/netting-api` (`@netting/api`, Apache-2.0): zod models of SPEC §4 (`src/schemas.ts`), the 111-call `endpoints` table with scope and response model (`src/endpoints.ts`), and `openapi.yaml` (OpenAPI 3.1, block style, bearer scheme, `If-Match` + 412 on PUTs, `Idempotency-Key` on POSTs, `cursor`/`limit` on lists, components for every model). The YAML's first draft was produced once from the zod models and the table with a throwaway script (not committed); it is maintained by hand from here.
- `packages/netting-client` (`@netting/client`, Apache-2.0): `createClient` (injected fetch and storage, DOM-free), Bearer auth with token in memory only and redacted from errors, `revoked` signal, equal-jitter backoff (1 s to 60 s) for network errors and 502/503/504, Idempotency-Key on every POST (stable across retries), local `missing_if_match` on PUT, `ConflictError` on 412, SSE over fetch with `Last-Event-ID` resume, duplicate drop, per-subscription last id. Started from Hoard's draft (copied; Hoard untouched); cache, outbox and upload helper left out per contract.
- Workspace: `products/netting/pnpm-workspace.yaml` and root `vitest.config.ts` list both packages; each package's `vitest.config.ts` allows Vite to serve the repo root (`server.fs.allow: ["../.."]`), needed because the packages sit outside `products/netting`.

## Tests (`pnpm install && pnpm test && pnpm build` in `products/netting`)
- 520 passed / 520, 22 files: netting-api 460 (schemas, openapi, 8 contract suites), netting-client 48, NT01 12 (core 6, agent 1, app 2, root 3) still green. Three repeat runs stable.
- `pnpm build`: all 5 workspace packages pass `tsc --noEmit` (tests included); app `vite build` OK.
- No test file edited; no test found wrong.

## (A) items
- Equal-jitter backoff; `Upload.state` open/complete/failed; `AiRequest.status` running/ok/error; `FeedEvent.id` decimal and monotonic (duplicates dropped by numeric compare).
- Endpoint scopes as TEST-CONTRACT, plus ISSUES 7: `PUT /nodes/{id}/roots` = `status`, `GET /events` = `none`.
- `FeedEvent.topic` is an enum of the SPEC 3.2 topics; `type` a free string.
- zod 4 API via `zod/v4` of zod 3.25 (already in the lockfile).
