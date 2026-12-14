// SPDX-License-Identifier: AGPL-3.0-only
// Conflict rules engine (B09, SPEC "Conflicts", O7). Pure: no clock, no I/O, input not mutated.
// Shared module: the app, the fake Netting server and (later) Netting core use the same code.
import type { Agent, Conflict, Device, Event, Run, Schedule } from "./schemas.ts";

/** Personal event; `busy` is the ISSUES 9 proposal (Draft (not yet approved by Grant)), read when present. */
export type PersonalEvent = Event & { busy?: boolean };

/** Limits (O7). Account window and budget are (A), ISSUES 12. */
export interface ConflictRules {
  /** Heavy runs allowed at once on one device (O7: 1). */
  deviceConcurrency: number;
  /** Claude account usage window, minutes (A: 5 h). */
  accountWindowMin: number;
  /** Run minutes per account window (A: 180). */
  accountBudgetMin: number;
  /** Share of the budget that is "over" when strictly exceeded (O7: 75 %). */
  accountThreshold: number;
  /** Business hours, local minutes of day [start, end) in `businessTz` (O7: 9:00 AM - 9:00 PM Central). */
  businessStartMin: number;
  businessEndMin: number;
  businessTz: string;
  /** A running run is overrun when strictly past this multiple of its expected duration (SPEC: 2x). */
  overrunFactor: number;
  /** Expected duration when the schedule gives none, minutes (A). */
  defaultDurationMin: number;
}

export const DEFAULT_RULES: ConflictRules = {
  deviceConcurrency: 1,
  accountWindowMin: 300,
  accountBudgetMin: 180,
  accountThreshold: 0.75,
  businessStartMin: 9 * 60,
  businessEndMin: 21 * 60,
  businessTz: "America/Chicago",
  overrunFactor: 2,
  defaultDurationMin: 15,
};

export interface ConflictContext {
  devices: Device[];
  agents: Agent[];
  schedules: Schedule[];
  personalEvents?: PersonalEvent[];
  /** ISO-8601 UTC. */
  now: string;
  rules?: Partial<ConflictRules>;
}

/** Statuses that occupy a device, branch or account (A). */
const OCCUPYING = new Set<Run["status"]>(["running", "succeeded", "failed", "parked"]);
/** Statuses that never ran: no business-hours or busy-event info for them (A). */
const NOT_RUN = new Set<Run["status"]>(["cancelled", "skipped", "missed"]);
const HEAVY = new Set<Agent["kind"]>(["iron", "claude-code"]);

interface Span {
  run: Run;
  start: number;
  end: number;
  expectedMin: number;
}

const iso = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");
const overlaps = (a: Span, b: Span) => a.start < b.end && b.start < a.end;

const minuteFmt = new Map<string, Intl.DateTimeFormat>();
function localMinuteOfDay(ms: number, tz: string): number {
  let f = minuteFmt.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", hour: "2-digit", minute: "2-digit" });
    minuteFmt.set(tz, f);
  }
  const parts = f.formatToParts(new Date(ms));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return (get("hour") % 24) * 60 + get("minute");
}

