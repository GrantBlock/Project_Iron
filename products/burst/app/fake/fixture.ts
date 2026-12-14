// SPDX-License-Identifier: AGPL-3.0-only
// Fixture week for the fake Netting server (B02). Invented data only; placeholders in [brackets].
// Week of Mon 2026-12-14 (America/Chicago, UTC-6) and a DST week 2027-03-08..14 (spring forward 2027-03-14).
// Default fake clock: FIXTURE_NOW (Wed 2026-12-16 9:30 AM Central).
import type { Agent, Conflict, Device, Event, OutputRef, Run, RunEvent, Schedule } from "../src/model/index.ts";

export const FIXTURE_NOW = "2026-12-16T15:30:00Z";

const REPO = "https://github.com/grantblock/project_iron";
const CHICAGO = "America/Chicago";

/** Deterministic invented 64-hex digest (not a real hash). */
function fakeSha(seed: string): string {
  let h = 2166136261;
  let out = "";
  for (let i = 0; out.length < 64; i++) {
    h ^= seed.charCodeAt(i % seed.length) + i;
    h = Math.imul(h, 16777619) >>> 0;
    out += h.toString(16).padStart(8, "0");
  }
  return out.slice(0, 64);
}

function out(runId: string, file: string, kind: string, bytes: number, scope: "local" | "shared" = "shared"): OutputRef {
  return { joltPath: `[jolt]/burst/runs/${runId}/${file}`, scope, kind, bytes, sha256: fakeSha(runId + file) };
}

const devices: Device[] = [
  { id: "server-pc", name: "[server-pc]", kind: "server", headscaleNode: "[netting-host]", os: "Linux", online: true, lastSeen: "2026-12-16T15:29:00Z" },
  { id: "pc-1", name: "[pc-1]", kind: "pc", headscaleNode: "[pc-1-node]", os: "Windows 11", online: true, lastSeen: "2026-12-16T15:28:00Z" },
  { id: "cloud", name: "Cloud", kind: "cloud", os: "Linux", online: false, lastSeen: "2026-12-16T11:02:00Z" },
];

const agents: Agent[] = [
  { id: "irileth", name: "Irileth", kind: "iron", role: "Planner", team: "Both", defaultDeviceId: "server-pc", colour: "#8F8793", scope: "shared", source: { type: "iron-manifest", ref: "agents/planner.md" }, enabled: true },
  { id: "lydia", name: "Lydia", kind: "iron", role: "Tester", team: "A", defaultDeviceId: "cloud", colour: "#6F8FA8", scope: "shared", source: { type: "iron-manifest", ref: "agents/tester.md" }, enabled: true },
  { id: "hrongar", name: "Hrongar", kind: "iron", role: "Coder", team: "A", defaultDeviceId: "server-pc", colour: "#A8866F", scope: "shared", source: { type: "iron-manifest", ref: "agents/coder.md" }, enabled: true },
  { id: "farengar", name: "Farengar", kind: "iron", role: "Reviewer", team: "A", defaultDeviceId: "server-pc", colour: "#7FA86F", scope: "shared", source: { type: "iron-manifest", ref: "agents/reviewer.md" }, enabled: true },
  { id: "claude-pc-1", name: "Claude Code on [pc-1]", kind: "claude-code", defaultDeviceId: "pc-1", colour: "#B5A06A", scope: "shared", source: { type: "claude-hook", ref: "[pc-1]/.claude/settings.json" }, enabled: true },
  { id: "backup", name: "Nightly backup", kind: "netting-job", defaultDeviceId: "server-pc", colour: "#8A8A8A", scope: "shared", source: { type: "systemd", ref: "[netting-host]:burst-backup.timer" }, enabled: true },
  { id: "frag", name: "Frag session", kind: "frag", defaultDeviceId: "pc-1", colour: "#A86F8F", scope: "local", source: { type: "frag", ref: "[frag]" }, enabled: true },
];

