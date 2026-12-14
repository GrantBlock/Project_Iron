// SPDX-License-Identifier: AGPL-3.0-only
// Coder tests (Hrongar, B12): POST /__test/seed-runs.
// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { RunSchema } from "../src/model/index.ts";
import { startFake } from "./server";
import { seedRuns } from "./seed";

let fake: { url: string; close(): Promise<void> };
const seed = (body: unknown) => fetch(`${fake.url}/__test/seed-runs`, { method: "POST", body: JSON.stringify(body) });
const runs = async () => (await (await fetch(`${fake.url}/api/runs`, { headers: { Authorization: "Bearer test-token" } })).json()) as { id: string }[];

beforeAll(async () => { fake = await startFake(); });
afterAll(async () => { await fake.close(); });
beforeEach(async () => { await fetch(`${fake.url}/__test/reset`, { method: "POST" }); });

it("seeds valid runs inside the Central week, 5-30 min, mixed statuses, one local day each", () => {
  const r = seedRuns({ count: 500, week: "2026-12-14" });
  if (!r.ok) throw new Error(r.error);
  const from = Date.parse("2026-12-14T06:00:00Z");
  const to = Date.parse("2026-12-21T06:00:00Z");
  for (const x of r.runs) {
    expect(RunSchema.safeParse(x).success).toBe(true);
    const st = Date.parse(x.startedAt ?? x.plannedStart!);
    expect(st >= from && st < to).toBe(true);
    if (x.endedAt) expect((Date.parse(x.endedAt) - st) / 60000).toBeGreaterThanOrEqual(5);
    if (x.endedAt) expect((Date.parse(x.endedAt) - st) / 60000).toBeLessThanOrEqual(30);
    expect(Math.floor((st + 30 * 60000 - from) / 86400000)).toBe(Math.floor((st - from) / 86400000));
  }
  expect(new Set(r.runs.map((x) => x.status))).toEqual(new Set(["planned", "succeeded", "failed", "running"]));
});

it("answers 200 {seeded}, adds again on a second call, reset removes them", async () => {
  expect(await (await seed({ count: 3, week: "2026-12-14" })).json()).toEqual({ seeded: 3 });
  await seed({ count: 2, week: "2026-12-14" });
  const ids = (await runs()).map((r) => r.id).filter((id) => id.startsWith("seed-"));
  expect(ids).toEqual(["seed-0001", "seed-0002", "seed-0003", "seed-0004", "seed-0005"]);
  await fetch(`${fake.url}/__test/reset`, { method: "POST" });
  expect((await runs()).some((r) => r.id.startsWith("seed-"))).toBe(false);
});

it.each([{}, { count: 0, week: "2026-12-14" }, { count: 1.5, week: "2026-12-14" }, { count: "5", week: "2026-12-14" }, { count: 5, week: "2026-12-15" }, { count: 5, week: "2026-13-01" }, { count: 5 }])(
  "400 for %j",
  async (body) => {
    expect((await seed(body)).status).toBe(400);
  },
);
