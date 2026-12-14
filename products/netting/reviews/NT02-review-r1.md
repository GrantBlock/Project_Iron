# NT02 review r1 (Farengar, Reviewer)

Branch `netting/NT02-contract` at c5a9e76 vs `origin/netting/run`. Checked against `tickets/NT02.md`, `TEST-CONTRACT.md` NT02, `SPEC.md` 3-4, ISSUES row 7, `reports/NT02-build.md`.

**Verdict: PASS (no blocking items).** `pnpm install && pnpm test && pnpm build`: 520/520 tests (22 files), all packages `tsc --noEmit`, app build OK.

## Specific points
1. **`GET /events` scope `none`: not blocking.** In `openapi.yaml` the operation carries `security: [bearer]`; only `/devices/pair` and `/health` have `security: []`. So `none` means "no specific scope", not "unauthenticated", and the client sends Bearer on the stream. Core must still reject a missing or revoked token (NT03). Wording is misleading, see nit N1.
2. **`PUT /nodes/{id}/roots` = `status`: acceptable for the contract**, recorded as ISSUES 7 (A). Risk: any `status` token could change another device's roots unless core checks ownership. Carry to NT03/NT05: a core test that a non-owner, non-admin gets 403 (N2).
3. **zod via `zod/v4` of zod 3.25: fine for now.** Hoard's app pins `^4.6.7`; the subpath API is the same, and `^3.25.0` avoids a second install. Switch both packages to `zod ^4` when Hoard's Netting change run adopts these packages (N3).
4. **Client: all points verified in code.**
   - 401 and 403 are never retried; 401 fires `revoked` once, then calls are refused locally until `setToken`.
   - Token is kept in memory, sent only in the `authorization` header, and redacted (raw and URL-encoded) from server messages. Fetch errors are not copied.
   - `Idempotency-Key` on every POST, fresh per call and the same across retries.
   - PUT without `ifMatch` rejects locally; 412 gives `ConflictError` with `currentEtag`.
   - SSE sends `Last-Event-ID`, closes for good on 401/403, and drops duplicates.
   - Backoff is equal jitter, 1 s doubling to a 60 s cap (`backoff.ts`).
5. **Contract suites: adequate.** Eight suites cover every §3.3 "Now" row (sessions and PUT 412, `/agent/clips`, `/pins`, VNC, ports, run-events, `/ai/run`, `/files` 412, events topics, hoard renames), with 4xx `ApiError` cases and SSE `FeedEvent`. The runner also checks each call against `endpoints`. Each suite is short (about 10 calls); fine for Run 1.
6. **`openapi.yaml`:** 3.1.0, 94 paths and 111 operations (matches `endpoints`), no dangling `$ref`, bearer scheme, `If-Match` and 412 on PUTs, `Idempotency-Key` on creating POSTs.
7. **Licence and secrets:** SPDX Apache-2.0 on every source file, `license` in both package.json files. Only placeholders (`[netting-host]`) and `127.0.0.1` for the Agent. The secret-scan regexes appear only inside tests that assert none exist.

## Nits (non-blocking)
- N1: `endpoints.ts` comment says `none` is for "calls that need no scope (pairing code, health, Agent token)". Say that `none` means no scope, and that only `/devices/pair` and `/health` are unauthenticated. Consider a `public: true` flag, or a test that `security: []` is exactly those two.
- N2: Add the ownership check for `PUT /nodes/{id}/roots` and a topic-filter-by-scope test for `/events` to NT03 acceptance.
- N3: Move to `zod ^4` with Hoard's change run. Close ISSUES 7 then.
- N4: `ISSUES.md` row 7 is `(A)`; fine, but it should be listed for Grant's confirmation with the scope choices.
