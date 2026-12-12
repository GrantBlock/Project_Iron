// T8: the VNC server adapter the Shatter helper starts and stops (D18). On Windows the default program is UltraVNC's
// winvnc.exe; env SHATTER_VNC_BIN (the tests' fake RFB server behind a wrapper) overrides it. The program is run without
// a shell; the password goes in its environment (SHATTER_VNC_PASSWORD), never in its arguments (process lists show them).
//   override convention: <bin> --bind <address> --port <port> (the program binds exactly that address).
//   UltraVNC (A, waits on Grant's ultravnc.ini, ISSUES row 16): UltraVNC ignores --bind, --port and
//   SHATTER_VNC_PASSWORD; its port, password and allowed hosts come only from its own settings file. So Shatter does
//   NOT promise mesh-only binding for UltraVNC: it starts it only with the settings file Grant names in Settings →
//   Remote viewing (`winvnc.exe -settings <file> -run`, A, unverified), and refuses to start it without one.
import { connect } from "node:net";

export interface VncServerAdapter {
  start(o: { bind: string; port: number; password: string; settingsFile?: string }): Promise<void>;
  stop(): Promise<void>;
}

export interface ChildLike {
  pid?: number;
  kill(signal?: string): boolean;
  on(event: "exit" | "error", cb: (...a: unknown[]) => void): unknown;
}

export type SpawnLike = (cmd: string, args: string[], opts: { env: Record<string, string | undefined>; shell?: false; windowsHide?: boolean }) => ChildLike;

export interface VncServerAdapterDeps {
  bin: string;
  spawn: SpawnLike;
  /** The program's arguments (default: the override convention above). */
  args?(o: { bind: string; port: number; settingsFile?: string }): string[];
  /** Refuse to start without a settings file (UltraVNC). */
  needsSettingsFile?: boolean;
  /** The environment the program inherits (default: this process's). */
  env?: Record<string, string | undefined>;
  /** True once the server answers (default: a TCP probe of bind:port, then 127.0.0.1:port, polled for up to 10 s). */
  ready?(bind: string, port: number): Promise<boolean>;
}

/** The override program's arguments: exactly --bind <address> --port <port>. */
export const overrideArgs = (o: { bind: string; port: number }): string[] => ["--bind", o.bind, "--port", String(o.port)];
/** UltraVNC (A, unverified): its own settings file (port, password, allowed hosts), run as an application. */
export const ultravncArgs = (o: { settingsFile?: string }): string[] => ["-settings", o.settingsFile ?? "", "-run"];

/** Settings → UltraVNC settings file: an absolute Windows path to a .ini file, no network path, no "..". */
export function settingsFileOk(p: string | undefined): p is string {
  return typeof p === "string" && /^[A-Za-z]:\\[^<>"|?*\0]*\.ini$/i.test(p) && !/(^|\\)\.\.(\\|$)/.test(p);
}
export const NEEDS_ULTRAVNC_SETTINGS = "Shatter does not start UltraVNC until Settings → Remote viewing → UltraVNC settings file names Grant's ultravnc.ini (UltraVNC takes its port, password and allowed hosts only from that file). Until then, start UltraVNC yourself.";
/** Where UltraVNC installs winvnc.exe by default (A). */
export const ULTRAVNC_BIN = "C:\\Program Files\\uvnc bvba\\UltraVNC\\winvnc.exe";

/** One TCP probe: true when host:port accepts within `ms`. */
export function probe(host: string, port: number, ms = 400): Promise<boolean> {
  return new Promise((resolve) => {
    const s = connect({ host, port });
    const done = (ok: boolean) => {
      clearTimeout(t);
      s.destroy();
      resolve(ok);
    };
    const t = setTimeout(() => done(false), ms);
    s.once("connect", () => done(true));
    s.once("error", () => done(false));
  });
}

/** Default readiness: the bind address or this PC's loopback answers, polled every 200 ms for up to `timeoutMs`. */
export async function pollReady(bind: string, port: number, timeoutMs = 10_000): Promise<boolean> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if ((await probe(bind, port)) || (await probe("127.0.0.1", port))) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

export function createVncServerAdapter(deps: VncServerAdapterDeps): VncServerAdapter {
  let child: ChildLike | null = null;
  let exited: Promise<void> | null = null;

  return {
    start({ bind, port, password, settingsFile }) {
      if (child) return Promise.reject(new Error("The VNC server is already running."));
      if (deps.needsSettingsFile && !settingsFileOk(settingsFile)) return Promise.reject(new Error(NEEDS_ULTRAVNC_SETTINGS));
      return new Promise<void>((resolve, reject) => {
        let settled = false;
        const env = { ...(deps.env ?? (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {}), SHATTER_VNC_PASSWORD: password };
        const args = (deps.args ?? overrideArgs)({ bind, port, settingsFile });
        let c: ChildLike;
        try {
          c = deps.spawn(deps.bin, args, { env, shell: false, windowsHide: true });
        } catch (e) {
          reject(new Error(`The VNC server could not be started (${e instanceof Error ? e.message : String(e)}).`));
          return;
        }
        child = c;
        let markExit: () => void = () => undefined;
        exited = new Promise<void>((r) => (markExit = r));
        const fail = (why: string) => {
          if (child === c) {
            child = null;
            exited = null;
          }
          if (!settled) {
            settled = true;
            reject(new Error(why));
          }
        };
        c.on("exit", (code: unknown, signal: unknown) => {
          markExit();
          fail(`The VNC server exited before it was ready (exit code ${code === null || code === undefined ? String(signal) : String(code)}).`);
        });
        c.on("error", (e: unknown) => {
          markExit();
          fail(`The VNC server could not be started (${e instanceof Error ? e.message : String(e)}).`);
        });
        (deps.ready ?? ((b: string, p: number) => pollReady(b, p)))(bind, port).then(
          (ok) => {
            if (settled) return;
            if (ok) {
              settled = true;
              resolve();
              return;
            }
            settled = true;
            c.kill("SIGTERM");
            if (child === c) child = null;
            reject(new Error(`The VNC server did not answer on port ${port} within 10 seconds.`));
          },
          (e: unknown) => {
            if (settled) return;
            settled = true;
            c.kill("SIGTERM");
            if (child === c) child = null;
            reject(e instanceof Error ? e : new Error(String(e)));
          },
        );
      });
    },
    async stop() {
      const c = child;
      const done = exited;
      child = null;
      exited = null;
      if (!c) return;
      c.kill("SIGTERM");
      // A server that ignores SIGTERM is killed after 5 s (A).
      let t: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([done, new Promise<void>((r) => (t = setTimeout(() => (c.kill("SIGKILL"), r()), 5000)))]);
      if (t) clearTimeout(t);
    },
  };
}
