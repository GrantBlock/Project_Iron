// SPDX-License-Identifier: AGPL-3.0-only
// Shared helpers for the NT12 schedule tests. Synthetic data only. See TEST-CONTRACT.md "NT12".
import { mkdtempSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { createCore } from "../../src/server";
import { fakeClock, fakeHeadscale, type Env, type Core } from "../identity/helpers";

export { addUser, pairDevice } from "../identity/helpers";
export { openStream, drain, sleep } from "../events/helpers";

export const NOW = "2026-12-16T15:30:00Z"; // Wed 9:30 AM Central; the fake clock starts here
export const DAY = 86_400_000;

// ---- zod ports of Burst's schemas (products/burst/app/src/model/schemas.ts, read only; Burst has no node_modules here) ----
const Iso = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z$/);
export const RunAgentSchema = z.object({
  id: z.string().min(1), name: z.string().min(1), kind: z.enum(["iron", "claude-code", "netting-job", "frag"]),
  role: z.string().optional(), team: z.string().optional(), defaultDeviceId: z.string().optional(),
  colour: z.string().min(1), scope: z.enum(["local", "shared"]), source: z.object({ type: z.string(), ref: z.string() }), enabled: z.boolean(),
});
export const ScheduleSchema = z.object({
  id: z.string().min(1), agentId: z.string().min(1), title: z.string(), type: z.enum(["recurring", "once", "manual"]),
  cron: z.string().optional(), rrule: z.string().optional(), runAt: Iso.optional(), tz: z.string().min(1),
  expectedDurationMin: z.number().positive().optional(), deviceId: z.string().min(1), account: z.string().optional(),
  source: z.object({ type: z.enum(["iron-manifest", "claude-trigger", "task-scheduler", "systemd", "hook"]), ref: z.string() }),
  paused: z.boolean(), scope: z.enum(["local", "shared"]),
});
export const RunSchema = z.object({
  id: z.string().min(1), scheduleId: z.string().optional(), agentId: z.string().min(1), deviceId: z.string().min(1), account: z.string().optional(),
  status: z.enum(["planned", "queued", "running", "succeeded", "failed", "cancelled", "skipped", "missed", "parked"]),
  trigger: z.enum(["schedule", "manual", "retry", "wake"]),
  plannedStart: Iso.optional(), startedAt: Iso.optional(), endedAt: Iso.optional(), durationMs: z.number().int().nonnegative().optional(),
  exitCode: z.number().int().optional(), summary: z.string().optional(), logRef: z.string(),
  outputs: z.array(z.object({ joltPath: z.string(), scope: z.enum(["local", "shared"]), kind: z.string(), bytes: z.number().int().nonnegative(), sha256: z.string().regex(/^[0-9a-f]{64}$/) })),
  sessionRef: z.string().optional(), links: z.object({ issue: z.string().optional(), pullRequest: z.string().optional(), branch: z.string().optional() }).optional(),
  scope: z.enum(["local", "shared"]),
});
export const OccurrenceSchema = z.object({ scheduleId: z.string().min(1), agentId: z.string().min(1), deviceId: z.string().min(1), plannedStart: Iso, plannedEnd: Iso });
export const ConflictSchema = z.object({
  id: z.string().min(1), kind: z.string().min(1), runIds: z.array(z.string().min(1)).min(1),
  window: z.object({ start: Iso, end: Iso }), rule: z.string().min(1), severity: z.enum(["info", "warning", "error"]),
});

