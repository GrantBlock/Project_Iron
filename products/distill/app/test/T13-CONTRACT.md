<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T13 contract: what the tests need (Lydia, Team A)

Written before the code, for the Coder. The ticket (`../../tickets/T13.md`), `../../SPEC.md` ("Tech stack: Two builds", "In Hoard", "Integrations: Hoard", O8, O13, O16, O18) and **what Hoard already does for Distill** are the sources. Hoard's H13 (`products/hoard/app/src/screens/DistillScreen.tsx`, `fake/distill.mjs`, `TEST-CONTRACT.md` "H13", `reports/H13-build.md`, Hoard ISSUES 40–42) frames **Distill's web build at `/hoard/distill/`** in a **same-origin iframe with no sandbox**, probes it with one `HEAD /hoard/distill/` (404 = not installed), passes **no token** (not in the URL, a header or a cookie), and says Distill must use only its own storage keys (IndexedDB `distill*`, `distill.*` in localStorage) and a service worker scope of `/hoard/distill/` only. Hoard has no mount API call into Distill; the ticket's `mountDistill` is for a host page that does call it (the Hoard stub; "Hoard's own run does the real mount", O18). Where the sources are silent the choice is marked **(A)**, the smallest that fits. If an (A) looks wrong, put a row in `ISSUES.md`; do not edit the tests. Paths are relative to `products/distill/app/`. No real Hoard, Netting or AI call: the fakes are `test/fake-netting` (CORS added, test support) and the Hoard stub `test/hoard-stub/`. `products/hoard/` is never edited.

