// SPDX-License-Identifier: AGPL-3.0-only
// T3: Shared (Netting) file operations through the Agent's core relay `/v1/core/*` (SPEC "Netting core and Agent APIs";
// Jolt never calls core directly). One interface, two transports:
//   - createHttpApi: fetch against the Agent (the browser build's page, and the Electron main process);
//   - the Electron page uses window.jolt.shared.call (ipcApi), which the main process checks with checkSharedCall and
//     runs on its own createHttpApi.
// Nothing here imports Node, Electron or the DOM beyond fetch, so the main-process bundle uses it too.
import {
  AgentStatusSchema,
  ConflictSchema,
  DevicesResponseSchema,
  ErrorSchema,
  FsListResponseSchema,
  ItemSchema,
  PeerListResponseSchema,
  SearchResponseSchema,
  TrashResponseSchema,
  type Device,
  type Item,
  type PeerListResponse,
} from "../contract";
import { isSharedPath } from "./paths";

/** A failed call: the HTTP status and the error code of the answer (`conflict` carries the other version, `current`). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly current?: Item,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface SharedApi {
  list(path: string): Promise<Item[]>;
  stat(path: string): Promise<Item>;
  read(path: string): Promise<Uint8Array>;
  /** Writes a file. With `ifVersion`, a stale version is ApiError 409 `conflict` with `current`. */
  put(path: string, bytes: Uint8Array, ifVersion?: number): Promise<Item>;
  mkdir(path: string): Promise<Item>;
  move(from: string, to: string): Promise<Item>;
  copy(from: string, to: string): Promise<Item>;
  trash(path: string): Promise<{ id: string; item: Item }>;
  restore(id: string): Promise<Item>;
  search(q: string): Promise<Item[]>;
  devices(): Promise<Device[]>;
  /** The Agent's own device (this PC), from GET /v1/status. */
  thisDevice(): Promise<Device>;
  /** T4: a folder of another PC through core (`GET /v1/peer/list`); an offline device answers its last-known list (`stale`). */
  peerList(deviceId: string, path: string): Promise<PeerListResponse>;
  /** T4: a file of another PC through core (`GET /v1/peer/file`); 409 `device_offline` while it is offline. */
  peerRead(deviceId: string, path: string): Promise<Uint8Array>;
}

/** Most bytes one PUT may carry through Jolt (A: 512 MiB; the core's own limit is its quota). */
export const MAX_PUT_BYTES = 512 * 1024 * 1024;

export type FetchFn = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: Uint8Array | string; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

const enc = encodeURIComponent;