/** Conflicts among `runs` under the O7 rules. Sorted by window start, then rule, then id. */
export function detectConflicts(runs: Run[], ctx: ConflictContext): Conflict[] {
  // Explicit `undefined` in `rules` keeps the default (B09 r1 nit).
  const overrides = Object.fromEntries(Object.entries(ctx.rules ?? {}).filter(([, v]) => v !== undefined));
  const rules: ConflictRules = { ...DEFAULT_RULES, ...overrides };
  const now = Date.parse(ctx.now);
  const agents = new Map(ctx.agents.map((a) => [a.id, a]));
  const schedules = new Map(ctx.schedules.map((s) => [s.id, s]));

  const spans: Span[] = [];
  for (const run of runs) {
    const startIso = run.startedAt ?? run.plannedStart;
    if (!startIso) continue;
    const start = Date.parse(startIso);
    const expectedMin = (run.scheduleId && schedules.get(run.scheduleId)?.expectedDurationMin) || rules.defaultDurationMin;
    // A running run with no end still occupies its device, branch and account until now (B09 r1 must-fix 1).
    const planned = start + expectedMin * 60_000;
    const end = run.endedAt ? Date.parse(run.endedAt) : run.status === "running" ? Math.max(planned, now) : planned;
    spans.push({ run, start, end: Math.max(start, end), expectedMin });
  }
  spans.sort((a, b) => a.start - b.start || (a.run.id < b.run.id ? -1 : a.run.id > b.run.id ? 1 : 0)); // copy, input untouched

  const out: Conflict[] = [];
  const add = (rule: string, kind: string, severity: Conflict["severity"], members: Span[], start: number, end: number) => {
    const runIds = members.map((m) => m.run.id);
    out.push({ id: `${rule}:${runIds.join("+")}`, kind, runIds, window: { start: iso(start), end: iso(end) }, rule, severity });
  };
  const occupying = spans.filter((s) => OCCUPYING.has(s.run.status));

  // 1. device-concurrency: over `deviceConcurrency` heavy runs at once on one device.
  //    Limit 1: one conflict per overlapping pair. Limit > 1: one conflict per maximal set of runs
  //    live at the same instant with more than the limit (sweep over start times), window = their common span.
  const heavy = occupying.filter((s) => HEAVY.has(agents.get(s.run.agentId)?.kind as Agent["kind"]));
  if (rules.deviceConcurrency <= 1) {
    for (let i = 0; i < heavy.length; i++)
      for (let j = i + 1; j < heavy.length; j++) {
        const a = heavy[i], b = heavy[j];
        if (a.run.deviceId === b.run.deviceId && overlaps(a, b))
          add("device-concurrency", "overlap", "warning", [a, b], Math.max(a.start, b.start), Math.min(a.end, b.end));
      }
  } else {
    const byDevice = new Map<string, Span[]>();
    for (const s of heavy) byDevice.set(s.run.deviceId, [...(byDevice.get(s.run.deviceId) ?? []), s]);
    for (const list of byDevice.values()) {
      const sets: Span[][] = [];
      for (const t of list) {
        const live = list.filter((s) => s.start <= t.start && t.start < s.end); // sorted order kept
        if (live.length > rules.deviceConcurrency) sets.push(live);
      }
      const maximal = sets.filter((a, i) => !sets.some((b, j) => j !== i && (b.length > a.length || j < i) && a.every((x) => b.includes(x))));
      for (const set of maximal)
        add("device-concurrency", "overlap", "warning", set, Math.max(...set.map((m) => m.start)), Math.min(...set.map((m) => m.end)));
    }
  }

  // 2. account-budget: per account, tumbling windows opened by the earliest run not yet in one;
  //    runs starting inside it add their minutes; strictly over threshold x budget is a warning.
  const byAccount = new Map<string, Span[]>();
  for (const s of occupying) {
    const account = s.run.account ?? (s.run.scheduleId ? schedules.get(s.run.scheduleId)?.account : undefined);
    if (!account) continue;
    const list = byAccount.get(account) ?? [];
    list.push(s);
    byAccount.set(account, list);
  }
  const limitMs = rules.accountThreshold * rules.accountBudgetMin * 60_000;
  for (const list of byAccount.values()) {
    for (let i = 0; i < list.length; ) {
      const open = list[i].start;
      let j = i;
      while (j < list.length && list[j].start < open + rules.accountWindowMin * 60_000) j++;
      const members = list.slice(i, j);
      const used = members.reduce((sum, m) => sum + (m.end - m.start), 0);
      if (used > limitMs) add("account-budget", "usage-window", "warning", members, open, Math.max(...members.map((m) => m.end)));
      i = j;
    }
  }

  // 3. branch-write: two occupying runs on one branch overlapping in time.
  const onBranch = occupying.filter((s) => s.run.links?.branch);
  for (let i = 0; i < onBranch.length; i++)
    for (let j = i + 1; j < onBranch.length; j++) {
      const a = onBranch[i], b = onBranch[j];
      if (a.run.links!.branch === b.run.links!.branch && overlaps(a, b))
        add("branch-write", "overlap", "error", [a, b], Math.max(a.start, b.start), Math.min(a.end, b.end));
    }

  // 4. busy-or-business-hours: one info per run; over a busy personal event (window = overlap), else
  //    a start inside business hours (window = the run). Planned and queued runs count.
  const busy = (ctx.personalEvents ?? []).filter((e) => e.busy === true).map((e) => ({ start: Date.parse(e.start), end: Date.parse(e.end) }));
  for (const s of spans) {
    if (NOT_RUN.has(s.run.status)) continue;
    const ev = busy.find((e) => e.start < s.end && s.start < e.end);
    if (ev) {
      add("busy-or-business-hours", "personal-event", "info", [s], Math.max(s.start, ev.start), Math.min(s.end, ev.end));
      continue;
    }
    const m = localMinuteOfDay(s.start, rules.businessTz);
    if (m >= rules.businessStartMin && m < rules.businessEndMin) add("busy-or-business-hours", "business-hours", "info", [s], s.start, s.end);
  }

  // 5. missed-or-overrun: missed, or running strictly past overrunFactor x expected.
  for (const s of spans) {
    if (s.run.status === "missed") add("missed-or-overrun", "missed", "error", [s], s.start, s.end);
    else if (s.run.status === "running" && now - s.start > rules.overrunFactor * s.expectedMin * 60_000)
      add("missed-or-overrun", "overrun", "error", [s], s.start, now);
  }

  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return out.sort((a, b) => Date.parse(a.window.start) - Date.parse(b.window.start) || cmp(a.rule, b.rule) || cmp(a.id, b.id));
}
