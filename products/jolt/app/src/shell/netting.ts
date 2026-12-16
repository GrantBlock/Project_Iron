// SPDX-License-Identifier: AGPL-3.0-only
// T2: where the shell gets the Netting state from (test/CONTRACT-TESTS.md part 4).
//   Electron: window.jolt.netting (the main process's Agent client, src/native/agentClient.ts, over the preload bridge).
//   Browser build (no window.jolt.netting): the page runs the same Agent client itself, against the address in the query
//   parameter `agent` (?agent=http%3A%2F%2F127.0.0.1%3A17811), else VITE_JOLT_AGENT, else the default (A, ISSUES 2).
// T9: the saved Settings address (localStorage `jolt.settings`) comes after `?agent=` and before VITE_JOLT_AGENT; the page
// keeps pushing the saved clip limits to the Agent (src/settings/source.ts keepLimitsPushed).
// T3: the browser build's explorer uses the same Agent client (item.changed) and address (the /v1/core/* relay).
import { bridgePinSource, httpPinSource, type PinsBridge, type PinSource } from "../clipboard/pinSource";
import { bridgeClipSource, httpClipSource, type ClipboardBridge, type ClipSource } from "../clipboard/source";
import { createHttpApi, type FetchFn } from "../explorer/api";
import { createHttpLocalApi } from "../explorer/local";
import { readLocalMemory, writeLocalMemory, type ExplorerSource } from "../explorer/source";
import { bridgeHostApps, httpHostApps, type HostAppsBridge, type HostAppsSource } from "../picker/hostApps";
import { bridgePickerApi, createHttpPickerApi, type PickerApi, type PickerBridge } from "../picker/api";
import { bridgeRequestSource, httpRequestSource, type RequestSource, type RequestsBridge } from "../picker/requests";
import { bridgeSettingsSource, browserSettingsSource, keepLimitsPushed, readStoredSettings, type SettingsSource } from "../settings/source";
import type { SettingsFetch } from "../settings/agentApi";
import type { JoltBridge } from "../native/bridge";
import { bridgeCoreControl, detectCoreControl, type CoreControl, type DemoBridge } from "./offlineSwitch";
import { agentAddress, createAgentClient, DEFAULT_AGENT_URL, type AgentClient, type FetchLike, type NettingState } from "../native/agentClient";

export type { NettingState } from "../native/agentClient";

export interface NettingSource {
  status(): Promise<NettingState>;
  onStatus(cb: (s: NettingState) => void): () => void;
}

export const CONNECTING: NettingState = { state: "connecting", coreReachable: false };

/** The Agent address for the browser build: `?agent=`, then the saved Settings address (`host:port`, T9), then
 *  VITE_JOLT_AGENT, then the default. Only loopback http. */
export function browserAgentUrl(search: string, env: string | undefined, saved?: string): string {
  const fromQuery = agentAddress(new URLSearchParams(search).get("agent"));
  return fromQuery ?? agentAddress(saved ? `http://${saved}` : undefined) ?? agentAddress(env) ?? DEFAULT_AGENT_URL;
}

const storageOf = (win: Window): Storage | null => {
  try {
    return win.localStorage;
  } catch {
    return null;
  }
};

const pageAgentUrl = (win: Window): string => browserAgentUrl(win.location.search, import.meta.env.VITE_JOLT_AGENT as string | undefined, readStoredSettings(storageOf(win))?.agentAddress);

type WithBridge = { jolt?: { netting?: NettingSource } };

let browserClient: { client: AgentClient; url: string } | null = null;

/** The browser build's one Agent client (started on first use). */
function browserAgent(win: Window): { client: AgentClient; url: string } {
  if (browserClient) return browserClient;
  const url = pageAgentUrl(win);
  const client = createAgentClient({ fetch: ((u, init) => win.fetch(u, init)) as FetchLike, agentUrl: url });
  keepLimitsPushed(client, ((u: string, init?: RequestInit) => win.fetch(u, init)) as unknown as SettingsFetch, url, () => storageOf(win));
  client.start();
  browserClient = { client, url };
  return browserClient;
}

/** The Electron bridge when there is one, else a browser Agent client (started here). */
export function defaultNettingSource(win: Window = window): NettingSource {
  const bridge = (win as unknown as WithBridge).jolt?.netting;
  if (bridge) return bridge;
  const { client } = browserAgent(win);
  return { status: async () => client.status(), onStatus: (cb) => client.onStatus(cb) };
}

/** T3: the browser build's explorer source: the core relay of the same Agent, its item.changed, localStorage memory. */
export function browserExplorerSource(win: Window = window): ExplorerSource {
  const { client, url } = browserAgent(win);
  let storage: Storage | undefined;
  try {
    storage = win.localStorage;
  } catch {
    storage = undefined;
  }
  return {
    api: createHttpApi(((u: string, init?: RequestInit) => win.fetch(u, init)) as unknown as FetchFn, url),
    local: createHttpLocalApi(((u: string, init?: RequestInit) => win.fetch(u, init)) as unknown as FetchFn, url),
    onChanged: (cb) => client.onItemChanged(cb),
    memory: readLocalMemory(storage),
    saveMemory: (m) => writeLocalMemory(storage, m),
  };
}

