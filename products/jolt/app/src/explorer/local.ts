// SPDX-License-Identifier: AGPL-3.0-only
// T4: This PC through the Agent's /v1/local/* (SPEC "Netting core and Agent APIs"; Jolt never touches the disk itself).
// The page names This PC's files by their path below the Local root, "/"-separated ("/Documents/a.md", the root "/"); only
// this module turns that into the Agent's OS path (pcpaths.ts osPath) and back (displayPath). The protected folders are
// filtered again here (test/T4-CONTRACT.md section 2: an Agent that lists one anyway is not believed).
//   - createHttpLocalApi: fetch against the Agent (the browser build's page, and the Electron main process);
//   - the Electron page uses window.jolt.local.call (ipcLocalApi); the main process checks every argument with
//     checkLocalCall (a relative path, never an OS path, never a protected folder) and runs it on its own createHttpLocalApi.
import { AgentStatusSchema, ErrorSchema, ItemSchema, LocalListResponseSchema, LocalRootsResponseSchema, type Item } from "../contract";
import { ApiError, MAX_PUT_BYTES, type FetchFn } from "./api";
import { nameProblem } from "./paths";
import { displayPath, isProtectedRel, osPath } from "./pcpaths";

export interface LocalInfo {
  /** This PC's name (the Agent's device.name, e.g. pc-1). */
  pc: string;
  /** The Agent's own device id (dev-1). */
  deviceId: string;
  /** The Local root's OS path (to tell This PC's item.changed paths from Shared's). */
  root: string;
}

export interface LocalApi {
  info(): Promise<LocalInfo>;
  /** The items of a folder, `path` = the path below the root ("/Documents/a.md"); protected folders never come back. */
  list(rel: string): Promise<Item[]>;
  read(rel: string): Promise<Uint8Array>;
  write(rel: string, bytes: Uint8Array): Promise<void>;
  rename(rel: string, newName: string): Promise<void>;
  /** To the Recycle Bin. */
  trash(rel: string): Promise<void>;
}

/** A path below the Local root the page may send: "/"-separated, absolute, no "..", "." , "\\" or NUL. */
export function isLocalRel(rel: unknown): rel is string {
  if (typeof rel !== "string" || rel.length === 0 || rel.length > 4096 || !rel.startsWith("/")) return false;
  if (rel === "/") return true;
  if (rel.includes("\\") || rel.includes("\0") || rel.endsWith("/")) return false;
  return rel
    .slice(1)
    .split("/")
    .every((s) => s !== "" && s !== "." && s !== "..");
}

const enc = encodeURIComponent;

const toBase64 = (bytes: Uint8Array): string => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

