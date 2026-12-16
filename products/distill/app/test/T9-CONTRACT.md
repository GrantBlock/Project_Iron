<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T9 contract: what the tests need (Lydia, Team A)

Written before the code, for the Coder. The ticket (`../../tickets/T9.md`) is the source; where it is silent the choice is marked **(A)**, the smallest that fits. If an (A) looks wrong, put a row in `ISSUES.md`; do not edit the tests. Paths are relative to `products/distill/app/`. Invented names only (`pc-1`..`pc-3`, `Plant`, the "secret" clip is the made-up string `FAKE-SECRET-clip-do-not-show-0000`). Grant's 2026-12-13 decisions apply: no backwards compatibility, no symlinks, (A) defaults; YAML repair stays Draft (nothing here repairs front matter).

## Tests
| File | Runs | Covers |
| --- | --- | --- |
| `test/t9-model.test.ts` | `pnpm test` | pure helpers `src/integrations/model.ts` |
| `test/t9-platform.test.ts` | `pnpm test` | `platform.integrations` over the bridge, the web stub, replies checked, a secret clip refused |
| `test/t9-ipc.test.ts` | `pnpm test` | the main process: seven `distill:integrations:*` channels through `registerIpc` against the fake host and the fake Agent (HTTP) |
| `test/t9-fakes.test.ts` | `pnpm test` | the additions to the fake Netting server and the fake Agent (green from the start: test support) |
| `e2e/t9-integrations.spec.ts` | `pnpm e2e` | every acceptance bullet, in the browser, on the T4 fake bridge plus the T9 member (`test/t9-fake-bridge.ts`) |
| `e2e-electron/t9-integrations.spec.ts` | `xvfb-run -a pnpm e2e:electron` | the real app: temp Local library, fake host (core routes), fake Agent over HTTP; disk, host log and Agent log are the judges |
| `reference/specs/t9-integrations.spec.ts` | `pnpm ref` | layout of the Jolt clipboard section (`RightPanel.dc.html`) and of the Local-file warning (`JoltPicker.dc.html`), design first (`reference/SPECS-T9.md`) |
| helpers, not tests | | `test/t9-fixtures.ts`, `test/t9-fake-bridge.ts`, `test/fake-agent/index.ts`, `reference/t9-fixture.ts`, `reference/t9-design-shim.ts` |

Ticket Acceptance, bullet by bullet. **[T9-1]** a clip inserts at the cursor, text exact, an image saved in `.assets/`; a Jolt file is inserted as a link and no file is copied, a Local Jolt file in a Shared note triggers T4's warning and marker; a Frag shot is copied into `.assets/` and the summary inserted with `source:` set: `e2e` "the clips panel", "Insert file", "Insert from Frag" and `e2e-electron` tests 1 to 3. **[T9-2]** a clip flagged secret is never listed: `e2e` "a clip flagged secret is never listed", `t9-model` "secrets are never listed", `t9-platform` "a clip flagged secret never gets past the platform", `t9-ipc` "a clip the host lists but flags secret is dropped here". **[T9-3]** Open in Jolt calls `jolt.reveal`: `e2e` "Open in Jolt", `t9-ipc`, `e2e-electron` test 2. **[T9-4]** Send to Collide sends `apps/open { app: "collide", path }` with the note path and nothing else, nothing read back: `e2e` "Send to Collide: one way", `t9-ipc` "Send to Collide (O12)", `e2e-electron` test 2. **[T9-5]** New note from a Frag session: `e2e` and `e2e-electron` test 3. **[T9-7]** no host and no Agent: buttons disabled or hidden with a reason, no console errors: `e2e` "with no host and no Agent" (four cases), `e2e-electron` tests 4 to 7. (Ticket Build 7 is bullet 7 of Build; the acceptance bullet is the third.)

