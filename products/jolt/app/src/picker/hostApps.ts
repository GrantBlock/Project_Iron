// SPDX-License-Identifier: AGPL-3.0-only
// T8: what the main window does for host apps (test/T8-CONTRACT.md section 4): the approval prompt of a registration
// ("Allow Frag to use Jolt?", Allow / Deny, oldest first) and `open` (show an item in the explorer and select it).
//   Browser build: the page's own Agent client (its jolt.* events) and HTTP calls to the Agent.
//   Electron: window.jolt.hostApps (the main process forwards the events and makes the calls).
import { ItemSchema, JoltRegistrationsResponseSchema, type Item, type JoltRegistration } from "../contract";
import type { JoltEvent } from "../native/agentClient";

export interface HostAppsSource {
  /** The registrations waiting for the user, oldest first. */
  registrations(): Promise<JoltRegistration[]>;
  decide(id: string, allow: boolean): Promise<void>;
  /** A registration came or went (or the event stream reopened): read the list again. */
  onChanged(cb: () => void): () => void;
  /** A host app asked Jolt to show this item. */
  onOpen(cb: (item: Item) => void): () => void;
}

export type HostAppsFetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export function httpHostApps(fetchFn: HostAppsFetch, agentUrl: string, events: { onJoltEvent(cb: (e: JoltEvent) => void): () => void; onStreamOpen(cb: () => void): () => void }): HostAppsSource {
  const base = agentUrl.replace(/\/+$/, "");
  return {
    async registrations() {
      const res = await fetchFn(`${base}/v1/apps/registrations`, { headers: { accept: "application/json" } });
      if (!res.ok) throw new Error(`The Agent answered ${res.status}.`);
      return JoltRegistrationsResponseSchema.parse(await res.json()).registrations;
    },
    async decide(id, allow) {
      const res = await fetchFn(`${base}/v1/apps/registrations/${encodeURIComponent(id)}/${allow ? "approve" : "deny"}`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      if (!res.ok && res.status !== 404) throw new Error(`The Agent answered ${res.status}.`);
    },
    onChanged(cb) {
      const a = events.onJoltEvent((e) => {
        if (e.type === "jolt.registration.requested" || e.type === "jolt.registration.closed") cb();
      });
      const b = events.onStreamOpen(cb);
      return () => {
        a();
        b();
      };
    },
    onOpen(cb) {
      return events.onJoltEvent((e) => {
        if (e.type === "jolt.open.requested") cb(e.item);
      });
    },
  };
}

/** window.jolt.hostApps (electron/preload.cjs). */
export interface HostAppsBridge {
  registrations(): Promise<JoltRegistration[]>;
  decide(id: string, allow: boolean): Promise<void>;
  onChanged(cb: () => void): () => void;
  onOpen(cb: (item: unknown) => void): () => void;
}

export function bridgeHostApps(bridge: HostAppsBridge): HostAppsSource {
  return {
    registrations: async () => JoltRegistrationsResponseSchema.parse({ registrations: await bridge.registrations() }).registrations,
    decide: (id, allow) => bridge.decide(id, allow),
    onChanged: (cb) => bridge.onChanged(cb),
    onOpen: (cb) =>
      bridge.onOpen((raw) => {
        const r = ItemSchema.safeParse(raw);
        if (r.success) cb(r.data);
      }),
  };
}