const schedules: Schedule[] = [
  { id: "s-irileth-plan", agentId: "irileth", title: "Irileth nightly plan", type: "recurring", cron: "44 1 * * *", tz: CHICAGO, expectedDurationMin: 20, deviceId: "server-pc", account: "team-a", source: { type: "iron-manifest", ref: "agents/planner.md" }, paused: false, scope: "shared" },
  { id: "s-hrongar-build", agentId: "hrongar", title: "Hrongar build", type: "recurring", cron: "44 2 * * *", tz: CHICAGO, expectedDurationMin: 75, deviceId: "server-pc", account: "team-a", source: { type: "iron-manifest", ref: "agents/coder.md" }, paused: false, scope: "shared" },
  { id: "s-farengar-review", agentId: "farengar", title: "Farengar review", type: "recurring", cron: "44 3 * * *", tz: CHICAGO, expectedDurationMin: 30, deviceId: "server-pc", account: "team-a", source: { type: "iron-manifest", ref: "agents/reviewer.md" }, paused: false, scope: "shared" },
  { id: "s-lydia-test", agentId: "lydia", title: "Lydia morning check", type: "recurring", cron: "44 4 * * *", tz: CHICAGO, expectedDurationMin: 18, deviceId: "cloud", account: "team-b", source: { type: "claude-trigger", ref: "[trigger-lydia]" }, paused: false, scope: "shared" },
  { id: "s-backup", agentId: "backup", title: "Nightly backup", type: "recurring", rrule: "FREQ=DAILY;BYHOUR=0;BYMINUTE=30;BYSECOND=0", tz: CHICAGO, expectedDurationMin: 20, deviceId: "server-pc", source: { type: "systemd", ref: "[netting-host]:burst-backup.timer" }, paused: false, scope: "shared" },
  { id: "s-cc-once", agentId: "claude-pc-1", title: "One-off refactor session", type: "once", runAt: "2026-12-16T15:00:00Z", tz: CHICAGO, expectedDurationMin: 60, deviceId: "pc-1", account: "team-b", source: { type: "task-scheduler", ref: "[pc-1]:\\Burst\\refactor-once" }, paused: false, scope: "shared" },
  { id: "s-cc-manual", agentId: "claude-pc-1", title: "Claude Code by hand", type: "manual", tz: CHICAGO, deviceId: "pc-1", source: { type: "hook", ref: "[pc-1]/.claude/settings.json" }, paused: false, scope: "shared" },
];

type RunInput = Omit<Run, "logRef" | "outputs" | "scope"> & Partial<Pick<Run, "outputs" | "scope">>;
const run = (r: RunInput): Run => ({ ...r, logRef: `logs/${r.id}.log`, outputs: r.outputs ?? [], scope: r.scope ?? "shared" });
const ms = (a: string, b: string) => Date.parse(b) - Date.parse(a);
const done = (startedAt: string, endedAt: string) => ({ startedAt, endedAt, durationMs: ms(startedAt, endedAt) });

