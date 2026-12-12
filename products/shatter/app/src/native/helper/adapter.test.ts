// @vitest-environment node
// T8 acceptance (Lydia, written before the code): the VNC server adapter (UltraVNC on Windows; any program through the
// override below, which is what the tests and the Electron e2e use). Windows start/stop of the real UltraVNC is checked by
// hand (TESTER-NOTES, Windows).
//
// What the app must provide, module `src/native/helper/adapter.ts`:
//   createVncServerAdapter(deps: {
//     bin: string;                                               // the program to run (default wiring: env SHATTER_VNC_BIN, else UltraVNC's winvnc on Windows)
//     spawn(cmd: string, args: string[], opts: { env: Record<string, string | undefined>; shell?: false }): ChildLike;
//     ready?(bind: string, port: number): Promise<boolean>;      // default: a TCP probe of bind:port, polled until true (A: up to 10 s)
//   }): VncServerAdapter                                          // { start({ bind, port, password }): Promise<void>; stop(): Promise<void> }
//   ChildLike = { pid?: number; kill(signal?: string): boolean; on(event: "exit" | "error", cb: (...a: unknown[]) => void): unknown }
//   - start runs `bin` with exactly the arguments ["--bind", <bind>, "--port", <port as text>] (A: the convention of the
//     override program; the UltraVNC mapping is the adapter's own business) and never with a shell. The password goes in the
//     child's environment as SHATTER_VNC_PASSWORD and never in the arguments (arguments show in process lists).
//   - start resolves when ready() is true; it rejects (message mentions "exit" and the code) when the child exits first, and
//     (message mentions the error text) when spawn emits "error" (e.g. ENOENT). A failed start leaves nothing running.
//   - stop sends SIGTERM and resolves when the child has exited; a second stop, or a stop before start, resolves at once.
import { describe, expect, it, vi } from "vitest";
import { createVncServerAdapter } from "./adapter";

function fakeSpawn() {
  const handlers: Record<string, ((...a: unknown[]) => void)[]> = {};
  const child = {
    pid: 4242,
    kill: vi.fn((): boolean => {
      queueMicrotask(() => handlers.exit?.forEach((h) => h(0, "SIGTERM")));
      return true;
    }),
    on: (e: string, cb: (...a: unknown[]) => void) => {
      (handlers[e] ??= []).push(cb);
      return child;
    },
  };
  const spawn = vi.fn((...call: [string, string[], { env: Record<string, string | undefined>; shell?: false }]) => (call.length ? child : child));
  return { child, spawn, emit: (e: string, ...a: unknown[]) => handlers[e]?.forEach((h) => h(...a)) };
}

describe("VNC server adapter", () => {
  it("starts the program on the mesh address and port, the password in the environment only", async () => {
    const f = fakeSpawn();
    const adapter = createVncServerAdapter({ bin: "/opt/fake-vnc", spawn: f.spawn, ready: async () => true });
    await adapter.start({ bind: "100.64.0.1", port: 5901, password: "s3cret-pass-word" });
    expect(f.spawn).toHaveBeenCalledTimes(1);
    const [cmd, args, opts] = f.spawn.mock.calls[0];
    expect(cmd).toBe("/opt/fake-vnc");
    expect(args).toEqual(["--bind", "100.64.0.1", "--port", "5901"]);
    expect(opts.env.SHATTER_VNC_PASSWORD).toBe("s3cret-pass-word");
    expect(JSON.stringify(args)).not.toContain("s3cret");
    expect(opts.shell === undefined || opts.shell === false).toBe(true);
  });

  it("stop sends SIGTERM and resolves after the exit; a second stop does nothing", async () => {
    const f = fakeSpawn();
    const adapter = createVncServerAdapter({ bin: "x", spawn: f.spawn, ready: async () => true });
    await adapter.stop();
    expect(f.child.kill).not.toHaveBeenCalled();
    await adapter.start({ bind: "100.64.0.1", port: 5900, password: "p".repeat(12) });
    await adapter.stop();
    expect(f.child.kill).toHaveBeenCalledWith("SIGTERM");
    await adapter.stop();
    expect(f.child.kill).toHaveBeenCalledTimes(1);
  });

  it("rejects when the program exits before it is ready, or cannot be started", async () => {
    const a = fakeSpawn();
    const early = createVncServerAdapter({ bin: "x", spawn: a.spawn, ready: () => new Promise<boolean>(() => undefined) });
    const p = early.start({ bind: "100.64.0.1", port: 5900, password: "p".repeat(12) });
    queueMicrotask(() => a.emit("exit", 3, null));
    await expect(p).rejects.toThrow(/exit.*3|3.*exit/i);

    const b = fakeSpawn();
    const missing = createVncServerAdapter({ bin: "nope", spawn: b.spawn, ready: () => new Promise<boolean>(() => undefined) });
    const q = missing.start({ bind: "100.64.0.1", port: 5900, password: "p".repeat(12) });
    queueMicrotask(() => b.emit("error", new Error("spawn nope ENOENT")));
    await expect(q).rejects.toThrow(/ENOENT/);
    await missing.stop(); // nothing running: resolves
  });
});
