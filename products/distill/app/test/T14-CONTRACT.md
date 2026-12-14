<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T14 contract: what the tests need (Lydia, Team A)

Written before the code, for the Coder. The ticket (`../../tickets/T14.md`) is the source; where it is silent the choice is marked **(A)**, the smallest that fits. If an (A) looks wrong, put a row in `ISSUES.md`; do not edit the tests. Paths are relative to `products/distill/app/`. Invented names only (`Plant Notes`, `Shared/Plant`, `pc-1`, `netting-host.example:8443`); the keys and token in the tests are obviously fake. Grant's lines in `docs/agentic-dev-plan.md` apply: no backwards compatibility, no symlinks, YAML repair rule is Draft, queue runs use (A) defaults. **No existing test changes** (list at the end).

## Tests
| File | Runs | Covers |
| --- | --- | --- |
| `test/t14-schema.test.ts` | `pnpm test` | the settings schema: defaults, every value, strict shape, the host address, no field that could hold a secret |
| `test/t14-store.test.ts` | `pnpm test` | the settings store: load, persistence, bad file -> defaults + notice + `settings.bad.json`, One Save all-or-nothing, the key only in the credential store |
| `test/t14-libraries.test.ts` | `pnpm test` | `rename` on the T3 libraries API |
| `test/t14-ipc.test.ts` | `pnpm test` | the channels through `registerIpc` with the fake credential store; sender check; libraries add / remove / rename; grep: no secret in files, replies or logs |
| `test/t14-platform.test.ts` | `pnpm test` | `platform.settings`, `platform.libraryAdmin`, the web stub; replies checked, a reply with a secret in it refused |
| `test/t14-statusbar.test.ts` | `pnpm test` | `syncPillText` and `statusBarText` (all states and combinations) |
| `test/t14-fake-netting.test.ts` | `pnpm test` | test support, green from the start: the fake host's `start()` and `setDelay()`, the fake credential store |
| `e2e/t14-settings.spec.ts` | `pnpm e2e` | the screens in the browser build on the fake bridge: Settings view, One Save, the key, editor and theme effects, Libraries, the notice, the five pill states and the click on Conflict, the status bar, `state()` |
| `e2e-electron/t14-settings.spec.ts` | `xvfb-run -a pnpm e2e:electron` | the real app: every setting persisted across restarts, bad file, the pill driven by the fake host (stop / start / slow / conflict), the grep test over userData, state() and logs, Libraries on disk, the status bar line |
| `reference/specs/t14-status-bar.spec.ts` | `pnpm ref` | the status bar on `StatusBar.dc.html` first, then the app; the Synced pill on `TabBar.dc.html`, then the app (`reference/SPECS-T14.md`) |
| helpers, not tests | | `test/t14-fixtures.ts`, `test/t14-fake-bridge.ts`, `test/fake-credentials/index.ts`, `reference/t14-fixture.ts`, `reference/t14-design-shim.ts`; additions to `test/fake-netting/index.ts` (`start`, `setDelay`) |

The ticket's acceptance bullets: every setting changed then a restart `[T14-1]` (e2e-electron) and `t14-store.test.ts` "each setting on its own survives"; bad file `[T14-2]` and `t14-store.test.ts` "a bad settings file"; the pill's five states `[T14-3]`, `[T14-4]` (real host) and `e2e/t14-settings.spec.ts` "the sync pill" (fake bridge); the grep test `[T14-5]`, `t14-ipc.test.ts` "no secret reaches a log", `t14-store.test.ts`, `t14-schema.test.ts` (no field name) and `e2e/t14-settings.spec.ts` "appears nowhere in the page"; reference specs on the design first. Also One Save `e2e/t14-settings.spec.ts` + `t14-store.test.ts`; the key only through the credential store `t14-store/ipc/platform`; Libraries `t14-libraries`, `t14-ipc`, `e2e` "Libraries", `[T14-6]`; theme "theme"; editor settings "editor settings are applied"; `state().settings` and `statusBar` in the e2e specs.

## Dependencies
None new. `zod` is in. The real OS credential store is the Coder's choice (A: Electron `safeStorage`, which encrypts with the OS keychain; a native keychain module is a new dependency and needs a PLAN.md line first). It is not tested (no real keychain in the tests); the fake is.

