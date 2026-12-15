// SPDX-License-Identifier: Apache-2.0
// NT11 Agent side: VNC on request through the agent link, behind adapters.vnc (fake here). Synthetic data only.
import { describe, it, expect, afterEach } from "vitest";
import { startRig, enrol, fakeCredentials, fakeMetrics, fakeClipboard, fakeOs, waitFor, sleep, dumpDir, type Rig } from "./helpers";
// Coder: agent/src/vnc/index.ts exports selectVncServer({ platform, sessionType? }).
import { selectVncServer } from "../src/vnc/index";

const TAILNET = "100.64.0.7";
let r: Rig | undefined;
afterEach(async () => { await r?.stop(); r = undefined; });

function fakeVnc() {
  const v = {
    started: [] as any[], stopped: [] as string[], modes: [] as any[], failWith: undefined as Error | undefined,
    async start(o: { sessionId: string; mode: "view-only" | "control"; bind: string; password: string }) { v.started.push(o); if (v.failWith) throw v.failWith; return { port: 5900 }; },
    async stop(sessionId: string) { v.stopped.push(sessionId); },
    async setMode(sessionId: string, mode: string) { v.modes.push({ sessionId, mode }); },
  };
  return v;
}

async function rig(o: { allowVnc?: boolean; tailnet?: string | undefined } = {}) {
  const vnc = fakeVnc();
  const os = { ...fakeOs(), tailnetAddress: async () => ("tailnet" in o ? o.tailnet : TAILNET) };
  const rg = await startRig({
    allowVnc: o.allowVnc ?? true, heartbeatMs: 60000,
    adapters: { credentials: fakeCredentials(), metrics: fakeMetrics(), clipboard: fakeClipboard(), os, vnc },
  });
  r = rg;
  expect((await enrol(rg)).status).toBe(201);
  await waitFor(() => rg.core.sockets.length);
  return { rg, vnc };
}
let n = 0;
async function cmd(rg: Rig, name: string, args: unknown) {
  const id = `c${++n}`;
  rg.core.send({ type: "command", id, name, args });
  return waitFor(() => rg.core.frames.find((f) => f.type === "result" && f.id === id));
}
const PW = "pw-" + "0123456789abcdef";

