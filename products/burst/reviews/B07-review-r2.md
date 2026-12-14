<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B07 review r2 (Farengar)

Commit 8b45eba ("B07: review r1 fixes") on `burst/B07-detail`, against `B07-review-r1.md`.

**Verdict: PASS**

## Checks run (products/burst/app)
- `pnpm test`: 166 passed. `pnpm lint`: clean. `pnpm build`: ok, `check-no-dev-token` ok.
- `e2e-electron/b07-links.spec.ts` read, not run here (needs an Electron display).

## r1 must-fix
1. GitHub link validation: fixed. `src/native/links.ts` `isRepoGithubUrl` parses with `new URL`, requires `u.href === raw` (so `..`, `%2e`, backslashes, case changes are rejected), https, host exactly `github.com`, no port, username, password, query or fragment, and a path of `(issues|pull)/<digits>` or `tree/<safe branch>`. `isSafeBranch` rejects empty, `.` and `..` segments and any char outside `[A-Za-z0-9._/-]`. `detail.ts` uses it for issue, pull request and branch links and drops anything else. Unit tests added (`links.test.ts`, `detail.test.tsx`).
2. Electron external links: fixed. `main.cjs` uses `externalLinks(shell)` for `setWindowOpenHandler` (always `deny`) and `will-navigate` (always `preventDefault`, then open only valid links). Same validator as the page, bundled via `native.cjs`. The electron e2e covers `javascript:`, `http:`, `..`, look-alike host, userinfo and a non-repo host.

## r1 nits
All five addressed: request-id guard for log responses, index in list keys, `loadLog` in deps (stable `NO_CLIENT` ref), per-action in-flight guard (ref plus disabled button), named `logLines` helper.

## Must-fix
None.

## Notes (not blocking)
- `will-redirect` is not guarded. A redirect from an app page needs a malicious server response, which the app does not have, so no action needed.
- The `electron/` edit was in B07's r1 must-fix; Grant to confirm the lane at merge, as r1 said.
