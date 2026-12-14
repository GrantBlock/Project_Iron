// SPDX-License-Identifier: AGPL-3.0-only
// Coder unit tests (Hrongar) for B09 review r1: running runs span to now, concurrency > 1 sets, undefined rules.
import { describe, expect, it } from "vitest";
import { detectConflicts } from "./conflicts";

const dev = (id: string) => ({ id, name: id, kind: "server", os: "Linux", online: true, lastSeen: "2026-12-14T00:00:00Z" });
const ag = (id: string, kind = "iron") => ({ id, name: id, kind, colour: "#888888", scope: "shared", source: { type: "x", ref: "x" }, enabled: true });
const mk = (id: string, startZ: string, endZ: string | undefined, over: Record<string, unknown> = {}) => ({
  id, agentId: "a1", deviceId: "d1", status: "succeeded", trigger: "manual", startedAt: startZ,
  ...(endZ ? { endedAt: endZ } : {}), logRef: "x", outputs: [], scope: "shared", ...over,
});
const base = { devices: [dev("d1")], agents: [ag("a1")], schedules: [], now: "2026-12-14T09:00:00Z" };
const run = (rs: unknown[], extra: Record<string, unknown> = {}) => detectConflicts(rs as never, { ...base, ...extra } as never);
const ids = (cs: { rule: string; runIds: string[] }[], rule: string) => cs.filter((c) => c.rule === rule).map((c) => c.runIds);

describe("running run with no endedAt spans to max(start + expected, now) (r1 must-fix 1)", () => {
  // Farengar's example: x running since 08:00Z (default 15 min), now 09:00Z; y 08:45-09:00Z same device and branch.
  const x = mk("x", "2026-12-14T08:00:00Z", undefined, { status: "running", links: { branch: "b" } });
  const y = mk("y", "2026-12-14T08:45:00Z", "2026-12-14T09:00:00Z", { links: { branch: "b" } });
  const cs = run([x, y]);

  it("device-concurrency and branch-write find x+y, windowed 08:45-09:00Z", () => {
    expect(ids(cs, "device-concurrency")).toEqual([["x", "y"]]);
    expect(ids(cs, "branch-write")).toEqual([["x", "y"]]);
    const bw = cs.find((c) => c.rule === "branch-write")!;
    expect(bw.window).toEqual({ start: "2026-12-14T08:45:00Z", end: "2026-12-14T09:00:00Z" });
    expect(ids(cs, "missed-or-overrun")).toEqual([["x"]]);
  });

  it("busy-event check uses the span to now", () => {
    const ev = { id: "e1", title: "Dentist", start: "2026-12-14T08:30:00Z", end: "2026-12-14T08:40:00Z", busy: true };
    const got = run([x], { personalEvents: [ev] }).filter((c) => c.rule === "busy-or-business-hours");
    expect(got.map((c) => [c.kind, c.window.start, c.window.end])).toEqual([["personal-event", "2026-12-14T08:30:00Z", "2026-12-14T08:40:00Z"]]);
  });

  it("business-hours window ends at now", () => {
    const xb = mk("xb", "2026-12-14T16:00:00Z", undefined, { status: "running" }); // 10:00 AM Central
    const got = run([xb], { now: "2026-12-14T17:00:00Z" }).find((c) => c.rule === "busy-or-business-hours")!;
    expect(got.window).toEqual({ start: "2026-12-14T16:00:00Z", end: "2026-12-14T17:00:00Z" });
  });

  it("account budget counts minutes up to now", () => {
    const xa = mk("xa", "2026-12-14T06:00:00Z", undefined, { status: "running", account: "acc" }); // 180 min by 09:00Z
    expect(ids(run([xa]), "account-budget")).toEqual([["xa"]]);
    expect(ids(run([xa], { now: "2026-12-14T07:00:00Z" }), "account-budget")).toEqual([]);
  });

  it("a running run still inside its expected time keeps start + expected", () => {
    const early = mk("early", "2026-12-14T08:55:00Z", undefined, { status: "running" });
    const later = mk("later", "2026-12-14T09:05:00Z", "2026-12-14T09:20:00Z");
    expect(ids(run([early, later]), "device-concurrency")).toEqual([["early", "later"]]);
  });

  it("a queued run with no end keeps start + expected", () => {
    const q = { ...mk("q", "2026-12-14T08:00:00Z", undefined, { status: "queued" }), startedAt: undefined, plannedStart: "2026-12-14T08:00:00Z" };
    const got = run([q], { now: "2026-12-14T16:00:00Z" });
    expect(got.every((c) => c.window.end <= "2026-12-14T08:15:00Z")).toBe(true);
  });
});

describe("deviceConcurrency > 1 reports the real concurrent set (r1 nit)", () => {
  const a = mk("A", "2026-12-14T08:00:00Z", "2026-12-14T09:00:00Z");
  const b = mk("B", "2026-12-14T08:10:00Z", "2026-12-14T08:20:00Z");
  const c = mk("C", "2026-12-14T08:20:00Z", "2026-12-14T08:30:00Z");

  it("A long, B and C back to back: no false 3 at once with limit 2", () => {
    expect(ids(run([a, b, c], { rules: { deviceConcurrency: 2 } }), "device-concurrency")).toEqual([]);
  });

  it("three truly concurrent runs with limit 2: one conflict with all three, common window", () => {
    const d = mk("D", "2026-12-14T08:15:00Z", "2026-12-14T08:40:00Z");
    const cs = run([a, b, d], { rules: { deviceConcurrency: 2 } }).filter((x) => x.rule === "device-concurrency");
    expect(cs.map((x) => x.runIds)).toEqual([["A", "B", "D"]]);
    expect(cs[0].window).toEqual({ start: "2026-12-14T08:15:00Z", end: "2026-12-14T08:20:00Z" });
  });

  it("limit 1 keeps one conflict per overlapping pair", () => {
    expect(ids(run([a, b, c]), "device-concurrency")).toEqual([["A", "B"], ["A", "C"]]);
  });
});

describe("explicit undefined in rules keeps the default (r1 nit)", () => {
  it("same output as no rules", () => {
    const a = mk("A", "2026-12-14T06:00:00Z", "2026-12-14T09:00:00Z", { account: "acc" });
    const b = mk("B", "2026-12-14T08:00:00Z", "2026-12-14T08:30:00Z", { account: "acc" });
    const undef = { deviceConcurrency: undefined, accountBudgetMin: undefined, accountThreshold: undefined, defaultDurationMin: undefined };
    const want = run([a, b]);
    expect(want.length).toBeGreaterThan(0);
    expect(run([a, b], { rules: undef })).toEqual(want);
  });
});