export function createHttpApi(fetchFn: FetchFn, agentUrl: string): SharedApi {
  const base = agentUrl.replace(/\/+$/, "");
  const core = `${base}/v1/core`;

  const fail = async (res: Awaited<ReturnType<FetchFn>>): Promise<never> => {
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      /* no JSON body */
    }
    const conflict = ConflictSchema.safeParse(body);
    if (res.status === 409 && conflict.success) throw new ApiError(409, "conflict", conflict.data.error.message, conflict.data.current);
    const err = ErrorSchema.safeParse(body);
    if (err.success) throw new ApiError(res.status, err.data.error.code, err.data.error.message);
    throw new ApiError(res.status, "http_error", `The Agent answered ${res.status}.`);
  };

  const call = async (method: string, url: string, body?: unknown): Promise<Awaited<ReturnType<FetchFn>>> => {
    let res: Awaited<ReturnType<FetchFn>>;
    try {
      res = await fetchFn(url, {
        method,
        headers: body === undefined ? { accept: "application/json" } : body instanceof Uint8Array ? { "content-type": "application/octet-stream" } : { "content-type": "application/json" },
        body: body === undefined ? undefined : body instanceof Uint8Array ? body : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(0, "agent_unreachable", "The Netting Agent on this PC did not answer.");
    }
    if (!res.ok) await fail(res);
    return res;
  };

  const parsed = async <T>(res: Awaited<ReturnType<FetchFn>>, schema: { safeParse(v: unknown): { success: true; data: T } | { success: false } }): Promise<T> => {
    const r = schema.safeParse(await res.json().catch(() => null));
    if (!r.success) throw new ApiError(502, "bad_answer", "The Agent's answer was not understood.");
    return r.data;
  };

  const json = <T>(method: string, path: string, schema: Parameters<typeof parsed<T>>[1], body?: unknown) => call(method, `${core}${path}`, body).then((r) => parsed(r, schema));

  return {
    list: (path) => json("GET", `/fs/list?path=${enc(path)}`, FsListResponseSchema).then((r) => r.items),
    stat: (path) => json("GET", `/fs/stat?path=${enc(path)}`, ItemSchema),
    read: async (path) => new Uint8Array(await (await call("GET", `${core}/fs/file?path=${enc(path)}`)).arrayBuffer()),
    put: (path, bytes, ifVersion) => json("PUT", `/fs/file?path=${enc(path)}${ifVersion === undefined ? "" : `&ifVersion=${ifVersion}`}`, ItemSchema, bytes),
    mkdir: (path) => json("POST", "/fs/mkdir", ItemSchema, { path }),
    move: (from, to) => json("POST", "/fs/move", ItemSchema, { from, to }),
    copy: (from, to) => json("POST", "/fs/copy", ItemSchema, { from, to }),
    trash: (path) => json("POST", "/fs/trash", TrashResponseSchema, { path }),
    restore: (id) => json("POST", "/fs/restore", ItemSchema, { id }),
    search: (q) => json("GET", `/fs/search?q=${enc(q)}`, SearchResponseSchema).then((r) => r.items),
    devices: () => json("GET", "/devices", DevicesResponseSchema).then((r) => r.devices),
    thisDevice: () =>
      call("GET", `${base}/v1/status`)
        .then((r) => parsed(r, AgentStatusSchema))
        .then((s) => s.device),
    peerList: (device, path) => json("GET", `/peer/list?device=${enc(device)}&path=${enc(path)}`, PeerListResponseSchema),
    peerRead: async (device, path) => new Uint8Array(await (await call("GET", `${core}/peer/file?device=${enc(device)}&path=${enc(path)}`)).arrayBuffer()),
  };
}

// ---- The Electron bridge: one invoke channel, every argument checked in the main process ----

export const SHARED_OPS = ["list", "stat", "read", "put", "mkdir", "move", "copy", "trash", "restore", "search", "devices", "thisDevice", "peerList", "peerRead"] as const;
export type SharedOp = (typeof SHARED_OPS)[number];

/** What the main process answers to window.jolt.shared.call: the value, or the ApiError as data. */
export type SharedReply = { value: unknown } | { error: { status: number; code: string; message: string; current?: Item } };

const bad = (msg: string): never => {
  throw new ApiError(400, "bad_request", msg);
};
const path = (v: unknown, what = "path"): string => (isSharedPath(v) ? v : bad(`${what} must be an absolute Shared path.`));

/** Checks one bridge call from the page; returns the arguments to pass to the SharedApi method, or throws ApiError 400. */
export function checkSharedCall(op: unknown, args: unknown): { op: SharedOp; args: unknown[] } {
  if (typeof op !== "string" || !(SHARED_OPS as readonly string[]).includes(op)) bad("Unknown Shared operation.");
  const a = Array.isArray(args) ? args : bad("The arguments must be a list.");
  const o = op as SharedOp;
  switch (o) {
    case "list":
    case "stat":
    case "read":
    case "mkdir":
    case "trash":
      if (a.length !== 1) bad(`${o} takes one path.`);
      return { op: o, args: [path(a[0])] };
    case "move":
    case "copy":
      if (a.length !== 2) bad(`${o} takes two paths.`);
      return { op: o, args: [path(a[0], "from"), path(a[1], "to")] };
    case "put": {
      if (a.length < 2 || a.length > 3) bad("put takes a path, the bytes and an optional version.");
      const bytes = a[1] instanceof Uint8Array ? a[1] : bad("put needs the file's bytes.");
      if (bytes.byteLength > MAX_PUT_BYTES) bad("The file is larger than Jolt sends in one go (512 MB).");
      const v = a[2];
      if (v !== undefined && !(typeof v === "number" && Number.isSafeInteger(v) && v >= 0)) bad("ifVersion must be a whole number.");
      return { op: o, args: v === undefined ? [path(a[0]), bytes] : [path(a[0]), bytes, v] };
    }
    case "restore":
      if (a.length !== 1 || typeof a[0] !== "string" || a[0].length === 0 || a[0].length > 200) bad("restore takes a trash id.");
      return { op: o, args: [a[0]] };
    case "search":
      if (a.length !== 1 || typeof a[0] !== "string" || a[0].length === 0 || a[0].length > 500) bad("search takes a non-empty text.");
      return { op: o, args: [a[0]] };
    case "peerList":
    case "peerRead":
      if (a.length !== 2 || typeof a[0] !== "string" || !/^[A-Za-z0-9._-]{1,100}$/.test(a[0])) bad(`${o} takes a device id and a path.`);
      return { op: o, args: [a[0], path(a[1])] };
    default:
      if (a.length !== 0) bad(`${o} takes no arguments.`);
      return { op: o, args: [] };
  }
}

/** Runs a checked call on `api` and turns an ApiError into data (the IPC reply cannot carry an error's fields). */
export async function runSharedCall(api: SharedApi, op: unknown, args: unknown): Promise<SharedReply> {
  try {
    const c = checkSharedCall(op, args);
    const fn = api[c.op] as (...x: unknown[]) => Promise<unknown>;
    return { value: await fn(...c.args) };
  } catch (e) {
    if (e instanceof ApiError) return { error: { status: e.status, code: e.code, message: e.message, ...(e.current ? { current: e.current } : {}) } };
    return { error: { status: 500, code: "internal", message: e instanceof Error ? e.message : String(e) } };
  }
}

/** The page side of the bridge: the same SharedApi over window.jolt.shared.call. */
export function ipcApi(call: (op: SharedOp, args: unknown[]) => Promise<SharedReply>): SharedApi {
  const run = async <T>(op: SharedOp, ...args: unknown[]): Promise<T> => {
    const r = await call(op, args);
    if ("error" in r) throw new ApiError(r.error.status, r.error.code, r.error.message, r.error.current);
    return r.value as T;
  };
  return {
    list: (p) => run("list", p),
    stat: (p) => run("stat", p),
    read: async (p) => new Uint8Array(await run<Uint8Array>("read", p)),
    put: (p, b, v) => (v === undefined ? run("put", p, b) : run("put", p, b, v)),
    mkdir: (p) => run("mkdir", p),
    move: (f, t) => run("move", f, t),
    copy: (f, t) => run("copy", f, t),
    trash: (p) => run("trash", p),
    restore: (id) => run("restore", id),
    search: (q) => run("search", q),
    devices: () => run("devices"),
    thisDevice: () => run("thisDevice"),
    peerList: (d, p) => run("peerList", d, p),
    peerRead: async (d, p) => new Uint8Array(await run<Uint8Array>("peerRead", d, p)),
  };
}
