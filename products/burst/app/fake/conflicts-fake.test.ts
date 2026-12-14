// SPDX-License-Identifier: AGPL-3.0-only
// Coder unit tests (Hrongar) for B09 part 1: the fake's GET /api/conflicts serves the rules engine's output.
// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startFake } from "./server";
import { fixture, FIXTURE_NOW } from "./fixture";
import { ConflictSchema, detectConflicts } from "../src/model/index.ts";

let url = "";
let close: () => Promise<void>;
const AUTH = { Authorization: "Bearer test-token" };
const get = async (p: string) => fetch(`${url}${p}`, { headers: AUTH });
const WEEK = "from=2026-12-14T06:00:00Z&to=2026-12-21T06:00:00Z";

beforeAll(async () => {
  ({ url, close } = await startFake());
});
afterAll(() => close());

describe("GET /api/conflicts", () => {
  it("equals detectConflicts over the week's runs and parses with ConflictSchema", async () => {
    const got = await (await get(`/api/conflicts?${WEEK}`)).json();
    const from = Date.parse("2026-12-14T06:00:00Z"), to = Date.parse("2026-12-21T06:00:00Z");
    const week = fixture.runs.filter((r) => {
      const t = Date.parse((r.startedAt ?? r.plannedStart)!);
      return t >= from && t < to;
    });
    const { devices, agents, schedules, events } = fixture;
    expect(got).toEqual(detectConflicts(week, { devices, agents, schedules, personalEvents: events, now: FIXTURE_NOW }));
    for (const c of got) expect(ConflictSchema.safeParse(c).success).toBe(true);
  });

  it("contains every fixture conflict with the same rule, runs, severity, kind and window", async () => {
    const got = await (await get(`/api/conflicts?${WEEK}`)).json();
    for (const fx of fixture.conflicts) {
      const hit = got.find((c: typeof fx) => c.rule === fx.rule && c.runIds.join() === fx.runIds.join());
      expect(hit, fx.id).toMatchObject({ kind: fx.kind, severity: fx.severity, window: fx.window });
    }
  });

  it("only counts runs starting in the window, and 400 on a bad date", async () => {
    expect(await (await get("/api/conflicts?from=2030-01-01T00:00:00Z&to=2030-01-08T00:00:00Z")).json()).toEqual([]);
    expect((await get("/api/conflicts?from=nope")).status).toBe(400);
  });
});

describe("detectConflicts rules override", () => {
  it("a lower account budget flags a window the default does not", () => {
    const { devices, agents, schedules } = fixture;
    const dec14 = fixture.runs.filter((r) => r.id.startsWith("r-1214-"));
    const base = { devices, agents, schedules, now: FIXTURE_NOW };
    expect(detectConflicts(dec14, base).filter((c) => c.rule === "account-budget")).toEqual([]);
    const cs = detectConflicts(dec14, { ...base, rules: { accountBudgetMin: 120 } }).filter((c) => c.rule === "account-budget");
    expect(cs.map((c) => c.runIds)).toEqual([["r-1214-irileth", "r-1214-hrongar", "r-1214-farengar"]]);
  });
});