const runs: Run[] = [
  // Mon 2026-12-14
  run({ id: "r-1214-backup", scheduleId: "s-backup", agentId: "backup", deviceId: "server-pc", status: "succeeded", trigger: "schedule", plannedStart: "2026-12-14T06:30:00Z", ...done("2026-12-14T06:30:00Z", "2026-12-14T06:48:00Z"), exitCode: 0, summary: "Backup of 3 volumes to [backup-target], 2.1 GB.", outputs: [out("r-1214-backup", "manifest.json", "backup-manifest", 18422)] }),
  run({ id: "r-1214-irileth", scheduleId: "s-irileth-plan", agentId: "irileth", deviceId: "server-pc", account: "team-a", status: "succeeded", trigger: "schedule", plannedStart: "2026-12-14T07:44:00Z", ...done("2026-12-14T07:44:00Z", "2026-12-14T08:02:00Z"), exitCode: 0, summary: "Planned B02 and B03 for Team A.", sessionRef: "[shatter-session-irileth-1214]" }),
  run({ id: "r-1214-hrongar", scheduleId: "s-hrongar-build", agentId: "hrongar", deviceId: "server-pc", account: "team-a", status: "succeeded", trigger: "schedule", plannedStart: "2026-12-14T08:44:00Z", ...done("2026-12-14T08:44:00Z", "2026-12-14T09:56:00Z"), exitCode: 0, summary: "Built B02: contract and fake server; tests green.", sessionRef: "[shatter-session-hrongar-1214]", links: { issue: `${REPO}/issues/2`, pullRequest: `${REPO}/pull/5`, branch: "burst/B02-contract" }, outputs: [out("r-1214-hrongar", "build-report.md", "report", 4210)] }),
  run({ id: "r-1214-farengar", scheduleId: "s-farengar-review", agentId: "farengar", deviceId: "server-pc", account: "team-a", status: "succeeded", trigger: "schedule", plannedStart: "2026-12-14T09:44:00Z", ...done("2026-12-14T09:44:00Z", "2026-12-14T10:10:00Z"), exitCode: 0, summary: "Reviewed Team B pull request; 2 comments." }),
  run({ id: "r-1214-lydia", scheduleId: "s-lydia-test", agentId: "lydia", deviceId: "cloud", account: "team-b", status: "failed", trigger: "schedule", plannedStart: "2026-12-14T10:44:00Z", ...done("2026-12-14T10:44:00Z", "2026-12-14T11:02:00Z"), exitCode: 1, summary: "Morning check failed: 2 of 41 tests red in b02-fake.test.ts.", sessionRef: "[claude-session-lydia-1214]", links: { issue: `${REPO}/issues/3`, pullRequest: `${REPO}/pull/6`, branch: "tests/B02-contract" }, outputs: [out("r-1214-lydia", "test-report.txt", "test-report", 9310), out("r-1214-lydia", "failures.json", "json", 1288)] }),
  run({ id: "r-1214-cc-manual", scheduleId: "s-cc-manual", agentId: "claude-pc-1", deviceId: "pc-1", account: "team-b", status: "succeeded", trigger: "manual", ...done("2026-12-14T10:50:00Z", "2026-12-14T11:30:00Z"), exitCode: 0, summary: "Manual session: tidied the design notes.", sessionRef: "[claude-session-pc-1-1214]" }),
  run({ id: "r-1214-frag", agentId: "frag", deviceId: "pc-1", status: "succeeded", trigger: "manual", ...done("2026-12-14T22:00:00Z", "2026-12-14T23:15:00Z"), summary: "Frag session: sketched a site layout.", scope: "local", outputs: [out("r-1214-frag", "session.frag", "frag-session", 55210, "local")] }),
  // Tue 2026-12-15
  run({ id: "r-1215-backup", scheduleId: "s-backup", agentId: "backup", deviceId: "server-pc", status: "skipped", trigger: "schedule", plannedStart: "2026-12-15T06:30:00Z", summary: "Skipped: previous backup still fresh." }),
  run({ id: "r-1215-hrongar", scheduleId: "s-hrongar-build", agentId: "hrongar", deviceId: "server-pc", account: "team-a", status: "parked", trigger: "schedule", plannedStart: "2026-12-15T08:44:00Z", startedAt: "2026-12-15T08:44:00Z", endedAt: "2026-12-15T09:40:00Z", durationMs: ms("2026-12-15T08:44:00Z", "2026-12-15T09:40:00Z"), summary: "Parked at the usage limit; resumes after the window resets.", links: { branch: "burst/B03-occurrences" } }),
  run({ id: "r-1215-cc-branch", scheduleId: "s-cc-manual", agentId: "claude-pc-1", deviceId: "pc-1", account: "team-b", status: "succeeded", trigger: "manual", ...done("2026-12-15T09:00:00Z", "2026-12-15T09:30:00Z"), exitCode: 0, summary: "Pushed a fix to burst/B03-occurrences.", links: { branch: "burst/B03-occurrences" } }),
  run({ id: "r-1215-farengar", scheduleId: "s-farengar-review", agentId: "farengar", deviceId: "server-pc", account: "team-a", status: "cancelled", trigger: "schedule", plannedStart: "2026-12-15T09:44:00Z", summary: "Cancelled: nothing to review while the build is parked." }),
  run({ id: "r-1215-lydia", scheduleId: "s-lydia-test", agentId: "lydia", deviceId: "cloud", account: "team-b", status: "missed", trigger: "schedule", plannedStart: "2026-12-15T10:44:00Z", summary: "Never started." }),
  run({ id: "r-1215-hrongar-retry", scheduleId: "s-hrongar-build", agentId: "hrongar", deviceId: "server-pc", account: "team-a", status: "succeeded", trigger: "retry", ...done("2026-12-15T16:00:00Z", "2026-12-15T17:05:00Z"), exitCode: 0, summary: "Resumed the parked build of B03; tests green.", links: { issue: `${REPO}/issues/4`, branch: "burst/B03-occurrences" } }),
  // Wed 2026-12-16 (now = 15:30Z)
  run({ id: "r-1216-backup", scheduleId: "s-backup", agentId: "backup", deviceId: "server-pc", status: "succeeded", trigger: "wake", plannedStart: "2026-12-16T06:30:00Z", ...done("2026-12-16T06:34:00Z", "2026-12-16T06:51:00Z"), exitCode: 0, summary: "Woke [server-pc] for the backup; 2.2 GB." }),
  run({ id: "r-1216-hrongar", scheduleId: "s-hrongar-build", agentId: "hrongar", deviceId: "server-pc", account: "team-a", status: "succeeded", trigger: "schedule", plannedStart: "2026-12-16T08:44:00Z", ...done("2026-12-16T08:44:00Z", "2026-12-16T10:20:00Z"), exitCode: 0, summary: "Built B04 week view." }),
  run({ id: "r-1216-farengar", scheduleId: "s-farengar-review", agentId: "farengar", deviceId: "server-pc", account: "team-a", status: "failed", trigger: "schedule", plannedStart: "2026-12-16T09:44:00Z", ...done("2026-12-16T10:25:00Z", "2026-12-16T11:10:00Z"), exitCode: 2, summary: "Review stopped: Team A account past 75% of the window." }),
  run({ id: "r-1216-cc-once", scheduleId: "s-cc-once", agentId: "claude-pc-1", deviceId: "pc-1", account: "team-b", status: "running", trigger: "schedule", plannedStart: "2026-12-16T15:00:00Z", startedAt: "2026-12-16T15:00:00Z", summary: "Refactor session in progress.", sessionRef: "[claude-session-pc-1-1216]" }),
  run({ id: "r-1216-cc-queued", scheduleId: "s-cc-manual", agentId: "claude-pc-1", deviceId: "pc-1", account: "team-b", status: "queued", trigger: "manual", plannedStart: "2026-12-16T15:25:00Z", summary: "Waiting for [pc-1] to be free." }),
  // Thu–Fri: stored planned runs
  run({ id: "r-1217-hrongar", scheduleId: "s-hrongar-build", agentId: "hrongar", deviceId: "server-pc", account: "team-a", status: "planned", trigger: "schedule", plannedStart: "2026-12-17T08:44:00Z" }),
  run({ id: "r-1218-lydia", scheduleId: "s-lydia-test", agentId: "lydia", deviceId: "cloud", account: "team-b", status: "planned", trigger: "schedule", plannedStart: "2026-12-18T10:44:00Z" }),
  // DST week: Lydia 4:44 AM Central is 10:44Z before 2027-03-14 and 09:44Z after
  run({ id: "r-0312-lydia", scheduleId: "s-lydia-test", agentId: "lydia", deviceId: "cloud", account: "team-b", status: "succeeded", trigger: "schedule", plannedStart: "2027-03-12T10:44:00Z", ...done("2027-03-12T10:44:00Z", "2027-03-12T11:01:00Z"), exitCode: 0, summary: "All green." }),
  run({ id: "r-0313-lydia", scheduleId: "s-lydia-test", agentId: "lydia", deviceId: "cloud", account: "team-b", status: "succeeded", trigger: "schedule", plannedStart: "2027-03-13T10:44:00Z", ...done("2027-03-13T10:44:00Z", "2027-03-13T11:00:00Z"), exitCode: 0, summary: "All green." }),
  run({ id: "r-0314-lydia", scheduleId: "s-lydia-test", agentId: "lydia", deviceId: "cloud", account: "team-b", status: "succeeded", trigger: "schedule", plannedStart: "2027-03-14T09:44:00Z", ...done("2027-03-14T09:44:00Z", "2027-03-14T10:02:00Z"), exitCode: 0, summary: "All green (first run after the DST change)." }),
  run({ id: "r-0315-lydia", scheduleId: "s-lydia-test", agentId: "lydia", deviceId: "cloud", account: "team-b", status: "planned", trigger: "schedule", plannedStart: "2027-03-15T09:44:00Z" }),
];

