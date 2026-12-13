# T8 review, round 1

Reviewer: Farengar (Reviewer, Team A). Branch `jolt/T8-picker` at abc8fab (tests 8135ae1 and abc8fab by Lydia; build up to 5d1bcf4 by Hrongar), diffed against `origin/jolt/run`: 49 files, all under `products/jolt` (`app/`, `client/`, `ISSUES.md`).

**Verdict: changes requested.** The picker, bridge and kit are well built and every suite is green, but the fake Agent has one real privilege hole (the `jolt` registration), a grant escape through symlinks, and a missing name check. Six required changes (5 Coder, 1 Tester), 8 nits.

## Results (run by me)

| Command | Result |
| --- | --- |
| `client`: `pnpm test` | 32 passed |
| `client`: `npx tsc --noEmit -p .` | clean |
| `app`: `pnpm test` | 28 files, 377 tests passed |
| `app`: `pnpm lint` | clean |
| `app`: `pnpm build` | passed (typecheck now includes Lydia's T8 helper and specs) |
| `pnpm e2e --trace off` | 78 passed |
| `xvfb-run -a pnpm e2e:electron` | 29 passed |
| `pnpm ref --trace off` | 76 passed, 2 failed, both on the prototype project: ISSUES 5 (theme) and ISSUES 13 (History marker). The app project passes every T8 reference spec |

No flakiness seen in one run of each (neither the T3 ref timeout nor the T2 e2e Hrongar saw). No servers left running. I also ran an adversarial probe against the built fake Agent (`dist-electron/fakes.cjs`, own ports, scratch folder, not committed); its results are cited below.

## Checked and fine

- **Ticket and contract:** build items 1-7 are present; every `picker-*` / `approval-*` id, the title format, the 2-click path, Esc, double-click, `accept` globs, `sources` tabs, save picker, `open`, the log shape and the fake's modes follow `T8-CONTRACT.md`. Reference host exists and goes through the kit.
- **Lydia's files unchanged by the Coder:** `git diff 8135ae1 HEAD` over her specs, helpers, contract test, reference spec and shim, host, CONTRACT, client tests and scaffolding is empty except `e2e/t8-helpers.ts` (abc8fab, hers: `json` typed `any`) and `tsconfig.json` (the `exclude` she asked for removed). The Coder's own edits to old tests: `native.test.ts` (BRIDGE_KEYS, as in T6). No test weakened.
- **Lane, SPDX, deps, tokens:** only `products/jolt/app/**`, `products/jolt/client/**`, `ISSUES.md`. Every new source file has `AGPL-3.0-only` (app) or `Apache-2.0` (client, README too). `app/package.json` unchanged; client has `zod ^4.6.7` as its only runtime dependency. `picker.css` uses tokens (see nit 2). No secrets, real names or addresses (only `127.0.0.1`).
- **Client kit:** imports only `zod` and `./` files; no `node:` module; loopback only (`127.0.0.1`, `localhost`, `[::1]`, no userinfo, http/https only); token sent as Bearer; 401/403/404/5xx typed errors; no client timeout on pick/register; a masked or blocked clip in a `pick` result or `list` answer is a `JoltProtocolError`; `subscribe` zod-checks and drops `jolt.*`.
- **Picker windows have the main window's locked-down page:** `webPreferences()` is one function used for both (`preload`, `contextIsolation`, `sandbox`, no Node); the `web-contents-created` guards (no pop-ups, no webview, same-origin navigation only) and the session permission/download handlers apply to every window. Always on top via `pickerWindowOptions`.
- **A picker answers only its own request, and only with a card main listed:** `createPickerHost.call` resolves the request from `event.sender.id` (`bySender`), never from an argument; `list` is limited to the request's `sources` (and pick mode); an `ok` answer must name an id main itself listed for that window and main sends its own copy (`okResult(id, chosen)`), so a compromised page cannot invent an item or a path; `save` takes only `{name, scope}`; calls after the answer are refused (`done`).
- **Channel separation:** `registerBridge` refuses a picker window every channel except `jolt:picker-call` (`PICKER_ONLY`) and refuses the main window `jolt:picker-call`; `forwardNetting`, `forwardHostApps` etc. send only to the main window. `hostApps.decide` is main-window only.
- **No token, 401:** my probe: `pick`, `save`, `put`, `list`, `open`, `pin`, `unpin` without a token all 401; the Agent's `appOf` runs before the body is read. A pick for another host's name is 403 `app_mismatch`.
- **put grants by path segments:** Shared `/T8x`, `/T8%2FSub`, `/t8`, `/` under a `/T8` grant: 403; `/T8/../Other`: 400; `//T8` normalised and allowed (inside the grant). `..`, `a/b`, `a\b` names: 400. Local: a `..` path or `Joltx` sibling: 403, relative path 400, grants are resolved and must lie inside the Local root.
- **Masked clips:** `/result` refuses with 403 `clip_refused` before the schema; `pin` refuses first; `list type=clip` returns clean clips only; the picker's Clipboard source goes through `stripClipList` then `clipEntry` (a stub never becomes a card); the client rejects them too (contract tests and the client tests prove it).
- **Logs carry no content:** `JoltLogEntry` has only `at`, `app`, `action`, `itemId`, `outcome`; no `console.*` in the new code.
- **XSS:** card names, meta, title, selection line, grant folders and the host's `purpose` all render as React text; no `dangerouslySetInnerHTML` or `innerHTML`; the title is set through `document.title` / the window title as text.
- **`localPath` temp copies:** `os.tmpdir()/jolt-pick-XXXX/<basename(name)>` through `mkdtemp` (private folder per copy, 24 h timer); a Local item returns its own path only after the same Local-root and protected-folder checks as the rest of the Agent.

## Required changes

1. **[Coder] `jolt` registration is a privilege hole (ISSUES 19 (1)).** `register` returns a token for `app === "jolt"` at once, even in `registration: "prompt"`, and keeps whatever `grants` the caller sent. Probe: in prompt mode, `POST /v1/apps/register {"app":"jolt"}` with no `grants` gave a token (200, nobody approved) that then `put` into Shared `/Anywhere` and into `<Local root>/Documents` (200), because omitted grants mean "no restriction". Any local process gets approval-free, unrestricted writes by naming itself `jolt`. Fix in `fakeAgent.ts`: the unprompted `jolt` token always has `grants: []` whatever the request says and is accepted by `list` only (`put`, `pick`, `save`, `pin`, `unpin`, `open` answer 403 for app `jolt`); better, give Recent a Jolt-facing list (like `/v1/jolt/requests`) and drop the `jolt` app token. Update ISSUES 19 (1) to say what Jolt's identity can and cannot do.
2. **[Coder] Local `put` grants can be escaped with a symlink.** `localGranted` compares the *lexical* folder with the grant while `allowed` checks only the real path against the Local root. Probe, grant `<root>/Jolt`: a link `<root>/Jolt/lnk -> <root>/Documents`, then `put` with `folder: <root>/Jolt/lnk` gave 200 and wrote `<root>/Documents/p.txt`, outside the grant. A link file `Jolt/vl.txt` pointing at `Documents/victim.txt` was overwritten through the grant too. Compare `realOf(dir)` with `realOf(grant)` by segments, and refuse a final path that exists as a link (or whose real path leaves the real grant). The spec asks for "no traversal (symlinks for the Local root)" on grants.
3. **[Coder] File names are only checked for `/`, `\`, `.`, `..`.** `put` (and `/save`) accepted `a<NUL>b`, `x.txt:s` (NTFS alternate stream), `CON` and `%2e%2e%2fa` (the last is harmless as a literal, but it shows the gap). On the Windows Agent a Local `put` of `CON`, `NUL.txt`, a trailing dot or space, or `name:stream` is a device or stream write. Reuse the rule of `src/clipboard/saveName.ts` (control and bidi characters, `: * ? " < > |`, reserved device names incl. `CONIN$`, trailing dots and spaces) in `plainName`, and for the `tempCopy` file name.
4. **[Coder] Stale and loose docs after abc8fab.** ISSUES 18 still says the `exclude` is in `tsconfig.json`; `app/CLAUDE.md` (`pnpm build` line) too. Both are now false. Mark ISSUES 18 "Fixed in abc8fab" (do not delete the row), fix the `CLAUDE.md` line, and remove the trailing comma left after `include` in `tsconfig.json`.
5. **[Coder] ISSUES 19 must state the unauthenticated Jolt-facing surface.** `GET /v1/jolt/requests[/:id]`, `POST .../result`, `POST .../save`, `GET /v1/apps/registrations`, `POST .../approve|deny`, `GET /v1/jolt/log`, `/v1/jolt/test/*` take no token, and the fake answers CORS `*`. So any local process, or any web page the user has open, can approve its own registration, answer a request or read the log; the prompt is only enforced against an honest host app. The contract chose this (item 7) and ISSUES 19 (1) hints at it; say it plainly, with "the real Agent must authenticate these (Origin or Jolt-only token) and compile the `test/*` routes out" so Grant sees it. Also flag that omitted `grants` (the default of the client's `register`) means unrestricted `put` and is the least-friction path: recommend the real Agent treat it as `[]`.
6. **[Tester] Tests for the holes above** (Lydia's files; the Coder may not edit them): (a) in `registration: "prompt"`, `register {app:"jolt"}` without grants must not give a token that can `put`; (b) a symlink inside a granted Local folder pointing elsewhere in the root is refused by `put`, and a link file is not written through; (c) `put` refuses NUL, `:`, `CON` and a trailing dot in `name`.

## Close delay (ISSUES 19 (2))

`CLOSE_DELAY_MS = 1000` keeps an answered picker window open for 1 s, and its comment says why: Playwright could not read the window after a click otherwise. So it is test-shaped, but harmless: the dialog is already removed the moment the answer is sent, `finish()` sets `done` so the window can answer nothing more, `closeDelayMs` is injectable, and the "Done / Cancelled" end state is also the contract's `picker-done` in the browser build. **Recommendation: accept for Run 1**, and ask Lydia (not blocking) whether the Electron spec can read `picker-done` before the close, then drop the delay to 0 in Electron. If Grant wants no test-shaped code, make it 0 and let the e2e read the host's result instead.

## Nits

1. `tsconfig.json`: trailing comma (see required 4).
2. `picker.css` has two literals outside tokens: `inset 0 0 0 2px` (card ring) and `font-weight: 600`.
3. `createPickerHost` does not check the chosen card against `accept` (only the page does). Cheap defence in depth: reject an `ok` answer whose card does not match the request's `accept`.
4. Client: `fetch` is called without `redirect: "error"`; the Agent never redirects, so a redirect is always wrong. `subscribe` retries a 401 or 403 forever (every 8 s); stop on 401/403 and call `onError`.
5. Temp copies are deleted by an `unref`'d timer, so an Agent restart leaves them in `os.tmpdir()` for good; the real Agent should sweep `jolt-pick-*` at start (note in ISSUES 19).
6. A Shared folder segment `%2e%2e` is accepted as a literal folder name (core gets it double-encoded). Safe here, but reject `%2e`/`%2f` segments so a decoding core cannot turn it into traversal.
7. A host-supplied `purpose` goes into the window title unbounded; the CSS ellipsis hides the tail but a long text can push the host's name out of view. Cap it (e.g. 80 characters) in `pickerTitle`.
8. The approval prompt for omitted grants says "may write anywhere in Shared and on this PC without asking" (honest, good); consider making Deny the focused button for that case.

Questions for Grant: (1) Should omitted `grants` mean "none" in the real Agent? (2) Keep the 1 s close delay for Run 1?

Farengar (Reviewer, Team A)
