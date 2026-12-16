# R2-7 contract: the "Netting offline" demo switch (RUN2 R2-7, Planner (A) 2026-12-16)

Written by Lydia (Tester, Team A), tests first. Prototype: the ribbon's `#offT` "Netting offline" checkbox; its onchange sets the status text "Netting unreachable · This PC and its clips still work" and greys Shared, pins and other devices. Everything marked (A) is Lydia's choice for Grant to confirm.

## 1. The switch
- Element: an `<input type="checkbox">` (may also carry `role="switch"`), `data-testid="netting-offline-switch"`, accessible name / visible label exactly **"Netting offline"**. Lives in the title bar or the status bar, visible without scrolling on desktop (1440x900) and phone (400x800).
- `checked` = the fake core is held unreachable. Turning it on: Netting goes unreachable within 5 s (pill, `state().netting`, J2 markers, below); turning it off: connected again within 5 s.
- (A) It is a demo control, not a setting: nothing is stored in localStorage or settings.json. Its state is read from the control path (section 3) on page load, so a reload while offline shows it checked.

## 2. When it shows (the rule, A)
- **Browser build:** only when the page has `?demo=1` AND the Agent at the page's Agent address answers `GET /v1/test/core-online` with 200 `{ "online": boolean }`. Without `?demo=1` the page makes NO request to that route and shows no switch. With `?demo=1` against an Agent that answers 404 (the real Agent) or does not answer, no switch.
- **Electron:** only when the main process runs the in-process fakes (unpackaged with `JOLT_FAKES=1`, or the packaged demo flavour started with `--jolt-demo` / `JOLT_DEMO=1`). The preload then exposes `window.jolt.demo = { coreOnline(): Promise<boolean>, setCoreOnline(online: boolean): Promise<boolean> }` (stops/starts the fake core, or calls the Agent route; the answer is the new state). With no fakes `window.jolt.demo` is `undefined` and there is no switch. `?demo=1` is not needed for the switch in Electron (the unpackaged JOLT_FAKES run does not carry it); the "Demo data" badge rule is unchanged.
- The normal app (no `?demo=1`, real Agent; Electron without fakes) never shows it.

## 3. Control path
- **Fake Agent (test/fakes/fakeAgent.ts), demo-only, the real Agent never has it:**
  - `GET /v1/test/core-online` -> 200 `{ "online": true }` (default).
  - `PUT /v1/test/core-online` body `{ "online": boolean }` -> 200 `{ "online": <new> }`; any other body 400 `bad_request`.
  - While `online:false`: the Agent stays up; `GET /v1/status` answers `coreReachable:false`; it emits `core.status {coreReachable:false}` once on its event stream; `/v1/core/*` answers 502 `core_unreachable`. On `online:true` all return: status `coreReachable:true`, `core.status {true}`, the relay works again. (A) The fake may implement this by stopping and starting the core it is pointed at, or by gating its own probe and relay; the tests only check the Agent's answers and the page.
  - A fresh `start()` of the fake Agent is online. CORS as the other routes (PUT allowed).
- **Page:** `src/shell/offlineSwitch.ts` (below) builds the control: the browser build calls the route on the page's Agent address; Electron uses `window.jolt.demo`.

## 4. Status text (all builds, not only the demo)
- The status bar's Netting text gets `data-testid="net-status"` (the existing `.net` span). While Netting is unreachable its text is exactly `Netting unreachable · This PC and its clips still work`. Connected or connecting: unchanged (`Netting host [netting-host] · tailnet [tailnet]` plus ` · <devices> offline`). It follows the pill with no extra delay.

## 5. The offline state (the real J2 state, unchanged)
Shared and Other devices `data-offline="true"`, `location-suffix` "offline", pill "unreachable"; This PC (`sidebar-pc`) stays `data-offline="false"` and usable; the Clipboard column still lists This PC's clips, including ones captured while offline.

## 6. Modules (src/shell/offlineSwitch.ts, unit-tested)
```ts
export const OFFLINE_STATUS_TEXT = "Netting unreachable · This PC and its clips still work";
export const CORE_ONLINE_PATH = "/v1/test/core-online";
export interface CoreControl { online(): Promise<boolean>; setOnline(online: boolean): Promise<boolean> }
/** Pure rule: bridge present -> bridgeDemo; else demo=1 in `search` AND routeAnswers === true. */
export function offlineSwitchVisible(o: { search: string; hasBridge: boolean; bridgeDemo: boolean; routeAnswers: boolean | null }): boolean;
/** Status bar text: unreachable -> OFFLINE_STATUS_TEXT; else the usual text with ` · a, b offline` for offline devices. */
export function netStatusText(state: "connected" | "connecting" | "unreachable", offlineDevices: readonly string[]): string;
/** HTTP control on an Agent: online() GETs the route, setOnline() PUTs {online}; both reject on a non-200 or a bad answer. */
export function httpCoreControl(o: { fetch: typeof fetch; agentUrl: string }): CoreControl;
/** null unless the rule shows the switch. No `?demo=1` and no bridge demo -> resolves null and calls fetch NEVER. */
export function detectCoreControl(o: { search: string; jolt?: { demo?: CoreControl }; fetch: typeof fetch; agentUrl: string }): Promise<CoreControl | null>;
```
`Shell` takes an optional prop `coreControl?: CoreControl | null`: `undefined` = detect with `detectCoreControl` (jsdom: none); `null` = never; an object = show the switch with it.

## 7. Tests
- Unit: `src/shell/offlineSwitch.test.ts`, `src/shell/offlineSwitch.shell.test.tsx`, `test/contract/r2-7-core-online.contract.test.ts`.
- Browser e2e: `e2e/r2-7-offline-switch.spec.ts`. Electron: `e2e-electron/r2-7-offline-switch.spec.ts` (`xvfb-run -a`).
- Not covered (no way to check on Linux): the packaged Windows demo build; the demo flavour's gating is the T10 unit test plus section 2's statement.
