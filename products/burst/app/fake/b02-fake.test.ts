// SPDX-License-Identifier: AGPL-3.0-only
// B02 acceptance tests (Lydia): fake Netting server. Assumptions: see CONTRACT-B02.md.
// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { startFake } from "./server";
import { fixture } from "./fixture";
import {
  DeviceSchema,
  AgentSchema,
  ScheduleSchema,
  RunSchema,
} from "../src/model/index";

type Obj = Record<string, any>;
let url = "";
let close: () => Promise<void> | void;
const AUTH = { Authorization: "Bearer test-token" };

beforeAll(async () => {
  const f = await startFake();
  url = f.url.replace(/\/$/, "");
  close = f.close;
});
afterAll(async () => {
  await close();
});
beforeEach(async () => {
  await fetch(`${url}/__test/reset`, { method: "POST" });
});

const get = (path: string, headers: Record<string, string> = AUTH) => fetch(`${url}${path}`, { headers });
const getJson = async (path: string) => {
  const r = await get(path);
  expect(r.status).toBe(200);
  return r.json();
};
const post = (path: string, body: unknown, headers: Record<string, string> = AUTH) =>
  fetch(`${url}${path}`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) });
const startOf = (r: Obj) => Date.parse(r.startedAt ?? r.plannedStart);

describe("server basics", () => {
  it("listens on a free port on localhost", () => {
    expect(url).toMatch(/^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):\d+$/);
  });

  it("401 without a token, with a wrong token, and with a non-Bearer scheme", async () => {
    for (const p of ["/api/devices", "/api/agents", "/api/schedules", "/api/runs", "/api/occurrences?from=2026-12-14T00:00:00Z&to=2026-12-15T00:00:00Z", "/api/conflicts"]) {
      expect((await get(p, {})).status, p).toBe(401);
      expect((await get(p, { Authorization: "Bearer nope" })).status, p).toBe(401);
      expect((await get(p, { Authorization: "test-token" })).status, p).toBe(401);
    }
    const r = await post("/api/run-events", { runId: "x", seq: 1, ts: "2026-12-14T10:00:00Z", type: "log", payload: {} }, {});
    expect(r.status).toBe(401);
  });

  it("unknown run id is 404", async () => {
    expect((await get("/api/runs/does-not-exist")).status).toBe(404);
    expect((await get("/api/schedules/does-not-exist")).status).toBe(404);
  });
});

describe("GET lists parse with the schemas", () => {
  it("devices", async () => {
    const items = await getJson("/api/devices");
    expect(Array.isArray(items)).toBe(true);
    expect(items).toHaveLength(fixture.devices.length);
    for (const i of items) expect(DeviceSchema.safeParse(i).success).toBe(true);
  });
  it("agents", async () => {
    const items = await getJson("/api/agents");
    expect(items).toHaveLength(fixture.agents.length);
    for (const i of items) expect(AgentSchema.safeParse(i).success).toBe(true);
  });
  it("schedules and schedules/:id", async () => {
    const items = await getJson("/api/schedules");
    expect(items).toHaveLength(fixture.schedules.length);
    for (const i of items) expect(ScheduleSchema.safeParse(i).success).toBe(true);
    const one = await getJson(`/api/schedules/${(fixture.schedules as Obj[])[0].id}`);
    expect(ScheduleSchema.parse(one).id).toBe((fixture.schedules as Obj[])[0].id);
  });
  it("runs (unfiltered) parse and cover every fixture run", async () => {
    const items = await getJson("/api/runs");
    expect(Array.isArray(items)).toBe(true);
    for (const i of items) expect(RunSchema.safeParse(i).success).toBe(true);
    expect(items.map((r: Obj) => r.id).sort()).toEqual((fixture.runs as Obj[]).map((r) => r.id).sort());
  });
  it("conflicts stub is an array", async () => {
    expect(Array.isArray(await getJson("/api/conflicts?from=2026-12-14T00:00:00Z&to=2026-12-21T00:00:00Z"))).toBe(true);
  });
});

