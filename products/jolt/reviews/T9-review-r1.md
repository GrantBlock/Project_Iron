<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T9 review, round 1 (Farengar, Reviewer, Team A)

Branch `jolt/T9-settings` at e28564f, diff against `origin/jolt/run`. Tests by Lydia (a4fa9ea, b7efcae), build by Hrongar (3089e51, c8b3a0a, e28564f).

## Checks run

| Check | Result |
| --- | --- |
| `pnpm test` (app) | 46 files, 718 tests passed |
| `pnpm lint` | clean |
| `pnpm build` | passed |
| `pnpm e2e --trace off` | 218 passed |
| `xvfb-run -a pnpm e2e:electron` | 45 passed |
| `pnpm ref --trace off` | 98 passed, exactly the 2 known prototype fails (t1-frame default theme; t3-explorer pinned marker) |
| `client` `pnpm test` | 32 passed |

Servers: none left running; probe files were removed (`git status` clean apart from ignored output).

## Ticket, contract, lane

- All four acceptance lines are covered by passing specs (persist across restart in Electron, clamps, settings.json secret scan, denylist reaching the fake Agent). The five cards, one Save (all or nothing), labels, test ids and the fake Agent endpoints match T9-CONTRACT.
- Lane: every changed file is under `products/jolt/` (`app/` plus ISSUES row 24, `app/CLAUDE.md`). Nothing under `client/`, `clip-filter/`, `format/` or the read-only products. No new dependency (package.json and lockfile untouched).
- SPDX: every added source file has `AGPL-3.0-only`.
- Lydia's T9 files (`clamp.test.ts`, `t9-settings.test.ts`, contract test, both e2e specs, helpers, T9-CONTRACT.md) are unchanged by the Coder after b7efcae. b7efcae touches only the two Planner-approved defects (strict-mode assertion; `stubClip`). The Coder's own tests are new files (`settingsMain.test.ts`, `Settings.test.tsx`, `denylist.test.ts`). The Coder edited two earlier-ticket tests (`clipboard.test.ts`, `native.test.ts`): type cast, `{}` becomes `DEFAULT_SETTINGS`, and the new `agent` bridge key. These follow from the three-field settings.json that the T9 contract requires, but see required change 3.
- Fake capture is strict again (e28564f); I read the final fake: non-clean clips with content or blobRef are refused.
- No secrets, real names, IPs or tailnet names in the diff (only `127.0.0.1` and synthetic data). Tokens: Settings CSS uses `var(--...)`; the only literal is the `720px` media query, as elsewhere in Jolt.

## Security (read from the code paths)