describe("NT11 Agent: VNC on request", () => {
  it("capabilities has `vnc` only when allowed (off by default (A))", async () => {
    const on = await rig({ allowVnc: true });
    expect((await waitFor(() => on.rg.core.frames.find((f) => f.type === "heartbeat"))).capabilities).toContain("vnc");
    await r!.stop();
    const off = await rig({ allowVnc: false });
    expect((await waitFor(() => off.rg.core.frames.find((f) => f.type === "heartbeat"))).capabilities).not.toContain("vnc");
  });

  it("vnc.start binds the PC's tailnet address (never 0.0.0.0, ::, or empty) with the one-time password; result gives host and port", async () => {
    const { rg, vnc } = await rig();
    const res = await cmd(rg, "vnc.start", { sessionId: "s1", mode: "view-only", password: PW });
    expect(res).toMatchObject({ ok: true, data: { host: TAILNET, port: 5900 } });
    expect(vnc.started).toEqual([{ sessionId: "s1", mode: "view-only", bind: TAILNET, password: PW }]);
    for (const bad of ["0.0.0.0", "::", ""]) expect(vnc.started[0].bind).not.toBe(bad);
  });

  it("no tailnet address: ok:false (code no-tailnet-address), the server is never started", async () => {
    const { rg, vnc } = await rig({ tailnet: undefined });
    const res = await cmd(rg, "vnc.start", { sessionId: "s1", mode: "view-only", password: PW });
    expect(res.ok).toBe(false);
    expect(res.error.code).toBe("no-tailnet-address");
    expect(vnc.started).toEqual([]);
  });

  it("a tailnet address that is a wildcard (0.0.0.0, ::) is refused too", async () => {
    for (const t of ["0.0.0.0", "::"]) {
      const { rg, vnc } = await rig({ tailnet: t });
      expect((await cmd(rg, "vnc.start", { sessionId: "s1", mode: "view-only", password: PW })).ok).toBe(false);
      expect(vnc.started).toEqual([]);
      await r!.stop();
    }
  });

  it("not allowed (default): ok:false code vnc-disabled and the adapter is untouched", async () => {
    const { rg, vnc } = await rig({ allowVnc: false });
    const res = await cmd(rg, "vnc.start", { sessionId: "s1", mode: "view-only", password: PW });
    expect(res).toMatchObject({ ok: false, error: { code: "vnc-disabled" } });
    expect(vnc.started).toEqual([]);
  });

  it("bad args (no sessionId, short password, bad mode) are ok:false and start nothing", async () => {
    const { rg, vnc } = await rig();
    for (const a of [{ mode: "view-only", password: PW }, { sessionId: "s", mode: "view-only", password: "x" }, { sessionId: "s", mode: "edit", password: PW }]) {
      expect((await cmd(rg, "vnc.start", a)).ok).toBe(false);
    }
    expect(vnc.started).toEqual([]);
  });

  it("an adapter failure comes back as ok:false, not a crash", async () => {
    const { rg, vnc } = await rig();
    vnc.failWith = new Error("x11vnc: no display");
    const res = await cmd(rg, "vnc.start", { sessionId: "s1", mode: "view-only", password: PW });
    expect(res.ok).toBe(false);
    expect(typeof res.error.code).toBe("string");
    expect((await fetch(rg.url + "/api/v1/agent/status")).status).toBe(200);
  });

  it("vnc.mode calls setMode; vnc.stop stops the server and is idempotent", async () => {
    const { rg, vnc } = await rig();
    await cmd(rg, "vnc.start", { sessionId: "s1", mode: "view-only", password: PW });
    expect((await cmd(rg, "vnc.mode", { sessionId: "s1", mode: "control" })).ok).toBe(true);
    expect(vnc.modes).toEqual([{ sessionId: "s1", mode: "control" }]);
    expect((await cmd(rg, "vnc.stop", { sessionId: "s1" })).ok).toBe(true);
    expect(vnc.stopped).toEqual(["s1"]);
    expect((await cmd(rg, "vnc.stop", { sessionId: "s1" })).ok).toBe(true); // again: fine
    expect((await cmd(rg, "vnc.stop", { sessionId: "unknown" })).ok).toBe(true);
    expect((await cmd(rg, "vnc.mode", { sessionId: "unknown", mode: "control" })).ok).toBe(false);
  });

  it("when the agent link drops, every running VNC server is stopped (nothing stays open)", async () => {
    const { rg, vnc } = await rig();
    await cmd(rg, "vnc.start", { sessionId: "s1", mode: "view-only", password: PW });
    await cmd(rg, "vnc.start", { sessionId: "s2", mode: "view-only", password: PW });
    for (const s of rg.core.sockets) s.terminate();
    await waitFor(() => vnc.stopped.length >= 2);
    expect(vnc.stopped.sort()).toEqual(["s1", "s2"]);
  });

  it("the one-time password is not logged, not in dataDir, not in status", async () => {
    const { rg } = await rig();
    await cmd(rg, "vnc.start", { sessionId: "s1", mode: "view-only", password: PW });
    await sleep(50);
    expect(rg.logs.join("\n")).not.toContain(PW);
    expect(dumpDir(rg.dataDir)).not.toContain(PW);
    expect(await (await fetch(rg.url + "/api/v1/agent/status")).text()).not.toContain(PW);
  });
});

describe("NT11 Agent: server choice (UltraVNC on Windows, x11vnc on X11, wayvnc on Wayland (A))", () => {
  it("selectVncServer", () => {
    expect(selectVncServer({ platform: "win32" })).toBe("ultravnc");
    expect(selectVncServer({ platform: "linux", sessionType: "x11" })).toBe("x11vnc");
    expect(selectVncServer({ platform: "linux", sessionType: "wayland" })).toBe("wayvnc");
    expect(selectVncServer({ platform: "linux" })).toBe("x11vnc"); // unknown session type: X11 (A)
  });
});
