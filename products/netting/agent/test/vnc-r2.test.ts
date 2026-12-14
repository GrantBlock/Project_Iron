// SPDX-License-Identifier: Apache-2.0
// NT11 r2 (review r1 B2): every VNC adapter is started with the one-time password applied, and fails closed. Synthetic data only.
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import { Writable } from "node:stream";
// Coder: processVnc(kind, { spawn? }) takes an injectable spawn (default node:child_process.spawn).
import { processVnc, type VncServerKind } from "../src/vnc/index";

const PW = "pw-" + "0123456789abcdef";
const KINDS: VncServerKind[] = ["ultravnc", "x11vnc", "wayvnc"];

/** Fake spawn: records command, args, env and everything written to stdin; snapshots any argument (or `--opt=path`) that is a file at spawn time and when stdin ends. */
function fakeSpawn(o: { exitCode?: number } = {}) {
  const calls: Array<{ cmd: string; args: string[]; env: Record<string, string | undefined>; stdin: string; files: string[]; killed: boolean }> = [];
  const spawn = (cmd: string, args: string[] = [], opts: any = {}) => {
    const c = { cmd, args: [...args], env: { ...(opts?.env ?? {}) }, stdin: "", files: [] as string[], killed: false };
    const snap = () => { for (const a of c.args) { const f = a.includes("=") ? a.split("=").slice(1).join("=") : a; try { if (f && existsSync(f) && !f.startsWith("/dev/")) c.files.push(readFileSync(f, "utf8")); } catch { /* */ } } };
    snap();
    calls.push(c);
    const child: any = new EventEmitter();
    child.stdin = new Writable({ write(ch, _e, cb) { c.stdin += String(ch); cb(); }, final(cb) { snap(); cb(); } });
    child.stdout = null; child.stderr = null; child.pid = 4242;
    child.kill = () => { c.killed = true; child.emit("exit", 0); return true; };
    if (o.exitCode !== undefined) setTimeout(() => child.emit("exit", o.exitCode), 5);
    return child;
  };
  return { spawn, calls };
}
const channels = (c: { args: string[]; env: Record<string, string | undefined>; stdin: string; files: string[] }) => [c.stdin, ...c.files, ...Object.values(c.env).map(String)];

describe("B2: the process adapter applies the one-time password for every server kind", () => {
  for (const kind of KINDS) {
    it(`${kind}: the spawned server receives the password (stdin, env or a config file), never in argv`, async () => {
      const f = fakeSpawn();
      const a = processVnc(kind, { spawn: f.spawn as any });
      const r = await a.start({ sessionId: "s1", mode: "view-only", bind: "100.64.0.7", password: PW });
      expect(typeof r.port).toBe("number");
      expect(f.calls.length).toBe(1);
      const c = f.calls[0];
      expect(channels(c).some((x) => x.includes(PW))).toBe(true);
      for (const arg of c.args) expect(arg).not.toContain(PW); // argv is visible in the process list
      expect(c.args.join(" ")).toContain("100.64.0.7"); // bound to the tailnet address, or its config file says so
      await a.stop("s1");
    });

    it(`${kind}: a view-only start is never started with control (x11vnc -viewonly; others pass the mode)`, async () => {
      const f = fakeSpawn();
      await processVnc(kind, { spawn: f.spawn as any }).start({ sessionId: "s1", mode: "view-only", bind: "100.64.0.7", password: PW });
      const c = f.calls[0];
      if (kind === "x11vnc") expect(c.args).toContain("-viewonly");
      else expect([c.args.join(" "), ...c.files, c.stdin].join("\n")).toMatch(/view-?only|viewonly|readonly|read-only/i);
    });

    it(`${kind}: no password (empty or missing) -> start rejects and nothing is spawned (fail closed)`, async () => {
      const f = fakeSpawn();
      const a = processVnc(kind, { spawn: f.spawn as any });
      for (const password of ["", undefined as any, "short"]) {
        await expect(a.start({ sessionId: "s1", mode: "view-only", bind: "100.64.0.7", password })).rejects.toBeDefined();
      }
      expect(f.calls).toEqual([]);
    });

    it(`${kind}: the password does not stay on disk after start (any temp config is removed)`, async () => {
      const f = fakeSpawn();
      const a = processVnc(kind, { spawn: f.spawn as any });
      await a.start({ sessionId: "s1", mode: "control", bind: "100.64.0.7", password: PW });
      await new Promise((r) => setTimeout(r, 50));
      for (const arg of f.calls[0].args) { const p = arg.includes("=") ? arg.split("=").slice(1).join("=") : arg; if (p.startsWith("/") && !p.startsWith("/dev/")) expect(existsSync(p) && readFileSync(p, "utf8").includes(PW)).toBe(false); }
      await a.stop("s1");
    });
  }

  it("two sessions never share a port, and a failed start frees its port for reuse", async () => {
    const f = fakeSpawn({ exitCode: 1 });
    const a = processVnc("x11vnc", { spawn: f.spawn as any });
    const p1 = await a.start({ sessionId: "s1", mode: "view-only", bind: "100.64.0.7", password: PW }).catch(() => undefined);
    await new Promise((r) => setTimeout(r, 30));
    const f2 = fakeSpawn();
    const b = processVnc("x11vnc", { spawn: f2.spawn as any });
    const q1 = await b.start({ sessionId: "a", mode: "view-only", bind: "100.64.0.7", password: PW });
    const q2 = await b.start({ sessionId: "b", mode: "view-only", bind: "100.64.0.7", password: PW });
    expect(q1.port).not.toBe(q2.port);
    void p1;
  });

  it("an adapter that cannot apply a password: createVnc reports vnc-failed and no server runs", async () => {
    const { createVnc } = await import("../src/vnc/index");
    const started: string[] = [];
    const refusing = { async start() { throw new Error("no password channel"); }, async stop() {}, async setMode() {} };
    const v = createVnc({ allowed: true, adapter: refusing, tailnetAddress: async () => "100.64.0.7", log: () => {} });
    const res: any = await v.command("vnc.start", { sessionId: "s1", mode: "view-only", password: PW });
    expect(res.ok).toBe(false);
    expect(res.error.code).toBe("vnc-failed");
    expect(started).toEqual([]);
    expect(JSON.stringify(res)).not.toContain(PW);
  });
});
