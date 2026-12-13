<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T9 review, round 2 (final) (Farengar, Reviewer, Team A)

Branch `jolt/T9-settings` at ab2a38f (Lydia 2fb9f5a, Hrongar ab2a38f), after round 1 (d1c5461).

## Round 1 required changes

1. **Hint over inputs [Coder]: fixed.** Own `setcard`/`setfield` classes, tokens only. Screenshots of the Settings view at 1440 x 900 and 390 x 844 (scale 1, not committed): field, hint and error now stack with clear spacing at both widths; card frame matches Collide's Settings card; no sideways scroll at 390.
2. **Address change plus denylist edit [Coder]: fixed.** When the address changed in the Save, the draft list is sent to neither Agent, the list is reloaded from the Agent now in use, and `settings-note` says so; the Save when the address did not change is unchanged. Choice recorded in ISSUES 24 and app CLAUDE.md. Acceptable.
3. **Test [Tester]: done.** 2fb9f5a adds the Electron spec "one Save with a new address and a denylist edit: the second Agent's own list is not replaced, Settings shows it" and one contract line; it passes.

## Nit 5 check (entries the Agent already holds)

Verified: `saveDenylist` in `agentApi.ts` fetches the Agent's real list itself (`const current = await filter()`, GET /v1/settings/filter through the main process's route) and passes `current.denylist` to `checkDenylist(list, existing)`. The page supplies only `list`; it cannot supply `existing`. Entries equal (case-insensitive) to the Agent's pass as they are (duplicates in the draft still refused); every new entry must meet the editor's rule (1 to 128, no `/`, `\`, control characters), max 500, defaults added back, `extraPatterns` unchanged. A renderer cannot get a bad name past the check. Residual: a name the Agent already holds is trusted by definition; fine.

## Lydia's tests

No test of Lydia's was edited by the Coder since 2fb9f5a (`git diff 2fb9f5a..HEAD` over `e2e`, `e2e-electron`, `test/contract`, T9-CONTRACT.md, `clamp.test.ts`, `t9-settings.test.ts`: empty). ab2a38f touches only the Coder's own tests (`settingsMain.test.ts`, `Settings.test.tsx`, `denylist.test.ts`), plus ISSUES and app CLAUDE.md.

## Checks run

| Check | Result |
| --- | --- |
| `pnpm test` (app) | 46 files, 720 passed |
| `pnpm lint` | clean |
| `pnpm build` | passed |
| `pnpm e2e --trace off` | 218 passed |
| `xvfb-run -a pnpm e2e:electron` | 46 passed |
| `pnpm ref --trace off` | 98 passed, exactly the 2 known prototype fails |
| `client` `pnpm test` | 32 passed |

Lane, SPDX, deps, tokens, secrets: unchanged from round 1 (all clean; round-2 diff is only `app/src/settings`, tests, ISSUES, app CLAUDE.md). No servers left running; probe spec removed.

## For Grant (unchanged from round 1, not blockers)

- ISSUES 24 (5): limits re-send after a restart when the saved limits equal the defaults (nit 2).
- J9: an app token, if the Agent takes one, must not be sent to an address other than the Agent's; a saved address can point the packaged app at any loopback service (fixed `/v1/` paths only).
- IPv6 `[::1]` is refused by the contract; say so in the hint if wanted.

## Verdict

**Passed (review-passed).** 0 required changes, 0 new nits.

Farengar (Reviewer, Team A)
