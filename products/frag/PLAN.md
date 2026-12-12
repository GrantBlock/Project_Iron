# Frag — Run 1 Plan

Planner (Irileth), 2026-12-12. Order of work and approvals inside the run. (A) = assumption.

## Order
T4 → T5 → T6 → T7 → T8 (Collide, then Shatter) → T9 → T10 → T11 → T12. Must: T4–T7 and the Collide half of T8. T9–T11 if usage remains. Anything not reached rolls to Run 2 in this order.

## Lanes (Team A only)
`products/frag/`, `packages/frag/`, `packages/scope/`, `docs/LOCAL-SHARED.md`; for T8 only, the Frag adapter files in `products/collide/app/` and `products/shatter/app/` (Collide's and Shatter's own tests must still pass).

## Shatter gate for T8
`shatter/run` (merged at start) has the right sidebar (Shatter T5) and viewing areas (Shatter T7 web view, T8 VNC), so the Shatter half of T8 is in scope (RUN.md).

## Dependencies approved by the Planner
None beyond Collide's list yet. Any new one is added here with a reason before it is installed.

## Branches
Task branches `frag/T<n>-<slug>` from `frag/run`, squash-merged back by the Planner. One draft pull request `frag/run` → `development` at the end. No agent merges into `development` or `main`.
