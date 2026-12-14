// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect, afterEach } from "vitest";
import { readyRig, waitFor, sleep, type Rig } from "./helpers";

let r: Rig | undefined;
afterEach(async () => { await r?.stop(); r = undefined; });

const MiB = 1048576;

describe("NT10 heartbeat and figures", () => {
  it("collectReport has the SPEC 4 shape; nvidia-smi CSV is parsed, VRAM MiB -> bytes (A)", async () => {
    ({ r } = await readyRig());
    const rep = await (r.agent as any).collectReport();
    expect(Object.keys(rep).sort()).toEqual(["appsRunning", "cpuPct", "disks", "gpus", "ram"]);
    expect(rep.cpuPct).toBe(12.5);
    expect(rep.ram).toEqual({ used: 8e9, total: 32e9 });
    expect(rep.disks).toEqual([{ mount: "C:", used: 1e11, total: 5e11 }]);
    expect(rep.gpus).toEqual([
      { name: "NVIDIA RTX A4000", utilPct: 37, vramUsed: 2048 * MiB, vramTotal: 16376 * MiB },
      { name: "NVIDIA RTX A4000", utilPct: 5, vramUsed: 512 * MiB, vramTotal: 16376 * MiB },
    ]);
    expect(Array.isArray(rep.appsRunning)).toBe(true);
  });

  it("no nvidia-smi (missing binary), an empty output or garbage gives gpus: [] and the rest still reports", async () => {
    ({ r } = await readyRig());
    for (const v of [null, new Error("boom"), "", "No devices were found\n", "garbage, not, numbers, here\n"]) {
      r.metrics.nvidia = v as any;
      const rep = await (r.agent as any).collectReport();
      expect(rep.gpus).toEqual([]);
      expect(rep.cpuPct).toBe(12.5);
    }
  });

  it("the agent link: Bearer device token, heartbeat frame with report, path, agentVersion, capabilities", async () => {
    ({ r } = await readyRig({ heartbeatMs: 60000 }));
    const hb = await waitFor(() => r!.core.frames.find((f) => f.type === "heartbeat"));
    const up = r.core.seen.find((s) => s.method === "UPGRADE")!;
    expect(up.url).toBe("/api/v1/agent-link");
    expect(up.headers.authorization).toBe(`Bearer ${r.core.token}`);
    expect(Object.keys(hb.report).sort()).toEqual(["appsRunning", "cpuPct", "disks", "gpus", "ram"]);
    expect(hb.report.gpus.length).toBe(2);
    expect(hb.path).toBe("direct");
    expect(typeof hb.agentVersion).toBe("string");
    expect(hb.capabilities).toContain("clip-capture");
    expect(hb.capabilities).not.toContain("vnc"); // "Allow VNC on request" is off by default (A)
  });

  it("a cadence frame from core changes the heartbeat interval", async () => {
    ({ r } = await readyRig({ heartbeatMs: 60000 }));
    await waitFor(() => r!.core.frames.filter((f) => f.type === "heartbeat").length >= 1);
    const n0 = r.core.frames.length;
    r.core.send({ type: "cadence", everyMs: 40 });
    await waitFor(() => r!.core.frames.filter((f) => f.type === "heartbeat").length >= 4);
    expect(r.core.frames.length).toBeGreaterThan(n0 + 2);
  });

  it("fs.list with no authorized roots (the default) answers ok:false and reads nothing", async () => {
    ({ r } = await readyRig());
    await waitFor(() => r!.core.sockets.length);
    r.core.send({ type: "command", id: "7", name: "fs.list", args: { path: "/data/[proj-1]" } });
    const res = await waitFor(() => r!.core.frames.find((f) => f.type === "result" && f.id === "7"));
    expect(res.ok).toBe(false);
    expect(res.error.code).toBeTruthy();
  });

  it("nothing is sent before enrolment", async () => {
    const { startRig } = await import("./helpers");
    r = await startRig({ heartbeatMs: 20 });
    await sleep(150);
    expect(r.core.upgrades).toBe(0);
  });
});