- **settings.json and localStorage hold only three fields.** `readSettings` rebuilds the object from `agentAddress`, `historyMax`, `maxMb` and drops everything else, including `__proto__` and unknown keys (probed: `{token, ...}` gives only the three fields). Both `createSettings.save` (main) and the browser `save` go through it. The enrolment code exists only in React state in `Settings.tsx` and in the IPC reply; the IPC test log records only the clipboard channels; no `console.*` in the settings code. Not found anywhere it could be written.
- **Address validation, in the main process too** (`readSettings` and `startAgentUrl` call `parseAgentAddress`). Probed: `127.0.0.1.evil.test:3800`, `[::1]:3800`, `::1:3800`, `localhost.:3800`, `[::ffff:127.0.0.1]:3800`, `127.1:80`, `2130706433:80`, fullwidth digits, `127.0.0.1:+3800`, port `0` and `65536`: all refused. `127.0.0.1:03800` and `127.0.0.1:0000000000003800` are accepted and stored normalised as `127.0.0.1:3800` (fine). `LOCALHOST:80` becomes `localhost:80`. A trailing newline is trimmed. `[::1]` is refused although it is loopback: it matches the contract (host exactly `127.0.0.1` or `localhost`); say so in the field's hint if Grant wants IPv6 later.
- **History and size clamps:** history 5 to 15, size 50 to 250, rounded, `NaN` and strings become the default, in the main process as well as the page. **Denylist:** `checkDenylist` in the main process refuses non-arrays, more than 500 entries, non-strings, empty or over-128, `/`, `\`, control characters and duplicates, adds the defaults back, and sends the Agent's `extraPatterns` unchanged (read just before the PUT).
- **Agent switch:** the page can only send a settings object; the main process parses the address, and `route.wrap` refuses any path not starting `/v1/`, so the page cannot make the main process fetch an arbitrary URL, only the Agent address in use. `JOLT_AGENT_URL`/`JOLT_FAKES` stay gated by `app.isPackaged` (T1 code, unchanged). In the packaged app a saved address can point the main process at any other service on loopback (any port); acceptable: it is loopback only, the request is a fixed `/v1/...` path, and Jolt attaches no credential to Agent calls in this build. If the Agent later takes an app token (ISSUES 10), the token must not be sent to an address other than the Agent's; worth one line in J9.
- **Limits re-send rule:** in Electron, limits are pushed after any Save in the session and on every Agent (re)connect or stream (re)open when settings.json holds non-default limits; see nit 2 for a gap.

## Look

One screenshot of the Settings view at scale 1 (1440 x 900, not committed) against Collide's Settings `.card` frame: the card frame itself matches (raised background, line border, `--r-card`, padding, gap, h3 with icon, max width, one Save at the foot). The form fields do not: in the Netting and Clipboard cards each input is taller and darker than the text around it and the hint line under it is drawn **over the lower half of the input** ("The Netting Agent on this PC..." over Agent address; "Clips kept on each PC..." over History size; "All clips on each PC together..." over Size limit). The labels are also indented differently from the card text. A user can read it but it looks broken.

## Required changes

1. **[Coder]** Fix the overlap of hint text and inputs in the Netting and Clipboard cards (`src/settings/settings.css` / `Settings.tsx`): the field, its hint and its error must stack with token spacing, the hint below the input and not over it. Re-check at 1440 and at 390 px; no test change needed.
2. **[Coder]** In `Settings.tsx` `save()`, when the address changed the denylist draft was read from the previous Agent and is then written to the new one (the new Agent's own list is replaced by the old one's, defaults added back). Either reload the list from the new Agent after switching and send only entries the user changed, or skip the denylist PUT and reload when the address changed in the same Save. Explain the choice in ISSUES row 24.
3. **[Tester]** Add a test for required change 2 (address change plus a denylist edit in one Save: the second Agent gets the user's added name, the first Agent's other entries are not copied over). The Electron spec already starts a second Agent, so it fits there. The Coder's edits to the two older tests in `clipboard.test.ts` and `native.test.ts` are accepted here as a consequence of the three-field settings.json; Lydia please confirm.

## Nits

1. Whole-MB only: right choice. The page rounds `99.5` to `100`, and the fake refuses a non-whole-MB `maxBytes`; say "whole MB" in the Size limit hint.
2. (A) in ISSUES 24, "pushed again only if limits were saved": a user who saved 7, then saved 10 / 250 and restarts is not re-pushed (Electron decides by "not the defaults"), so a real Agent that keeps limits across restarts would stay at 7. The fake hides this. Acceptable for Run 1 because the real Agent is J9; Grant should decide whether settings.json should hold a "limits saved" flag (a fourth key, which the contract forbids today) or the Agent should always be sent the limits.
3. (A) "Clipboard column stays beside Settings": agreed, it keeps copy and paste usable while editing the filter; the T1 Appearance popover plus the Settings gear are two entries to one theme pref, which is fine.
4. (A) "No seed pin in the Electron fakes": acceptable. It changes only the in-process fakes, and the other Electron specs already clear pins first. Browser and reference fakes keep the pin, which is why `ref` still has its 2 known fails and no more.
5. A saved name that came from the Agent with `/` or `\` would make `checkDenylist` refuse the whole denylist Save; defaults and legacy entries should pass through unchecked, only new names validated.
6. `Settings.tsx` poll (2 s) keeps asking after the view loses focus; fine at this size.

## Verdict

**Changes requested.** Security rules hold and the acceptance tests pass; required changes 1 to 3 (one visual defect, one data-handling bug on an address change, one missing test) must land before this goes to Grant. 3 required changes (2 Coder, 1 Tester), 6 nits.

Farengar (Reviewer, Team A)
