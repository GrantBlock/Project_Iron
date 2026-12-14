// SPDX-License-Identifier: AGPL-3.0-only
// B12 (A11): synthetic runs for the perf check, `POST /__test/seed-runs {count, week}` (see e2e/CONTRACT-B12.md).
// Deterministic: ids `seed-0001`.., spread over the Mon-Sun Central days of `week`, 5-30 min, mixed statuses, no
// schedule id (so no occurrence merges with them), all within one local day (no midnight continuations).
import type { Run, RunStatus } from "../src/model/index.ts";

const MIN = 60_000;
/** Shared agents of the fixture with their default devices (frag is local, left out). */
const AGENTS: [string, string][] = [
  ["irileth", "server-pc"],
  ["lydia", "cloud"],
  ["hrongar", "server-pc"],
  ["farengar", "server-pc"],
  ["claude-pc-1", "pc-1"],
  ["backup", "server-pc"],
];
const STATUSES: RunStatus[] = ["succeeded", "planned", "failed", "succeeded", "running", "planned", "succeeded", "failed", "planned", "succeeded"];
/** (A) Central taken as a fixed UTC-6 (standard time, November to March); a week in daylight time (UTC-5) is one hour
 * off at the day edges. The offset is only used to place runs inside local days. */
const CENTRAL_OFFSET_MIN = 6 * 60;

export type SeedResult = { ok: true; runs: Run[] } | { ok: false; error: string };

/** Validates `{count, week}` and returns `count` runs, numbered from `first` (1-based). */
export function seedRuns(body: unknown, first = 1): SeedResult {
  const { count, week } = (body ?? {}) as { count?: unknown; week?: unknown };
  if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > 5000) return { ok: false, error: "count must be an integer 1-5000" };
  if (typeof week !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(week)) return { ok: false, error: "week must be YYYY-MM-DD" };
  const day0 = Date.parse(`${week}T00:00:00Z`);
  if (Number.isNaN(day0) || new Date(day0).toISOString().slice(0, 10) !== week) return { ok: false, error: "week must be a real date" };
  if (new Date(day0).getUTCDay() !== 1) return { ok: false, error: "week must be a Monday" };
  const runs: Run[] = [];
  for (let k = 0; k < count; k++) {
    const n = first + k;
    const id = `seed-${String(n).padStart(4, "0")}`;
    const day = k % 7;
    const status = STATUSES[k % STATUSES.length];
    const [agentId, deviceId] = AGENTS[k % AGENTS.length];
    const durMin = 5 + ((k * 7) % 26); // 5..30
    // Local minute of the start: 00:30 .. 23:00, spread by a multiplicative step so overlaps happen but vary.
    const minute = status === "running" ? 8 * 60 + ((k * 13) % 40) : 30 + ((k * 397) % (22 * 60 + 30 - 30));
    const runDay = status === "running" ? 2 : day; // running runs sit on Wednesday morning, before the test's `now`
    const start = day0 + (runDay * 24 * 60 + CENTRAL_OFFSET_MIN + minute) * MIN;
    const iso = (t: number) => new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z");
    const base: Run = { id, agentId, deviceId, status, trigger: "manual", logRef: `logs/${id}.log`, outputs: [], scope: "shared", summary: `Seeded run ${n}.` };
    if (status === "planned") runs.push({ ...base, trigger: "schedule", plannedStart: iso(start) });
    else if (status === "running") runs.push({ ...base, startedAt: iso(start) });
    else runs.push({ ...base, startedAt: iso(start), endedAt: iso(start + durMin * MIN), durationMs: durMin * MIN, exitCode: status === "failed" ? 1 : 0 });
  }
  return { ok: true, runs };
}
