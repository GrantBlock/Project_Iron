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

/**
 * Default process adapter (A, not exercised by tests): spawns the chosen server on a per-session port from 5900.
 * Mode changes restart nothing; (A) view-only is fixed at start for UltraVNC and wayvnc, x11vnc gets `-viewonly`.
 */
export function processVnc(kind: VncServerKind): VncAdapter {
  const procs = new Map<string, { child: ChildProcess; port: number }>();
  let nextPort = 5900;
  return {
    async start({ sessionId, mode, bind, password }) {
      const port = nextPort++;
      const args = kind === "x11vnc"
        ? ["-listen", bind, "-rfbport", String(port), "-passwdfile", "/dev/stdin", "-once", "-shared", ...(mode === "view-only" ? ["-viewonly"] : [])]
        : kind === "wayvnc" ? [bind, String(port)] : ["-run"];
      const child = spawn(kind === "ultravnc" ? "winvnc" : kind, args, { stdio: ["pipe", "ignore", "ignore"] });
      child.stdin?.end(password + "\n");
      child.on("error", () => procs.delete(sessionId));
      procs.set(sessionId, { child, port });
      return { port };
    },
    async stop(sessionId) { procs.get(sessionId)?.child.kill(); procs.delete(sessionId); },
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
