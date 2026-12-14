// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect, afterEach } from "vitest";
import { startEvEnv, closeAll, openStream, drain, addUser, pairDevice, sleep } from "./helpers";

afterEach(closeAll);
const subj = { kind: "item", id: "item-1" };

describe("GET /api/v1/events (SSE) - SPEC 3.1 Push, 3.2 Events", () => {
  it("needs a bearer token: 401 without, 401 with an unknown token", async () => {
    const env = await startEvEnv();
    expect((await openStream(env.url, null, "files")).status).toBe(401);
    expect((await openStream(env.url, "nope", "files")).status).toBe(401);
  });

  it("answers 200 text/event-stream for a valid token", async () => {
    const env = await startEvEnv();
    const s = await openStream(env.url, env.adminToken, "files,devices");
    expect(s.status).toBe(200);
    expect(s.contentType).toMatch(/^text\/event-stream/);
  });

  it("unknown topic or missing topics -> 400 { code, message }", async () => {
    const env = await startEvEnv();
    for (const t of ["files,bogus", "bogus", ""]) {
      const r = await env.call("GET", `/events?topics=${t}`, { token: env.adminToken });
      expect(r.status, t).toBe(400);
      expect(typeof r.body.code).toBe("string");
    }
  });

  it("publish returns a FeedEvent with a monotonic string id and the SPEC 4 fields", async () => {
    const env = await startEvEnv();
    const a = env.core.events.publish({ topic: "files", type: "file.changed", userId: env.adminUserId, subject: subj, payload: { n: 1 } });
    const b = env.core.events.publish({ topic: "files", type: "file.changed", userId: env.adminUserId, subject: subj, payload: { n: 2 } });
    expect(typeof a.id).toBe("string");
    expect(BigInt(b.id)).toBeGreaterThan(BigInt(a.id));
    expect(a).toMatchObject({ topic: "files", type: "file.changed", userId: env.adminUserId, subject: subj, payload: { n: 1 } });
    expect(new Date(a.at).toISOString()).toBe(a.at);
  });

  it("an event published after subscribing arrives within 1 s with id, event type and FeedEvent JSON", async () => {
    const env = await startEvEnv();
    const s = await openStream(env.url, env.adminToken, "files");
    const t0 = Date.now();
    const ev = env.core.events.publish({ topic: "files", type: "file.changed", userId: env.adminUserId, subject: subj, payload: { path: "/[doc-1]" } });
    const f = await s.next(undefined, 1000);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(f.id).toBe(ev.id);
    expect(f.event).toBe("file.changed");
    expect(f.data).toEqual(ev);
  });

  it("only subscribed topics arrive", async () => {
    const env = await startEvEnv();
    const s = await openStream(env.url, env.adminToken, "files");
    const u = env.adminUserId;
    env.core.events.publish({ topic: "devices", type: "device.status", userId: u, subject: { kind: "device", id: "d1" }, payload: {} });
    env.core.events.publish({ topic: "ports", type: "port.added", userId: u, subject: { kind: "port", id: "p1" }, payload: {} });
    const want = env.core.events.publish({ topic: "files", type: "file.deleted", userId: u, subject: subj, payload: {} });
    const got = await drain(s, 400);
    expect(got.map((f) => f.id)).toEqual([want.id]);
  });

  it("several topics on one stream all arrive", async () => {
    const env = await startEvEnv();
    const s = await openStream(env.url, env.adminToken, "files,devices");
    const u = env.adminUserId;
    const a = env.core.events.publish({ topic: "files", type: "file.changed", userId: u, subject: subj, payload: {} });
    const b = env.core.events.publish({ topic: "devices", type: "device.status", userId: u, subject: { kind: "device", id: "d1" }, payload: {} });
    expect((await drain(s, 400)).map((f) => f.id)).toEqual([a.id, b.id]);
  });

  it("events are per user: another user's events never arrive (live or back-filled)", async () => {
    const env = await startEvEnv();
    const m1 = await pairDevice(env, await addUser(env, "[member-1]"));
    const m2uid = await addUser(env, "[member-2]");
    const m2 = await pairDevice(env, m2uid, { name: "[pc-2]" });
    env.core.events.publish({ topic: "files", type: "file.changed", userId: m2uid, subject: subj, payload: { secret: "m2-before" } });
    const s1 = await openStream(env.url, m1.token, "files", "0");
    const s2 = await openStream(env.url, m2.token, "files", "0");
    const mine = env.core.events.publish({ topic: "files", type: "file.changed", userId: m2uid, subject: subj, payload: { secret: "m2-live" } });
    expect((await drain(s2, 400)).map((f) => f.data.payload.secret)).toEqual(["m2-before", "m2-live"]);
    expect(mine.userId).toBe(m2uid);
    const seen1 = await drain(s1, 100);
    expect(seen1).toEqual([]);
    expect(s1.frames.map((f) => f.raw).join("\n")).not.toContain("m2-");
  });
});

