// SPDX-License-Identifier: Apache-2.0
// NT11 Agent side: VNC on request (SPEC 2.9). vnc.start / vnc.mode / vnc.stop over the agent link, behind a
// VncAdapter (UltraVNC on Windows, x11vnc on X11, wayvnc on Wayland (A)). The server binds the PC's tailnet
// address only; the one-time password is passed to the adapter and never logged or stored.
import { spawn, type ChildProcess } from "node:child_process";

export type VncMode = "view-only" | "control";
export type VncServerKind = "ultravnc" | "x11vnc" | "wayvnc";
export interface VncAdapter {
  start(o: { sessionId: string; mode: VncMode; bind: string; password: string }): Promise<{ port: number }>;
  stop(sessionId: string): Promise<void>;
  setMode(sessionId: string, mode: VncMode): Promise<void>;
}
type Result = { ok: true; data: unknown } | { ok: false; error: { code: string; message: string } };

export function selectVncServer(o: { platform: string; sessionType?: string }): VncServerKind {
  if (o.platform === "win32") return "ultravnc";
  if (o.platform === "linux" && o.sessionType === "wayland") return "wayvnc";
  return "x11vnc"; // (A) unknown session type: X11
}

const isWildcard = (h: string) => { const x = h.trim().toLowerCase(); return x === "" || x === "::" || x === "[::]" || /^0+(\.0+){0,3}$/.test(x) || /^[0:]+$/.test(x); };

type SpawnFn = (cmd: string, args: string[], opts: { stdio: ["pipe", "ignore", "ignore"]; env?: NodeJS.ProcessEnv }) => ChildProcess;
export const VNC_BASE_PORT = 5900;

/**
 * Default process adapter (r2 B2, fail closed). The one-time password goes to the server on stdin only (never argv,
 * never a file on disk); a start without a password of 8+ chars rejects and spawns nothing. Ports are the lowest free
 * from 5900; an exited or failed server frees its port. (A) Server flags are unverified on real binaries:
 * x11vnc reads `-passwdfile /dev/stdin`; wayvnc reads its config (address, port, auth, password) from `--config=/dev/stdin`
 * and gets `--disable-input` for view-only; UltraVNC is started through `winvnc -run` with the password on stdin.
 */
export function processVnc(kind: VncServerKind, o: { spawn?: SpawnFn } = {}): VncAdapter {
  const doSpawn: SpawnFn = o.spawn ?? ((c, a, opts) => spawn(c, a, opts));
  const procs = new Map<string, { child: ChildProcess; port: number }>();
  const freePort = () => { const used = new Set([...procs.values()].map((p) => p.port)); let p = VNC_BASE_PORT; while (used.has(p)) p++; return p; };
  return {
    async start({ sessionId, mode, bind, password }) {
      if (typeof password !== "string" || password.length < 8) throw new Error("A one-time password of 8+ characters is required");
      if (typeof bind !== "string" || isWildcard(bind)) throw new Error("A concrete tailnet bind is required");
      if (procs.has(sessionId)) throw new Error("Session already running");
      const port = freePort();
      const viewOnly = mode === "view-only";
      let cmd: string, args: string[], stdin: string;
      if (kind === "x11vnc") {
        cmd = "x11vnc";
        args = ["-listen", bind, "-rfbport", String(port), "-passwdfile", "/dev/stdin", "-once", "-shared", ...(viewOnly ? ["-viewonly"] : [])];
        stdin = password + "\n";
      } else if (kind === "wayvnc") {
        cmd = "wayvnc";
        args = ["--config=/dev/stdin", ...(viewOnly ? ["--disable-input"] : []), bind, String(port)];
        stdin = `# netting session (${viewOnly ? "view-only" : "control"})\naddress=${bind}\nport=${port}\nenable_auth=true\nusername=netting\npassword=${password}\n`;
      } else {
        cmd = "winvnc";
        args = ["-run", "-listen", bind, "-port", String(port), "-password-stdin", ...(viewOnly ? ["-viewonly"] : [])];
        stdin = password + "\n";
      }
      const child = doSpawn(cmd, args, { stdio: ["pipe", "ignore", "ignore"] });
      const entry = { child, port };
      procs.set(sessionId, entry);
      const free = () => { if (procs.get(sessionId) === entry) procs.delete(sessionId); };
      child.on("exit", free);
      child.on("error", free);
      child.stdin?.on("error", () => {});
      child.stdin?.end(stdin);
      return { port };
    },
    async stop(sessionId) { const p = procs.get(sessionId); procs.delete(sessionId); p?.child.kill(); },
    async setMode() { /* (A) applied at the next start */ },
  };
}

export function createVnc(o: { allowed: boolean; adapter?: VncAdapter; tailnetAddress: () => Promise<string | undefined>; log: (l: string) => void }) {
  const running = new Set<string>();
  const fail = (code: string, message: string): Result => ({ ok: false, error: { code, message } });
  const modeOk = (m: unknown): m is VncMode => m === "view-only" || m === "control";
  const sid = (s: unknown) => (typeof s === "string" && s.length > 0 && s.length <= 200 ? s : undefined);

  async function command(name: string, a: Record<string, unknown>): Promise<Result | undefined> {
    if (!name.startsWith("vnc.")) return undefined;
    if (!o.allowed || !o.adapter) return fail("vnc-disabled", "VNC is not allowed on this PC");
    const sessionId = sid(a.sessionId);
    if (name === "vnc.start") {
      if (!sessionId || !modeOk(a.mode) || typeof a.password !== "string" || a.password.length < 8 || a.password.length > 256) return fail("bad_args", "sessionId, mode and password are required");
      let bind: string | undefined;
      try { bind = await o.tailnetAddress(); } catch { bind = undefined; }
      if (!bind || isWildcard(bind)) return fail("no-tailnet-address", "No tailnet address to bind");
      try {
        const r = await o.adapter.start({ sessionId, mode: a.mode, bind, password: a.password });
        running.add(sessionId);
        o.log(`vnc: session ${sessionId} started (${a.mode})`);
        return { ok: true, data: { host: bind, port: r.port } };
      } catch {
        return fail("vnc-failed", "The VNC server could not start");
      }
    }
    if (name === "vnc.mode") {
      if (!sessionId || !modeOk(a.mode)) return fail("bad_args", "sessionId and mode are required");
      if (!running.has(sessionId)) return fail("not_found", "No such VNC session");
      try { await o.adapter.setMode(sessionId, a.mode); return { ok: true, data: {} }; } catch { return fail("vnc-failed", "Could not change the mode"); }
    }
    if (name === "vnc.stop") {
      if (!sessionId) return fail("bad_args", "sessionId is required");
      if (running.delete(sessionId)) await o.adapter.stop(sessionId).catch(() => undefined);
      return { ok: true, data: {} };
    }
    return fail("unknown_command", "Unknown command");
  }

  async function stopAll() {
    const ids = [...running];
    running.clear();
    for (const id of ids) await o.adapter?.stop(id).catch(() => undefined);
  }

  return { command, stopAll, capable: () => o.allowed && !!o.adapter };
}
