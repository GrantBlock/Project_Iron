# Jolt — Run 1 Plan

Planner (Irileth), 2026-12-13 (start 03:04Z, Saturday 9:04 PM Central). Order of work and approvals inside the run. (A) = assumption. Brief: `SPEC.md` "Run brief", `HANDOFF.md`, layout `README.md` "Prototype layout" and `design/prototype/index.html`.

## Order
T1 → T2 → T5 → T3 → T6 → T8 → T4 → T7 → T9 → T9b → T10 → T11.
Must: T1, T2, T3, T5, T6, T8. Stretch: T4, T7, T9, T9b, T10. Anything not reached rolls to Run 2 in this order (A: T5 moved before T3 because it has no dependency and T6 needs it; T8 before the stretch tasks because it is a must).

## Lanes (Team A only)
`products/jolt/**` (`app/`, `client/`, `clip-filter/`, `format/`, run files). Read only: `products/collide/`, `products/shatter/`, `products/frag/`, `products/netting/`, `design/app-icons/Jolt/`, `products/jolt/design/`. The run never edits those (SPEC "Rules").

## Reference first
Every UI task's specs run on the prototype (`design/prototype/index.html`) first, then on the app (`pnpm ref`). The prototype has no state hook, so the harness reads the prototype's DOM through a shim in `app/reference/` (A); the prototype file is never edited.

## Dependencies approved by the Planner
None beyond Collide's list (`products/collide/app/package.json`) yet. Any new one is added here with a reason before it is installed. Pre-approved if needed (A): a zip reader/writer for T9b only if Collide's list has none (`fflate`, MIT, no native code); record it here when used.
- 2026-12-13 (Coder, Hrongar, T9b): `fflate` `^0.8.2` (MIT, no native code) is on Collide's list (`products/collide/app/package.json`), so no new approval: it is a dependency of `products/jolt/format` (`@netting/jolt-format`, with `zod` `^4.6.7`), and the app uses it through that package (relative import; resolved from `../format/node_modules`; not added to `app/package.json`).

## Branches
Task branches `jolt/T<n>-<slug>` from `jolt/run`, squash-merged back by the Planner. One draft pull request `jolt/run` → `development` at the end. No agent merges into `development` or `main`.

## Models
Planner and Coder (Hrongar) Opus 5.5; Tester (Lydia) and Reviewer (Farengar) Sonnet (`docs/run-queue.md`).

## Never in this run
Real Claude Code CLI calls, Claude/OpenAI API calls, Windows builds (T10 builds Linux only; the Windows installer is Grant's check), real device names, tailnet names, IP addresses or secrets (fixtures synthetic).
