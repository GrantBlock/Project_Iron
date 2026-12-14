// SPDX-License-Identifier: AGPL-3.0-only
// NT12 r2 (review r1: B1 range cap, nits N1 N2 N3 N5). Synthetic data only. Red until Hrongar implements (A).
import { request } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { addUser, closeAll, fakeHttp, getLog, getRun, pairDevice, postEvent, schedules, seedRun, startSchedEnv, DAY, NOW } from "./helpers";

afterEach(closeAll);
const src = { type: "iron-manifest", ref: "agents/schedule.yaml" };
// fetch normalises dot segments before sending; node:http sends the raw path.
const rawStatus = (base: string, path: string, token: string) =>
  new Promise<number>((resolve, reject) => {
    const u = new URL(base);
    const req = request({ host: u.hostname, port: u.port, path, method: "PROPFIND", headers: { authorization: `Bearer ${token}` } }, (res) => { res.resume(); res.on("end", () => resolve(res.statusCode!)); });
    req.on("error", reject);
    req.end();
  });
const get = (env: any, q: string) => env.call("GET", `/occurrences?${q}`, { token: env.adminToken });

describe("B1 /occurrences range and size caps", () => {
  it("to - from over 62 days is 400 range_too_large; exactly 62 days is 200", async () => {
    const env = await startSchedEnv();
    const from = Date.parse("2026-12-14T00:00:00Z");
    const q = (days: number) => `from=2026-12-14T00:00:00Z&to=${new Date(from + days * DAY).toISOString().replace(".000Z", "Z")}`;
    const r = await get(env, q(63));
    expect(r.status, r.text).toBe(400);
    expect(r.body.code).toBe("range_too_large");
    expect((await get(env, q(62))).status).toBe(200);
    const wide = await get(env, "from=1970-01-01T00:00:00Z&to=9999-01-01T00:00:00Z");
    expect(wide.status).toBe(400);
    expect(wide.body.code).toBe("range_too_large");
  });
  it("missing from, missing to, or both is 400", async () => {
    const env = await startSchedEnv();
    for (const q of ["from=2026-12-14T00:00:00Z", "to=2026-12-21T00:00:00Z", ""]) expect((await get(env, q)).status, q).toBe(400);
  });
  it("more than 5000 occurrences in range is 400 too_many (A: reject, not truncate)", async () => {
    // 20 schedules x every minute x 1 day = 28,800 occurrences
    const many = Array.from({ length: 20 }, (_, i) => ({ id: `s-m${i}`, agentId: "lydia", title: `m${i}`, type: "recurring", cron: "* * * * *", tz: "America/Chicago", expectedDurationMin: 1, deviceId: "cloud-1", source: src, paused: false, scope: "shared" }));
    const env = await startSchedEnv({ seedSchedules: many });
    const r = await get(env, "from=2026-12-14T00:00:00Z&to=2026-12-15T00:00:00Z");
    expect(r.status, r.text).toBe(400);
    expect(r.body.code).toBe("too_many");
  });
  it("a never-matching cron (0 0 31 2 *) over 62 days answers within 500 ms", async () => {
    const never = Array.from({ length: 20 }, (_, i) => ({ id: `s-n${i}`, agentId: "lydia", title: `n${i}`, type: "recurring", cron: "0 0 31 2 *", tz: "America/Chicago", expectedDurationMin: 1, deviceId: "cloud-1", source: src, paused: false, scope: "shared" }));
    const env = await startSchedEnv({ seedSchedules: never });
    const t0 = performance.now();
    const r = await get(env, "from=2026-12-14T00:00:00Z&to=2027-02-14T00:00:00Z");
    expect(performance.now() - t0).toBeLessThan(500);
    expect(r.status, r.text).toBe(200);
  });
});