const ev = (runId: string, seq: number, ts: string, type: RunEvent["type"], payload: Record<string, unknown> = {}): RunEvent => ({ runId, seq, ts, type, payload });
const logs = (runId: string, from: number, ts: string, lines: string[]) => lines.map((line, i) => ev(runId, from + i, ts, "log", { line }));

const runEvents: RunEvent[] = [
  ev("r-1214-hrongar", 1, "2026-12-14T08:44:00Z", "started"),
  ...logs("r-1214-hrongar", 2, "2026-12-14T09:50:00Z", ["pnpm test: 61 passed", "pnpm lint: 0 problems", "pnpm build: ok"]),
  ev("r-1214-hrongar", 5, "2026-12-14T09:56:00Z", "ended", { exitCode: 0 }),
  ev("r-1214-lydia", 1, "2026-12-14T10:44:00Z", "started"),
  ...logs("r-1214-lydia", 2, "2026-12-14T10:58:00Z", [
    "Running acceptance tests for B02",
    "b02-contract.test.ts: 18 passed",
    "b02-fake.test.ts: 21 passed, 2 failed",
    "FAIL runs filters > by from/to on start",
    "FAIL POST /api/run-events > log tail limits the number of lines",
  ]),
  ev("r-1214-lydia", 7, "2026-12-14T11:01:00Z", "output", { joltPath: "[jolt]/burst/runs/r-1214-lydia/test-report.txt" }),
  ev("r-1214-lydia", 8, "2026-12-14T11:02:00Z", "status", { status: "failed" }),
  ev("r-1214-lydia", 9, "2026-12-14T11:02:00Z", "ended", { exitCode: 1 }),
  ev("r-1216-cc-once", 1, "2026-12-16T14:59:00Z", "queued"),
  ev("r-1216-cc-once", 2, "2026-12-16T15:00:00Z", "started"),
  ...logs("r-1216-cc-once", 3, "2026-12-16T15:10:00Z", ["Reading the module map", "Refactoring src/shell/store.ts"]),
  ev("r-1216-cc-once", 5, "2026-12-16T15:25:00Z", "heartbeat"),
  ev("r-1216-cc-queued", 1, "2026-12-16T15:25:00Z", "queued"),
];

