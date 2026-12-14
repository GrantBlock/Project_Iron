<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B07 review r1 (Farengar)

Branch `burst/B07-detail`, diff `origin/burst/run...HEAD -- products/burst`.

**Verdict: CHANGES REQUESTED**

## Checks run (products/burst/app)
- `pnpm test`: 153 passed (14 files). `pnpm lint`: clean. `pnpm build`: ok, `check-no-dev-token` ok.
- `pnpm e2e` (BURST_FAKE_PORT=4347 BURST_APP_PORT=1447): 28 passed, workers 1.
- `e2e/b07-detail.spec.ts` unchanged since d1cee95. SPDX headers present on every new file. Lane: only products/burst/app, reports, ISSUES.
- Spec coverage OK: agent, role, chip, planned/actual, duration, device, trigger, account, schedule words, next 5, log tail 200, outputs + Open in Jolt, Send to Distill (O10), Open in Shatter, GitHub links for iron only. Integration bodies zod-strict in client and fake, 400 on bad body, nothing recorded. Tokens only in shell.css (no hex or px colors). Log rendered as React text in `<pre>` (no HTML injection). No network beyond the Netting origin.

## Must-fix
1. `src/data/detail.ts:57-58,63` (`inRepo`, `githubLinks`): the repo check is a string prefix, so `https://github.com/grantblock/project_iron/../other` passes, and the browser normalizes it to a different repo. The branch link has the same hole: `encodeURIComponent` leaves `.` and `..` segments, so branch `../..` gives `.../tree/../..`. Rule: GitHub links only to this repo. Fix: parse with `new URL`, require `protocol === "https:"`, `host === "github.com"`, no username or password, and a pathname matching `^/grantblock/project_iron/(issues|pull)/\d+$` (and reject `.`/`..` branch segments). Add unit tests for `..`, `javascript:`, `http:` and look-alike hosts.
2. `src/views/RunDetail.tsx:140` with `electron/main.cjs:83`: GitHub links are `target="_blank"`, but Electron denies every window open and has no guarded external handler, so in the packaged app the links do nothing. Rule: in Electron, links open externally via a guarded handler, not in-app navigation. Fix: in `setWindowOpenHandler` (and `will-navigate`), call `shell.openExternal` only when the URL passes the same https://github.com/grantblock/project_iron validation, then return `deny`. Add an electron e2e or unit test. This touches `electron/`; if that is outside B07's lane, Grant or the owning team must confirm who makes the change.

## Nits
1. `RunDetail.tsx:34-37`: a slow `tail=200` response can land after the full log and overwrite it (the guard checks `runId`, not `full`). Ignore a tail response once `full` is set.
2. `RunDetail.tsx:106`: `key={o.joltPath}` and `key={n}` (next list) can duplicate. Use the index too.
3. `RunDetail.tsx:46`: `useEffect` deps omit `loadLog`. Harmless with the comment, but the lint rule is quietly bypassed.
4. `act()` sets no in-flight guard, so a double click sends two calls. The ticket says exactly one call per click, so disable the button while pending.
5. `client.ts` `log`: the strip of one trailing blank line is hard to read. Name the helper.