export function createHttpLocalApi(fetchFn: FetchFn, agentUrl: string): LocalApi {
  const base = agentUrl.replace(/\/+$/, "");
  let infoP: Promise<LocalInfo> | null = null;

  const call = async (method: string, url: string, body?: unknown) => {
    let res: Awaited<ReturnType<FetchFn>>;
    try {
      res = await fetchFn(url, {
        method,
        headers: body === undefined ? { accept: "application/json" } : { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(0, "agent_unreachable", "The Netting Agent on this PC did not answer.");
    }
    if (!res.ok) {
      const err = ErrorSchema.safeParse(await res.json().catch(() => null));
      if (err.success) throw new ApiError(res.status, err.data.error.code, err.data.error.message);
      throw new ApiError(res.status, "http_error", `The Agent answered ${res.status}.`);
    }
    return res;
  };

  const info = (): Promise<LocalInfo> => {
    if (!infoP) {
      infoP = (async () => {
        const status = AgentStatusSchema.safeParse(await (await call("GET", `${base}/v1/status`)).json().catch(() => null));
        const roots = LocalRootsResponseSchema.safeParse(await (await call("GET", `${base}/v1/local/roots`)).json().catch(() => null));
        if (!status.success || !roots.success || roots.data.roots.length === 0) throw new ApiError(502, "bad_answer", "The Agent's answer was not understood.");
        // One Local root (A, contract section 10 item 11): the first.
        return { pc: status.data.device.name, deviceId: status.data.device.id, root: roots.data.roots[0]!.path };
      })();
      infoP.catch(() => {
        infoP = null;
      });
    }
    return infoP;
  };

  const os = async (rel: string): Promise<string> => {
    if (!isLocalRel(rel) || isProtectedRel(rel)) throw new ApiError(403, "forbidden", "That folder of this PC is not shown in Jolt.");
    const { root } = await info();
    const p = osPath(root, rel);
    if (p === null) throw new ApiError(400, "bad_request", "That is not a path of this PC.");
    return p;
  };

  return {
    info,
    async list(rel) {
      const p = await os(rel);
      const { pc, root } = await info();
      const r = LocalListResponseSchema.safeParse(await (await call("GET", `${base}/v1/local/list?path=${enc(p)}`)).json().catch(() => null));
      if (!r.success) throw new ApiError(502, "bad_answer", "The Agent's answer was not understood.");
      const out: Item[] = [];
      for (const item of r.data.items) {
        const shown = displayPath(pc, root, item.path);
        if (shown === null) continue;
        const sub = shown.slice(pc.length + 1);
        // Jolt filters the protected folders again (A), and only what is directly in the folder asked for.
        if (sub === "/" || isProtectedRel(sub) || !isLocalRel(sub)) continue;
        const parent = sub.slice(0, sub.lastIndexOf("/")) || "/";
        if (parent !== rel) continue;
        out.push(ItemSchema.parse({ ...item, path: sub }));
      }
      return out;
    },
    async read(rel) {
      return new Uint8Array(await (await call("GET", `${base}/v1/local/file?path=${enc(await os(rel))}`)).arrayBuffer());
    },
    async write(rel, bytes) {
      if (rel === "/") throw new ApiError(403, "forbidden", "The root of this PC cannot be overwritten.");
      if (bytes.byteLength > MAX_PUT_BYTES) throw new ApiError(413, "too_large", "The file is larger than Jolt sends in one go (512 MB).");
      await call("POST", `${base}/v1/local/write`, { path: await os(rel), contentBase64: toBase64(bytes) });
    },
    async rename(rel, newName) {
      if (rel === "/") throw new ApiError(403, "forbidden", "The root of this PC cannot be renamed.");
      const problem = nameProblem(newName);
      if (problem) throw new ApiError(400, "bad_name", problem);
      if (isProtectedRel(`${rel.slice(0, rel.lastIndexOf("/"))}/${newName}`)) throw new ApiError(403, "forbidden", "That folder of this PC is not shown in Jolt.");
      await call("POST", `${base}/v1/local/rename`, { path: await os(rel), newName });
    },
    async trash(rel) {
      if (rel === "/") throw new ApiError(403, "forbidden", "The root of this PC cannot go to the Recycle Bin.");
      await call("POST", `${base}/v1/local/trash`, { path: await os(rel) });
    },
  };
}

// ---- The Electron bridge: one invoke channel, every argument checked in the main process ----

export const LOCAL_OPS = ["info", "list", "read", "write", "rename", "trash"] as const;
export type LocalOp = (typeof LOCAL_OPS)[number];
export type LocalReply = { value: unknown } | { error: { status: number; code: string; message: string } };

const bad = (msg: string): never => {
  throw new ApiError(400, "bad_request", msg);
};
const rel = (v: unknown): string => {
  if (!isLocalRel(v)) bad("The path must be a folder or file below This PC's root, such as /Documents/notes.md.");
  if (isProtectedRel(v as string)) throw new ApiError(403, "forbidden", "That folder of this PC is not shown in Jolt.");
  return v as string;
};

/** Checks one bridge call from the page: never an OS path, never a protected folder, never "..". */
export function checkLocalCall(op: unknown, args: unknown): { op: LocalOp; args: unknown[] } {
  if (typeof op !== "string" || !(LOCAL_OPS as readonly string[]).includes(op)) bad("Unknown This PC operation.");
  const a = Array.isArray(args) ? args : bad("The arguments must be a list.");
  const o = op as LocalOp;
  switch (o) {
    case "info":
      if (a.length !== 0) bad("info takes no arguments.");
      return { op: o, args: [] };
    case "list":
    case "read":
    case "trash":
      if (a.length !== 1) bad(`${o} takes one path.`);
      return { op: o, args: [rel(a[0])] };
    case "write": {
      if (a.length !== 2) bad("write takes a path and the bytes.");
      const bytes = a[1] instanceof Uint8Array ? a[1] : bad("write needs the file's bytes.");
      if (bytes.byteLength > MAX_PUT_BYTES) bad("The file is larger than Jolt sends in one go (512 MB).");
      return { op: o, args: [rel(a[0]), bytes] };
    }
    case "rename": {
      if (a.length !== 2 || typeof a[1] !== "string") bad("rename takes a path and a new name.");
      const problem = nameProblem(a[1] as string);
      if (problem) bad(problem);
      return { op: o, args: [rel(a[0]), a[1]] };
    }
  }
}

export async function runLocalCall(api: LocalApi, op: unknown, args: unknown): Promise<LocalReply> {
  try {
    const c = checkLocalCall(op, args);
    const fn = api[c.op] as (...x: unknown[]) => Promise<unknown>;
    const value = await fn(...c.args);
    return { value: value === undefined ? null : value };
  } catch (e) {
    if (e instanceof ApiError) return { error: { status: e.status, code: e.code, message: e.message } };
    return { error: { status: 500, code: "internal", message: e instanceof Error ? e.message : String(e) } };
  }
}

/** The page side of the bridge: the same LocalApi over window.jolt.local.call; the page filters the lists again. */
export function ipcLocalApi(call: (op: LocalOp, args: unknown[]) => Promise<LocalReply>): LocalApi {
  const run = async <T>(op: LocalOp, ...args: unknown[]): Promise<T> => {
    const r = await call(op, args);
    if ("error" in r) throw new ApiError(r.error.status, r.error.code, r.error.message);
    return r.value as T;
  };
  return {
    info: () => run("info"),
    list: async (p) => (await run<Item[]>("list", p)).filter((i) => isLocalRel(i.path) && !isProtectedRel(i.path)),
    read: async (p) => new Uint8Array(await run<Uint8Array>("read", p)),
    write: async (p, b) => void (await run("write", p, b)),
    rename: async (p, n) => void (await run("rename", p, n)),
    trash: async (p) => void (await run("trash", p)),
  };
}