/** T6: the Clipboard panel's source: window.jolt.clipboard in Electron, else the browser build's Agent (GET /v1/clips, its
 *  event stream) with navigator.clipboard for Copy. */
export function defaultClipSource(win: Window = window): ClipSource {
  const bridge = (win as unknown as { jolt?: { clipboard?: ClipboardBridge } }).jolt?.clipboard;
  if (bridge) return bridgeClipSource(bridge);
  const { client, url } = browserAgent(win);
  return httpClipSource({
    fetch: (u, init) => win.fetch(u, init),
    agentUrl: url,
    events: client,
    clipboard: () => win.navigator.clipboard,
    makeItem: (png) => new (win as unknown as { ClipboardItem: typeof ClipboardItem }).ClipboardItem({ "image/png": new Blob([png as BlobPart], { type: "image/png" }) }),
  });
}

/** T7: pins and other PCs' clips: window.jolt.pins in Electron, else the browser build's Agent (its /v1/core/* relay and its
 *  event stream). */
export function defaultPinSource(win: Window = window): PinSource {
  const bridge = (win as unknown as { jolt?: { pins?: PinsBridge } }).jolt?.pins;
  if (bridge) return bridgePinSource(bridge);
  const { client, url } = browserAgent(win);
  return httpPinSource({ fetch: (u, init) => win.fetch(u, init), agentUrl: url, events: client });
}

/** T8: host apps' registrations and `open`: window.jolt.hostApps in Electron, else the browser build's Agent client. */
export function defaultHostApps(win: Window = window): HostAppsSource {
  const bridge = (win as unknown as { jolt?: { hostApps?: HostAppsBridge } }).jolt?.hostApps;
  if (bridge) return bridgeHostApps(bridge);
  const { client, url } = browserAgent(win);
  return httpHostApps((u, init) => win.fetch(u, init), url, client);
}

/** R2-2: host apps' pick requests for the main window: window.jolt.hostApps in Electron (the main process answers from its
 *  own listings), else the browser build's Agent. */
export function defaultRequestSource(win: Window = window): RequestSource {
  const bridge = (win as unknown as { jolt?: { hostApps?: Partial<RequestsBridge> } }).jolt?.hostApps;
  if (bridge?.requests && bridge.answerRequest && bridge.onRequestsChanged) return bridgeRequestSource(bridge as RequestsBridge);
  const { client, url } = browserAgent(win);
  const f = ((u: string, init?: RequestInit) => win.fetch(u, init)) as unknown as FetchFn;
  return httpRequestSource((u, init) => win.fetch(u, init), url, client, { shared: createHttpApi(f, url), local: createHttpLocalApi(f, url) });
}

/** T8: the Picker page's source: window.jolt.picker in Electron (bound to its window's request by the main process), else
 *  the browser build's own calls to the Agent on ?agent= for `requestId`. */
export function defaultPickerApi(requestId: string, win: Window = window): PickerApi {
  const bridge = (win as unknown as { jolt?: { picker?: PickerBridge } }).jolt?.picker;
  if (bridge) return bridgePickerApi(bridge);
  const url = pageAgentUrl(win);
  return createHttpPickerApi((u, init) => win.fetch(u, init), url, requestId);
}

/** T9: the Settings view's source: window.jolt.settings + window.jolt.agent in Electron, else localStorage and the browser
 *  build's own calls to the Agent in use. */
export function defaultSettingsSource(win: Window = window): SettingsSource {
  const bridge = (win as unknown as { jolt?: Partial<JoltBridge> }).jolt;
  if (bridge?.settings && bridge.agent) return bridgeSettingsSource({ settings: bridge.settings, agent: bridge.agent });
  const { url } = browserAgent(win);
  return browserSettingsSource(((u: string, init?: RequestInit) => win.fetch(u, init)) as unknown as SettingsFetch, url, () => storageOf(win));
}

/** R2-7: the "Netting offline" demo switch's control, or null when the page must not show it (src/shell/offlineSwitch.ts):
 *  Electron: window.jolt.demo (the preload exposes it only when the main process runs the fakes); the browser build: only
 *  with `?demo=1`, and only if the page's Agent answers GET /v1/test/core-online (never asked without `?demo=1`). */
export function defaultCoreControl(win: Window = window): Promise<CoreControl | null> {
  const bridge = (win as unknown as { jolt?: { demo?: DemoBridge } }).jolt;
  const jolt = bridge ? (bridge.demo ? { demo: bridgeCoreControl(bridge.demo) } : {}) : undefined;
  return detectCoreControl({
    search: win.location.search,
    ...(jolt ? { jolt } : {}),
    fetch: ((u: string, init?: RequestInit) => win.fetch(u, init)) as unknown as typeof fetch,
    agentUrl: pageAgentUrl(win),
  });
}