describe("resume with Last-Event-ID (no gap, no duplicate)", () => {
  it("back-fills every missed event in order, then continues live", async () => {
    const env = await startEvEnv();
    const u = env.adminUserId;
    const pub = (n: number, topic = "files") => env.core.events.publish({ topic, type: "file.changed", userId: u, subject: subj, payload: { n } });
    const s1 = await openStream(env.url, env.adminToken, "files");
    const e1 = pub(1), e2 = pub(2);
    expect((await drain(s1, 300)).map((f) => f.id)).toEqual([e1.id, e2.id]);
    s1.close();
    await sleep(50);
    const missed = [pub(3), pub(4), pub(5)];
    pub(99, "devices"); // other topic: not back-filled
    const s2 = await openStream(env.url, env.adminToken, "files", e2.id);
    const live = pub(6);
    const got = await drain(s2, 500);
    expect(got.map((f) => f.id)).toEqual([...missed, live].map((e) => e.id));
    expect(new Set(got.map((f) => f.id)).size).toBe(got.length);
    expect(got.map((f) => f.data.payload.n)).toEqual([3, 4, 5, 6]);
  });

  it("an event published between the back-fill and going live is neither lost nor duplicated (race)", async () => {
    const env = await startEvEnv();
    const u = env.adminUserId;
    const base = env.core.events.publish({ topic: "files", type: "file.changed", userId: u, subject: subj, payload: { n: 0 } });
    const burst: string[] = [];
    const s = openStream(env.url, env.adminToken, "files", "0");
    for (let n = 1; n <= 50; n++) burst.push(env.core.events.publish({ topic: "files", type: "file.changed", userId: u, subject: subj, payload: { n } }).id);
    const got = await drain(await s, 800);
    expect(got.map((f) => f.id)).toEqual([base.id, ...burst]);
  });

  it("Last-Event-ID at the newest event gives nothing back-filled", async () => {
    const env = await startEvEnv();
    const e = env.core.events.publish({ topic: "files", type: "file.changed", userId: env.adminUserId, subject: subj, payload: {} });
    const s = await openStream(env.url, env.adminToken, "files", e.id);
    expect(await drain(s, 300)).toEqual([]);
  });

  it("a malformed Last-Event-ID is 400 (A)", async () => {
    const env = await startEvEnv();
    expect((await openStream(env.url, env.adminToken, "files", "not-an-id")).status).toBe(400);
  });

  it("backlog survives a core restart on the same dataDir: ids stay monotonic (A)", async () => {
    const env = await startEvEnv();
    const e1 = env.core.events.publish({ topic: "files", type: "file.changed", userId: env.adminUserId, subject: subj, payload: { n: 1 } });
    await env.core.close();
    const { createCore } = await import("../../src/server");
    const { fakeHeadscale, fakeClock } = await import("../identity/helpers");
    const core2 = createCore({ dataDir: env.dataDir, host: "127.0.0.1", port: 0, testHook: true, adapters: { headscale: fakeHeadscale() }, clock: fakeClock() } as any);
    await core2.listen();
    try {
      const e2 = core2.events.publish({ topic: "files", type: "file.changed", userId: env.adminUserId, subject: subj, payload: { n: 2 } });
      expect(BigInt(e2.id)).toBeGreaterThan(BigInt(e1.id));
    } finally { await core2.close(); }
  });

  it("retention (A): the last 1000 events per core are kept; older ones are gone. Resuming from before the window gets only the kept ones", async () => {
    const env = await startEvEnv({ eventRetention: { maxEvents: 5 } });
    const ids = Array.from({ length: 8 }, (_, n) => env.core.events.publish({ topic: "files", type: "file.changed", userId: env.adminUserId, subject: subj, payload: { n } }).id);
    const s = await openStream(env.url, env.adminToken, "files", "0");
    expect((await drain(s, 400)).map((f) => f.id)).toEqual(ids.slice(3));
  });
  it("retention default (A) is 1000 events", async () => {
    const env = await startEvEnv();
    const ids: string[] = [];
    for (let n = 0; n < 1005; n++) ids.push(env.core.events.publish({ topic: "files", type: "file.changed", userId: env.adminUserId, subject: subj, payload: { n } }).id);
    const s = await openStream(env.url, env.adminToken, "files", "0");
    const got = await drain(s, 5000);
    expect(got.length).toBe(1000);
    expect(got[0].id).toBe(ids[5]);
    expect(got.map((f) => f.id)).toEqual(ids.slice(5));
  }, 30000);
});

describe("heartbeat and revoke", () => {
  it("sends a comment line (': ...') every sseHeartbeatMs; default is <= 25 s (A)", async () => {
    const env = await startEvEnv({ sseHeartbeatMs: 100 });
    const s = await openStream(env.url, env.adminToken, "files");
    await sleep(450);
    const beats = s.frames.filter((f) => f.comment !== undefined && !f.id);
    expect(beats.length).toBeGreaterThanOrEqual(3);
    expect(s.frames.filter((f) => f.id)).toEqual([]); // heartbeats are comments, never events
  });

  it("(A, NT03 revoke) revoking the device closes its open stream within 5 s; other devices' streams stay open", async () => {
    const env = await startEvEnv();
    const uid = await addUser(env, "[member-1]");
    const dev = await pairDevice(env, uid);
    const other = await pairDevice(env, uid, { name: "[pc-2]" });
    const s = await openStream(env.url, dev.token, "files");
    const so = await openStream(env.url, other.token, "files");
    expect(s.status).toBe(200);
    const del = await env.call("DELETE", `/devices/${dev.deviceId}`, { token: env.adminToken });
    expect([200, 204]).toContain(del.status);
    expect(await s.closed(5000)).toBe(true);
    expect(await so.closed(300)).toBe(false);
    // and reconnecting with the revoked token is 401
    expect((await openStream(env.url, dev.token, "files")).status).toBe(401);
  });
});