## New modules (Vitest imports them by these paths and names)

### `src/settings/schema.ts` (zod; shared by the main process, `platform` and the page)
```ts
export const SETTINGS_FILE = "settings.json"
export const CLAUDE_ACCOUNT = "claude-api-key"        // credential store accounts
export const NETTING_ACCOUNT = "netting-device-token" // reserved for the real pairing (Netting core run); T14 never writes it
export interface Settings {
  version: 1
  defaultScope: "local" | "shared"
  netting: { host: string }
  claudeConnection: { enabled: boolean }
  editor: { fontSize: number; lineWidth: "narrow" | "normal" | "wide"; sourceByDefault: boolean; spellcheck: boolean }
  pen: { defaultTool: "pen" | "highlighter" | "eraser" | "lasso"; pressure: boolean }
  theme: { mode: "system" | "light" | "dark" | "aura"; aura: AuraGround }        // AuraGround: the 14 of src/shell/prefs.ts
}
export const defaultSettings: Settings
export type SettingsError = { field: string; message: string }                      // field = dotted path ("editor.fontSize"), or "claudeKey" / "settings"
export function parseSettings(raw: unknown): { ok: true; settings: Settings } | { ok: false; errors: SettingsError[] }   // returns a new object; every wrong field is listed; an unknown key's field is the path to it with the key last (`claudeConnection.key`)
```
**Defaults:** `{ version: 1, defaultScope: "shared", netting: { host: "" }, claudeConnection: { enabled: false }, editor: { fontSize: 15, lineWidth: "normal", sourceByDefault: false, spellcheck: true }, pen: { defaultTool: "pen", pressure: true }, theme: { mode: "system", aura: "sage" } }`. The default font size is the editor's current look (15 px = `--fs-body-lg`); the default line width is the current 680 px page; Shared is the ticket's default scope; System with Sage is ISSUES 5.
**Rules (A):** strict, with no unknown key and no missing key anywhere (no backwards compatibility, so no migration: a file of another shape is a bad file). `fontSize` a whole number 12 to 24. `lineWidth` maps to the page card width: narrow 600, normal 680, wide 760 px. `netting.host`: empty, or `host`, `host:port`, `https://host`, `https://host:port` (letters, digits, dots and hyphens; at most 253 characters; port 1 to 65535); no path, no query, no user name or password, no space, no `http://`, no brackets (the placeholder `[netting-host]` is a placeholder, never a value). `claudeConnection` holds only `enabled`: **no setting is named key, token, secret, password or credential** (a test walks the names).

