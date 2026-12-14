# T1 review, round 1

Reviewer: Farengar (Reviewer, Team A). Branch `jolt/T1-scaffold` at b30ff14 (tests 92c6361), diffed against `origin/jolt/run`.

## Results (run by me in `products/jolt/app`)

| Command | Result |
| --- | --- |
| `pnpm test` | 5 files, 37 tests passed |
| `pnpm lint` | clean |
| `pnpm build` | passed (tsc, Vite, `dist-electron/native.cjs`) |
| `pnpm e2e --trace off` | 12 passed |
| `xvfb-run -a pnpm e2e:electron` | 5 passed |
| `pnpm ref --trace off` | 13 passed (6 prototype, 7 app); the prototype project has only 6 because one spec is left out (see change 1) |
| `REF_STRICT=1 pnpm ref:prototype` | 6 passed, 1 failed: "the default theme is Aura with the flame accent" (`theme` is `system`, not `aura`) |

## Checked and fine

- Lane: only `products/jolt/` changed (64 files); nothing under collide, shatter, frag, netting, `design/` or `products/jolt/design/`.
- Lydia's 8 files from 92c6361 (3 e2e/electron specs, `launch.ts`, `SPECS.md`, `fixture.ts`, `targets.ts`, `t1-frame.spec.ts`, `t1-package.test.ts`) are byte-identical at HEAD. No `skip`, `fixme` or `only` added in them. The 4 unit test files and `vitest.config.ts` are new in Hrongar's commit (additions, not edits of Lydia's tests).
- Icons: `icon.png`, `icon.ico`, `favicon.svg` are byte-identical to `design/app-icons/Jolt/white-on-flame/` (`cmp`). `JoltMark` path data equals the design file's path exactly; inline `<svg>`, `fill="currentColor"`, `data-testid="jolt-mark"`, no `<img>`.
- Package: `productName` Jolt, `appId` com.blockconcepts.jolt, `win.icon`, `Jolt-Setup-${version}.exe`, version 0.1.0, no publish feed. No dependency outside Collide's lists.
- `.gitignore` excludes node_modules, dist, dist-electron, release, reference-out, test-results, playwright-report.
- No secrets, real host names, tailnet names or IPs (only localhost/127.0.0.1 in dev-URL guard). SPDX AGPL-3.0-only present on every file in `src/` and `electron/`.
- `electron/main.cjs`: `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`; `setWindowOpenHandler` deny, `will-attach-webview` blocked, `will-navigate` and `will-redirect` limited to the app origin; permission request/check handlers deny, downloads cancelled; IPC refuses senders not on the app origin; `jolt://` handler resolves through `distFile`, which rejects other hosts and anything whose relative path leaves `dist` (decoded `..` covered by `native.test.ts`); dev URL accepted only for http on localhost/127.0.0.1 and only when unpackaged; `__joltMain` hook only when `!isPackaged && JOLT_E2E=1` (tested both ways). No finding.
- Design tokens: colours, sizes and fonts in `shell.css` are token definitions (the app token layer, copied from Collide as the ticket says); the only literal `#E25822` is the accent token. No hardcoded colours in `Shell.tsx`.

## Required changes

1. **Remove the `PROTOTYPE_KNOWN` exclusion in `reference/playwright.config.ts`.** It is a skip: `grepInvert` removes "the default theme is Aura with the flame accent" from the prototype project, so `pnpm ref` goes green with a spec that fails on the prototype. SPEC "Rules" and the run rule are "never weaken or skip tests", and the ticket says the specs run on the prototype first. The prototype not being Aura Lichen is a real, already-recorded difference (ISSUES 5), but the right handling is the other way round: let the spec run on both projects and fail on the prototype, and record that as a known failure in ISSUES 5 (name the spec, the observed `theme: "system"`, and that `pnpm ref` and `pnpm ref:prototype` are therefore expected to show exactly this one failure until Grant answers). Also delete the `REF_STRICT` switch and its comment, and update `SPECS.md`/`CLAUDE.md` if they describe the exclusion. Do not edit Lydia's spec and do not change the shim to report `aura`. Reword ISSUES 5 so it no longer says the spec "is left out".

## Nits

1. `src/native/bridge.ts` says `preload.test.ts` keeps the preload's channel names in step, and `electron/preload.cjs` says the same, but no such test exists. Add it (a Hrongar test) or fix the comments.
2. Several `src/ds/*.tsx` files (Badge, Button, GlassPanel, IconButton, Kbd, NavItem) carry literal `rgba(...)` values and sizes inherited unchanged from Collide. Not introduced by T1 logic and unused by the T1 frame, but "design tokens only" will bite when T3 uses them; consider trimming unused components.
3. Config files (`eslint.config.js`, `vite*.ts`, `vitest.config.ts`, `playwright*.ts`, `scripts/*.mjs`) have no SPDX line. The ticket requires it only for `src/` and `electron/`, so this is optional.
4. `index.html` has no Content-Security-Policy; the page is served from its own `jolt://app` origin with no remote content, so low risk, but a CSP meta would be a cheap hardening step for a later task.
5. The Open/Clipboard unit tests (`native.test.ts`, `Shell.test.tsx`, `prefs.test.ts`, `refState.test.ts`) were written by the Coder, not Lydia. Allowed (additions only), but note it for the report.

## Verdict

changes-requested (one required change; everything else passes).

Farengar (Reviewer, Team A)
