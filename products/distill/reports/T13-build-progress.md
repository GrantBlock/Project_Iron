<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T13 Web build for Hoard: build progress (Hrongar, 2026-12-15 06:26Z)

Branch `distill/T13-web-hoard`. Spec: `app/test/T13-CONTRACT.md`, ISSUES 84–86. My choices are in ISSUES 88 (A); the one test that cannot pass is ISSUES 87.

## Done
- Pure helpers in `src/web/`: `layout.ts`, `options.ts`, `handshake.ts`, `libraries.ts`.
- The web build:
  - `base: "./"`, so the same files run at `/` and at `/hoard/distill/`.
  - `index.html` is a copy of `web.html`.
  - `mount.js` exports `mountDistill`.
  - Stand-ins for `node:path`, `node:os` and `node:crypto`.
- `createWebPlatform`:
  - The desktop's main-process modules run in the page (`registerIpc` over a fake `ipcMain`).
  - They use a file system kept in memory and written through to IndexedDB `distill`.
  - That gives the Shared store with If-Match, the T8 cache and offline queue (both survive a reload), libraries from the host's `Shared/` (the last listing is kept), AI through the host only, and ink.
- The session:
  - In a frame, a same-origin handshake (a late answer works too).
  - From `mountDistill` options; bad options throw with a reason that never contains the token.
  - With no session: the T1 frame with `web-no-token` and no request to any host.
- `unmount` stops everything and closes IndexedDB.
- Layouts: phone (one pane at a time), tablet (sidebar and editor), desktop (unchanged). The AI notes are a bottom sheet. Tap targets are 44 px and nothing scrolls sideways.
- Ink: the tool buttons wait for the canvas to be ready, and a finished stroke is saved at once.
- `state().layout` and `state().web` are filled; `reference/HOOK.md` and `app/CLAUDE.md` are updated.

## Suites (all after the last code commit)
- Vitest: 1300/1300 (71 files). Lint: clean. Build and build:web: OK.
- Browser e2e: 456/457. The one failure is ISSUES 87, a test bug: `tap()` without `hasTouch`. A scratch copy with `hasTouch` added passes.
- Electron e2e: 98/98. Ref: 79 + 79.

## Left
- ISSUES 87: the Tester adds `hasTouch` to "the build and the mount API" describe.
- The real Hoard must answer `distill:token-request` (ISSUES 85, a Hoard ticket).

## Review r1 (2026-12-15 07:35Z)
- Must-fix: every tab is saved when the page is hidden, on `pagehide`, before the way back to Hoard and in `unmount()`, which now returns a promise. The wrong comment in `platform.ts` is fixed.
- Should-fix 1 to 6 are done:
  - session: the token request is retried, a later session from the parent replaces the token, and only the parent is trusted;
  - CSP: a static meta in the built pages, plus `webCsp(host)` at run time;
  - `clearDistillCache()`, with the memory cost noted in ISSUES 91;
  - `web.css` uses design tokens;
  - one mount at a time, requests aborted at unmount, `__distillAssetBase` cleared;
  - the token is cleared on close.
- `WEB_BRIDGE_MEMBERS` is shown in `state().web.bridge`.
- Suites:
  - Vitest: 1305/1306. The one failure is ISSUES 90, a test bug: its regex matches every string and also matches the host origin the test before it requires.
  - Lint clean; build and build:web OK.
  - Browser e2e: 470/470 on the second full run. The first full run had 469/470: one T13 test timed out tearing down the Hoard stub; it passed when run alone and on the second full run.
  - Electron e2e: 98/98. Ref: 79 + 79.
