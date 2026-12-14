// SPDX-License-Identifier: AGPL-3.0-only
// Coder unit tests (B04): calendar helpers, block building and side-by-side layout, config and client.
import { describe, expect, it } from "vitest";
import type { Occurrence, Run, Schedule } from "../model";
import { buildBlocks, countByStatus, layoutSideBySide, mergeAll, type Block } from "./blocks";
import { createClient, ApiError, logLines } from "./client";
import { resolveConfig } from "./config";
import { addDays, isDate, localOf, mondayOf, weekLabel, windowOf } from "./time";
import { parseStart } from "../shell/url";
import { dayBlocks, defaultState, rangeOf, weekBlocks, snapshot, type ShellState } from "../shell/store";

const run = (p: Partial<Run> & { id: string }): Run => ({
  agentId: "a", deviceId: "d", status: "succeeded", trigger: "schedule", logRef: "log", outputs: [], scope: "shared", ...p,
});
const sched: Schedule = {
  id: "s", agentId: "a", title: "t", type: "recurring", cron: "44 4 * * *", tz: "America/Chicago", expectedDurationMin: 18,
  deviceId: "d", source: { type: "iron-manifest", ref: "x" }, paused: false, scope: "shared",
};

describe("time", () => {
  it("weeks are Monday to Sunday; any date maps to its Monday", () => {
    expect(mondayOf("2026-12-14")).toBe("2026-12-14");
    expect(mondayOf("2026-12-20")).toBe("2026-12-14");
    expect(mondayOf("2026-12-21")).toBe("2026-12-21");
    expect(mondayOf("2027-01-01")).toBe("2026-12-28");
    expect(addDays("2026-12-28", 7)).toBe("2027-01-04");
    expect(isDate("2026-02-30")).toBe(false);
    expect(isDate("2026-12-14")).toBe(true);
  });
  it("local windows follow Central midnight across DST", () => {
    expect(windowOf("2026-12-14", "2026-12-20")).toEqual({ from: "2026-12-14T06:00:00.000Z", to: "2026-12-21T06:00:00.000Z" });
    expect(windowOf("2027-03-08", "2027-03-14")).toEqual({ from: "2027-03-08T06:00:00.000Z", to: "2027-03-15T05:00:00.000Z" });
    expect(localOf(Date.parse("2027-03-14T09:44:00Z"))).toEqual({ date: "2027-03-14", minute: 4 * 60 + 44 });
    expect(localOf(Date.parse("2027-03-13T10:44:00Z"))).toEqual({ date: "2027-03-13", minute: 4 * 60 + 44 });
  });
  it("week labels", () => {
    expect(weekLabel("2026-12-14")).toBe("Dec 14 – 20, 2026");
    expect(weekLabel("2026-12-28")).toBe("Dec 28, 2026 – Jan 3, 2027");
    expect(weekLabel("2026-11-30")).toBe("Nov 30 – Dec 6, 2026");
  });
  it("start params: week to its Monday, now to ISO; bad values ignored", () => {
    expect(parseStart("?week=2026-12-16&now=2026-12-16T15:00:00Z")).toEqual({ week: "2026-12-14", now: "2026-12-16T15:00:00.000Z" });
    expect(parseStart("?week=nope&now=nope")).toEqual({ week: null, now: null });
  });
});

