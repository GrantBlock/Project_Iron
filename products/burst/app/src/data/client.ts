// SPDX-License-Identifier: AGPL-3.0-only
// The data client (B04): reads Netting core's Burst API (in dev and e2e the fake server, fake/server.ts) with a device
// token (`Authorization: Bearer`). Plain JSON arrays/objects (ISSUES 3); every response is checked with the model's
// zod schemas, so the views only ever see valid data.
import { z } from "zod";
import { AgentSchema, ConflictSchema, DeviceSchema, INTEGRATION_SCHEMAS, OccurrenceSchema, RunSchema, ScheduleSchema, type Agent, type Conflict, type Device, type IntegrationPath, type Occurrence, type Run, type Schedule } from "../model";

export interface DataConfig {
  /** Base URL of the Netting origin, e.g. http://127.0.0.1:4317 (no trailing slash). */
  baseUrl: string;
  token: string;
}

export interface RunQuery {
  from?: string;
  to?: string;
  agent?: string;
  device?: string;
  status?: string;
  /** B08: runs updated at or after this instant. */
  since?: string;
}

export interface Client {
  readonly config: DataConfig;
  devices(): Promise<Device[]>;
  agents(): Promise<Agent[]>;
  schedules(): Promise<Schedule[]>;
  runs(q?: RunQuery): Promise<Run[]>;
  /** B08: `runs` plus the server clock at answer time (`x-netting-now`, null when the server does not send it). */
  runsAt(q?: RunQuery): Promise<{ runs: Run[]; serverNow: string | null }>;
  run(id: string): Promise<Run>;
  occurrences(q: { from: string; to: string; agent?: string; device?: string }): Promise<Occurrence[]>;
  /** B09: the conflicts whose window overlaps [from, to) (Netting core runs the rules engine). */
  conflicts(q: { from: string; to: string }): Promise<Conflict[]>;
  /** Raw GET for later tasks (logs: text). */
  getText(path: string, params?: Record<string, string | number | undefined>): Promise<string>;
  /** B07: the last `tail` lines of a run's log (plain text, one line per row). */
  log(runId: string, tail: number): Promise<string[]>;
  /** B07 integration contract calls (ISSUES row 4, Draft): Netting core hands them to Jolt, Shatter, Distill. */
  openInJolt(joltPath: string): Promise<void>;
  openInShatter(sessionRef: string): Promise<void>;
  sendToDistill(runId: string, summary: string): Promise<void>;
}

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/**
 * A log body as lines: split on newlines, drop each line's trailing "\r" (CRLF logs), and drop the one empty string
 * that a final newline leaves at the end ("a\nb\n" is two lines, not three). Blank lines inside the log are kept.
 */
export function logLines(text: string): string[] {
  const lines = text.split("\n").map((l) => l.replace(/\r$/, ""));
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

export function createClient(config: DataConfig, fetchFn: typeof fetch = (...a) => fetch(...a)): Client {
  const base = config.baseUrl.replace(/\/+$/, "");
  const url = (path: string, params?: Record<string, string | number | undefined>) => {
    const u = new URL(base + path);
    for (const [k, v] of Object.entries(params ?? {})) if (v !== undefined && v !== "") u.searchParams.set(k, String(v));
    return u.toString();
  };
  async function get(path: string, params?: Record<string, string | number | undefined>): Promise<Response> {
    const res = await fetchFn(url(path, params), { headers: { Authorization: `Bearer ${config.token}` } });
    if (!res.ok) throw new ApiError(res.status, `${path}: ${res.status}`);
    return res;
  }
  /** POST a body that is first checked with the contract's zod schema (an invalid body never leaves the app). */
  async function integrate(path: IntegrationPath, body: unknown): Promise<void> {
    const valid = INTEGRATION_SCHEMAS[path].parse(body);
    const res = await fetchFn(url(path), {
      method: "POST",
      headers: { Authorization: `Bearer ${config.token}`, "content-type": "application/json" },
      body: JSON.stringify(valid),
    });
    if (!res.ok) throw new ApiError(res.status, `${path}: ${res.status}`);
  }
  const json = async <T>(schema: z.ZodType<T>, path: string, params?: Record<string, string | number | undefined>) =>
    schema.parse(await (await get(path, params)).json());
  return {
    config,
    devices: () => json(DeviceSchema.array(), "/api/devices"),
    agents: () => json(AgentSchema.array(), "/api/agents"),
    schedules: () => json(ScheduleSchema.array(), "/api/schedules"),
    runs: (q = {}) => json(RunSchema.array(), "/api/runs", { ...q }),
    runsAt: async (q = {}) => {
      const res = await get("/api/runs", { ...q });
      const h = res.headers.get("x-netting-now");
      return { runs: RunSchema.array().parse(await res.json()), serverNow: h && !Number.isNaN(Date.parse(h)) ? h : null };
    },
    run: (id) => json(RunSchema, `/api/runs/${encodeURIComponent(id)}`),
    occurrences: (q) => json(OccurrenceSchema.array(), "/api/occurrences", { ...q }),
    conflicts: (q) => json(ConflictSchema.array(), "/api/conflicts", { ...q }),
    getText: async (path, params) => (await get(path, params)).text(),
    log: async (runId, tail) =>
      logLines(await (await get(`/api/runs/${encodeURIComponent(runId)}/log`, { tail })).text()),
    openInJolt: (joltPath) => integrate("/api/integrations/jolt/open", { joltPath }),
    openInShatter: (sessionRef) => integrate("/api/integrations/shatter/open", { sessionRef }),
    sendToDistill: (runId, summary) => integrate("/api/integrations/distill/append", { runId, summary }),
  };
}
