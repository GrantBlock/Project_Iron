// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect, afterEach } from "vitest";
import { startRig, enrol, dumpDir, PAIR_CODE, FAKE_CA_PEM, type Rig } from "./helpers";

let r: Rig | undefined;
afterEach(async () => { await r?.stop(); r = undefined; });

describe("NT10 enrol and credential store", () => {
  it("pairs with a code, stores the device token only in the credentials adapter", async () => {
    r = await startRig();
    const res = await enrol(r);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.deviceId).toBe("[pc-1]");
    expect(JSON.stringify(body)).not.toContain(r.core.token);
    const pair = r.core.seen.find((s) => s.url === "/api/v1/devices/pair")!;
    expect(pair.headers.authorization).toBeUndefined();
    expect(JSON.parse(pair.body)).toMatchObject({ code: PAIR_CODE, name: "[pc-1]", kind: "pc" });
    expect([...r.creds.store.values()]).toContain(r.core.token);
    // never on disk in the data dir, never in logs
    expect(dumpDir(r.dataDir)).not.toContain(r.core.token);
    expect(r.logs.join("\n")).not.toContain(r.core.token);
    expect(r.logs.join("\n")).not.toContain(PAIR_CODE);
  });

  it("a wrong code (core 401) is passed on as 401 and stores nothing", async () => {
    r = await startRig();
    r.core.rejectPair = true;
    const res = await enrol(r, { code: "[wrong]" });
    expect(res.status).toBe(401);
    expect(r.creds.store.size).toBe(0);
    expect((await (await fetch(r.url + "/api/v1/agent/status")).json()).enrolled).toBe(false);
  });

  it("a second enrol while enrolled is 409", async () => {
    r = await startRig();
    expect((await enrol(r)).status).toBe(201);
    expect((await enrol(r)).status).toBe(409);
  });

  it("bad body (no code or no name) is 400 and core is not called", async () => {
    r = await startRig();
    const res = await fetch(r.url + "/api/v1/agent/enrol", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect(res.status).toBe(400);
    expect(r.core.seen.length).toBe(0);
  });

  it("CA root is trusted only with an explicit trustCa: true (A)", async () => {
    r = await startRig();
    expect((await enrol(r)).status).toBe(201);
    expect(r.os.trusted).toEqual([]);
    await r.agent.close();
    await r.core.close();

    r = await startRig();
    expect((await enrol(r, { trustCa: false })).status).toBe(201);
    expect(r.os.trusted).toEqual([]);
    await r.stop();

    r = await startRig();
    expect((await enrol(r, { trustCa: true })).status).toBe(201);
    expect(r.os.trusted).toEqual([FAKE_CA_PEM]);
  });

  it("restart with the same dataDir and credentials stays enrolled", async () => {
    r = await startRig();
    await enrol(r);
    const { createAgent } = await import("../src/server");
    const second = (createAgent as any)({ port: 0, coreUrl: r.core.url, dataDir: r.dataDir, adapters: { credentials: r.creds, metrics: r.metrics, clipboard: r.clipboard, os: r.os } });
    const { url } = await second.listen();
    try {
      const st = await (await fetch(url + "/api/v1/agent/status")).json();
      expect(st.enrolled).toBe(true);
      expect((await fetch(url + "/api/v1/agent/enrol", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: PAIR_CODE, name: "x" }) })).status).toBe(409);
    } finally { await second.close(); }
  });
});