describe("runs filters", () => {
  const all = () => fixture.runs as Obj[];
  const ids = (a: Obj[]) => a.map((r) => r.id).sort();

  it("by agent", async () => {
    const agent = all()[0].agentId;
    const got = await getJson(`/api/runs?agent=${encodeURIComponent(agent)}`);
    expect(got.length).toBeGreaterThan(0);
    expect(ids(got)).toEqual(ids(all().filter((r) => r.agentId === agent)));
  });
  it("by device", async () => {
    const device = all()[0].deviceId;
    const got = await getJson(`/api/runs?device=${encodeURIComponent(device)}`);
    expect(ids(got)).toEqual(ids(all().filter((r) => r.deviceId === device)));
  });
  it("by status, for every status in the fixture", async () => {
    for (const status of new Set(all().map((r) => r.status))) {
      const got = await getJson(`/api/runs?status=${status}`);
      expect(got.length, status).toBeGreaterThan(0);
      expect(ids(got), status).toEqual(ids(all().filter((r) => r.status === status)));
    }
  });
  it("by from/to on start (startedAt, else plannedStart); from inclusive, to exclusive", async () => {
    const from = "2026-12-14T00:00:00Z";
    const to = "2026-12-21T00:00:00Z";
    const got = await getJson(`/api/runs?from=${from}&to=${to}`);
    const want = all().filter((r) => startOf(r) >= Date.parse(from) && startOf(r) < Date.parse(to));
    expect(got.length).toBeGreaterThan(0);
    expect(ids(got)).toEqual(ids(want));
    // the DST week runs are outside the Dec window
    expect(got.length).toBeLessThan(all().length);
    // exact boundary: from = a run's own start includes it; to = its own start excludes it
    const r0 = all().find((r) => startOf(r) >= Date.parse(from))!;
    const s = new Date(startOf(r0)).toISOString();
    expect((await getJson(`/api/runs?from=${s}&to=2030-01-01T00:00:00Z`)).map((r: Obj) => r.id)).toContain(r0.id);
    expect((await getJson(`/api/runs?from=2020-01-01T00:00:00Z&to=${s}`)).map((r: Obj) => r.id)).not.toContain(r0.id);
  });
  it("filters combine with AND", async () => {
    const r0 = all()[0];
    const got = await getJson(`/api/runs?agent=${r0.agentId}&device=${r0.deviceId}&status=${r0.status}`);
    expect(ids(got)).toEqual(ids(all().filter((r) => r.agentId === r0.agentId && r.deviceId === r0.deviceId && r.status === r0.status)));
    expect(await getJson(`/api/runs?agent=nobody`)).toEqual([]);
  });
});

describe("GET /api/runs/:id and /api/occurrences (A14 contract)", () => {
  it("every fixture run is served at /api/runs/:id and parses", async () => {
    for (const r of fixture.runs as Obj[]) {
      const got = RunSchema.parse(await getJson(`/api/runs/${r.id}`));
      expect(got.id).toBe(r.id);
      expect(got.status).toBe(r.status);
    }
  });
  it("occurrences returns an array for a window and each item has the planned-occurrence fields", async () => {
    const got = await getJson("/api/occurrences?from=2026-12-14T00:00:00Z&to=2026-12-21T00:00:00Z");
    expect(Array.isArray(got)).toBe(true);
    for (const o of got) {
      for (const k of ["scheduleId", "agentId", "deviceId", "plannedStart", "plannedEnd"]) expect(typeof o[k]).toBe("string");
      expect(Number.isNaN(Date.parse(o.plannedStart))).toBe(false);
    }
    // agent/device params are accepted
    const a = await get("/api/occurrences?from=2026-12-14T00:00:00Z&to=2026-12-21T00:00:00Z&agent=x&device=y");
    expect(a.status).toBe(200);
  });
});

