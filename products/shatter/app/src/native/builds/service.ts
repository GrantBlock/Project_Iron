// S13: main's client to the Project Iron demo launcher on this PC (tools/iron-demo, its test/CONTRACT.md is the API).
// The page sends app names only (IPC builds.status / builds.start / builds.stop); main builds every URL from a fixed
// loopback base, so the page needs no CORS and can reach no other host. Shatter never runs a process itself: Start and
// Stop are launcher calls. `fetch` and the environment are passed in (unit-tested with fakes).
//   - base: http://127.0.0.1:4400; under SHATTER_E2E=1 only, SHATTER_IRON_DEMO_URL may point at a test launcher, which
//     must be an http URL on 127.0.0.1 or localhost (anything else is refused: base null, no request at all).
//   - status(): one GET <base>/status; never rejects (offline = { online: false, apps: [] }); remembers the names.
//   - start/stop(name): only a name of the last online answer; POST <base>/apps/<name>/start|stop.

export const LAUNCHER_BASE = "http://127.0.0.1:4400";

export type BuildStatus = "stopped" | "building" | "starting" | "running" | "failed";
const STATUSES: readonly BuildStatus[] = ["stopped", "building", "starting", "running", "failed"];

export interface BuildApp {
  name: string;
  folder: string;
  port: number;
  path: string;
  node: string;
  web: boolean;
  note: string | null;
  version: string | null;
  branch: string | null;
  running: boolean;
  status: BuildStatus;
  output: string;
}

export interface BuildsStatus {
  online: boolean;
  apps: BuildApp[];
}

export interface BuildsService {
  /** The launcher base main uses, or null when SHATTER_IRON_DEMO_URL was refused. */
  base: string | null;
  status(): Promise<BuildsStatus>;
  start(name: string): Promise<{ name: string; status: string }>;
  stop(name: string): Promise<{ name: string; status: string }>;
}

/** Review r1: how long a launcher call may take (ms), the largest answer read (bytes), the output lines kept. */
export const STATUS_TIMEOUT_MS = 1500;
export const ACTION_TIMEOUT_MS = 10_000;
export const MAX_BODY_BYTES = 256 * 1024;
export const MAX_OUTPUT_LINES = 40;
export const LAUNCHER_SLOW = "The demo launcher did not answer in time. Check its window or log, then try again.";

export const OFFLINE: BuildsStatus = Object.freeze({ online: false, apps: [] as BuildApp[] }) as BuildsStatus;
export const LAUNCHER_NOT_RUNNING = "Demo launcher is not running on this PC. Start it with node tools/iron-demo/launcher.mjs.";

/** The launcher base: fixed, except a loopback http URL under SHATTER_E2E=1 (tests). null = refused. */
export function resolveLauncherBase(env: Record<string, string | undefined>): string | null {
  if (env.SHATTER_E2E !== "1") return LAUNCHER_BASE;
  const raw = env.SHATTER_IRON_DEMO_URL;
  if (raw === undefined || raw === "") return LAUNCHER_BASE;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" || u.username || u.password) return null;
  if (u.hostname !== "127.0.0.1" && u.hostname !== "localhost") return null;
  // A bare "host:port" parses with that host as the scheme; the checks above refuse it.
  return u.origin;
}

const str = (v: unknown): v is string => typeof v === "string";
const strOrNull = (v: unknown): v is string | null => v === null || typeof v === "string";

/** One launcher row, checked; null when it is not valid. */
export function readApp(v: unknown): BuildApp | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const r = v as Record<string, unknown>;
  if (!str(r.name) || !/^[a-z0-9-]+$/.test(r.name)) return null;
  if (!str(r.folder) || !str(r.path) || !/^\/\S*$/.test(r.path) || !str(r.node) || !str(r.output)) return null;
  if (typeof r.port !== "number" || !Number.isInteger(r.port) || r.port < 1 || r.port > 65535) return null;
  if (typeof r.web !== "boolean" || typeof r.running !== "boolean") return null;
  if (!strOrNull(r.note) || !strOrNull(r.version) || !strOrNull(r.branch)) return null;
  if (!str(r.status) || !STATUSES.includes(r.status as BuildStatus)) return null;
  return {
    name: r.name,
    folder: r.folder,
    port: r.port,
    path: r.path,
    node: r.node,
    web: r.web,
    note: r.note,
    version: r.version,
    branch: r.branch,
    running: r.running,
    status: r.status as BuildStatus,
    output: lastLines(r.output, MAX_OUTPUT_LINES),
  };
}