// ---- seed data (shapes as Burst's fixture; invented) ----
export const CHICAGO = "America/Chicago";
export const runAgents = [
  { id: "irileth", name: "Irileth", kind: "iron", role: "Planner", team: "A", defaultDeviceId: "server-pc", colour: "#8F8793", scope: "shared", source: { type: "iron-manifest", ref: "agents/schedule.yaml" }, enabled: true },
  { id: "lydia", name: "Lydia", kind: "iron", role: "Tester", team: "A", defaultDeviceId: "cloud-1", colour: "#6B8F71", scope: "shared", source: { type: "iron-manifest", ref: "agents/schedule.yaml" }, enabled: true },
  { id: "claude-pc-1", name: "Claude Code [pc-1]", kind: "claude-code", defaultDeviceId: "pc-1", colour: "#B08968", scope: "shared", source: { type: "hook", ref: "[pc-1]" }, enabled: true },
  { id: "backup", name: "Nightly backup", kind: "netting-job", defaultDeviceId: "server-pc", colour: "#7A8CA5", scope: "shared", source: { type: "systemd", ref: "[netting-host]:burst-backup.timer" }, enabled: true },
] as const;
const src = { type: "iron-manifest", ref: "agents/schedule.yaml" };
export const schedules = [
  { id: "s-irileth", agentId: "irileth", title: "Irileth plan", type: "recurring", cron: "44 4 * * *", tz: CHICAGO, expectedDurationMin: 60, deviceId: "server-pc", account: "team-a", source: src, paused: false, scope: "shared" },
  { id: "s-lydia", agentId: "lydia", title: "Lydia tests", type: "recurring", cron: "0 4 * * 1-5", tz: CHICAGO, expectedDurationMin: 30, deviceId: "cloud-1", account: "team-a", source: src, paused: false, scope: "shared" },
  { id: "s-backup", agentId: "backup", title: "Nightly backup", type: "recurring", rrule: "FREQ=DAILY;BYHOUR=0;BYMINUTE=30;BYSECOND=0", tz: CHICAGO, expectedDurationMin: 20, deviceId: "server-pc", source: { type: "systemd", ref: "[netting-host]:burst-backup.timer" }, paused: false, scope: "shared" },
  { id: "s-weekly", agentId: "irileth", title: "Weekly review", type: "recurring", rrule: "FREQ=WEEKLY;BYDAY=MO,TH;BYHOUR=9;BYMINUTE=0", tz: CHICAGO, expectedDurationMin: 45, deviceId: "server-pc", source: src, paused: false, scope: "shared" },
  { id: "s-once", agentId: "irileth", title: "One-off", type: "once", runAt: "2026-12-17T14:00:00Z", tz: CHICAGO, expectedDurationMin: 10, deviceId: "server-pc", source: src, paused: false, scope: "shared" },
  { id: "s-manual", agentId: "claude-pc-1", title: "Manual", type: "manual", tz: CHICAGO, deviceId: "pc-1", source: { type: "hook", ref: "[pc-1]" }, paused: false, scope: "shared" },
  { id: "s-paused", agentId: "lydia", title: "Paused", type: "recurring", cron: "0 6 * * *", tz: CHICAGO, expectedDurationMin: 10, deviceId: "cloud-1", source: src, paused: true, scope: "shared" },
  { id: "s-dst", agentId: "lydia", title: "DST daily 4 AM", type: "recurring", cron: "0 4 * * *", tz: CHICAGO, expectedDurationMin: 30, deviceId: "cloud-1", source: src, paused: false, scope: "shared" },
] as const;
/** A schedule for the conflict-rule tests, with a short expected duration (overrun rule). */
export const shortSchedule = { id: "s-short", agentId: "irileth", title: "Short", type: "recurring", cron: "0 12 * * *", tz: CHICAGO, expectedDurationMin: 10, deviceId: "server-pc", account: "team-a", source: src, paused: false, scope: "shared" };

// ---- environment ----
const cores: Core[] = [];
const servers: Server[] = [];
export async function closeAll() {
  while (servers.length) await new Promise<void>((r) => servers.pop()!.close(() => r()));
  while (cores.length) await cores.pop()!.close();
}