describe("POST /api/run-events", () => {
  const runId = () => (fixture.runs as Obj[]).find((r) => r.status === "running")!.id;
  const ev = (seq: number, line: string) => ({ runId: runId(), seq, ts: "2026-12-14T12:00:00Z", type: "log", payload: { line } });

  it("is idempotent on (runId, seq): the same event twice applies once", async () => {
    const r1 = await post("/api/run-events", ev(9001, "IDEMPOTENT-LINE"));
    expect(r1.status).toBeLessThan(300);
    const r2 = await post("/api/run-events", ev(9001, "IDEMPOTENT-LINE"));
    expect(r2.status).toBeLessThan(300);
    expect((await r1.json()).applied).toBe(true);
    expect((await r2.json()).applied).toBe(false);
    const log = await (await get(`/api/runs/${runId()}/log?tail=200`)).text();
    expect(log.split("IDEMPOTENT-LINE").length - 1).toBe(1);
  });

  it("a different seq on the same run applies", async () => {
    await post("/api/run-events", ev(9002, "LINE-A"));
    const r = await post("/api/run-events", ev(9003, "LINE-B"));
    expect((await r.json()).applied).toBe(true);
    const log = await (await get(`/api/runs/${runId()}/log?tail=200`)).text();
    expect(log).toContain("LINE-A");
    expect(log).toContain("LINE-B");
  });

  it("a status event moves the run, and the replay does not change it again", async () => {
    const id = runId();
    const e = { runId: id, seq: 9100, ts: "2026-12-14T12:05:00Z", type: "status", payload: { status: "failed" } };
    await post("/api/run-events", e);
    expect((await getJson(`/api/runs/${id}`)).status).toBe("failed");
    await post("/api/run-events", { ...e, seq: 9101, payload: { status: "succeeded" } });
    await post("/api/run-events", e); // replay of the older event
    expect((await getJson(`/api/runs/${id}`)).status).toBe("succeeded");
  });

  it("rejects an invalid event body with 400", async () => {
    const r = await post("/api/run-events", { runId: runId(), seq: "x" });
    expect(r.status).toBe(400);
  });

  it("log tail limits the number of lines", async () => {
    for (let i = 0; i < 5; i++) await post("/api/run-events", ev(9200 + i, `TAILLINE-${i}`));
    const log = await (await get(`/api/runs/${runId()}/log?tail=2`)).text();
    expect(log).toContain("TAILLINE-4");
    expect(log).toContain("TAILLINE-3");
    expect(log).not.toContain("TAILLINE-2");
  });
});

describe("test controls", () => {
  it("/__test/reset restores the fixture (and needs no token)", async () => {
    const id = (fixture.runs as Obj[]).find((r) => r.status === "running")!.id;
    await post("/api/run-events", { runId: id, seq: 9300, ts: "2026-12-14T12:05:00Z", type: "status", payload: { status: "failed" } });
    expect((await getJson(`/api/runs/${id}`)).status).toBe("failed");
    const r = await fetch(`${url}/__test/reset`, { method: "POST" });
    expect(r.status).toBeLessThan(300);
    expect((await getJson(`/api/runs/${id}`)).status).toBe("running");
    // seq 9300 can be applied again after reset
    const again = await post("/api/run-events", { runId: id, seq: 9300, ts: "2026-12-14T12:05:00Z", type: "status", payload: { status: "failed" } });
    expect((await again.json()).applied).toBe(true);
  });

  it("/__test/clock sets the fake clock, readable at GET /__test/clock as { now }", async () => {
    const r = await fetch(`${url}/__test/clock`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ now: "2026-12-15T05:00:00Z" }) });
    expect(r.status).toBeLessThan(300);
    const c = await (await fetch(`${url}/__test/clock`)).json();
    expect(new Date(c.now).toISOString()).toBe("2026-12-15T05:00:00.000Z");
    await fetch(`${url}/__test/reset`, { method: "POST" });
    const c2 = await (await fetch(`${url}/__test/clock`)).json();
    expect(new Date(c2.now).toISOString()).not.toBe("2026-12-15T05:00:00.000Z");
  });

  it("clock rejects a non-date", async () => {
    const r = await fetch(`${url}/__test/clock`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ now: "soon" }) });
    expect(r.status).toBe(400);
  });
});