describe("blocks", () => {
  const occ = (start: string): Occurrence => ({ scheduleId: "s", agentId: "a", deviceId: "d", plannedStart: start, plannedEnd: new Date(Date.parse(start) + 18 * 60000).toISOString() });

  it("merges occurrences and runs and keeps runs no occurrence predicts", () => {
    const occs = [occ("2026-12-14T10:44:00.000Z"), occ("2026-12-15T10:44:00.000Z"), occ("2026-12-17T10:44:00.000Z")];
    const runs = [run({ id: "r1", scheduleId: "s", plannedStart: "2026-12-14T10:44:00Z", startedAt: "2026-12-14T10:44:00Z" }), run({ id: "manual", startedAt: "2026-12-14T12:00:00Z", trigger: "manual" })];
    const items = mergeAll(occs, runs, "2026-12-16T15:00:00Z");
    expect(items.map((i) => ("id" in i ? i.id : i.status))).toEqual(["r1", "manual", "missed", "planned"]);
  });

  it("places blocks on their Central day and minute, clipped at midnight; ended runs use endedAt", () => {
    const items = mergeAll([], [run({ id: "late", startedAt: "2026-12-15T05:30:00Z", endedAt: "2026-12-15T06:30:00Z" }), run({ id: "x", startedAt: "2026-12-16T10:44:00Z", endedAt: "2026-12-16T11:44:00Z" })], "2026-12-16T15:00:00Z");
    const blocks = buildBlocks(items, [sched], ["2026-12-14", "2026-12-15", "2026-12-16"], Date.parse("2026-12-16T15:00:00Z"));
    const late = blocks.find((b) => b.id === "late" && !b.cont)!;
    expect([late.date, late.minute, late.minutes]).toEqual(["2026-12-14", 23 * 60 + 30, 30]);
    // B05: continued on the next day from 00:00 (not counted again)
    const cont = blocks.find((b) => b.id === "late" && b.cont)!;
    expect([cont.date, cont.minute, cont.minutes]).toEqual(["2026-12-15", 0, 30]);
    const x = blocks.find((b) => b.id === "x")!;
    expect([x.date, x.minute, x.minutes]).toEqual(["2026-12-16", 4 * 60 + 44, 60]);
    expect(countByStatus(blocks)).toEqual({ succeeded: 2 });
  });

  it("r2: a Sunday 23:30 to Monday 00:30 Central run viewed on Monday is continued in Day and Week, not counted", () => {
    const sun = run({ id: "sun", startedAt: "2026-12-14T05:30:00Z", endedAt: "2026-12-14T06:30:00Z" });
    const base = defaultState("light", "2026-12-16T15:00:00.000Z", true);
    for (const view of ["day", "week"] as const) {
      const s0: ShellState = { ...base, view, date: "2026-12-14", week: "2026-12-14" };
      const loaded = rangeOf(s0);
      expect(loaded.first).toBe("2026-12-13");
      const s: ShellState = { ...s0, data: { ...s0.data, status: "ready", schedules: [sched], loaded, runs: [sun], occurrences: [] } };
      const blocks = view === "day" ? dayBlocks(s) : weekBlocks(s);
      expect(blocks.map((b) => [b.id, b.date, b.minute, b.minutes, !!b.cont])).toEqual([["sun", "2026-12-14", 0, 30, true]]);
      expect(snapshot(s).blocks).toEqual({});
    }
  });

  it("r2: a block longer than 24 hours is continued on every shown day it covers", () => {
    const items = mergeAll([], [run({ id: "long", startedAt: "2026-12-14T18:00:00Z", endedAt: "2026-12-17T08:00:00Z" })], "2026-12-18T00:00:00Z");
    const b = buildBlocks(items, [sched], ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"], Date.parse("2026-12-18T00:00:00Z"));
    expect(b.map((x) => [x.date, x.minute, x.minutes, !!x.cont])).toEqual([
      ["2026-12-14", 12 * 60, 12 * 60, false], ["2026-12-15", 0, 1440, true], ["2026-12-16", 0, 1440, true], ["2026-12-17", 0, 120, true],
    ]);
  });

  it("a running run reaches at least now; no end falls back to the expected duration", () => {
    const now = Date.parse("2026-12-16T12:00:00Z");
    const items = mergeAll([], [run({ id: "r", status: "running", scheduleId: "s", startedAt: "2026-12-16T10:44:00Z" }), run({ id: "q", status: "queued", scheduleId: "s", plannedStart: "2026-12-16T14:00:00Z" })], new Date(now).toISOString());
    const b = buildBlocks(items, [sched], ["2026-12-16"], now);
    expect(b.find((x) => x.id === "r")!.minutes).toBe(76);
    expect(b.find((x) => x.id === "q")!.minutes).toBe(18);
  });

  it("overlapping blocks get lanes; separate groups keep one lane", () => {
    const mk = (id: string, minute: number, minutes: number): Block => ({ id, run: null, status: "planned", agentId: "a", deviceId: "d", start: 0, end: 0, date: "x", minute, minutes, lane: 0, lanes: 1 });
    const bs = [mk("a", 60, 60), mk("b", 90, 60), mk("c", 130, 10), mk("d", 300, 5), mk("e", 302, 1)];
    layoutSideBySide(bs, 10);
    const by = Object.fromEntries(bs.map((b) => [b.id, [b.lane, b.lanes]]));
    expect(by).toEqual({ a: [0, 2], b: [1, 2], c: [0, 2], d: [0, 2], e: [1, 2] });
  });
});

describe("config and client", () => {
  it("dev env gives the fake URL with test-token; a production page without a bridge has none", async () => {
    expect(await resolveConfig({ env: { url: "http://127.0.0.1:4317/", dev: true } })).toEqual({ baseUrl: "http://127.0.0.1:4317", token: "test-token" });
    expect(await resolveConfig({ env: { url: "http://127.0.0.1:4317", dev: false } })).toBeNull();
    expect(await resolveConfig({ bridge: { config: async () => ({ nettingUrl: "http://127.0.0.1:9", token: "t" }) }, env: { dev: true } })).toEqual({ baseUrl: "http://127.0.0.1:9", token: "t" });
    expect(await resolveConfig({ bridge: { config: async () => ({ nettingUrl: null, token: null }) }, env: { url: "http://x", dev: true } })).toBeNull();
  });

  it("sends the bearer token and query, validates responses and raises ApiError", async () => {
    const calls: { url: string; auth: string }[] = [];
    const fakeFetch = (async (url: string, init?: RequestInit) => {
      calls.push({ url, auth: new Headers(init?.headers).get("authorization") ?? "" });
      if (url.includes("/api/devices")) return new Response("nope", { status: 401 });
      return new Response(JSON.stringify([run({ id: "r", startedAt: "2026-12-14T10:44:00Z" })]), { status: 200 });
    }) as typeof fetch;
    const c = createClient({ baseUrl: "http://127.0.0.1:4317/", token: "test-token" }, fakeFetch);
    const runs = await c.runs({ from: "2026-12-14T06:00:00.000Z", to: "2026-12-21T06:00:00.000Z" });
    expect(runs.map((r) => r.id)).toEqual(["r"]);
    expect(calls[0]).toEqual({ url: "http://127.0.0.1:4317/api/runs?from=2026-12-14T06%3A00%3A00.000Z&to=2026-12-21T06%3A00%3A00.000Z", auth: "Bearer test-token" });
    await expect(c.devices()).rejects.toBeInstanceOf(ApiError);
  });
});

describe("logLines (B07 review r1)", () => {
  it("drops only the empty tail a final newline leaves, and CRs", () => {
    expect(logLines("a\nb\n")).toEqual(["a", "b"]);
    expect(logLines("a\r\n\r\nb")).toEqual(["a", "", "b"]);
    expect(logLines("a\n\n")).toEqual(["a", ""]);
    expect(logLines("")).toEqual([]);
  });
});
