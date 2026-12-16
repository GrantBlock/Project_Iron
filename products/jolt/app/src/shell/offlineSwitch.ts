// SPDX-License-Identifier: AGPL-3.0-only
// R2-7: the prototype's "Netting offline" switch, a demo control (test/R2-7-CONTRACT.md). It holds the fake Netting core
// unreachable so the real J2 offline state shows; it is never a setting (nothing stored).
//   Browser build: only with `?demo=1` AND an Agent that answers GET /v1/test/core-online (the fake Agent; the real Agent
//   has no such route and answers 404). Without `?demo=1` the page never asks.
//   Electron: only when the main process runs the fakes; the preload then exposes window.jolt.demo (main window only).
// Also the status bar's Netting text for every build (`netStatusText`).

export const OFFLINE_STATUS_TEXT = "Netting unreachable · This PC and its clips still work";
export const CORE_ONLINE_PATH = "/v1/test/core-online";
const USUAL_STATUS_TEXT = "Netting host [netting-host] · tailnet [tailnet]";

/** Reads and sets whether the fake core is online; both answer the state now. */
export interface CoreControl {
  online(): Promise<boolean>;
  setOnline(online: boolean): Promise<boolean>;
}

/** window.jolt.demo as the preload exposes it (electron/preload.cjs). */
export interface DemoBridge {
  coreOnline(): Promise<boolean>;
  setCoreOnline(online: boolean): Promise<boolean>;
}

const demoParam = (search: string) => new URLSearchParams(search).get("demo") === "1";

/** Pure rule: bridge present -> bridgeDemo; else demo=1 in `search` AND routeAnswers === true. */
export function offlineSwitchVisible(o: { search: string; hasBridge: boolean; bridgeDemo: boolean; routeAnswers: boolean | null }): boolean {
  if (o.hasBridge) return o.bridgeDemo;
  return demoParam(o.search) && o.routeAnswers === true;
}

/** Status bar text: unreachable -> OFFLINE_STATUS_TEXT; else the usual text with ` · a, b offline` for offline devices. */
export function netStatusText(state: "connected" | "connecting" | "unreachable", offlineDevices: readonly string[]): string {
  if (state === "unreachable") return OFFLINE_STATUS_TEXT;
  return offlineDevices.length > 0 ? `${USUAL_STATUS_TEXT} · ${offlineDevices.join(", ")} offline` : USUAL_STATUS_TEXT;
}

async function readOnline(res: Response): Promise<boolean> {
  if (res.status !== 200) throw new Error(`The Agent answered ${res.status} for the Netting offline switch.`);
  const body = (await res.json()) as { online?: unknown } | null;
  if (!body || typeof body.online !== "boolean") throw new Error("The Agent's answer for the Netting offline switch was not understood.");
  return body.online;
}

/** HTTP control on an Agent: online() GETs the route, setOnline() PUTs {online}; both reject on a non-200 or a bad answer. */
export function httpCoreControl(o: { fetch: typeof fetch; agentUrl: string }): CoreControl {
  const url = `${o.agentUrl}${CORE_ONLINE_PATH}`;
  return {
    online: async () => readOnline(await o.fetch(url)),
    setOnline: async (online) => readOnline(await o.fetch(url, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ online }) })),
  };
}

/** The Electron bridge's demo control as a CoreControl. */
export function bridgeCoreControl(demo: DemoBridge): CoreControl {
  return { online: () => demo.coreOnline(), setOnline: (online) => demo.setCoreOnline(online) };
}

/** null unless the rule shows the switch. No `?demo=1` and no bridge demo -> resolves null and calls fetch NEVER. */
export async function detectCoreControl(o: { search: string; jolt?: { demo?: CoreControl }; fetch: typeof fetch; agentUrl: string }): Promise<CoreControl | null> {
  if (o.jolt) return o.jolt.demo ?? null;
  if (!demoParam(o.search)) return null;
  const control = httpCoreControl({ fetch: o.fetch, agentUrl: o.agentUrl });
  try {
    await control.online();
  } catch {
    return null;
  }
  return offlineSwitchVisible({ search: o.search, hasBridge: false, bridgeDemo: false, routeAnswers: true }) ? control : null;
}
