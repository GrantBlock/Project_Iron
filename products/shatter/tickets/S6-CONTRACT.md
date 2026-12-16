# S6 contract (what the acceptance tests check)

Written by Lydia (Tester) before the code, from `S6.md`. Hrongar builds to the names below; the tests are the definition of done. A wrong test goes to `ISSUES.md`, never edited by the Coder. Placeholders only: this repository is public (the tests use `192.0.2.x`, `example.test` and `/opt/example-tools/...`). Lines marked (A) are assumptions the tests rely on.

Tests (all under `products/shatter/app/`): `src/frag/settings.test.ts` (units, 46), `src/frag/settings-wiring.test.ts` (setupFrag, IPC table, preload), `src/frag/FragAdapter.s6.test.tsx` (hook, refresh, sidebar parts), `src/shell/FragCard.test.tsx` (Settings card), `e2e-electron/s6-ai-rule.spec.ts` (real Electron) with fixtures `e2e-electron/fixtures/fake-netting.ts` (Node server) and `e2e-electron/fixtures/marker-claude.mjs` (fake claude that leaves a trace, then behaves as Frag's `fake-claude.mjs`).

`packages/frag` is not edited. Existing tests stay green except where listed in section 7.

## 1. Settings -> Frag card (desktop only)

- `SettingsTab` (`src/shell/parts.tsx`) gains `fragSettings?: FragSettings | null` and `onSaveFrag?: (s: FragSettings) => void`. The card shows only when `desktop && fragSettings && onSaveFrag`.
- Card: `<section className="card" data-section="frag" aria-labelledby="set-frag">`, heading text **Frag** (role region, name `Frag`).
- Fields, accessible names exactly: text input **Netting host** (placeholder `[netting-host]`, empty at first) and text input **Claude Code path** (empty = `claude` on PATH). The card prints no copy of the saved values outside the two inputs (A).
- Saved by the Settings bar's one **Save** button (as Clipboard and Remote viewing): enabled only when a field changed and every field is valid. Save hands over both values trimmed: `onSaveFrag({ nettingHost, claudePath })`.
- Invalid Netting host (see 2): `aria-invalid="true"` on the input, a `role="alert"` in the card whose text names "Netting host" and never repeats a password, Save disabled.
- Shell: loads `window.shatter.frag.settings()` once, saves through `saveSettings`, then calls `frag.refresh()` (section 3); a refused save shows the error notice like the other cards.

## 2. Main: `src/frag/settings.ts` (new) and the bridge

```ts
export const FRAG_SETTINGS_FILE = "frag.json";
export interface FragSettings { nettingHost: string; claudePath: string }
export function checkNettingHost(raw: unknown): { ok: true; value: string } | { ok: false; error: string };
export function checkClaudePath(raw: unknown): { ok: true; value: string } | { ok: false; error: string };
export function createFragSettings(deps: { fs; path; userData: () => string }): { read(): FragSettings; save(v: unknown): FragSettings };
```
- Storage: `<user data>/frag.json`, `{ "nettingHost": "...", "claudePath": "..." }` (two keys only). Beside `settings.json`; never in a session folder, never in `settings.json`, never synced.
- `read()` reads the file on every call and never throws: no file, bad JSON, a non-object, a field of another type, or a stored host that fails the check (a hand edit) gives `""` for that field (A for the last).
- `save(v)` checks both fields first; either bad: nothing is written, throws an `Error` whose message names the field ("Netting host ..." / "Claude Code path ..."); good: trims, creates the folder, writes, returns what it stored.
- Netting host: trimmed; `""` allowed; `host`, `host:port` (port 1..65535) or `http(s)://host[:port]`; trailing `/` dropped; no user name or password, no path, query or fragment, no other scheme, no spaces or new lines. The message never repeats a password.
- Claude Code path: trimmed; `""` allowed; no control characters (new line, NUL), at most 1024 characters.
- `src/native/index.ts` re-exports `createFragSettings`. `electron/main.cjs` makes the store once with `native.createFragSettings({ fs, path, userData })` and passes it to both `setupFrag` and `registerBridge`.
- `setupFrag({ ..., fragSettings })`: the engine's `settings` is `() => fragSettings.read()` (read per call, no cache; the engine already re-reads `settings()` on each call). Without `fragSettings` the engine behaves as in T8b (no settings), so the T8b `frag-main.test.ts` is unchanged.
- Bridge (`src/native/bridge.ts`): `INVOKE_CHANNELS["frag.settings"] = "shatter:frag-settings"`, `["frag.saveSettings"] = "shatter:frag-save-settings"`; `BRIDGE_KEYS` gains `"frag"` (kept sorted: after `"dialog"`); `window.shatter.frag = { settings(): Promise<FragSettings>; saveSettings(v: FragSettings): Promise<FragSettings> }`. `registerBridge` takes `fragSettings?: { read; save }`: the usual trusted-sender check (`UNTRUSTED_SENDER`), a refused value comes back `{ ok: false, error }`. `electron/preload.cjs` adds the two calls. `window.fragHost` keeps exactly `capture, ask, pin, status` (T8b's `preload.test.ts` and `frag.spec.ts`).

## 3. The page: `src/frag/FragAdapter.tsx`

- `aiOff` starts **true**. It becomes false only when `status()` answers `route: "netting"` or `"claude"`. `route: "off"`, a rejection, or an answer that is not a route keeps it true; a rejection on a later refresh puts it back to true (A: unknown = hidden).
- `FragAdapter` gains `route: "netting" | "claude" | "off" | null` (null = unknown) and `refresh(): void` (asks `status()` now). An answer that arrives after a newer one is ignored.
- Periodic refresh: `export const FRAG_STATUS_REFRESH_MS = 30_000`; the status is asked again on that interval only while the right sidebar is shown (`FragShellState.sidebarShown?: boolean`, default `true`; Shell passes its right-sidebar state). Showing the sidebar again asks once at once (A), then every 30 s. The interval stops on unmount.
- Refresh after a Settings -> Frag save: Shell calls `frag.refresh()` once `saveSettings` has resolved (the e2e allows 10 s for the route to turn, far less than 30 s).
- Hook (`reference/HOOK.md`, version 1): `window.__shatter.state().frag` gains `route` (the adapter's `route`); still only with `window.fragHost`. Add the field to `refState.ts` and `HOOK.md`.

## 4. Hidden, not just disabled (route off or unknown)

- Composer (`[data-testid="frag-composer"]`): no `textarea`, `select`, `form` or `button` at all: no Send, no textbox **Message**, no **Subject** picker, so Enter asks nothing. Only `<p data-testid="ai-off">` with `AI_OFF_MESSAGE` (shown once; with no session in front it is the existing one in `FragSidebarParts`). `packages/frag` cannot change, so `FragSidebarParts` does not render `FragPanel`'s composer when `aiOff` (A: it renders the line instead).
- Stays: the header (Frag, **Pause capture**), the thread with earlier answers and their **Pin to Clipboard** (pinning an earlier answer still calls `onPin(sessionId, text)`), Shatter's Clipboard and Copies. Shatter registers no AI-only toolbar button or hotkey (A); if S6 finds one it is registered only while the route is `netting` or `claude`.
- Existing `FragSidebarParts.test.tsx` "AI off" test (ai-off text, no Send) stays green.

## 5. The rule (e2e, real Electron)

| Case | Setup | Expect |
| --- | --- | --- |
| (a) | no Netting host, fake claude not signed in (`FAKE_CLAUDE_SIGNED_OUT=1`); also a host that nothing answers on | AI hidden (section 4), hook `frag.route` `"off"`, `frag.json` not created |
| (b) | host typed in Settings -> Frag (with spaces around it), Save | within 10 s route `netting`, AI shown, no restart; an ask POSTs `/v1/ai/run` once (`action: "frag.ask"`, the prompt in `input.prompt`) and the answer is the fake Netting's; the marker file (every start of the fake claude, even `auth status`) is not there after the ask |
| (b2) | `frag.json` has the host before start, fake claude signed in | route `netting`; the marker file is never created |
| (c) | host saved but nothing listens, fake claude signed in | route `claude`, AI shown, the answer is the fake claude's, no POST reached the Netting fixture |
| (c2) | Netting up at start, then stopped (and started again) while running | within 45 s route `claude`; after the restart of the fixture, within 45 s `netting` again (the 30 s refresh) |
| (d) | both fields saved, app closed and started again on the same folders | route `netting` from the start, fields filled in; values appear in `frag.json` only: not in any file of the save location, not in `settings.json` |
| (d2) | `frag.json` is broken JSON | empty fields, no crash, AI follows the claude rule |
| (e) | Netting host `http://user:<password>@127.0.0.1:3700` typed | field invalid, alert, Save disabled, no `frag.json` |

Fake Netting (what `packages/frag/engine.ts` uses): `GET /v1/health` -> 200; `POST /v1/ai/run` with `{ action: "frag.ask", input: { prompt, images }, stream: true }` -> newline-delimited `{ "text": "..." }` chunks whose joined text is `{ "answer", "seen", "assumed" }`. Settings value form: `127.0.0.1:<port>`.

## 6. Out of the tests (A)

`START.md` D31 line and `ISSUES.md` rows are the Coder's. The 30 s clock is checked with fake timers (units) and in (c2) with the real one; the Settings card's visual design is not pixel-tested.

## 7. Existing tests the Coder must touch (because AI starts hidden)

`FragAdapter-review.test.tsx` (`ask()` types in the Message box right after render), `FragAdapter.s16.test.tsx` and the T8b App-level tests that ask at once: they need to wait for the status answer (`await screen.findByRole("textbox", { name: "Message" })` or `waitFor`) before asking. `frag.spec.ts` and `s16-frag-demo.spec.ts` already wait on visible Send via Playwright auto-waiting. Behaviour assertions stay the same; this is a Planner question (see the report) because the rule says Coders never edit tests.
