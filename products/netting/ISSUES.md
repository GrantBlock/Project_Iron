# Netting core — Issues

(A) = assumption the run uses until Grant answers (Grant 2026-12-13: use the (A) defaults for now). Each is also listed in `HANDOFF.md` "For Grant".

| # | Raised by | Task | Issue | State |
|---|---|---|---|---|
| 1 | Planner (Irileth) | Run | SQLite library (N3 leaves it to `PLAN.md`): Node's built-in `node:sqlite`, wrapped in one module. | (A) |
| 2 | Planner (Irileth) | Run | HTTP framework Fastify 5; one pnpm workspace in `products/netting/` that also holds the root `packages/netting-api` and `packages/netting-client`. | (A) |
| 3 | Planner (Irileth) | NT02 | `packages/netting-client` at the repo root is a new package started from Hoard's `products/hoard/packages/netting-client` (copied, Hoard's folder untouched). Two clients exist until Hoard's Netting change run switches to the root one (`SPEC.md` §10). | (A) |
| 4 | Planner (Irileth) | NT13 | Electron isn't launched in the cloud; the smoke test covers the main-process module and the browser build. The Electron build is a Windows/Linux check in `TESTER-NOTES.md`. | (A) |
| 5 | Planner (Irileth) | Run | Tonight's window is 5:27–7:00 AM Central only; the run parks after the tasks that fit and continues on a later night. | Info |
| 6 | Reviewer (Farengar) | NT01 | Nits carried forward: wire `NETTING_TEST_HOOK=1` in the entrypoint and refuse the hook unless bound to loopback (NT15); `/__netting/state` should not return `dataDir`; Agent test lacks a `core: "reachable"` case; zod unused until NT02. | Open (NT03/NT15) |
| 7 | Coder (Hrongar) | NT02 | Scope choices beyond TEST-CONTRACT: `PUT /nodes/{id}/roots` is `status` (SPEC says "owner"; core checks ownership), `GET /events` is `none` (topics filtered by the token's scopes in core), file versions `files:write` as SPEC. `@netting/api` and `@netting/client` use zod 4's API through `zod/v4` of the workspace's zod 3.25 (no new dependency). | (A) |
| 8 | Reviewer (Farengar) | NT03 | Nits: token lookup by SQL hash match (no explicit timingSafeEqual); brute-force map unbounded; the last admin can be demoted; a valid code with the wrong kind gives 400 and isn't counted as a failure; HEAD `/health` needs a token; set `trustProxy` deliberately if a proxy is added. (A) from the build: 429 (not a delay) per address over 15 min; device without a Headscale node gets `pending-<uuid>`; revoke 204; zod bodies in `core/src/identity.ts` until they move to `@netting/api`. | Open (NT15) |
| 9 | Tester (Lydia) / Reviewer (Farengar) | NT02 | (A) Equal-jitter backoff (Hoard's); `ApiError` is the export name of `{code,message}`; `FeedEvent.id` a numeric string; cache, outbox and upload helpers of Hoard's client left out of NT02. Nits: `scope: none` in the endpoints table means "any token" (openapi has bearer security on all but `/health` and pairing) — rename; `PUT /nodes/{id}/roots` needs a core owner check (NT04); move to zod ^4 with Hoard's change run. | (A) |
