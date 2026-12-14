<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T1 review, round 1

Reviewer: Farengar (Reviewer, Team A) · Branch `distill/T1-scaffold` · Range `3ec287e..c55ee97` (Coder: Hrongar) · 2026-12-13

## Verdict: PASS

No must-fix findings. Seven nits, none blocking.

## Checks run (all in `products/distill/app`)
- `pnpm test`: 16 passed. `pnpm lint`: clean. `pnpm e2e --trace off`: 22 passed. `pnpm build:web`: builds `dist-web/`.
- `xvfb-run -a pnpm e2e:electron`: 6 passed. `pnpm ref`: the 8 T1 specs passed on the design, then on the app.
- Icons: `icon.png`, `icon.ico`, `favicon.svg` are `cmp`-identical to `design/app-icons/Distill/white-on-slate/` (`favicon-512.png`, `favicon.ico`, `favicon.svg`).
- Mark: `src/ds/DistillMark.tsx:8-10` is inline `<svg fill="currentColor" data-testid="distill-mark">`. Its path data is the verbatim `d` of `black-on-transparent/distill-icon-512.svg` (programmatic match). No `<img>`, no redraw.
- Scope: the diff touches only `products/distill/` (no file outside it).
- Dependencies: every dependency and version is identical to Collide's and Jolt's; none are new. React and react-dom are the only runtime dependencies.
- SPDX `AGPL-3.0-only` is on every `.ts`, `.tsx`, `.cjs` and `.css` file under `src/` and `electron/`.
- No emails, IPs, keys or tokens found. `grep -i collide` in `src/` and `electron/` hits only comments, plus `refState.ts`/`prefs.ts` comments. The Collide-string test (`t1-package.test.ts`) strips comments and passes.
- The `.gitignore` covers `dist`, `release`, `test-results` and the like. No build output is tracked.
- Platform interface: `types.ts:8-10` (`info()` only), `desktop.ts:21-26` over `window.distill`, `web.ts:9-11` (web stub). It matches the ticket. `web.ts` imports nothing from Electron.
- Hook (`refState.ts:134-151`): `state()` returns a fresh copy (columns and tabs copied). `__distill` is defined non-writable, non-configurable, non-enumerable and frozen. Matches the ticket's item 7.
- Tests not gamed: none of Lydia's test files were touched by the Coder. The only test-adjacent change is `vitest.config.ts` (finding 6).

## Security (Electron main and preload)
Sound. `electron/main.cjs:93-98` sets contextIsolation true, sandbox true and nodeIntegration false. The preload (`preload.cjs:14-16`) exposes only `info`, with no `ipcRenderer` leak. Navigation and window-open guards:
- `main.cjs:74` denies every window.open.
- `main.cjs:75` blocks webview attach.
- `main.cjs:76-78` blocks navigation off the app origin.

Protocol path traversal (`main.cjs:40-50`): the URL is parsed, the path decoded and resolved, and it must start with `DIST + path.sep`. So `..` and `%2e%2e` return 404. Dev URL loading is gated on not packaged and loopback http only (`:20-29`). The test hook is gated on not packaged and `DISTILL_E2E=1` (`:33`), and the object is frozen.

## Findings

1. nit: `electron/main.cjs:73-79`, `will-redirect` is not guarded and there is no `setPermissionRequestHandler`. A redirect from the app origin cannot occur today (no network), but add `will-redirect` with the same check and deny all permission requests before any task that loads remote content (T8 onward).
2. nit: no Content-Security-Policy in `index.html:1-13`, `web.html` or the protocol response (`main.cjs:52-60`). Harmless for the empty frame. Add a CSP (`default-src 'self'`, plus the Netting host when T8 lands) with the first task that renders user content (T5).
3. nit: `electron/main.cjs:81`, the `distill:info` IPC handler does not check the sender frame. Fine for a read-only call, but make it a pattern before later handlers touch disk (`event.senderFrame.url` against the app origin).
4. nit: `src/shell/refState.ts:143-145` and `src/App.tsx:37`, `snapshot()` returns `null` until the first render, whereas ticket item 7 says `state()` returns an object. `report()` also runs during render, a side effect that is harmless now but will double-run under StrictMode. Consider reporting from `useLayoutEffect`, with a default state before the first render.
5. nit: `src/main.tsx:8-9`, if the preload fails in Electron the entry silently falls back to the web stub and reports `platform: "web"`. A desktop window with no bridge should show an error rather than masquerade as web.
6. nit: `vitest.config.ts:7-20`, the Coder added a transform that rewrites `new URL(` to `new globalThis.URL(` inside `*.test.ts` files, so Lydia's tests read files. It is a documented jsdom workaround ("as Frag's") and does not weaken any assertion, but it changes test code at transform time. Lydia should confirm it, or the tests should use `// @vitest-environment node` as `t1-platform.test.ts` does.
7. nit: `scripts/serve-design.mjs:14`, `decodeURIComponent` on a malformed `%` sequence throws and crashes the design server. This is a localhost test tool only; wrap it in try/catch and return 400.

## ISSUES rows 11-17
All seven are reasonable, correctly marked (A), and each is a real design-vs-ticket gap with the shim and app behaviour described.
- 11 (44 px collapsed strip): sensible; Grant to confirm, it is already flagged.
- 12, 13, 14, 15: faithful records of the design/ticket differences. The ticket's explicit text wins, as the Coder did. Row 13 is the biggest visual divergence (full-width header vs the design's LeftNav top row), but it follows ticket item 6.
- 16: matches "tokens only" (the hex values in `shell.css:10-14` are the app token layer copied from the shell, as the ticket says; `--distill-accent` is the one ticket-mandated literal).
- 17: reasonable. A self-contained `main.cjs` with no `src/native/` until T3 matches "leave out what you do not need". Note ticket step 1 listed `src/native/` pattern as something to copy, so Grant may want to confirm the deferral. One more row could be added for the `nsisWeb.artifactName` in `package.json` (a stray key; the offline name is passed through `dist:offline`). That is a nit, not a blocker.

## Acceptance map
Every acceptance bullet of T1 is covered and passing, except the two Windows items that cannot run here (`dist` installers, no Windows build per ISSUES 10).
