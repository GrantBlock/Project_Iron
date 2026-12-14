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
| 8 | Reviewer (Farengar) | NT03 | Nits: token lookup by SQL hash match (no explicit timingSafeEqual); brute-force map unbounded; the last admin can be demoted; a valid code with the wrong kind gives 400 and isn't counted as a failure; HEAD `/health` needs a token; set `trustProxy` deliberately if a proxy is added. (A) from the build: 429 (not a delay) per address over 15 min; device without a Headscale node gets `pending-<uuid>`; revoke 204; zod bodies in `core/src/identity.ts` until they move to `@netting/api`. | Open (NT15) |

- (A) NT05: event retention is per core, not per user. Ids and pruning (newest `maxEvents`) are global, so a busy user can evict a quiet user's backlog; that user's resume then falls back to what is left. (Review r1 N6.)
