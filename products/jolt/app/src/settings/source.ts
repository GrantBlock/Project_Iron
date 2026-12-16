// SPDX-License-Identifier: AGPL-3.0-only
// T9: where the Settings view reads and saves (test/T9-CONTRACT.md sections 3 and 4).
//   Electron: window.jolt.settings (settings.json, checked and applied by the main process) and window.jolt.agent.
//   Browser build: localStorage `jolt.settings` (the three fields through readSettings, written by Save only) and the page's
//   own calls to the Agent in use (src/settings/agentApi.ts); the saved address applies on the next load (?agent= wins).
import type { JoltBridge } from "../native/bridge";
import { DEFAULT_SETTINGS, readSettings, type JoltSettings } from "../native/settings";
import type { AgentClient } from "../native/agentClient";
import type { ClipLimits } from "../contract";
import { agentSettingsApi, type AgentInfo, type SettingsFetch } from "./agentApi";

export const SETTINGS_KEY = "jolt.settings";

export interface SettingsSource {
  /** The saved settings (the defaults when nothing was saved) and the Agent address in use (`host:port`). */
  load(): Promise<{ saved: JoltSettings; inUse: string }>;
  /** Saves the three fields (already checked by the view; checked again by readSettings) and sends the clip limits. */
  save(next: JoltSettings): Promise<JoltSettings>;
  info(): Promise<AgentInfo>;
  enrolCode(): Promise<string | null>;
  newEnrolCode(): Promise<string | null>;
  denylist(): Promise<string[]>;
  saveDenylist(list: string[]): Promise<string[]>;
  /** R2-5: the Agent's current clip limits (GET /v1/settings/clips), for the Clipboard column's footer note. */
  clipLimits?(): Promise<ClipLimits>;
}

type Store = Pick<Storage, "getItem" | "setItem">;

/** The browser build's saved settings: null when Save never ran (or the storage cannot be read). */
export function readStoredSettings(store: Store | null | undefined): JoltSettings | null {
  try {
    const raw = store?.getItem(SETTINGS_KEY);
    if (raw == null) return null;
    let value: unknown = null;
    try {
      value = JSON.parse(raw);
    } catch {
      value = null;
    }
    return readSettings(value);
  } catch {
    return null;
  }
}

/** Electron: everything through the bridge (the main process writes settings.json and talks to the Agent). */
export function bridgeSettingsSource(bridge: Pick<JoltBridge, "settings" | "agent">): SettingsSource {
  return {
    async load() {
      const [saved, info] = await Promise.all([bridge.settings.get(), bridge.agent.info()]);
      return { saved: readSettings(saved), inUse: info.address };
    },
    save: async (next) => readSettings(await bridge.settings.save(next)),
    info: async () => {
      const i = await bridge.agent.info();
      return { coreAddress: i.coreAddress, enrolled: i.enrolled };
    },
    enrolCode: () => bridge.agent.enrolCode(),
    newEnrolCode: () => bridge.agent.newEnrolCode(),
    denylist: () => bridge.agent.denylist(),
    saveDenylist: (list) => bridge.agent.saveDenylist(list),
    clipLimits: async () => {
      if (!bridge.agent.clipLimits) throw new Error("Jolt cannot read the Agent's clip limits.");
      return bridge.agent.clipLimits();
    },
  };
}

/** The browser build: localStorage and the page's own Agent calls on `agentUrl` (the address in use). */
export function browserSettingsSource(fetchFn: SettingsFetch, agentUrl: string, store: () => Store | null): SettingsSource {
  const api = agentSettingsApi(fetchFn, agentUrl);
  return {
    load: async () => ({ saved: readStoredSettings(store()) ?? { ...DEFAULT_SETTINGS }, inUse: agentUrl.replace(/^http:\/\//, "").replace(/\/+$/, "") }),
    async save(next) {
      const s = readSettings(next);
      const st = store();
      if (!st) throw new Error("Jolt could not save its settings: this browser does not allow local storage here.");
      st.setItem(SETTINGS_KEY, JSON.stringify(s));
      try {
        await api.putLimits(s);
      } catch {
        /* the Agent is not there: the limits are sent again when it connects (keepLimitsPushed) */
      }
      return s;
    },
    info: () => api.info(),
    enrolCode: () => api.enrolCode(),
    newEnrolCode: () => api.newEnrolCode(),
    denylist: () => api.denylist(),
    saveDenylist: (list) => api.saveDenylist(list),
    clipLimits: () => api.limits(),
  };
}

/**
 * The browser build: the saved limits are pushed to the Agent whenever it connects or its event stream (re)opens, and at
 * page start through the same events, but only once Save has run on this browser (localStorage `jolt.settings` exists).
 * Returns the unsubscribe.
 */
export function keepLimitsPushed(client: Pick<AgentClient, "onStatus" | "onStreamOpen">, fetchFn: SettingsFetch, agentUrl: string, store: () => Store | null): () => void {
  const api = agentSettingsApi(fetchFn, agentUrl);
  const push = () => {
    const s = readStoredSettings(store());
    if (s) api.putLimits(s).catch(() => undefined);
  };
  const a = client.onStatus((n) => {
    if (n.state === "connected") push();
  });
  const b = client.onStreamOpen(push);
  return () => {
    a();
    b();
  };
}
