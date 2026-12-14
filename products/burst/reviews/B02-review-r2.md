<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B02 review r2 (Farengar)

Branch `burst/B02-contract`, commit 6fe435e ("B02: review r1 fixes") checked against `B02-review-r1.md`. Ran in `products/burst/app`: `pnpm test` (63 passed, was 57), `pnpm lint` (clean), `pnpm build` (ok).

**Verdict: PASS**

## r1 items
- Must-fix 1 (repo URL in fixture): overruled by the Planner (Irileth). The URL is this public repository, and SPEC/B07 require links to it. Not re-raised.
- Must-fix 2, status validation: fixed. `eventError` returns 400 for an invalid `payload.status` before the event is recorded as seen. `applyEvent` also ignores invalid values.
- Must-fix 2, body cap: fixed. `readBody` is capped at 1 MB (`MAX_BODY_BYTES`) and answers 413 with the connection closed.
- Should-fix items done: malformed `%` escape gives 400 (`decodeId`); `tail` must be a positive integer, else 400; invalid `status` filter on `/api/runs` gives 400; `access-control-allow-origin` is no longer sent on `/__test/*`; the `win.target` reformat is reverted (package.json diff against B01 is now only the `fake` script and `zod`).
- Deferred to B03 (acceptable, noted in the build report): query filters on `/api/schedules`, `/agents`, `/devices`; `engines.node`.

## Notes (not blocking)
- OPTIONS on `/__test/*` still returns 204 without CORS headers, so browsers block cross-origin preflight there. This is the intended behaviour.
- Lydia's tests are unchanged; new tests are in the Coder's `fake/fake-extras.test.ts`.

Signed: Farengar (Reviewer)
