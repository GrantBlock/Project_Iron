// SPDX-License-Identifier: AGPL-3.0-only
// What the run detail panel shows (B07), as plain data so it can be unit tested without React: the selected block's
// run (or predicted occurrence), its agent, device and schedule, times in Central, the duration, the schedule in words
// and the next 5 occurrences (B03 helpers), and the GitHub links of `iron` runs (this public repository only).
import { describeSchedule, nextOccurrences, type Agent, type Device, type Run, type Schedule } from "../model";
import type { Block } from "./blocks";
import { clockLabel, dateWords, localOf } from "./time";
import { branchUrl, isRepoGithubUrl, REPO_URL } from "../native/links";

/** The only repository Burst links to (ISSUES row 10). */
export { REPO_URL };
/** Lines asked for when the panel opens (SPEC: last 200 lines). */
export const LOG_TAIL = 200;
/** "Open full log" (A): asks for this many lines; Netting core has no "whole log" query in the contract yet. */
export const FULL_LOG_TAIL = 100_000;

export interface GithubLink {
  key: "issue" | "pullRequest" | "branch";
  label: string;
  href: string;
}

export interface Detail {
  id: string;
  run: Run | null;
  status: string;
  agentName: string;
  role: string | null;
  isIron: boolean;
  deviceName: string;
  trigger: string | null;
  account: string | null;
  planned: string | null;
  actual: string | null;
  duration: string | null;
  schedule: Schedule | null;
  scheduleWords: string | null;
  next: string[];
  github: GithubLink[];
  /** The text "Send to Distill" appends (never empty). */
  distillSummary: string;
}

/** "Mon Dec 14, 4:44 AM" in Central. */
export function whenLabel(iso: string): string {
  const l = localOf(Date.parse(iso));
  const w = dateWords(l.date);
  return `${w.weekday} ${w.month} ${w.day}, ${clockLabel(l.minute)}`;
}

/** "18m", "1h 12m", "2h". Minutes are floored. */
export function durationLabel(ms: number): string {
  const min = Math.max(0, Math.floor(ms / 60_000));
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

function durationMsOf(r: Run, nowMs: number): number | null {
  if (r.durationMs !== undefined) return r.durationMs;
  if (r.startedAt && r.endedAt) return Date.parse(r.endedAt) - Date.parse(r.startedAt);
  if (r.startedAt && r.status === "running") return nowMs - Date.parse(r.startedAt);
  return null;
}

/** GitHub links of an `iron` run: issue and pull request URLs of this repository
 * (src/native/links.ts rules), the branch as its tree URL when its name is safe. Anything else is dropped. */
export function githubLinks(r: Run): GithubLink[] {
  const out: GithubLink[] = [];
  const l = r.links ?? {};
  const num = (href: string) => /\/(\d+)$/.exec(href)?.[1] ?? "";
  if (l.issue && isRepoGithubUrl(l.issue) && l.issue.startsWith(`${REPO_URL}/issues/`)) out.push({ key: "issue", label: `Issue #${num(l.issue)}`, href: l.issue });
  if (l.pullRequest && isRepoGithubUrl(l.pullRequest) && l.pullRequest.startsWith(`${REPO_URL}/pull/`)) out.push({ key: "pullRequest", label: `Pull request #${num(l.pullRequest)}`, href: l.pullRequest });
  const tree = l.branch ? branchUrl(l.branch) : null;
  if (l.branch && tree) out.push({ key: "branch", label: `Branch ${l.branch}`, href: tree });
  return out;
}

export function detailOf(
  b: Block,
  data: { agents: Agent[]; devices: Device[]; schedules: Schedule[] },
  now: string,
): Detail {
  const r = b.run;
  const agent = data.agents.find((a) => a.id === b.agentId);
  const device = data.devices.find((d) => d.id === b.deviceId);
  const schedule = data.schedules.find((s) => s.id === (r?.scheduleId ?? b.scheduleId)) ?? null;
  const isIron = agent?.kind === "iron";
  const agentName = agent?.name ?? b.agentId;
  const plannedIso = r ? r.plannedStart : new Date(b.start).toISOString();
  const ms = r ? durationMsOf(r, Date.parse(now)) : null;
  const words = `${agentName} ${b.status}${plannedIso ? `, ${whenLabel(plannedIso)} Central` : ""}`;
  return {
    id: b.id,
    run: r,
    status: b.status,
    agentName,
    role: agent?.role ?? null,
    isIron,
    deviceName: device?.name ?? b.deviceId,
    trigger: r?.trigger ?? (schedule ? "schedule" : null),
    account: r?.account ?? schedule?.account ?? null,
    planned: plannedIso ? whenLabel(plannedIso) : null,
    actual: r?.startedAt ? whenLabel(r.startedAt) : null,
    duration: ms === null ? null : durationLabel(ms),
    schedule,
    scheduleWords: schedule ? describeSchedule(schedule) : null,
    next: schedule ? nextOccurrences(schedule, now, 5).map((o) => whenLabel(o.plannedStart)) : [],
    github: r && isIron ? githubLinks(r) : [],
    distillSummary: r?.summary?.trim() ? r.summary : words,
  };
}