## What "web build for Hoard" adds to `build:web` (the pinned scope)
`pnpm build:web` exists since T1 and builds `web.html` -> `dist-web/` with `src/platform/web.ts`, a stub whose members throw "not available on web". T13 adds, and only this:
1. **A build that can sit at `/hoard/distill/`:** relative asset URLs (`base: "./"`; the same files then run at `/` too, so the T1 web-build test that serves `dist-web/` at the root stays valid), an `index.html` identical to `web.html` (Hoard's probe asks for the directory), and a **library module `mount.js`** exporting `mountDistill` next to the app. `pnpm build:web --outDir X` builds there (the T13 tests use `dist-web-t13`, git-ignored and not linted).
2. **A real web platform**, `createWebPlatform(deps)` in `src/web/platform.ts`, used by the web entry. The `web` constant of `src/platform/web.ts` stays exactly as T1 left it (the unconfigured stub; the old Vitest tests of T1 and T7 to T14 keep passing against it).
3. **A session:** the Netting host's API base and the device token arrive from the page that hosts Distill, never from a note or a file.
4. **The mount API** `mountDistill(element, options)`.
5. **A touch layout** for phone and iPad, AI notes as a bottom sheet, big tap targets.
6. **Hoard's storage rules** kept.
The desktop build is unchanged (its suites pass as they are).

## Tests
| File | Runs | Covers |
| --- | --- | --- |
| `test/t13-model.test.ts` | `pnpm test` | pure helpers `src/web/layout.ts`, `options.ts`, `handshake.ts`, `libraries.ts` |
| `test/t13-fakes.test.ts` | `pnpm test` | CORS on the fake Netting host (green from the start: test support) |
| `e2e/t13-web-hoard.spec.ts` | `pnpm e2e` | the **built** web build, served by the Hoard stub under `/hoard/distill/` against the fake host: phone (390x844) and iPad (820x1180) touch contexts: boot by handshake, open a library and a note, edit and autosave, search, AI notes sheet, offline queue, pen with touch; the build's files; the mount API; storage and token rules; the desktop width |
| helpers, not tests | | `test/hoard-stub/server.ts`, `frame.html`, `mount.html` |
No Electron or reference spec: the desktop build is untouched (its suites are the check) and there is no design screen for the touch layout (ISSUES).

Ticket Acceptance, bullet by bullet. **[T13-1]** phone and iPad against the fake server: open a library, a note, edit, autosave, search, AI notes sheet: `e2e` the five tests of each device; pen on a touch emulator draws and saves in T12's format: "the pen works with touch"; offline edits queue and drain: "offline in the web build"; **[T13-2]** build, mount API and the Hoard rules: "the built web build ...", "mountDistill ...", "bad mount options ...", "what the web build keeps to itself"; **[T13-3]** layout: "Hoard's way in" (layout, one pane at a time, tap targets, no sideways scroll), "the desktop layout is the same on the web"; **desktop unchanged:** every older suite, run unchanged.

## Older tests: none change (two things to know)
- **`src/platform/t1-platform.test.ts`** ("every other member of the stub throws 'not available on web'") and the `web` assertions of the T7 to T14 platform tests: **`web` stays the stub** (A). The configured platform is a different export, `createWebPlatform`; the web entry stops using `web` directly.
- **`e2e/t1-web-build.spec.ts`** serves `dist-web/` at the root of its own server and loads `/`: with `base: "./"` the built page works there as well as at `/hoard/distill/`. With no host page around it, the web build must start without a token and show the frame with no console error (below, `web-no-token`).

## Dependencies
None new. `fetch` and IndexedDB from the page, `zod` for options and messages. No `fake-indexeddb` (the IndexedDB code is proved in a real browser).

## Names used by Vitest (new modules under `src/web/`)
```ts
// layout.ts
export const TAP_MIN = 44                                         // px, the smallest tap target (A, the iOS minimum)
export function layoutFor(width: number): "phone" | "tablet" | "desktop"   // < 640 phone, 640..1099 tablet, >= 1100 desktop (A); a bad width = "desktop"
// options.ts
export interface MountOptions { host: { url: string; token?: string; getToken?: () => Promise<string> }; theme: "system" | "light" | "dark" | "aura"; aura?: string; libraries?: { id: string; name: string; root: string }[]; onNavigate?: (to: { to: "home" }) => void }
export function parseMountOptions(raw: unknown): { ok: true; options: MountOptions } | { ok: false; reason: string }
//   strict (no unknown keys, also inside host); theme defaults "system"; aura one of the 14 grounds; host.url an absolute http(s) address with no credentials, query or hash (the Netting API base, with /v1);
//   host.token 1..4096 characters, or getToken a function (one of the two is required, reason /token/); the reason never contains the token, whatever is wrong
// handshake.ts
export const TOKEN_REQUEST: { type: "distill:token-request"; version: 1 }
export function parseSessionMessage(data: unknown, origin: string, selfOrigin: string): { token: string; host?: string } | null
//   only { type: "hoard:session", version: 1, token: non-empty string, host?: http(s) URL } from origin === selfOrigin; anything else is null
// libraries.ts
export function librariesFromListing(entries: { name: string; kind: "file" | "dir" }[]): { id: string; name: string; root: string }[]
//   the folders (not files, not names starting with ".") of the host's `Shared/` folder, sorted by name; root `Shared/<name>`; id = lower-case name with every run of non-alphanumeric characters as "-", trimmed, made distinct with -2, -3 when two names give the same id (stable for the same listing)
```

## The web platform and the session (`src/web/`)
- **`mountDistill(element, options): { unmount(): void }`**, exported from `mount.js` (an ES module in the build). It validates `options` with `parseMountOptions` and **throws an `Error` whose message is the reason** (no token in it) before anything is created or any request is made; then renders the app into `element` with `createWebPlatform`, starts it as `start()` does and sets `state().web = { mode: "mount", token: true, host: <options.host.url>, ... }`. `unmount()` removes the app, closes IndexedDB, stops every timer and request; nothing runs after it. `onNavigate({ to: "home" })` is called when the user taps `exit-to-hoard` (a button in the libraries pane on a phone and in the app header on a tablet, shown only when `onNavigate` or a framing parent exists; in a frame it posts `{ type: "distill:navigate", to: "home" }` to the parent instead). `theme` sets `state().theme` (`aura` with `aura` the ground).
- **The web entry** (`web.html` / `index.html`) runs as Hoard frames it: **in a frame** it sends `TOKEN_REQUEST` to `window.parent` (`targetOrigin` its own origin) and takes the answer `parseSessionMessage(event.data, event.origin, location.origin)` returns (a late answer is taken too); `host` in the answer, else `location.origin + "/v1"` (A); `state().web = { mode: "frame", token: true, host }`. **Top level (no parent)**: no token, `state().web = { mode: "page", token: false }`. Without a token, `web-no-token` (`role="status"`, text names Hoard: "Open Distill from Hoard to sign in") is shown in place of the libraries, **and no request is made to any host**. An answer from another origin is ignored.
- **`createWebPlatform({ host, getToken, libraries?, pcName? })`:** `libraries()` = `options.libraries` or `librariesFromListing(GET /files?scope=shared&path=Shared)`; every library is **Shared** (no Local libraries on the web, A); the store is `createSharedStore` over `fetch` with the token read per call and never stored; the sync layer of T8 (If-Match on every write, conflicts, offline queue drained in order, Shared cache) with the queue and the cache in **IndexedDB `distill`** (stores of its own) so they survive a reload (A); the last library listing is cached so an offline reload still shows the libraries and the cached notes; `ai` through the host (`POST /ai/run`; no direct Claude on the web, A); `ink` `{ available: true }`; `integrations` (Jolt, Frag, Collide) unavailable as `web` says (the Agent is a desktop thing); `searchCache` not kept (the index is rebuilt from the notes); `settings` none; `libraryAdmin` none; `jolt.resolveConflict` the in-app window.
- **Hoard's rules (A, from Hoard ISSUES 40 and the H13 report):** IndexedDB names start `distill`; localStorage keys start `distill.`; `hoard*` is never opened, read or written; a service worker, if any, is registered at scope `/hoard/distill/` only; the token is never in a URL, a header to the page's own origin, a cookie, localStorage or IndexedDB, a note or a log; the page never sends `Authorization` to its own origin (the Hoard stub's request log shows none).
- **Handshake and the real Hoard (A, ISSUES):** Hoard's `DistillScreen` does not answer `distill:token-request` today and `products/hoard/` is not edited here; the stub answers it. A Hoard ticket answers it (or passes the session another way); until then a real Hoard shows `web-no-token`.

## The touch layout (A: Hoard's look with Distill's slate accent)
`state().layout` and `data-layout` on `app-root` (new `data-testid="app-root"` on the app's outermost element) follow `layoutFor(window.innerWidth)` and change with a resize. `state().web.pane` = `"libraries" | "notes" | "editor"` on a phone, `null` on a tablet and desktop. `state().web.sheet` = the AI notes sheet is open.

| Where | Contract |
| --- | --- |
| phone (< 640 px) | **one pane at a time:** `pane-libraries` (rows `library-item`, `data-library`), then `pane-notes` (the library's folders `folder-item` and notes `note-item`, `data-path`, a folder opens its contents), then `pane-editor` (the live editor, toolbar); the others are hidden (`toBeHidden`). `pane-back` (not in the first pane) goes up one pane. `search-open` (toolbar of every pane) opens T7's palette (`quick-input`, `quick-row` rows with `data-path`); a tap on a row opens the note in `pane-editor`. Only the opened note's tab is shown (no tab strip, A) |
| tablet (640 to 1099 px, iPad) | the left sidebar (`col-left`: T4's trees `tree-item` / `note-row` / `folder-row`, library headers) and the editor side by side; no `pane-*`; `search-open` is in the header; the right column is not drawn (AI notes in the sheet, below) |
| desktop (>= 1100 px) | exactly the desktop layout (three columns `col-left`, `col-view`, `col-right`), no `pane-*`, no `search-open`, no sheet (the right panel's AI notes as today) |
| AI notes sheet (phone and tablet, A) | `ai-sheet-open` (a button in the editor's header or toolbar) opens `ai-sheet` (`role="dialog"`, `aria-label` "AI notes"): a bottom sheet as wide as the screen, resting on the bottom edge, at most 92 % of the height, with `ai-sheet-close`. It holds the AI notes section of the active note with T10's ids (`ai-entry`, `ai-copy`, `ai-delete`, `ai-insert`, ...). The Distill menu (T10) works on touch; with no host the AI group is hidden as T10 says |
| tap targets | on a phone, `library-item`, `folder-item`, `note-item`, `pane-back`, `search-open`, `ai-sheet-open`, `ai-sheet-close` and the toolbar's buttons are at least 44 x 44 px (`TAP_MIN`) |
| no sideways scroll | at 390 and 820 px `document.documentElement.scrollWidth <= window.innerWidth` |
| pen | the pen (T12) works with touch and pen pointers; the ink dialog fills the screen on a phone |
| keyboard | Ctrl keys still work on a tablet with a keyboard; nothing needs a hover or a right click on touch (the sidebar's context menu opens on a long press, A, not tested) |

## `state()` (new field)
`state().layout` and `state().web = { mode: "mount" | "frame" | "page", token: boolean, host: string | null, pane: "libraries" | "notes" | "editor" | null, sheet: boolean }`; also on the desktop build: `layout` "desktop", `web` `{ mode: "page", token: false, host: null, pane: null, sheet: false }` (A). Version stays 1, `reference/HOOK.md` updated by the Coder.

## The Hoard stub (`test/hoard-stub/`, done)
`startHoardStub({ distDir, netting })`: a node server serving the build at `/hoard/distill/*` (404 for a missing file, HEAD supported), `/hoard/frame.html` (Hoard's Distill screen: an iframe at `/hoard/distill/` (or `?distill=<url>`), answers `distill:token-request` with `{ type: "hoard:session", version: 1, token, host }` unless `?answer=0`, records `distill:navigate` messages, plants IndexedDB `hoard` and localStorage `hoard.theme` with sentinel values) and `/hoard/mount.html` (imports `mount.js`, calls `mountDistill` with the fake host, `?theme=`, or the raw options of `?bad=`). `requests()` logs every request with `auth` and `cookie` flags. Fake Netting answers CORS (preflight before the token check; allow-origin `*`, headers exposed).

## Design vs spec (ISSUES rows to write)
1. **Hoard has no call into Distill** (a frame, no token): the handshake is Distill's addition; Hoard needs a small change to answer it (ISSUES, for the Planner/Grant).
2. **No design screen for the touch layout** (SPEC: "Layout follows Hoard's look"): no reference spec; the layout rules above are (A).
3. **The Hoard frame has `allow=""`**: the microphone for audio notes (T16) needs `allow="microphone"` (Hoard's own next-run ticket).
4. **No Local libraries and no direct Claude on the web** (SPEC says so for Local; Claude is an (A)).
5. **`web` stays the stub; `createWebPlatform` is new.**

## Not tested (A)
The real Hoard app, App Store/Play builds, a real iPhone or iPad (Grant's checks), a long press for the context menu, the web build's service worker (none is required), the microphone, rotating the device, more than two libraries, a host with a different path than `/v1`, a Distill build served from another origin than Hoard's.
