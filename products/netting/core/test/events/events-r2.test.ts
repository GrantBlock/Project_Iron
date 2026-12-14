// SPDX-License-Identifier: AGPL-3.0-only
// NT05 review r1 follow-ups (B1, N1). See TEST-CONTRACT.md "NT05 r2".
import { describe, it, expect, afterEach } from "vitest";
import { startEvEnv, closeAll, openStream, drain, sleep } from "./helpers";

afterEach(closeAll);
const subj = { kind: "item", id: "item-1" };

describe("NT05 r2: oversize Last-Event-ID (B1)", () => {
  it("a Last-Event-ID above 2^63-1 is 400 { code, message } before any stream starts, and nothing leaks", async () => {
    const env = await startEvEnv({ sseHeartbeatMs: 10 });
    expect(env.core.events.openStreams()).toBe(0);
    for (const v of ["9999999999999999999", "9223372036854775808", "99999999999999999999999"]) {
      const res = await fetch(`${env.url}/api/v1/events?topics=files`, {
        headers: { authorization: `Bearer ${env.adminToken}`, "last-event-id": v },
      });
      expect(res.status, v).toBe(400);
      expect(res.headers.get("content-type") ?? "").not.toMatch(/text\/event-stream/);
      const body = JSON.parse(await res.text());
      expect(typeof body.code).toBe("string");
      expect(typeof body.message).toBe("string");
    }
    await sleep(100); // several heartbeat periods: a leaked timer would show up as an open stream or stray writes
    expect(env.core.events.openStreams()).toBe(0);
  });

  it("2^63-1 itself is accepted (200) and the stream closes cleanly on disconnect", async () => {
    const env = await startEvEnv({ sseHeartbeatMs: 10 });
    const s = await openStream(env.url, env.adminToken, "files", "9223372036854775807");
    expect(s.status).toBe(200);
    expect(env.core.events.openStreams()).toBe(1);
    s.close();
    for (let i = 0; i < 20 && env.core.events.openStreams() > 0; i++) await sleep(50);
    expect(env.core.events.openStreams()).toBe(0);
  });
});

describe("NT05 r2: Last-Event-ID above the newest id (N1, A)", () => {
  it("is treated as 'from now': nothing back-filled, events published afterwards still arrive", async () => {
    const env = await startEvEnv();
    const u = env.adminUserId;
    env.core.events.publish({ topic: "files", type: "file.changed", userId: u, subject: subj, payload: { n: 1 } });
    const s = await openStream(env.url, env.adminToken, "files", "5000000");
    expect(s.status).toBe(200);
    expect(await drain(s, 200)).toEqual([]);
    const a = env.core.events.publish({ topic: "files", type: "file.changed", userId: u, subject: subj, payload: { n: 2 } });
    const b = env.core.events.publish({ topic: "files", type: "file.changed", userId: u, subject: subj, payload: { n: 3 } });
    const got = await drain(s, 400);
    expect(got.map((f) => f.id)).toEqual([a.id, b.id]);
  });
});