const events: Event[] = [
  { id: "e-1215-site-visit", calendarId: "personal", title: "[Site visit]", start: "2026-12-15T15:00:00Z", end: "2026-12-15T17:00:00Z", allDay: false, location: "[site-address]", notes: "Busy" },
  { id: "e-weekly-gym", calendarId: "personal", title: "[Gym]", start: "2026-12-14T23:30:00Z", end: "2026-12-15T00:30:00Z", allDay: false, rrule: "FREQ=WEEKLY;BYDAY=MO,TH" },
  { id: "e-1218-day-off", calendarId: "personal", title: "[Day off]", start: "2026-12-18T06:00:00Z", end: "2026-12-19T06:00:00Z", allDay: true },
];

// One overlap per SPEC "Conflicts" rule (Draft, O7). Rule ids are (A). Each one is what `detectConflicts` computes
// (B09); the engine also finds more business-hours infos. The fake's GET /api/conflicts serves the engine's output.
const conflicts: Conflict[] = [
  { id: "c-device-1214", kind: "overlap", runIds: ["r-1214-hrongar", "r-1214-farengar"], window: { start: "2026-12-14T09:44:00Z", end: "2026-12-14T09:56:00Z" }, rule: "device-concurrency", severity: "warning" },
  { id: "c-account-1216", kind: "usage-window", runIds: ["r-1216-hrongar", "r-1216-farengar"], window: { start: "2026-12-16T08:44:00Z", end: "2026-12-16T11:10:00Z" }, rule: "account-budget", severity: "warning" },
  { id: "c-branch-1215", kind: "overlap", runIds: ["r-1215-hrongar", "r-1215-cc-branch"], window: { start: "2026-12-15T09:00:00Z", end: "2026-12-15T09:30:00Z" }, rule: "branch-write", severity: "error" },
  { id: "c-busy-1215", kind: "business-hours", runIds: ["r-1215-hrongar-retry"], window: { start: "2026-12-15T16:00:00Z", end: "2026-12-15T17:05:00Z" }, rule: "busy-or-business-hours", severity: "info" },
  { id: "c-missed-1215", kind: "missed", runIds: ["r-1215-lydia"], window: { start: "2026-12-15T10:44:00Z", end: "2026-12-15T11:02:00Z" }, rule: "missed-or-overrun", severity: "error" },
];

export const fixture = { devices, agents, schedules, runs, runEvents, conflicts, events };
export type Fixture = typeof fixture;
