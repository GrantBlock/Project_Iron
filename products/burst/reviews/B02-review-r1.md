<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B02 review r1 (Farengar)

Branch `burst/B02-contract`, diff against `origin/burst/B01-scaffold`. Checked: `pnpm test` (57 passed), `pnpm lint` (clean), `pnpm build` (ok).

**Verdict: CHANGES REQUESTED** (2 must-fix, both small)

## Checks that pass
- Only `products/burst/` changed. Lydia's two test files are byte-identical to her commit 95f2d78 (not weakened).
- Schemas match SPEC "Data model" field names and enums. `zod` is an approved dependency (PLAN). SPDX header on every new .ts file.
- Fake binds to 127.0.0.1 by default. All `/api` routes sit behind the Bearer check (`server.ts:124`, line 285 of the diff listing); `/__test/*` is deliberately unauthenticated per the ticket.
- Idempotency on (runId, seq) is correct: seen-check, then apply, synchronously in one tick; the second POST returns `applied: false`. Fixture events are pre-seeded in the ledger.
- Bad JSON gives 400; run-event schema failure gives 400; unknown run gives 404 (logged in ISSUES row 9).
- eslint `no-explicit-any` off for test files only: acceptable (scoped to `*.test.*`, e2e; source files keep the rule).

## Must-fix
1. **Real names in fixture data.** `app/fake/fixture.ts:9` sets `REPO = "https://github.com/grantblock/project_iron"` (real host, owner and repo), used for `links.issue`/`pullRequest` at lines 63, 65, 74 and others. `fake/fake-extras.test.ts:52` asserts that exact URL. Rule: invented data only. Use a placeholder such as `https://[git-host]/[org]/[repo]` or `example.invalid`, and update the regex in `fake-extras.test.ts` (that file is the Coder's, not Lydia's).
2. **Status event can put the stored run into an invalid state; no body size cap.**
   - `app/fake/server.ts:48-49` (`applyEvent`): `r.status = e.payload.status as Run["status"]` accepts any string. A `status` event with `payload.status: "bogus"` makes every later `GET /api/runs` and `/api/runs/:id` return data that fails `RunSchema`. Validate with `RunStatusSchema.safeParse` and return 400 (or ignore) otherwise.
   - `app/fake/server.ts:72-77` (`readBody`): reads unbounded. A huge POST body is buffered in memory. Cap at e.g. 1 MB, then destroy the request and return 413. Applies to `/__test/clock` and every POST.

## Should-fix / nits
- `server.ts:154,159` (`decodeURIComponent`): a malformed `%` escape throws and returns 500 instead of 400.
- `server.ts:161` (log `tail`): `tail=-5` becomes 0, and `slice(-0)` returns all lines. Reject negatives with 400 or clamp to 1.
- `server.ts:133-135` (`/api/runs` filters): `status` is not validated against `RunStatusSchema`; an invalid value silently returns `[]`. Prefer 400.
- CORS `access-control-allow-origin: *` also applies to `/__test/reset`, so any web page in the user's browser can reset the local fake. Restrict the origin to localhost, or skip the header on `/__test`.
- `/api/schedules`, `/agents`, `/devices` ignore the listed query filters; fine for B02 (not in the ticket), but note it for B03.
- `package.json`: the `win.target` reformat is noise (unrelated diff); revert it to keep the diff minimal.
- `tsconfig.json` `allowImportingTsExtensions` and the `fake` script rely on Node type stripping; fine on Node 22+, but add `engines.node` if not already set.
- `BURST_FAKE_PORT` non-numeric falls back to 0 silently; OK.

Signed: Farengar (Reviewer)
