// SPDX-License-Identifier: AGPL-3.0-only
// T9: the main process's side of Settings (test/T9-CONTRACT.md sections 3 and 4).
// - The Agent route: every main-process caller of the Agent (Agent client, Shared, This PC, clipboard, pins, picker, host
//   apps, Settings) is given the base "" and a fetch from `route.wrap`, which prepends the address in use. Saving another
//   address switches them all at once; the Agent client restarts so the pill follows within one poll.
// - settings.json through settings.ts: `save` takes the page's value through readSettings (never trusted), writes it, then
//   switches the Agent when the saved address changed and pushes the clip limits.
// - The clip limits are pushed again whenever the Agent (re)connects or its event stream (re)opens, once the user has
//   saved limits (A: in Electron "saved" means limits other than the defaults in settings.json, or a Save in this run,
//   because settings.json is written with the defaults at the first start; ISSUES row of T9).
// - window.jolt.agent: the core address and enrolment state, the one-time code (handed to the page, kept nowhere here),
//   the denylist (checked here, the Agent's extraPatterns kept).
import { parseAgentAddress } from "../settings/clamp";
import type { ClipLimits } from "../contract";
import { agentSettingsApi, type AgentInfo, type SettingsFetch } from "../settings/agentApi";
import type { AgentClient } from "./agentClient";
import { defaultLimits, type JoltSettings, type SettingsStore } from "./settings";

export interface AgentRoute {
  /** The Agent address in use, `http://<host>:<port>`. */
  url(): string;
  set(url: string): void;
  /** A fetch that sends a path (`/v1/...`) to the Agent in use; anything else is refused. */
  wrap<F extends (url: string, init?: never) => unknown>(f: F): F;
}

export function createAgentRoute(initial: string): AgentRoute {
  let current = initial.replace(/\/+$/, "");
  return {
    url: () => current,
    set(url) {
      current = url.replace(/\/+$/, "");
    },
    wrap<F extends (url: string, init?: never) => unknown>(f: F): F {
      return ((path: string, init?: never) => {
        if (typeof path !== "string" || !path.startsWith("/v1/")) throw new Error("Jolt only calls the Agent's /v1/ endpoints.");
        return f(`${current}${path}`, init);
      }) as F;
    },
  };
}

/** The Agent address at start: JOLT_FAKES' or JOLT_AGENT_URL's when set, else the saved one. */
export function startAgentUrl(saved: JoltSettings, override: string | undefined): string {
  if (override) return override.replace(/\/+$/, "");
  const r = parseAgentAddress(saved.agentAddress);
  return r.ok ? r.url : "http://127.0.0.1:3800";
}

/** window.jolt.agent (main process side). */
export interface AgentSettingsMain {
  /** The address in use (`host:port`), the core address and enrolled (null while the Agent does not answer). */
  info(): Promise<AgentInfo & { address: string }>;
  enrolCode(): Promise<string | null>;
  newEnrolCode(): Promise<string | null>;
  denylist(): Promise<string[]>;
  saveDenylist(list: unknown): Promise<string[]>;
  /** R2-5: the Agent's current clip limits (GET /v1/settings/clips). */
  clipLimits?(): Promise<ClipLimits>;
}

export interface SettingsMain {
  get(): JoltSettings;
  save(value: unknown): Promise<JoltSettings>;
  agent: AgentSettingsMain;
  /** Push the saved limits now (when the user has saved limits). */
  pushLimits(): Promise<void>;
  /** Stop listening to the Agent client. */
  stop(): void;
}

export interface SettingsMainDeps {
  store: SettingsStore;
  route: AgentRoute;
  /** The plain fetch (the route wraps it). */
  fetch: SettingsFetch;
  client: Pick<AgentClient, "onStatus" | "onStreamOpen" | "restart">;
  /** Called after the route moved to another Agent, before the client restarts (main.cjs drops This PC's cached root). */
  onSwitch?: (url: string) => void;
}

export function createSettingsMain(d: SettingsMainDeps): SettingsMain {
  const api = agentSettingsApi(d.route.wrap(d.fetch), "");
  let limitsSaved = !defaultLimits(d.store.get());
  const pushLimits = async () => {
    if (!limitsSaved) return;
    try {
      await api.putLimits(d.store.get());
    } catch {
      /* the Agent is not there: pushed again when it (re)connects */
    }
  };
  const offStatus = d.client.onStatus((s) => {
    if (s.state === "connected") void pushLimits();
  });
  const offOpen = d.client.onStreamOpen(() => void pushLimits());
  return {
    get: () => d.store.get(),
    async save(value) {
      const before = d.store.get();
      const saved = d.store.save(value);
      limitsSaved = true;
      if (saved.agentAddress !== before.agentAddress) {
        const r = parseAgentAddress(saved.agentAddress);
        if (r.ok && r.url !== d.route.url()) {
          d.route.set(r.url);
          d.onSwitch?.(r.url);
          d.client.restart();
        }
      }
      await pushLimits();
      return saved;
    },
    agent: {
      info: async () => ({ ...(await api.info()), address: d.route.url().replace(/^http:\/\//, "") }),
      enrolCode: () => api.enrolCode(),
      newEnrolCode: () => api.newEnrolCode(),
      denylist: () => api.denylist(),
      saveDenylist: (list) => api.saveDenylist(list),
      clipLimits: () => api.limits(),
    },
    pushLimits,
    stop() {
      offStatus();
      offOpen();
    },
  };
}