export interface SEnv extends Env { url: string; core: Core & { schedules: any; maintenance: any } }
export async function startSchedEnv(o: { seed?: boolean; seedSchedules?: readonly object[]; dataDir?: string; radicaleUrl?: string; now?: string } = {}): Promise<SEnv> {
  const dataDir = o.dataDir ?? mkdtempSync(join(tmpdir(), "nt12-"));
  const hs = fakeHeadscale();
  const clock = fakeClock(o.now ?? NOW);
  const core: any = createCore({ dataDir, host: "127.0.0.1", port: 0, testHook: true, bootstrapAdmin: true, adapters: { headscale: hs }, clock, ...(o.radicaleUrl ? { radicaleUrl: o.radicaleUrl } : {}) } as any);
  cores.push(core);
  const { url } = await core.listen();
  const call: Env["call"] = async (method, path, opts = {}) => {
    const headers: Record<string, string> = {};
    if (opts.token) headers.authorization = `Bearer ${opts.token}`;
    const res = await core.app.inject({ method: method as any, url: path.startsWith("/__") ? path : "/api/v1" + path, headers, payload: opts.body === undefined ? undefined : (opts.body as any), remoteAddress: opts.ip ?? "10.0.0.7" });
    let body: any; try { body = res.body ? JSON.parse(res.body) : undefined; } catch { /* text */ }
    return { status: res.statusCode, body, text: res.body };
  };
  const r = await call("GET", "/__netting/bootstrap");
  const env: SEnv = { core, dataDir, hs, clock, adminToken: r.body.token, adminUserId: r.body.userId, call, url };
  if (o.seed !== false) await core.schedules.seed({ runAgents, schedules: o.seedSchedules ?? schedules });
  return env;
}

/** Array or Page `{ items }`. */
export const items = (b: any): any[] => (Array.isArray(b) ? b : b?.items ?? []);
export const iso = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");

export const postEvent = (env: SEnv, e: Record<string, unknown>, token = env.adminToken) => env.call("POST", "/run-events", { token, body: e });
export const getRun = (env: SEnv, id: string) => env.call("GET", `/runs/${encodeURIComponent(id)}`, { token: env.adminToken });
export const getLog = (env: SEnv, id: string, tail?: number) => env.call("GET", `/runs/${encodeURIComponent(id)}/log${tail ? `?tail=${tail}` : ""}`, { token: env.adminToken });

/** Create a run through run-events: started (+ ended when `end` is given). Needs agentId and deviceId in the started payload. */
export async function seedRun(env: SEnv, id: string, o: { start: string; end?: string; agentId: string; deviceId: string; account?: string; branch?: string; scheduleId?: string; status?: string; endStatus?: string }) {
  const payload: any = { status: o.status ?? "running", agentId: o.agentId, deviceId: o.deviceId, trigger: "schedule" };
  if (o.account) payload.account = o.account;
  if (o.scheduleId) payload.scheduleId = o.scheduleId;
  if (o.branch) payload.links = { branch: o.branch };
  const a = await postEvent(env, { runId: id, seq: 1, ts: o.start, type: "started", payload });
  if (a.status >= 300) throw new Error(`seedRun started ${a.status} ${a.text}`);
  if (o.end) {
    const b = await postEvent(env, { runId: id, seq: 2, ts: o.end, type: "ended", payload: { status: o.endStatus ?? "succeeded" } });
    if (b.status >= 300) throw new Error(`seedRun ended ${b.status} ${b.text}`);
  }
}

/** A fake Radicale or fake Netting Agent: records every request. */
export interface Recorded { method: string; url: string; headers: IncomingMessage["headers"]; body: string }
export async function fakeHttp(reply: (r: Recorded) => { status: number; headers?: Record<string, string>; body?: string }) {
  const seen: Recorded[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const rec = { method: req.method!, url: req.url!, headers: req.headers, body: Buffer.concat(chunks).toString("utf8") };
      seen.push(rec);
      const a = reply(rec);
      res.writeHead(a.status, a.headers ?? { "content-type": "application/json" });
      res.end(a.body ?? "{}");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  servers.push(server);
  return { url: `http://127.0.0.1:${(server.address() as any).port}`, seen };
}
