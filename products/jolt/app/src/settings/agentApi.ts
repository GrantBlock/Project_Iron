// SPDX-License-Identifier: AGPL-3.0-only
// T9: the Agent's settings side, shared by the browser build (the page's own fetch on the address in use) and the Electron
// main process (its Agent route, src/native/agentRoute.ts): GET /v1/status (core address, enrolled), the enrolment code
// (GET/POST /v1/enrol/code), the app denylist (GET/PUT /v1/settings/filter, the Agent's extraPatterns kept unchanged) and
// the clip limits (PUT /v1/settings/clips; R2-5 also reads them back, GET). test/T9-CONTRACT.md sections 3 and 6. Nothing here logs: the enrolment code
// is handed back to the caller and kept nowhere.
import { AgentStatusSchema, ClipLimitsSchema, EnrolCodeSchema, FilterSettingsSchema, type ClipLimits } from "../contract";
import { mbToBytes, parseProcessName } from "./clamp";
import { DENYLIST_MAX, withDefaults } from "./denylist";

export type SettingsFetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** What Settings shows from GET /v1/status; null fields while the Agent does not answer. */
export interface AgentInfo {
  coreAddress: string | null;
  enrolled: boolean | null;
}

export interface AgentSettingsApi {
  info(): Promise<AgentInfo>;
  /** The one-time code while not enrolled; null when enrolled (409) or when the Agent does not answer. */
  enrolCode(): Promise<string | null>;
  /** A new code (the old one is gone); null as above. */
  newEnrolCode(): Promise<string | null>;
  /** The Agent's app denylist, in its order. */
  denylist(): Promise<string[]>;
  /** Reads the filter just before writing, then PUTs `{denylist, extraPatterns: <the Agent's>}`. Returns the new list. */
  saveDenylist(list: unknown): Promise<string[]>;
  /** PUT /v1/settings/clips with the limits in clips and bytes. */
  putLimits(s: { historyMax: number; maxMb: number }): Promise<ClipLimits>;
  /** R2-5: GET /v1/settings/clips, the Agent's current limits (the Clipboard column's footer note). Rejects when the Agent
   *  does not answer or answers something else. */
  limits(): Promise<ClipLimits>;
}

const TIMEOUT_MS = 1500;

/** A denylist from the page, checked: an array of at most DENYLIST_MAX names, no duplicates (case-insensitive). Entries the
 *  Agent already holds (`existing`, compared case-insensitively) pass as they are; every new one must meet the editor's rule
 *  (parseProcessName). The filter's defaults are added back when missing. Throws with what is wrong. */
export function checkDenylist(list: unknown, existing: readonly string[] = []): string[] {
  if (!Array.isArray(list) || list.length > DENYLIST_MAX) throw new Error(`The app denylist must be a list of at most ${DENYLIST_MAX} process names.`);
  const known = new Set(existing.map((n) => n.toLowerCase()));
  const out: string[] = [];
  for (const n of list) {
    if (typeof n !== "string") throw new Error("Every entry of the app denylist is a process name.");
    if (known.has(n.toLowerCase())) {
      if (out.some((o) => o.toLowerCase() === n.toLowerCase())) throw new Error(`${n} is already in the list.`);
      out.push(n);
      continue;
    }
    const r = parseProcessName(n, out);
    if (!r.ok) throw new Error(r.message);
    out.push(r.name);
  }
  return withDefaults(out);
}

export function agentSettingsApi(fetchFn: SettingsFetch, agentUrl: string): AgentSettingsApi {
  const base = agentUrl.replace(/\/+$/, "");
  const call = async (method: string, path: string, body?: unknown) => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
      return await fetchFn(`${base}${path}`, {
        method,
        headers: body === undefined ? { accept: "application/json" } : { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctl.signal,
      });
    } catch {
      throw new Error("The Netting Agent on this PC did not answer.");
    } finally {
      clearTimeout(t);
    }
  };
  const ok = async (method: string, path: string, body?: unknown) => {
    const res = await call(method, path, body);
    if (!res.ok) throw new Error(`The Agent answered ${res.status}.`);
    return res.json();
  };
  const code = async (method: "GET" | "POST") => {
    try {
      const res = await call(method, "/v1/enrol/code", method === "POST" ? {} : undefined);
      if (!res.ok) return null;
      const r = EnrolCodeSchema.safeParse(await res.json());
      return r.success ? r.data.code : null;
    } catch {
      return null;
    }
  };
  const filter = async () => FilterSettingsSchema.parse(await ok("GET", "/v1/settings/filter"));
  return {
    async info() {
      try {
        const res = await call("GET", "/v1/status");
        const r = res.ok ? AgentStatusSchema.safeParse(await res.json()) : null;
        if (!r?.success) return { coreAddress: null, enrolled: null };
        return { coreAddress: r.data.coreAddress ?? null, enrolled: r.data.enrolled ?? null };
      } catch {
        return { coreAddress: null, enrolled: null };
      }
    },
    enrolCode: () => code("GET"),
    newEnrolCode: () => code("POST"),
    denylist: async () => (await filter()).denylist,
    async saveDenylist(list) {
      const current = await filter();
      const denylist = checkDenylist(list, current.denylist);
      const saved = FilterSettingsSchema.parse(await ok("PUT", "/v1/settings/filter", { denylist, extraPatterns: current.extraPatterns }));
      return saved.denylist;
    },
    async putLimits(s) {
      const body: ClipLimits = { historyMax: s.historyMax, maxBytes: mbToBytes(s.maxMb) };
      await ok("PUT", "/v1/settings/clips", body);
      return body;
    },
    limits: async () => ClipLimitsSchema.parse(await ok("GET", "/v1/settings/clips")),
  };
}