### `src/settings/store.ts` (main process; `fs` and the credential store are passed in)
```ts
export interface CredentialStore { get(account: string): Promise<string | null>; set(account: string, secret: string): Promise<void>; delete(account: string): Promise<void> }
export interface SettingsLoad { settings: Settings; notice: string | null; claudeKeySet: boolean }
export interface SaveInput { settings: Settings; claudeKey?: string | null }     // undefined/absent = keep the stored key, a string = set it, null = remove it
export type SaveResult = { ok: true; settings: Settings; claudeKeySet: boolean } | { ok: false; errors: SettingsError[] }
export interface SettingsStore { load(): Promise<SettingsLoad>; save(input: SaveInput): Promise<SaveResult> }
export function createSettingsStore(deps: { fs: typeof import("node:fs"); settingsDir: string; credentials: CredentialStore | null }): SettingsStore
```
`credentials: null` = this computer has no OS credential store (a key is then refused).
**load:** `<settingsDir>/settings.json` missing -> defaults, `notice: null`, **nothing written**. Valid -> the settings. **Bad** (not JSON, empty, not an object, wrong value, unknown or missing key, another version) -> the defaults, the file **moved** (renamed, never copied or deleted) to `settings.bad.json` byte for byte, and `notice` is a sentence that names `settings.bad.json` and says the defaults are used (the text is the Coder's; the e2e test only needs `settings.bad.json` in it). A kept file is never overwritten: a second bad file becomes `settings.bad-2.json`, then `-3` (A). `settings.json` is absent until the next Save. The notice is on the load that found the file only; the next `load()` has `notice: null`. `claudeKeySet` = the credential store has the Claude account (false with `null` store or a failing `get`). A returned object is a fresh copy.
**save:** one call, all or nothing (below). Pretty JSON (2 spaces) of exactly the `Settings`, a trailing newline, written to a temp file and renamed (no temp file left, also after a failure); the folder is made if needed; saves are queued in the order asked.

### One Save, all-or-nothing (as Jolt T9) (A)
1. **Validate first**: the whole `settings` (every wrong field listed, not the first) and the key (a string must be 1 to 512 characters with no white space; anything else is field `claudeKey`). Any error -> `{ ok: false, errors }`, **nothing** written anywhere: not the file, not the credential store.
2. **Then** the key change (`set` / `delete`) and the file write. If the credential store fails -> `{ ok: false, errors: [{ field: "claudeKey", message }] }`, the file untouched. If the file write fails after the key changed -> `{ ok: false, errors: [{ field: "settings", message }] }` and **the key is put back** as it was before the call. The final state is always all of it or none of it. With a `null` store a key is refused as `claudeKey` before anything is written.
3. An error message never contains the key, also not one the credential store put in its own error text (messages are the store's own words, cleaned, or generic).
`claudeConnection.enabled: true` with no key stored is allowed (A: the page says a key is missing); the Claude connection is the offline fallback only and T14 makes no Claude call (PLAN "Never in this run").

## The credential bridge
- **In the main process:** `registerIpc(deps)` gets `credentials?: CredentialStore | null` (default `null`). `electron/main.cjs` passes the real store (Coder's choice, above) unless unpackaged with `DISTILL_E2E=1` **and** `DISTILL_FAKE_CREDENTIALS_FILE=<absolute path>`: then the fake store, a JSON object `{ "<account>": "<secret>" }` in that file (created on the first `set`, an account removed on `delete`; the test's folder, never under userData). Tests only; the variable is documented in `reference/HOOK.md`. `globalThis.__distillMain` keeps exactly `["sync", "windowIcon"]` (T1's test): no new key.
- **Through `platform`:** the page reaches it only as `platform.settings.save({ settings, claudeKey })`, once per Save; it never reads a secret back. Nothing returned to the page carries a key: `SettingsLoad` and `SaveResult` have no such field, and `desktop.ts` refuses a reply that has an unknown field (`.strict()`), so a key can not leak up even by mistake.
- **Never:** in `settings.json`, `libraries.json`, the cache, the queue, `state()`, a log line (`console.*`, stdout, stderr), the DOM after the Save (the field is cleared), `localStorage` / `sessionStorage`, or any file the app writes in userData in plain text, base64 or hex (a grep test walks userData, Chromium's files included). The real store may keep an OS-encrypted blob in userData (A: `credentials.bin` from `safeStorage`); it is not the key.
- The Netting device token: unchanged from T3/T8 (the injected `credentials.get()`; the e2e host token comes from the environment). Pairing is a stub (A, below). The grep test includes the fake host's token.

## Libraries (the T3 API)
`LibrariesApi` (`src/native/libraries.ts`) gets `rename(id: string, name: string): Promise<Library>` next to `add`, `remove`, `list`. The name is trimmed, 1 to 80 characters (else `LibraryError("invalid")`), an unknown id is `not-found`; the id, root, scope and place in the list stay; two libraries may share a name (A: the id is the identity). **A display name is per device (A):** only `libraries.json` changes, never `.distill/library.json` or any file in the library. `add` and `remove` are unchanged (a missing Local folder is `not-found`, the same folder twice is `duplicate`; remove leaves the files). Libraries stay in `libraries.json` (T3), not in `settings.json` (A: the spec's `Settings.libraries[]` is that file).
**Library changes apply at once and are not part of One Save (A):** each call is one atomic T3 change; a Save never touches `libraries.json`, and a library change never touches `settings.json`.

## Platform and bridge (`src/platform/`, `electron/preload.cjs`, `src/native/ipc.ts`)
```ts
Platform.settings: {
  load(): Promise<SettingsLoad | null>                       // null when the bridge has no `settings` member (web build, older fake bridges)
  save(input: SaveInput): Promise<SaveResult>                // malformed input (no settings, a key that is not string/null, an extra property) throws before the bridge is called; no member -> rejects
}
Platform.libraryAdmin: {
  list(): Promise<Library[]>                                 // { id, name, root, scope, isObsidianVault }
  add(input: { name: string; root: string; scope: "local" | "shared" }): Promise<Library>
  remove(id: string): Promise<void>
  rename(id: string, name: string): Promise<Library>
  pick(): Promise<string | null>                             // the OS folder dialog (Electron `dialog.showOpenDialog`); not driven by the tests
}
```
Bridge: `window.distill.settings = { load, save }`, `window.distill.libraryAdmin = { list, add, remove, rename, pick }`. Channels (all check the sender like the T5 ones; replies `{ ok, value | error }`): `distill:settings:load` (), `distill:settings:save` (`{ settings, claudeKey? }`, **strict**: an extra property or a key that is not a string / null is a channel error `invalid`, and the key is never in an error text), `distill:libraries:list`, `:add` (`{ name, root, scope }` strict), `:remove` (id), `:rename` (id, name), `:pick`. A **validation failure of a Save is a value** (`{ ok: false, errors }`), not a channel error. Library errors carry the T3 code in the message (`not-found: …`, `duplicate: …`, `invalid: …`; the page shows the reason in words). `web.ts`: `settings.load()` resolves `null`; every other member throws "… is not available on web" (T1's test only looks at function members of `web`, and these are nested).

## The Settings view (browser and real app; ids)
Opened by `open-settings` (a button "Settings" in the left sidebar footer, beside Appearance) or `Ctrl+,`; shown only when the bridge has `settings`. It is a view in the viewing area (A: not a tab, not a second window); open tabs and their unsaved text are untouched; `settings-close` goes back to the notes. Nothing is applied or sent until Save (A: no live preview). **Cancel throws the draft away and stays in the view** (the controls show the saved values again).
| Test id | Contract |
| --- | --- |
| `settings-view` | `role="region"`, `aria-label="Settings"`; present only while open |
| `settings-section-libraries`, `-scope`, `-netting`, `-claude`, `-editor`, `-pen`, `-theme` | the seven sections |
| `settings-close`, `settings-save`, `settings-cancel` | Save is `disabled` until the draft differs from what is saved or a key is typed or marked for removal; validation never disables it (an invalid Save is sent and answered) |
| `settings-saved` | `role="status"`, "Settings saved" (A), after an accepted Save; gone when the draft changes again |
| `settings-error` | `role="alert"`, after a refused Save; holds one `settings-error-item` per error, each with `data-field` = the dotted field (`editor.fontSize`, `netting.host`, `claudeKey`, `settings`) and the message in words; the draft stays as typed |
| `lib-row`, `lib-name`, `lib-scope` | one row per library, in list order: the name and "Local" / "Shared" |
| `lib-rename`, `lib-rename-input` | Rename turns the name into an input with the current name; Enter saves, Escape cancels, an empty name is refused in place (`lib-rename-error` or `settings-error`) |
| `lib-remove`, `lib-remove-text`, `lib-remove-confirm`, `lib-remove-cancel` | Remove asks first ("… Its files stay on disk."), Cancel keeps it |
| `lib-add-path`, `lib-add-name`, `lib-add-local`, `lib-add-shared`, `lib-browse`, `lib-add-error` | a folder path (a Shared library's path on the host) and a display name; the two buttons add; the fields are cleared after an add; an error (`role="alert"`) says why in words (does not exist / already a library / enter a folder). `lib-browse` calls `platform.libraryAdmin.pick()` |
| `scope-local`, `scope-shared` | radios (`role` radio, `aria-checked` or `checked`), Default scope |
| `setting-netting-host` | text, `placeholder="[netting-host]"` |
| `setting-pair`, `setting-pair-status` | "Pair this device": **a stub (A)**: the status text says pairing needs Netting core (/netting core/i); stores nothing; `state().settings.netting.paired` is always `false` |
| `setting-claude-enabled` | checkbox |
| `setting-claude-key` | `type="password"`, `autocomplete="off"`, empty on every open and cleared after every accepted Save |
| `setting-claude-key-status` | "No key stored" / "Key stored in the OS credential store" (/no key/i, /stored/i) |
| `setting-claude-key-remove` | marks the key for removal in the draft (sent as `claudeKey: null` with the Save, not before) |
| `setting-font-size` | number input, 12 to 24 (the min / max attributes may stop the spinner, never the Save) |
| `setting-line-width` | `<select>` with values `narrow`, `normal`, `wide` |
| `setting-source-default`, `setting-spellcheck` | checkboxes |
| `setting-pen-tool` | `<select>` with values `pen`, `highlighter`, `eraser`, `lasso` |
| `setting-pen-pressure` | checkbox |
| `theme-system`, `theme-light`, `theme-dark`, `theme-aura` | radios, Theme |
| `setting-aura` | `<select>` with the 14 ground values (`sage` …), always present |
| `settings-notice`, `settings-notice-dismiss` | `role="status"`, in the viewing area from start-up while the load carried a notice (a bad file), with the notice text; dismissing removes it |

**One Save sends one `platform.settings.save` call with the whole draft** (a changed key as `claudeKey: "<key>"`, an untouched key field as no property, a removal as `null`). A refused Save leaves the page as it was (nothing applied) and the draft as typed. After an accepted Save the page uses the returned settings (not its draft) and clears the key field.

## What the settings do
- **Editor font size:** the note text (`data-testid="editor"`, the `.cm-content`) has `font-size` = the setting in px, **in live preview and in Source** (A: Source keeps its mono family and takes the same size), applied to tabs already open at once.
- **Line width:** the page card (`editor-page`) is 600, 680 or 760 px wide (limited by the column), applied at once.
- **Spell check:** the editor's `spellcheck` attribute is `"true"` / `"false"`, applied at once to open tabs.
- **Source by default:** a tab opened or created after the Save starts in `"source"` (`state().tabs[i].view`); a tab already open keeps its view.
- **Default scope:** with nothing selected in the sidebar a new note (Ctrl+N, New note) goes to the first reachable library of that scope; Shared keeps today's rule (first reachable Shared library; else the first Local with the notice); Local goes to the first reachable Local library's root, no notice (A). A selected folder still wins (T4).
- **Pen:** stored and shown only (the pen arrives with T12). `defaultTool` and `pressure` are read by T12.
- **Netting host address:** stored and shown only (A): the Shared adapter keeps taking its host from the T4 test environment until real pairing (Netting core run, out of scope).
- **Theme:** the look follows `theme.mode` / `theme.aura` exactly as T1 (`data-app-theme`, `data-aura-theme` on `<html>`; System: dark computer = Dark, light computer = Aura with the Paper ground). `state().theme` and `state().aura` are the saved values.
  **Reconciliation with T1 (A):** with a bridge that has `settings`, the settings file is the one source of truth, read at start before the first paint of the look is settled; the page still writes the old `localStorage` keys `distill.theme` / `distill.aura` as a mirror, so T1's tests, which use a bridge with no `settings`, keep their behaviour. The Appearance dialog stays: its buttons call the same setter, which then **saves the theme through `platform.settings.save` (theme only, key kept)** when the bridge has `settings` (a failure shows a status line; the look still changes for the session). Without a `settings` member nothing changes from T1.

## Status bar and pill (`src/shell/statusBar.ts`; ids)
```ts
export function syncPillText(snap: SyncSnapshot, opts?: { signIn?: boolean }): string
export function statusBarText(i: { scope: "local" | "shared" | null; libraryName: string | null; path: string | null; savedAt: Date | string | null; words: number | null; error?: string | null; sync: SyncSnapshot }): string
```
**Pill (T8 wording kept):** `no-host` "No Netting host", `online` "Synced", `syncing` "Syncing", `offline` "Offline" (0 queued) or "Offline, n queued", `conflict` "Conflict · n" (n = open conflicts); a refused token ("sign in again") says "Sign in again" instead of the offline text (ISSUES 55). The `sync-pill` element has `data-state` = the snapshot's `state` (`no-host | online | syncing | offline | conflict`) and is a **`<button>` while the state is `conflict`**: a click (or Enter) opens the T8 conflict window for the **first** conflict of `state().sync.conflicts`; in every other state a click does nothing (A: not a button, or a no-op). The pill's first child is `sync-pill-dot`, a 7 px round span in the accent colour, and its text is a text node of the pill itself (design `TabBar.dc.html`; `reference/SPECS-T14.md`); the T8 conflict look (light red ground, dark red text) is unchanged.
**Status bar:** `status-bar` keeps its id and is a flex row whose **direct children are the items**. Items, left to right: `statusbar-scope` ("LOCAL" / "SHARED", bold), `statusbar-path` ("<library name>/<path>", or the path alone when the library is gone; "Not saved yet" for a note with no path, which takes the place of both the scope badge and the path: no `statusbar-scope` then, as today), `statusbar-saved` ("Saved HH:MM", local time, 24 hours; absent until a save landed), `statusbar-words` ("N words", "1 word"), `statusbar-sync` (only while the state is `syncing`: "Syncing…" with the one-character ellipsis; or `offline`: "Offline, n queued", or "Offline" when none; absent otherwise); then a spacer and the right-hand cluster (today's `Distill <version>`; the design's other right-hand items are not required). A save error (T5) stays in the bar after the path. With no note open the bar says "No note open" (and the `statusbar-sync` item if there is one); `statusbar-scope` is absent then.
**Look (design `StatusBar.dc.html`, `reference/SPECS-T14.md`):** 26 px high (24 to 28), 1 px top border, 500 11px mono text with .03em letter spacing, 12 px padding at both ends, 16 px between items, the scope badge 600 weight in its own colour, a spacer, items vertically centred.
**`state()` additions (version stays 1; extras allowed as before):**
- `statusBar: string`: the bar's text, `statusBarText` of the current state: the item texts joined by `" · "` in the order above (the right-hand cluster is not in it).
- `settings`: exactly `{ defaultScope, netting: { host, paired }, claudeConnection: { enabled, keySet }, editor, pen, theme }`: the saved settings without `version`; `netting.paired` is `false`; `keySet` is only whether a key is stored; **no secret, no other key**. Without a `settings` member in the bridge it is the defaults (with the theme from the old prefs) and `keySet: false`.
- `settingsNotice: string | null`: the notice of the load until it is dismissed.
- `theme`, `aura` (T1): follow the saved settings.

## Test support
- `test/fake-credentials/index.ts`: the fake OS store for Vitest (in-memory; `dump()`, `calls`, `failNext(op, message)`). The Electron tests use the file form (`DISTILL_FAKE_CREDENTIALS_FILE`); the browser tests use their own in-page copy in `test/t14-fake-bridge.ts` (`installT14`, `window.__t14`).
- `test/fake-netting/index.ts` (additive, T8 round 2's pattern): `start()` after `stop()` (same port, same files and log) and `setDelay(ms)` (every request answered late). Existing members and tests unchanged.
- The pill in the Electron test: **stop** = `host.stop()`, **start** = `host.start()`, **slow** = `host.setDelay(4000)` (the drain takes about 8 s, so Syncing is on screen long enough) and `setDelay(6000)` at start (the first probe, `syncing` until it answers, ISSUES 55 (1)); **conflict** = another PC's write (`externalWrite(…, { pc: "pc-2" })`) while this PC has a queued edit.

## Choices (A), for the Coder and the Planner
1. The settings schema above: names, ranges, the line-width widths, the strict shape, the host-address rule.
2. Libraries live in `libraries.json` (T3), change at once, and are outside One Save; rename is per device.
3. Settings view is a view in the viewing area, no live preview, Cancel stays in the view, Save disabled only when nothing changed.
4. The pairing button is a stub; the host address and the pen settings are stored only; the host address does not yet feed the adapter.
5. A bad file is moved to `settings.bad.json` (`-2`, `-3` for later ones), `settings.json` is absent until the next Save, the notice comes once.
6. The Claude key is validated (1 to 512 characters, no white space) and may be removed; `enabled` may be on with no key.
7. The fake credential store for the Electron tests is `DISTILL_FAKE_CREDENTIALS_FILE`; no new main-process hook key.
8. The Appearance dialog keeps working and saves the theme through the settings; `localStorage` stays as a mirror (T1's tests).
9. The status bar follows the design's values (26 px, 11 px mono, 16 px gaps); the app's `Distill <version>` stays on the right.
10. Default scope Local with nothing selected sends a new note to the first reachable Local library, no notice.

## Existing tests (none changed)
Checked against T1 to T8: the T5 status bar tests (`Saved HH:MM`, words, 22 to 32 px), T6 and T4 "not saved" checks, the T5 reference spec's status bar (22 to 32 px, a word count), T8's pill texts, `state().sync` and its Conflict look, T1's theme tests (no `settings` member: unchanged), the T1 Electron hook keys (`["sync", "windowIcon"]`), `state()` `toMatchObject` checks (extras allowed). Nothing needs to change; where T14 touches the same element it only adds (`data-state`, a dot child, library name in the path, the 26 px mono look inside the old ranges).

## Round 2 (Lydia, review r1 `reviews/T14-review-r1.md`): tests written first for must-fix 1 and 2 and should-fix 1 to 5
Planner approval given; the choices marked **(A)** stand until Grant answers the four questions of the review. No earlier test or assertion is changed; every new test is in a new file. Paths are relative to `products/distill/app/`.

| File | Runs | Covers |
| --- | --- | --- |
| `test/t14-round2-store.test.ts` | `pnpm test` | must-fix 1 at the store; should-fix 3 at the store and at the real credential store (safeStorage over `credentials.bin`, with a fake `safeStorage`) |
| `e2e/t14-round2.spec.ts` | `pnpm e2e` | must-fix 1 at the page; should-fix 1 and 4 (contrast from computed styles); should-fix 2 (a folder that failed to list) |
| `e2e-electron/t14-round2.spec.ts` | `xvfb-run -a pnpm e2e:electron` | must-fix 2 (a slow Shared host does not delay the start); should-fix 5 (a relative `DISTILL_FAKE_CREDENTIALS_FILE`) |

### Must-fix 1: a load that did not read the real file is read-only (A)
- **Store.** `readSettings` that fails with any error other than `ENOENT` (EACCES, EISDIR, EBUSY, EIO), or a bad file that could not be moved aside, leaves the store **read-only**: `load` answers the defaults and the notice ("Settings could not be read ...", as today, the file is not moved); every `save` is then refused, whatever it holds, with `{ ok: false, errors: [{ field: "settings", message }] }` where the message says the file could not be read and that nothing was saved; the file stays byte-identical, no temp file, no `settings.bad.json`, and **the credential store is not touched** (no `set`, no `delete`: all or nothing). A later `load` that reads the file (valid, or bad and moved aside, or `ENOENT`) lifts it; a later `load` that fails again keeps it. ENOENT is never read-only (a new device saves at once).
- **Page.** The page's load failed (the call rejected, or did not answer within the 4 s wait, or answered refused): Settings is **read-only** with `settings-readonly` (`role="alert"`, text says the settings could not be read and nothing is saved until they can), visible in the Settings view; Save (`settings-save`) is disabled, or a click on it shows the notice and sends nothing; the Appearance dialog's theme save does not write (no `platform.settings.save` while read-only; the theme may still change for this session only). The page asks again: automatically with backoff (first retry no sooner than 3 s after the failure, then 6 s, 12 s, capped at 15 s, never a tight loop), and `settings-retry` (a button in the notice) asks at once. A load that succeeds removes `settings-readonly`, puts the real values in `state().settings`, the controls and the look, and Save works. While it is read-only a started-late first load may not overwrite what a later one returned (the last answer wins).
- Tests: `t14-round2-store.test.ts` "must-fix 1" (4 error codes, retry lifts, a failed retry stays, ENOENT is not read-only, bad file kept as before, rename failure is read-only); `e2e/t14-round2.spec.ts` "must-fix 1" (load refused, load not answered, load that never works: retries bounded to 12 in about 12 s).

### Must-fix 2: start-up does not wait for the Shared host (A)
The first paint, `state()` and the Local libraries do not wait for any Shared probe. With the fake host answering 6 s late (`host.setDelay(6000)`) the hook answers within **1.5 s** of the window opening (A: from Farengar's 1.0 s with no Shared library) and no more than 1 s above the same app with no Shared library, the shell is drawn, `state().libraries` already lists the Local libraries, and the Shared library is listed and updated (`status` becomes `"online"`, the pill `Synced`) when the probe answers; before that it may be listed as not reachable or not listed. The settings wait (a local file) is kept. Test: `e2e-electron/t14-round2.spec.ts` [T14r2-1]. The existing T14-6 restart test is unchanged and must stay green (it reads the libraries after a restart with a fast host).

### Should-fix 1 and 4: colours (A)
Computed from `getComputedStyle` (text colour over the composited grounds behind it), WCAG ratio, 4.5:1 for the 11 px scope badge and the 12 px pill text: the scope badge (LOCAL and SHARED) on each of the 14 Aura grounds, on Light and on Dark; the Synced pill's text on its own ground on every Aura ground, Light and Dark. The Synced pill on **Dark** has its own pair: a dark ground (luminance under 0.2) and light text (over 0.4); on Light it stays the design's `#DDE8E6` (`rgb(221, 232, 230)`). How the values are chosen (per ground tokens, or the Aura ink) is the Coder's; the existing reference spec (design's #3F5858 on the app's light look) must stay green. Tests: `e2e/t14-round2.spec.ts` "should-fix 1 and 4". The Aura grounds are switched in the test by setting `data-aura-theme` on `<html>`, so the colours must follow that attribute (as every Aura token does).

### Should-fix 2: a folder that failed to list is retried and says so (A)
A library root (or an expanded folder) whose listing failed is asked again by itself with backoff: first retry 1 to 3 s after the failure, each wait not shorter than the one before, capped at 15 s; never a tight loop (the tests bound the calls: after two failures a good listing comes within 25 s in at most 8 calls; a folder that never lists is asked at most 10 times in about 20 s). While it fails the library row shows `library-list-error` (`data-library="<id>"`, inside the row of that library, text "Could not list <library name>"), gone after a good listing. The libraries poll or a change in the library list may also reset the backoff. Nothing already listed is dropped by a failed retry (offline, as today). Tests: `e2e/t14-round2.spec.ts` "should-fix 2" (the bridge's `store.list` of the root is wrapped to reject).

### Should-fix 3: an unreadable key never blocks replacing or removing it (A)
`save` treats a key that cannot be read (`credentials.get` rejects: undecryptable blob, damaged `credentials.bin`) as "no old key" for the rollback (`before = null`); a replace calls `set`, a remove **always** calls `delete` (also when the old value is unreadable); `load` still answers (`claudeKeySet: false` when it cannot tell). In the real store (`createSafeStorageCredentials`): `set` over a damaged or alien `credentials.bin` (not JSON, empty, an array, a blob that no longer decrypts) overwrites it with a valid file holding only the new blob; `delete` over a damaged file leaves a valid file without the account (or no file). No error text or file ever carries the key. Tests: `t14-round2-store.test.ts` "should-fix 3" (both levels).

### Should-fix 5: a relative `DISTILL_FAKE_CREDENTIALS_FILE` is refused loudly (A)
With `DISTILL_E2E=1`, unpackaged and the variable set to a path that is not absolute, the main process refuses: it exits with a non-zero code, or logs an error line that names `DISTILL_FAKE_CREDENTIALS_FILE` and says it must be absolute (no file contents, no path of the user's home); either way it must not quietly use the real store. An absolute path is accepted with no such line (the control). Test: `e2e-electron/t14-round2.spec.ts` [T14r2-2], which starts the app itself and reads its output from the first byte.

### Not covered here (the review's nits, not tests)
Nits 1 to 6 of the review and the three questions that are Grant's (confirm the colour values of ISSUES 64 (7), the `safeStorage` store, the 15 px Source size). The (A) numbers above (1.5 s, 4.5:1, the backoff steps) change only by a dated line from Grant.