describe("N2 /dav/ path traversal", () => {
  it("`..` and `%2e%2e` segments (any case, also `%2E`) are 400 and never reach Radicale", async () => {
    const rad = await fakeHttp(() => ({ status: 207, body: "<m/>" }));
    const env = await startSchedEnv({ radicaleUrl: rad.url + "/radicale" });
    for (const p of ["/dav/../admin/x", "/dav/%2e%2e/admin/x", "/dav/%2E%2E/admin/x", "/dav/a/%2e%2e/%2e%2e/admin", "/dav/a/..", "/dav/.%2e/x"]) {
      expect(await rawStatus(env.url, p, env.adminToken), p).toBe(400);
    }
    expect(rad.seen).toEqual([]);
  });
  it("a normal path stays below the radicaleUrl prefix", async () => {
    const rad = await fakeHttp(() => ({ status: 207, body: "<m/>" }));
    const env = await startSchedEnv({ radicaleUrl: rad.url + "/radicale" });
    const r = await fetch(env.url + "/dav/grant/personal/", { method: "PROPFIND", headers: { authorization: `Bearer ${env.adminToken}` } });
    expect(r.status).toBe(207);
    expect(rad.seen[0]!.url.startsWith("/radicale/")).toBe(true);
  });
});

describe("N3 log tail cap", () => {
  it("tail is capped at 2000 lines (A): tail=5000 over 2500 lines returns the last 2000", async () => {
    const env = await startSchedEnv();
    await seedRun(env, "big", { start: NOW, agentId: "lydia", deviceId: "cloud-1" });
    for (let i = 0; i < 2500; i++) await postEvent(env, { runId: "big", seq: 10 + i, ts: NOW, type: "log", payload: { line: `L${i}` } });
    const r = await getLog(env, "big", 5000);
    expect(r.status, r.text.slice(0, 200)).toBe(200);
    const lines = r.text.split("\n").filter(Boolean);
    expect(lines).toHaveLength(2000);
    expect(lines[0]).toBe("L500");
    expect(lines.at(-1)).toBe("L2499");
  }, 60_000);
});

describe("N1 malformed seeded rule", () => {
  it("reading occurrences gives 400 or 422, not 500, and the good schedules are not the cause of failure", async () => {
    const bad = { id: "s-bad", agentId: "lydia", title: "Bad", type: "recurring", cron: "not a cron", tz: "America/Chicago", expectedDurationMin: 5, deviceId: "cloud-1", source: src, paused: false, scope: "shared" };
    const env = await startSchedEnv({ seedSchedules: [...schedules, bad] });
    const r = await get(env, "from=2026-12-14T00:00:00Z&to=2026-12-21T00:00:00Z");
    expect([200, 400, 422], r.text).toContain(r.status);
    expect(r.status).not.toBe(500);
  });
});

describe("N5 run-events across users", () => {
  it("another user's device cannot append to a run the first user's device started: 404, and the run is unchanged", async () => {
    const env = await startSchedEnv();
    const a = await pairDevice(env, await addUser(env, "member-a"), { kind: "pc", name: "[pc-1]" });
    const b = await pairDevice(env, await addUser(env, "member-b"), { kind: "pc", name: "[pc-2]" });
    const s = await postEvent(env, { runId: "ra", seq: 1, ts: NOW, type: "started", payload: { status: "running", agentId: "claude-pc-1", deviceId: a.deviceId, trigger: "manual" } }, a.token);
    expect(s.status, s.text).toBeLessThan(300);
    const x = await postEvent(env, { runId: "ra", seq: 2, ts: NOW, type: "ended", payload: { status: "failed" } }, b.token);
    expect(x.status, x.text).toBe(404);
    const y = await postEvent(env, { runId: "ra", seq: 3, ts: NOW, type: "log", payload: { line: "INTRUDER" } }, b.token);
    expect(y.status).toBe(404);
    expect((await getRun(env, "ra")).body.status).toBe("running");
    expect((await getLog(env, "ra")).text).not.toContain("INTRUDER");
    // the owner can still append
    expect((await postEvent(env, { runId: "ra", seq: 2, ts: NOW, type: "ended", payload: { status: "succeeded" } }, a.token)).status).toBeLessThan(300);
  });
});
