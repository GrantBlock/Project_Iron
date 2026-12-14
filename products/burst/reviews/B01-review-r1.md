<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B01 review, round 1 (Farengar)

**Verdict: PASS**

Checked `burst/run...HEAD` for `products/burst/app` on `burst/B01-scaffold`. `pnpm test` (3 files, 9 tests), `pnpm lint` and `pnpm build` pass. `pnpm e2e` and `e2e:electron` were not run in this review.

## Must-fix
None.

## Rule checks
- Lane: every changed file is under `products/burst/`.
- Lydia's tests: `e2e/b01-shell.spec.ts`, `e2e-electron/b01-electron.spec.ts` and `src/b01-package.test.ts` appear only in her commit 6465cae and are untouched since.
- Secrets, real hosts and names: none found. The invented data is placeholders only.
- Network: CSP is `default-src 'self'`, `connect-src 'self'`. `fonts.css` is deliberately not imported (ISSUES row 7). `BURST_DEV_URL` accepts loopback http only.
- Electron security: `contextIsolation`, `sandbox`, no `nodeIntegration`; `will-navigate` guard, `setWindowOpenHandler` deny, `will-attach-webview` blocked; IPC checks the sender URL; the preload exposes `info()` only.
- Dependencies: all on the approved PLAN.md list. No unused runtime dependency.
- SPDX: present on every file in `src` and `electron` (the grep for files without it was empty).
- Spec: the frame, testids, defaults (Week, Shared, lanes Off), `window.__burst` v1 and HOOK.md match B01. The mark is inline, `currentColor`, with testid `burst-mark`.

## Should-fix / nits
1. `src/shell/shell.css:12-13,18-19`: the Light palette and `--accent-soft` are hard-coded hex. The Light palette is copied from Distill's `shell.css:12`, so it is consistent with the pattern. Only `--accent` is allowed as a literal, so consider `--accent-soft: color-mix(in srgb, var(--accent) 16%, transparent)`. `--accent-soft` also looks unused here.
2. `src/shell/shell.css:15-16` / `:22`: `--accent` is defined once in `:root`, so the Dark theme inherits it, which is correct. Check contrast of white `--on-accent` on `#8F8793` (about 3.4:1) when B06 settles themes. This is a design question for Grant, not a B01 bug.
3. `electron/main.cjs:~96`: there is no `session.setPermissionRequestHandler` deny-all. This is optional hardening, since the page requests no permissions and Collide and Distill have none either.
4. `src/App.tsx:55-57`: Today, Previous and Next have no handler. This is intended and recorded in ISSUES row 8.
5. `vitest.config.ts:20`: `include` lists `test/**`, but no such folder exists. Harmless.