## Older tests: none change
- **T5 `e2e/t5-editor.spec.ts` "has the buttons of the design; clip, Frag, pen and mic are disabled until T9, T12 and T16" stays valid and green.** It runs on T5's bridge, which has **no `integrations` member**, so there is no host and no Agent and T9 keeps `Insert clip` and `Insert from Frag` **disabled, not hidden** (the toolbar buttons are never hidden: T5's test needs them present and disabled). The test title still says "until T9" but its assertion holds. T9 enables them only when `platform.integrations.status()` says so. No edit, no stop.
- **T4 `e2e/t4-sidebar.spec.ts` "Reveal in Jolt is a stub until T9"** (no Agent on T4's bridge): `Reveal in Jolt` stays in the note menu; with no Agent a click shows `sidebar-notice` naming Jolt (and, T9, the Agent), calls nothing, changes nothing. The T4 note menu list and folder menu list (`["New folder", "New note", "Pin"]`) stay exactly as they are when there is no Agent: the folder item `Reveal in Jolt` exists **only with an Agent** (hidden otherwise, A). The library header menu is unchanged.
- **T1/T6 right panel:** the four `section-header` buttons (`outline`, `backlinks`, `tags-properties`, `ai-notes`) and their exact order and labels stay; no `section-body` shows with no note open. The clips section is **not** a fifth `section-header`; it has its own ids (below) and sits below the four.
- T4 Jolt-link finder (`src/sidebar/joltLinks.ts`) and its warning / marker are used as they are: T9's links match its `[label](jolt://local|shared/<path>)` shape (no spaces, no `)` in the target).

## Dependencies
None new. The Agent and the core are reached with `fetch` from the main process (as T3's adapter); base64 with `Buffer`/`atob`. `zod` for replies as in T8/T14.

## Names used by Vitest (new module `src/integrations/model.ts`)
```ts
export function joltTarget(scope: "local" | "shared", path: string): string       // "jolt://shared/Drawings/Line%203/x.pdf": each segment encodeURIComponent'd, "(" ")" too ("%28" "%29"), "/" kept
export function joltLink(pick: { scope: "local" | "shared"; path: string; name: string }): string   // "[name](target)"; "[" "]" in name become "\[" "\]"; line breaks become a space
export function listableClips<T extends { secret?: unknown }>(clips: T[]): T[]    // drops every clip whose `secret` is anything but undefined or false (A: "yes", 1 count as flagged); order kept; input not changed
export function clipImageName(now: Date, taken: Iterable<string>, mime?: string): string   // "clip-YYYY-MM-DD-HHMM.png" in local time, "-2", "-3" when taken, extension as T5's paste (jpeg -> jpg, webp, gif, unknown -> png)
export function clipAge(createdAt: string, now: number): string                   // "now" (< 1 min, future, bad date), "12 min", "59 min", "1 h" .. "23 h", "1 d" ..
export function summaryQuote(summary: string): string                             // every line "> " + line, a blank line ">"; CRLF -> LF; trailing newlines dropped
export function fragBlock(i: { notePath: string; shots: string[]; summary: string | null }): string   // shots' "![[<note>.assets/<file>]]" one per line, a blank line, the quote; a missing part leaves no blank lines; nothing = ""
export function fragSource(sessionId: string): { app: "frag"; ref: string }
export function fragNoteBody(i: { title: string; summary: string }): string       // "# <title>\n\n<quote>\n"; empty summary => "# <title>\n"
```
`assetEmbed` and `assetFileName` (T5, `src/editor/assets.ts`) are reused for shots and embeds.

## The platform (`src/platform/`)
```ts
export interface IntegrationStatus { agent: boolean; host: boolean }
export type JoltPick = { scope: "local" | "shared"; path: string; name: string; device?: string }   // path after the scheme; no "..", no "\", not empty
export interface Clip { id: string; kind: "text" | "markdown" | "code" | "image"; text?: string /* caption for an image */; mime?: string; bytes?: Uint8Array /* image only */; app: string; device: string; createdAt: string }   // no `secret` field
export interface FragSessionInfo { id: string; title: string; startedAt: string; endedAt?: string; device: string; shots: number }
export interface FragSession { id: string; title: string; startedAt: string; endedAt?: string; device: string; summary: string; shots: { id: string; name: string; mime: string; bytes: Uint8Array }[] }
Platform.integrations: {
  status(): Promise<IntegrationStatus>                                             // never throws: no bridge member, a rejection or a wrong shape = { agent: false, host: false }
  jolt: { pick(req: { types: string[] }): Promise<JoltPick | null>; reveal(req: { library: string; path: string }): Promise<void> }
  apps: { open(req: { app: "collide"; library: string; path: string }): Promise<void> }   // resolves undefined whatever the bridge answers (O12); anything but "collide" or an empty path throws before the bridge
  clips(limit?: number): Promise<Clip[]>                                           // limit default 50; secrets dropped here as well (A, defence in depth); base64 -> bytes
  frag: { sessions(): Promise<FragSessionInfo[]>; session(id: string): Promise<FragSession> }   // "" id throws before the bridge
}
```
**Bridge** `window.distill.integrations` (optional, Electron's preload and the T9 browser fake; absent on every older fake and on the web build): `{ status(), jolt: { pick(req), reveal(req) }, apps: { open(req) }, clips(limit), frag: { sessions(), session(id) } }` with the same arguments; `clips` and `frag.session` return the host's JSON (`dataBase64`, `secret?`), which `desktop.ts` checks with zod and converts. A missing member makes every call except `status` reject "… is not available" (web: "… is not available on web"). `pick({ types })` is called with `types: ["*"]` (A: any file type). A rejection of the bridge is the platform's rejection with its message.

## The main process (`src/native/ipc.ts`, `electron/main.cjs`, `electron/preload.cjs`)
`registerIpc(deps)` gets `agent?: { url: string; token: string } | null` next to `netting`. In Electron it comes from `DISTILL_AGENT_URL` / `DISTILL_AGENT_TOKEN` (**unpackaged and `DISTILL_E2E=1` only**, loopback http(s) URL only, like `DISTILL_NETTING_URL`); the real Agent at `127.0.0.1:3800` replaces it later. Neither token reaches the page, a log, a reply or an error text. Channels (sender checked as the T5 ones; replies `{ ok, value | error }`):
| Channel | Argument | Does |
| --- | --- | --- |
| `distill:integrations:status` | none | `{ agent, host }`. agent: `GET <agent>/agent/status` with the app token answers 2xx within 1.5 s; host: the Shared host answers (the T3 probe, `online`). A refused token, a timeout, a stopped server or nothing configured = false. Never rejects |
| `distill:integrations:jolt-pick` | `{ types: string[] }` (1 or more) | `POST <agent>/agent/jolt/pick` body exactly `{ types }`, answer `{ pick: JoltPick \| null }`; a pick with `..` or `\` in the path is refused |
| `distill:integrations:jolt-reveal` | `{ library, path }` | `POST <agent>/agent/jolt/reveal` body exactly `{ path: <agent path> }` |
| `distill:integrations:apps-open` | `{ app: "collide", library, path }` | `POST <agent>/agent/apps/open` body exactly `{ app: "collide", path: <agent path> }`; the answer is discarded (O12); reads and writes nothing |
| `distill:integrations:clips` | `limit` | `GET <core>/jolt/clips?limit=<limit>`; flagged-secret clips removed in the main process (A); returns the host's clip JSON |
| `distill:integrations:frag-sessions` | none | `GET <core>/frag/sessions` |
| `distill:integrations:frag-session` | `id` (1 or more characters) | `GET <core>/frag/sessions/<id>` (404 = `not-found: <id>`) |
**Agent path (A):** `<library root>/<library-relative path>` with `/` separators, the library's `root` from `libraries.json`: the absolute folder for a Local library, the host path (`Shared/Plant/Handbook.md`) for a Shared one; an empty path is the root itself. An unknown library = `not-found`; a path with a `..` segment, a backslash, or starting with `/` = `bad-path`; both before any Agent call. The page never learns a disk path.
**Errors:** no Agent configured, down, refusing or timing out = `unavailable: <words naming the Netting Agent>` (message matches `/^unavailable: .*agent/i`); no host configured, offline or unauthorized = `unavailable: <words naming the Netting host>` (`/^unavailable: .*host/i`), no request made when none is configured. Core and Agent requests use the same timeouts as T3 (a half-open host does not freeze the app).

## Fake core routes (additions to `test/fake-netting`, done; Bearer token like every route)
`GET /jolt/clips?limit=N` -> `{ clips: FakeClip[] }` newest first as set with `setClips`; `setHostFiltersSecrets(true)` removes `secret: true` clips (the real host does; default off, so the app's own filter is proven). `GET /frag/sessions` -> `{ sessions: [{ id, title, startedAt, endedAt?, device, shots: <count> }] }`. `GET /frag/sessions/{id}` -> `{ id, title, startedAt, endedAt?, device, summary, shots: [{ id, name, mime, dataBase64 }] }`, 404 for an unknown id. `coreRequests()` lists `{ method, route, query, auth }`, `clearCoreRequests()`. A clip: `{ id, kind: "text" | "markdown" | "code" | "image", text?, mime?, dataBase64?, app, device, createdAt, secret?: true }`.

## The fake Agent (`test/fake-agent`, done)
HTTP on a free loopback port, base `/api/v1`, `Authorization: Bearer <token>`: `GET /agent/status` -> 200 `{ ok }`; `POST /agent/jolt/pick { types }` -> `{ pick }` scripted by `answerPick(...)` (then `null`); `POST /agent/jolt/reveal { path }` -> `{}`; `POST /agent/apps/open { app, path }` -> `setOpenReply(...)` (default `{}`). It logs `{ seq, call, body, authorized, at }`; `setDown(true)` drops connections. The browser fake (`installT9`) implements the same behind `window.distill.integrations` at the **platform** level (it takes `{ library, path }`, not an absolute path) and logs every call with its page time.

## UI ids and behaviour
**Availability (A):** the page asks `platform.integrations.status()` at start and every 4 s (like `libraries()`); `state().integrations` = `{ agent, host, clips }` (`clips` = cards listed; version stays 1, field added to `refState.ts`, `reference/HOOK.md` updated by the Coder). Mapping: **Agent** needs Insert file, Send to Collide, Reveal in Jolt; **host** needs Insert clip, the clips list, Insert from Frag, New note from Frag session (Frag needs no Agent).

| Where | Contract |
| --- | --- |
| toolbar (`editor-toolbar`) | four buttons by exact accessible name: `Insert file` (Agent), `Insert clip` (host), `Insert from Frag` (host), `Send to Collide` (Agent, and the tab has a file). T5's names and states are unchanged. A button whose backend is missing is **disabled (native `disabled`), not hidden**, with a `title` that says why: `/agent/i` for Agent buttons, `/host/i` for host buttons; `Send to Collide` on a note with no file yet is disabled with a `title` matching `/save|no file|empty/i` (A). Clicking a button never moves focus or selection out of the editor; after an insert the editor has focus and the cursor sits after the inserted text |
| `Insert file` | `platform.integrations.jolt.pick({ types: ["*"] })`; a pick inserts `joltLink(pick)` at the cursor, copies nothing, creates no file; a Local pick in a Shared note triggers T4's `jolt-warning` and `jolt-link-marker` (once per target and note, T4's rule); `null` (Jolt's window closed) changes nothing, no notice; a rejection shows `editor-notice` (`/jolt\|agent/i`) and changes nothing. The Jolt window is Jolt's own (the real Agent shows it, design screen 6); Distill draws none (A, ISSUES) |
| `Insert clip` | opens the Clipboard section (`clips-header` `aria-expanded="true"`) |
| `clips-section` / `clips-header` | in `[data-col="right"]`, below the four T1 sections; `clips-header` is a button, `aria-expanded`, title text "Jolt clipboard"; its state is kept per device (A: default expanded when a note is open and the host is there). Not `section-header` / `section-body` |
| `clips-body` | `clips-refresh` (button "Refresh clips": asks the core again), `clips-list`; fetched when the section opens, on refresh and every 10 s while open and visible (A). Inside, in the layout of `RightPanel.dc.html` (`reference/SPECS-T9.md`): `clips-mark`, `clips-title` ("Jolt clipboard"), `clips-group-label` (`RECENT · <n>`) |
| `clip-item` | one button per listable clip in the host's order, `data-id`, `data-kind`; inside `clip-text` (the clip's text, or an image clip's caption; two lines), `clip-meta` (`<device> · <app>` and `clipAge`), `clip-dot`, and `clip-thumb` (image clips only). **Disabled with no note open** (a click does nothing). A click inserts at the cursor of the **active tab** and returns focus to the editor |
| insertion | text, markdown and code clips: `clip.text` **as is** (no added newline, no fence). Image clips: bytes saved unchanged through the store `create` as `<note>.assets/clip-….<ext>` (`clipImageName`, the note saved first if it never was, as T5), `assetEmbed` inserted; the caption is not inserted. A Shared note's asset goes through the Shared store like T5's |
| `clips-unavailable` | `role="status"`, shown instead of the list when there is no host or the core failed; text names the host (`/host/i`); no `clip-item`. After a failed fetch the next refresh may succeed and remove it |
| `clips-empty` | the host answered with nothing listable |
| `clips-hidden-note` | only when the page itself dropped n >= 1 flagged clips: `n clips hidden: Jolt flagged them as secrets.` (1: `1 clip hidden: Jolt flagged it as a secret.`), as the design's line; absent when the host filtered them (A) |
| secrets | a clip with `secret` set is never in the DOM, `state()`, a log or a notice; the page never holds its text (dropped in the main process and again in `platform`) |
| Open in Jolt | sidebar context menu `Reveal in Jolt` on a note (always present) and on a folder (only with an Agent) -> `platform.integrations.jolt.reveal({ library, path })` (a folder's path is its path; nothing else changes). No Agent: a note's item answers `sidebar-notice` naming Jolt and the Agent (`/jolt/i`, `/agent/i`), calls nothing; a failure shows `sidebar-notice` (`/jolt\|agent/i`) |
| `Send to Collide` | `platform.integrations.apps.open({ app: "collide", library, path })` for the active tab's note; **a note with unsaved edits is saved first** (the write is before the call, A); nothing else is sent, **nothing is read back (O12)**: whatever the Agent answers is not shown or stored, no callouts, no file written; a failure shows `editor-notice` (`/collide\|agent/i`) |
| `Insert from Frag` -> `frag-dialog` | `role="dialog"`, closes on Escape and `frag-close`; `frag-session` rows (button, `data-id`) in the host's order with title, device and `<n> shots` (`0 shots` or `no shots`); a click selects one and loads it (`platform.integrations.frag.session(id)`), showing `frag-summary-check` (checkbox "Summary") and one `frag-shot-check` per shot (`data-id`); defaults are the app's choice (the tests set every box); `frag-insert` (disabled until a box is checked), `frag-new-note`; `frag-error` (`role="alert"`) when the session cannot be loaded (Insert then disabled) |
| Frag insertion | shots copied unchanged to `<note>.assets/<assetFileName(shot.name)>`, then `fragBlock` inserted **exactly at the cursor** (no newline fixing, A), then `source` set in the front matter to `fragSource(id)` through T2 `updateFrontMatter` and the tab's normal save (a note that has a `source` already gets the new one, A; only `source` and `updated` change). Any Frag insert sets it, summary or shots |
| New note from Frag session | `frag-new-note`: a note named `fileNameFor(title) + ".md"` (a taken name ` 2`, ` 3`) in the library and folder Ctrl+N would use (T4: the selected folder, else first reachable Shared library, else first Local), body `fragNoteBody` (summary only, no shots, A), front matter `id`, `created`, `updated`, `source` = `fragSource(id)`; opened in a tab, not dirty; the dialog closes |

## Design vs spec (ISSUES rows to write)
1. The design's clip card is selected first and then offers `Insert at cursor`, `Pin`, `New page`; its chips (All, Text, Images, Code), Sync toggle and PINNED group exist too. The ticket says a click inserts at the cursor and lists none of the rest, so the app builds none of them (A). Grant: say if Pin, filters or New page should come.
2. Screen 6 (`JoltPicker.dc.html`) is a Jolt window ("Jolt window chrome uses Jolt's flame"); the real `jolt.pick` shows it through the Agent. Run 1 draws **no** picker in Distill (unlike T8's conflict window, ISSUES 8, which the Planner asked to be drawn): the fake Agent answers at once. If Grant wants the picker drawn in-app in Run 1, T9 needs a file-list call the ticket does not list.
3. Slash menu: not built (ISSUES 4), so Insert file is toolbar only.
4. The warning's look: the design's amber line (`reference/SPECS-T9.md`); T4's banner is restyled to it.

## Not tested (A)
Real Jolt, Collide, Frag, Agent processes; AI Condense (T10); phone layout (T13); clip pinning; a clip's real size limit; more than 50 clips; the order of the toolbar buttons (only that each exists); the fake Agent's token rotation.
