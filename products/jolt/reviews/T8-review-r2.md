# T8 review, round 2 (final)

Reviewer: Farengar (Reviewer, Team A). Branch `jolt/T8-picker` at e7d84fe (Lydia's security tests 725d732; Hrongar's fixes e7d84fe), diffed against round 1 (d87e4bb).

**Verdict: approved.** All six round-1 required changes are done and verified; no new required change. 5 nits (none blocking).

## Results (run by me)

| Command | Result |
| --- | --- |
| `client`: `pnpm test`, `npx tsc --noEmit -p .` | 32 passed, clean |
| `app`: `pnpm test` | 29 files, 424 tests passed |
| `app`: `pnpm lint`, `pnpm build` | clean, passed |
| `pnpm e2e --trace off` | 78 passed |
| `xvfb-run -a pnpm e2e:electron` | 29 passed |
| `pnpm ref --trace off` | 76 passed, 2 failed: exactly ISSUES 5 and 13, both prototype project |

No flakiness in this run. No servers left running.

## Round-1 required changes, re-probed against the rebuilt fake Agent

1. **`jolt` registration:** in prompt mode `register {app:"jolt"}` now waits for approval like any app. With `grants` sent, its token still gets `put` 403 `not_granted` and `list` 200; pick, save, open, pin, unpin are 403 `list_only` (test in `fakeAgent.test.ts`, and Lydia's security tests). Fixed.
2. **Symlink escapes:** grant `<root>/Jolt`, link `Jolt/lnk -> Documents`: `put` into `Jolt/lnk` is 403 and nothing is written to `Documents`; link file `Jolt/vl.txt -> Documents/v.txt`: 403, victim still `orig`; a plain put into the grant is 200. Real paths are compared, `O_NOFOLLOW` plus an `lstat` check on the target, and no-link check on the folder (also for `/save`). Fixed.
3. **Names:** `put` (Shared) and `/save`'s `saveAs.name` refuse NUL, `x.txt:s`, `CON`, `con.txt`, `name.`, `name `, `a*b`, a bidi character, empty and `../a` with 400 `bad_name`; `a.txt` is 200. Same rule as the Save picker (`safeFileName`). Fixed.
4. **Docs:** ISSUES 18 marked resolved (row kept), `CLAUDE.md` line fixed, `tsconfig.json` trailing comma gone. Fixed.
5. **ISSUES 19:** now states the unauthenticated Jolt-facing routes, CORS `*`, and that the real Agent must authenticate them and drop `test/*`; also records the omitted-grants and `jolt` identity decisions. Fixed.
6. **Tests (Lydia, 725d732):** `t8-security.contract.test.ts` plus edits to `t8-jolt.contract.test.ts`, `T8-CONTRACT.md` (section 8) and the e2e helpers/specs. They cover the three holes. Done.

Also verified: omitted grants now mean none (`put` 403 for an app registered without grants; stub mode unchanged); temp copies are made in a private `jolt-pick-*` folder in the real tmp with a safe base name and `wx`; the client uses `redirect: "error"` and stops the event stream on 401/403 (nits 4 and 3 of round 1); main now checks `accept` on an `ok` answer (nit 3); `purpose` capped at 80 characters in the title.

## Lydia's files

`git diff 725d732 HEAD` over her specs, helpers, contract tests, reference spec and shim, host, `T8-CONTRACT.md`, client tests and scaffolding is empty. The Coder changed after 725d732 only `src/picker/model.test.ts` and `test/fakes/fakeAgent.test.ts`, both Coder-owned unit tests (the first adds the title cap and the `saveNameOk` cases, the second replaces the old "jolt is never prompted" test with the list-only one). No test weakened.

## The 250 ms close delay

Acceptable. It is a small fixed pause after the dialog is already gone and the request is answered (`done` blocks any further call), it is injectable, and the reason is real rather than only test-shaped: closing at once can destroy the window between the keydown and keyup of the Esc that answered it. The earlier 1 s end-state display is gone. Keep for Run 1; Grant can revisit when the Picker is redlined.

## Nits

1. A grant that names a link (`<root>/Jolt/lnk`) is treated as the link's target (a put into the real `Documents` is allowed, into the link path is not). Defensible (the user approves the folder it resolves to), but the approval prompt should show the resolved path in the real Agent.
2. On Windows `O_NOFOLLOW` is 0, so only the `lstat` check guards the last step (a small race between `lstat` and `open`); the real Agent should open with `FILE_FLAG_OPEN_REPARSE_POINT`. The `realOf(dir) !== dir` check is case-sensitive and may refuse a differently-cased path on Windows (fails closed).
3. In `registration: "prompt"` the Picker's own `jolt` registration now waits for the user like a host app, so Recent would raise "Allow Jolt to use Jolt?" in that mode. Only the fake's prompt mode; the real Agent should use a Jolt-facing list (already written in ISSUES 19 (3)).
4. Shared folder segment `%2e%2e` is still accepted as a literal folder name (round-1 nit 6, not taken); safe here, reject in the real Agent.
5. `picker.css` literals (`2px` ring, `font-weight: 600`; round-1 nit 2) remain.

Question for Grant: none new; the two from round 1 are answered by the Planner (omitted grants = none) and by this review (250 ms is fine).

Farengar (Reviewer, Team A)