/** The last `n` lines of a text (the launcher keeps 40; a longer one is cut here too). */
export function lastLines(text: string, n: number): string {
  const lines = text.split("\n");
  return lines.length > n ? lines.slice(-n).join("\n") : text;
}

/** The answer's JSON, read up to MAX_BODY_BYTES (a larger answer, or bad JSON, throws). */
export async function readJson(res: Response, max = MAX_BODY_BYTES): Promise<unknown> {
  const declared = Number(res.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > max) throw new Error("answer too large");
  if (!res.body) return JSON.parse(await res.text());
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      throw new Error("answer too large");
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(all));
}

const isTimeout = (e: unknown) => e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");

export function createBuildsService(deps: { fetch: typeof fetch; env: Record<string, string | undefined> }): BuildsService {
  const base = resolveLauncherBase(deps.env);
  // The names of the last online answer (a Set: "__proto__" and the like are never "known").
  let known = new Set<string>();

  const status = async (): Promise<BuildsStatus> => {
    if (base === null) {
      known = new Set();
      return { online: false, apps: [] };
    }
    try {
      const res = await deps.fetch(`${base}/status`, { method: "GET", redirect: "error", signal: AbortSignal.timeout(STATUS_TIMEOUT_MS) });
      if (res.status !== 200) throw new Error("not ok");
      const body = await readJson(res);
      if (!body || typeof body !== "object" || Array.isArray(body) || !Array.isArray((body as { apps?: unknown }).apps)) throw new Error("bad body");
      const apps: BuildApp[] = [];
      for (const v of (body as { apps: unknown[] }).apps) {
        const a = readApp(v);
        if (a && !apps.some((x) => x.name === a.name)) apps.push(a);
      }
      known = new Set(apps.map((a) => a.name));
      return { online: true, apps };
    } catch {
      known = new Set();
      return { online: false, apps: [] };
    }
  };

  const act = async (name: unknown, op: "start" | "stop"): Promise<{ name: string; status: string }> => {
    if (typeof name !== "string" || !known.has(name)) throw new Error(`Unknown app: ${typeof name === "string" ? name : "(not a name)"}. Shatter lists the demo launcher's apps only.`);
    if (base === null) throw new Error(LAUNCHER_NOT_RUNNING);
    const sent: unknown = await Promise.resolve()
      .then(() => deps.fetch(`${base}/apps/${encodeURIComponent(name)}/${op}`, { method: "POST", redirect: "error", signal: AbortSignal.timeout(ACTION_TIMEOUT_MS) }))
      .catch((e: unknown) => ({ failed: e }));
    if (!(sent instanceof Response)) throw new Error(isTimeout((sent as { failed?: unknown })?.failed) ? LAUNCHER_SLOW : LAUNCHER_NOT_RUNNING);
    const res = sent;
    const read = await readJson(res).then(
      (v) => ({ ok: true as const, v }),
      (e: unknown) => ({ ok: false as const, timeout: isTimeout(e) }),
    );
    if (!read.ok && read.timeout) throw new Error(LAUNCHER_SLOW);
    const body: unknown = read.ok ? read.v : null;
    const b = (body && typeof body === "object" ? body : {}) as { name?: unknown; status?: unknown; error?: unknown };
    if (!res.ok) throw new Error(typeof b.error === "string" && b.error ? b.error : `The demo launcher refused to ${op} ${name} (HTTP ${res.status}).`);
    return { name: typeof b.name === "string" ? b.name : name, status: typeof b.status === "string" ? b.status : "" };
  };

  return {
    base,
    status,
    start: (name) => act(name, "start"),
    stop: (name) => act(name, "stop"),
  };
}
