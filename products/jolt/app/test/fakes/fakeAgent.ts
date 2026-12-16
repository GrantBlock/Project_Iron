// SPDX-License-Identifier: AGPL-3.0-only
// T2: the fake Netting Agent (SPEC "Netting Agent", test/CONTRACT-TESTS.md part 3). Node http on 127.0.0.1, in memory,
// with a Local root in a temp folder. Every endpoint of the SPEC table: status (core probed live), apps/register (tokens),
// clips (blob refused for masked/blocked), events (SSE), local roots/list/file/write/rename/trash (protected folders never
// listed, 403 on direct access), the /v1/jolt/* host-app stubs (T8 fills them), settings/filter, and the core relay
// /v1/core/* (Jolt never calls core directly). Test controls: stop(), start() (same port, same data), capture(clip, blob?).
// T9: status.enrolled and status.coreAddress, the synthetic enrolment code (GET/POST /v1/enrol/code, test control
// POST /v1/enrol/test/enrolled), the clip limits GET/PUT/DELETE /v1/settings/clips, enforced only after the first PUT.
// Test code only: the Electron main process loads it only unpackaged with JOLT_FAKES=1 (src/native/shell.ts).
import { createHash, randomBytes } from "node:crypto";
import { closeSync, constants as fsConstants, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync, writeSync, existsSync, type Stats } from "node:fs";
import { safeFileName } from "../../src/clipboard/saveName";
import { z } from "zod";
import { request, type ClientRequest, type IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  AgentEventSchema,
  AppRegisterRequestSchema,
  ClipSchema,
  ClipLimitsSchema,
  EnrolTestRequestSchema,
  type ClipLimits,
  type EnrolCode,
  ClipsQuerySchema,
  FilterSettingsSchema,
  JoltListQuerySchema,
  JoltOpenRequestSchema,
  JoltPutRequestSchema,
  LocalRenameRequestSchema,
  LocalTrashRequestSchema,
  LocalWriteRequestSchema,
  PickRequestSchema,
  PickResultSchema,
  ItemSchema,
  JoltPinRequestSchema,
  JoltUnpinRequestSchema,
  JoltSaveTargetSchema,
  PinnedClipSchema,
  PinsResponseSchema,
  SharedPathSchema,
  type Grant,
  type JoltLogEntry,
  type JoltQueuedRequest,
  type JoltRegistration,
  type PickResult,
  type Clip,
  type FilterSettings,
  type Item,
  type SourceApp,
} from "../../src/contract";
import { HttpError, Router, SseHub, badRequest, check, forbidden, notFound, queryOf, readBody, readJson, sendBytes, serve, type Ctx } from "./http";
import { DEFAULT_DENYLIST, SEED_DEVICES, SEED_LOCAL_FILES, THIS_DEVICE_ID, mimeOf } from "./seed";

export interface FakeAgentOptions {
  /** 0 or omitted: a free port. */
  port?: number;
  /** The fake core's URL (http://127.0.0.1:<port>). */
  coreUrl: string;
  /** The only Local root; a fresh temp folder (with a few synthetic files) when omitted. */
  localRoot?: string;
}

export interface FakeAgent {
  readonly url: string;
  readonly port: number;
  stop(): Promise<void>;
  start(): Promise<void>;
  /** Stores the clip as given (checked with ClipSchema; throws if invalid), keeps `blob`, emits clip.captured. */
  capture(clip: Clip, blob?: Uint8Array): Clip;
  readonly localRoot: string;
  /** <localRoot>/AppData/Local/Netting Agent: the fake's own data folder (protected). */
  readonly dataDir: string;
}

export const AGENT_VERSION = "0.1.0-fake";
/** T8: how long a pick's temp copy lives (24 h, A). */
const TEMP_COPY_MS = 24 * 60 * 60 * 1000;
/** T8: the Save picker's Shared folder (A, test/T8-CONTRACT.md section 7). */
const SAVE_FOLDER = "/Inbox";

/** T8: a registered app and what it may `put` into (grants omitted: no restriction). */
interface Registered {
  app: SourceApp;
  /** What it may put into; omitted at registration means none (T8 r1, Planner). */
  grants: Grant[];
}
type PickEntry = NonNullable<PickResult["items"]>[number];
const CORE_PROBE_MS = 1000;
/** T9: the clip limits the Agent starts with (10 clips, 250 MB). */
const DEFAULT_CLIP_LIMITS: ClipLimits = { historyMax: 10, maxBytes: 262_144_000 };
/** T9: how long an enrolment code is answered (10 minutes, A). */
const ENROL_CODE_MS = 10 * 60 * 1000;
/** T9: the code alphabet: A-Z without I and O, 2-9 (no 0 or 1). */
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** A synthetic one-time code `XXXX-XXXX` (never a real enrolment secret: J9 brings those). */
function newCode(): EnrolCode {
  const b = randomBytes(8);
  const c = [...b].map((x) => CODE_CHARS[x % CODE_CHARS.length]).join("");
  return { code: `${c.slice(0, 4)}-${c.slice(4)}`, expiresAt: new Date(Date.now() + ENROL_CODE_MS).toISOString() };
}
const RESUBSCRIBE_MS = 1000;
/** R2-7: the body of PUT /v1/test/core-online. */
const CoreOnlineSchema = z.object({ online: z.boolean() }).strict();

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-expose-headers": "content-range, content-type",
};

export async function start(opts: FakeAgentOptions): Promise<FakeAgent> {
  const core = new URL(opts.coreUrl);
  const localRoot = opts.localRoot ? realpathSync(opts.localRoot) : seedRoot();
  const dataDir = join(localRoot, "AppData", "Local", "Netting Agent");
  mkdirSync(dataDir, { recursive: true });
  const recycle = join(dataDir, "Recycle Bin");
  const protectedDirs = [join(localRoot, ".ssh"), join(localRoot, "AppData", "Roaming", "Microsoft", "Credentials"), dataDir];

  const device = SEED_DEVICES.find((d) => d.id === THIS_DEVICE_ID)!;
  const clips = new Map<string, Clip>();
  const blobs = new Map<string, Uint8Array>();
  const tokens = new Map<string, Registered>();
  let filter: FilterSettings = { denylist: [...DEFAULT_DENYLIST], extraPatterns: [] };
  // T9: enrolment and the clip limits (the Agent applies them, J5; only after the first PUT, A).
  let enrolled = false;
  let enrolCode: EnrolCode | null = null;
  let limits: ClipLimits = { ...DEFAULT_CLIP_LIMITS };
  let enforcing = false;
  const currentCode = (): EnrolCode => {
    if (!enrolCode || Date.parse(enrolCode.expiresAt) <= Date.now()) enrolCode = newCode();
    return enrolCode;
  };
  const notEnrolled = () => {
    if (enrolled) throw new HttpError(409, "already_enrolled", "This PC is already enrolled with Netting.");
  };
  /** Keep the newest `historyMax` clips by capturedAt (stubs count), then drop the oldest while the sizes add up to more
   *  than `maxBytes`, never the newest. Each drop is a DELETE /v1/clips/:id (blob too) with its clip.deleted. */
  const enforce = () => {
    if (!enforcing) return;
    const newest = [...clips.values()].sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt));
    const kept = newest.slice(0, limits.historyMax);
    const dropped = newest.slice(limits.historyMax);
    let bytes = kept.reduce((n, c) => n + c.size, 0);
    while (kept.length > 1 && bytes > limits.maxBytes) {
      const old = kept.pop()!;
      bytes -= old.size;
      dropped.push(old);
    }
    for (const c of dropped) {
      clips.delete(c.id);
      blobs.delete(c.id);
      // On the next turn, after the clip.captured of a capture that caused it (see capture below).
      setImmediate(() => events.emit({ type: "clip.deleted", id: c.id }));
    }
  };
  const events = new SseHub();

  // ---- core: probe, relay and the event subscription ----

  /** One request to core on a fresh connection (no keep-alive, so a stopped core never leaves a dead socket behind). */
  const coreRequest = (method: string, path: string, headers: Record<string, string>, body?: Buffer, timeoutMs?: number) =>
    coreHeld ? Promise.reject(new Error("core held offline (R2-7 demo switch)")) : new Promise<{ status: number; headers: IncomingMessage["headers"]; body: Buffer }>((ok, fail) => {
      const req = request({ host: core.hostname, port: core.port, method, path, headers, agent: false }, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => ok({ status: res.statusCode ?? 502, headers: res.headers, body: Buffer.concat(chunks) }));
        res.on("error", fail);
      });
      req.on("error", fail);
      if (timeoutMs) req.setTimeout(timeoutMs, () => req.destroy(new Error("timeout")));
      req.end(body);
    });

  const probeCore = async () => {
    try {
      return (await coreRequest("GET", "/v1/quota", {}, undefined, CORE_PROBE_MS)).status === 200;
    } catch {
      return false;
    }
  };

  // R2-7 (demo only, the real Agent has no such switch): `PUT /v1/test/core-online {online:false}` holds the core
  // unreachable for this Agent: every core request fails at once (status coreReachable false, the relay 502
  // core_unreachable), the core subscription is dropped (core.status false); `{online:true}` lets go and subscribes again.
  let coreHeld = false;

  // The Agent listens to core's /v1/events: fs.changed -> item.changed; a drop or a reconnect -> core.status.
  let subscribed: boolean | null = null;
  let sub: ClientRequest | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let running = false;
  const setSubscribed = (up: boolean) => {
    if (subscribed === up) return;
    subscribed = up;
    events.emit({ type: "core.status", coreReachable: up });
  };
  const subscribe = () => {
    if (!running || sub || coreHeld) return;
    const req = request({ host: core.hostname, port: core.port, path: "/v1/events", headers: { accept: "text/event-stream" }, agent: false }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        return;
      }
      setSubscribed(true);
      let buf = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => {
        buf += chunk;
        let i: number;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const frame = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const line = frame.split("\n").find((l) => l.startsWith("data:"));
          if (!line) continue;
          try {
            const ev = JSON.parse(line.slice(5).trim()) as { type?: string; path?: string };
            if (ev.type === "fs.changed") events.emit({ type: "item.changed", ...(typeof ev.path === "string" ? { path: ev.path } : {}) });
            // T7: pin and peer-clip events are relayed unchanged (checked against the Agent's own event schema first).
            else if (ev.type === "pin.added" || ev.type === "pin.removed" || ev.type === "peer.clips.changed") {
              const ok = AgentEventSchema.safeParse(ev);
              if (ok.success) events.emit(ok.data as { type: string } & Record<string, unknown>);
            }
          } catch {
            /* not an event */
          }
        }
      });
    });
    sub = req;
    const lost = () => {
      if (sub !== req) return;
      sub = null;
      setSubscribed(false);
      if (running) retry = setTimeout(() => ((retry = null), subscribe()), RESUBSCRIBE_MS);
    };
    req.on("error", lost);
    req.on("close", lost);
    req.end();
  };
  const setCoreOnline = (online: boolean) => {
    if (online === !coreHeld) return;
    coreHeld = !online;
    if (coreHeld) {
      if (retry) clearTimeout(retry);
      retry = null;
      const s = sub;
      sub = null;
      s?.destroy();
      setSubscribed(false);
    } else subscribe();
  };
  const unsubscribe = () => {
    running = false;
    if (retry) clearTimeout(retry);
    retry = null;
    const s = sub;
    sub = null;
    s?.destroy();
    subscribed = null;
  };

  const relay = async (ctx: Ctx) => {
    const rest = ctx.url.pathname.slice("/v1/core".length);
    const headers: Record<string, string> = {};
    for (const h of ["content-type", "range", "if-match", "if-none-match", "accept"]) {
      const v = ctx.req.headers[h];
      if (typeof v === "string") headers[h] = v;
    }
    const body = await readBody(ctx.req);
    let answer: Awaited<ReturnType<typeof coreRequest>>;
    try {
      answer = await coreRequest(ctx.req.method ?? "GET", `/v1${rest}${ctx.url.search}`, headers, body.length ? body : undefined);
    } catch {
      throw new HttpError(502, "core_unreachable", "The Agent could not reach Netting core.");
    }
    const out: Record<string, string> = { ...ctx.headers };
    for (const h of ["content-type", "content-range", "accept-ranges"]) {
      const v = answer.headers[h];
      if (typeof v === "string") out[h] = v;
    }
    out["content-length"] = String(answer.body.length);
    ctx.res.writeHead(answer.status, out);
    ctx.res.end(answer.body);
  };

  // ---- local files ----

  /** Windows paths are not case-sensitive (A: the protected check is case-insensitive everywhere, refusing more never hurts). */
  const fold = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);
  /** `p` is `dir` or below it: compared by path segments, so a name like "..a.txt" is still inside. */
  const insideBy = (p: string, dir: string, norm: (x: string) => string) => {
    const r = relative(norm(dir), norm(p));
    return r === "" || (r !== ".." && !r.startsWith(".." + sep) && !isAbsolute(r));
  };
  const inside = (p: string, dir: string) => insideBy(p, dir, fold);
  /** The real path: realpath of `p`, or of its deepest existing ancestor plus the rest (for a path not made yet). */
  const realOf = (p: string): string => {
    let head = p;
    const rest: string[] = [];
    for (;;) {
      try {
        return join(realpathSync(head), ...rest);
      } catch {
        const up = dirname(head);
        if (up === head) return p;
        rest.unshift(basename(head));
        head = up;
      }
    }
  };
  /** The protected folders, as written and as their real paths (a protected folder may itself be a link). */
  const protectedReal = () => protectedDirs.flatMap((d) => [d, realOf(d)]);
  const isProtected = (p: string) => protectedReal().some((d) => insideBy(p, d, (x) => x.toLowerCase()));
  /** Allowed when both the path and its real path are under the root and outside every protected folder. */
  const allowed = (p: string) => {
    const real = realOf(p);
    return inside(p, localRoot) && inside(real, localRoot) && !isProtected(p) && !isProtected(real);
  };
  /**
   * An absolute OS path under the root and outside the protected folders, checked as written and after following links
   * (Farengar r1): a link inside the root that points outside it or at a protected folder is 403 (else 400/403).
   */
  const localPath = (raw: string | null | undefined): string => {
    if (raw === null || raw === undefined || raw === "") throw badRequest("path is required.");
    if (!isAbsolute(raw)) throw badRequest("path must be absolute.");
    const p = resolve(raw);
    if (!inside(p, localRoot) || !inside(realOf(p), localRoot)) throw forbidden(`${p} is outside the Local roots.`);
    if (isProtected(p) || isProtected(realOf(p))) throw forbidden(`${p} is a protected folder.`);
    return p;
  };
  /** True when a protected folder sits at or below `p` (so `p` may not be renamed or trashed). */
  const holdsProtected = (p: string) => protectedReal().some((d) => insideBy(d, p, (x) => x.toLowerCase()) || insideBy(d, realOf(p), (x) => x.toLowerCase()));
  const statOr404 = (p: string): Stats => {
    try {
      return statSync(p);
    } catch {
      throw notFound(`${p} does not exist.`);
    }
  };
  const localItem = (p: string, st: Stats): Item => {
    const folder = st.isDirectory();
    return {
      id: "local-" + createHash("sha256").update(p).digest("hex").slice(0, 16),
      scope: "local",
      name: basename(p),
      kind: folder ? "folder" : "file",
      mime: folder ? "inode/directory" : mimeOf(p),
      size: folder ? 0 : st.size,
      sha256: folder ? "" : createHash("sha256").update(readFileSync(p)).digest("hex"),
      path: p,
      sourceDevice: device.id,
      sourceApp: "other-app",
      createdAt: new Date(st.birthtimeMs || st.ctimeMs).toISOString(),
      modifiedAt: new Date(st.mtimeMs).toISOString(),
      trashed: false,
      tags: [],
      format: p.toLowerCase().endsWith(".jolt") ? "jolt" : "plain",
    };
  };

  // ---- host apps (T8: test/T8-CONTRACT.md sections 2 and 3) ----

  type JoltMode = { jolt: "stub" | "live"; registration: "auto" | "prompt" };
  type Waiting = {
    view: JoltQueuedRequest;
    /** A save's bytes, held until Jolt says where (never in `view`). */
    content?: Buffer;
    answer: (r: PickResult) => void;
  };
  let mode: JoltMode = { jolt: "stub", registration: "auto" };
  const queue = new Map<string, Waiting>();
  const pending = new Map<string, { reg: JoltRegistration; done: (approved: boolean) => void }>();
  /** Items put or saved by host apps, oldest first (list, open, Recent). */
  let registry: Item[] = [];
  let entries: JoltLogEntry[] = [];
  const live = () => mode.jolt === "live";

  /** Jolt's own token lists (Recent) and does nothing else. */
  const listOnly = (reg: Registered): Registered => {
    if (reg.app === "jolt") throw forbidden("Jolt's own token may only list.", "list_only");
    return reg;
  };
  /** Writes `p` without following a link at the last step (O_NOFOLLOW where the OS has it). */
  const writeNoFollow = (p: string, data: Uint8Array) => {
    const nofollow = fsConstants.O_NOFOLLOW ?? 0;
    const fd = openSync(p, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_TRUNC | nofollow, 0o644);
    try {
      writeSync(fd, data);
    } finally {
      closeSync(fd);
    }
  };
  const appOf = (ctx: Ctx): Registered => {
    const m = /^Bearer\s+(\S+)$/i.exec(ctx.req.headers.authorization ?? "");
    const reg = m ? tokens.get(m[1]!) : undefined;
    if (!reg) throw new HttpError(401, "unauthorized", "This call needs a registered app token (POST /v1/apps/register).");
    return reg;
  };
  /** The call log: app, action, item id, outcome; never content, names, bytes or tokens. */
  const note = (app: SourceApp, action: JoltLogEntry["action"], itemId?: string, outcome?: JoltLogEntry["outcome"]) => {
    entries.push({ at: new Date().toISOString(), app, action, ...(itemId !== undefined ? { itemId } : {}), ...(outcome !== undefined ? { outcome } : {}) });
  };
  const remember = (item: Item) => {
    registry = registry.filter((i) => !(i.scope === item.scope && i.path === item.path) && i.id !== item.id);
    registry.push(item);
  };

  /** One JSON call to core; no answer at all is 502 core_unreachable. */
  const coreCall = async (method: string, path: string, body?: unknown, raw?: Uint8Array) => {
    let r: Awaited<ReturnType<typeof coreRequest>>;
    try {
      r = await coreRequest(method, path, body !== undefined ? { "content-type": "application/json" } : {}, raw ? Buffer.from(raw) : body !== undefined ? Buffer.from(JSON.stringify(body)) : undefined, 5000);
    } catch {
      throw new HttpError(502, "core_unreachable", "The Agent could not reach Netting core.");
    }
    let json: unknown;
    try {
      json = JSON.parse(r.body.toString("utf8"));
    } catch {
      json = undefined;
    }
    return { status: r.status, json, body: r.body };
  };
  /** core's error answer passed on with its status and code. */
  const coreError = (r: { status: number; json: unknown }) => {
    const e = (r.json as { error?: { code?: string; message?: string } } | undefined)?.error;
    return new HttpError(r.status >= 500 ? 502 : r.status, e?.code ?? "core_error", e?.message ?? `Netting core answered ${r.status}.`);
  };

  /** One safe file name as sent (src/clipboard/saveName.ts safeFileName): anything else is refused, never rewritten. */
  const plainName = (name: unknown): string => {
    if (typeof name !== "string" || !safeFileName(name)) throw new HttpError(400, "bad_name", "name must be one safe file name (no path, no reserved device name, no forbidden or control character, no trailing dot or space).");
    return name;
  };
  /** A base name that is safe on every OS for a temp copy: the name itself when it is safe, else `item` plus a plain extension. */
  const safeBase = (name: string, fallback: string): string => {
    const base = basename(name.replace(/\\/g, "/"));
    if (safeFileName(base)) return base;
    const ext = /\.[A-Za-z0-9]{1,10}$/.exec(base.replace(/[. ]+$/, ""))?.[0] ?? "";
    return `${fallback}${ext}`;
  };
  /** Local writes never go through a link: the folder must be its own real path (no link on the way). */
  const noLinkDir = (dir: string) => {
    if (realOf(dir) !== dir) throw forbidden(`${dir} is or passes through a link.`, "not_granted");
  };
  /** `name (n).ext` for n = 2, 3, …: the counter goes before the extension. */
  const numbered = (name: string, n: number) => {
    const dot = name.lastIndexOf(".");
    return dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`;
  };
  /** A Shared folder as path segments; "." or ".." or a backslash is 400. */
  const sharedSegments = (folder: string | undefined): string[] => {
    const f = folder ?? "/";
    if (!f.startsWith("/") || f.includes("\\")) throw badRequest("folder must be an absolute Shared path.");
    const segs = f.split("/").filter(Boolean);
    if (segs.some((s) => s === "." || s === "..")) throw badRequest("folder may not contain . or .. segments.");
    return segs;
  };
  /** R2-3: a Save here folder: `/` or `/a/b`; an empty, `.` or `..` segment, a backslash or a relative path is 400 bad_path. */
  const saveSegments = (folder: string): string[] => {
    if (folder === "/") return [];
    const segs = folder.split("/").slice(1);
    if (!folder.startsWith("/") || folder.includes("\\") || segs.some((x) => x === "" || x === "." || x === ".."))
      throw new HttpError(400, "bad_path", "folder must be an absolute Shared path without empty, . or .. segments.");
    return segs;
  };
  // Omitted grants mean none (Planner, T8 r1): only what the user approved by name may be written without UI.
  const sharedGranted = (reg: Registered, segs: string[]) =>
    (reg.grants ?? []).some((g) => {
      if (g.scope !== "shared" || !g.folder.startsWith("/")) return false;
      const gs = g.folder.split("/").filter(Boolean);
      return gs.length <= segs.length && gs.every((s, i) => s === segs[i]);
    });
  /** `folder` (already its own real path) is the real path of a granted Local folder or below it. */
  const localGranted = (reg: Registered, folder: string) =>
    (reg.grants ?? []).some((g) => g.scope === "local" && isAbsolute(g.folder) && allowed(resolve(g.folder)) && inside(folder, realOf(resolve(g.folder))));

  /** Every missing parent folder of a Shared path, top first, made on core. */
  const mkdirs = async (segs: string[]) => {
    for (let i = 1; i <= segs.length; i++) {
      const r = await coreCall("POST", "/v1/fs/mkdir", { path: "/" + segs.slice(0, i).join("/") });
      if (r.status !== 200) throw coreError(r);
    }
  };
  /** Writes a new Shared file without overwriting: ifVersion=0 is refused (409) when the name is taken. */
  const writeSharedNew = async (dir: string, name: string, data: Uint8Array): Promise<Item> => {
    for (let n = 1; n < 1000; n++) {
      const p = `${dir === "/" ? "" : dir}/${n === 1 ? name : numbered(name, n)}`;
      const r = await coreCall("PUT", `/v1/fs/file?path=${encodeURIComponent(p)}&ifVersion=0`, undefined, data);
      if (r.status === 200) return ItemSchema.parse(r.json);
      if (r.status !== 409) throw coreError(r);
    }
    throw new HttpError(409, "exists", "No free name.");
  };
  const writeLocalNew = (dir: string, name: string, data: Uint8Array): Item => {
    noLinkDir(dir);
    mkdirSync(dir, { recursive: true });
    for (let n = 1; n < 1000; n++) {
      const p = localPath(join(dir, n === 1 ? name : numbered(name, n)));
      try {
        writeFileSync(p, data, { flag: "wx" });
      } catch (e) {
        if ((e as { code?: string }).code === "EEXIST") continue;
        throw e;
      }
      events.emit({ type: "item.changed", path: p });
      return localItem(p, statSync(p));
    }
    throw new HttpError(409, "exists", "No free name.");
  };

  /** A temp copy for the host (24 h, A): a fresh jolt-pick- folder in os.tmpdir(), the file named like the item. */
  const tempCopy = (name: string, data: Uint8Array): string => {
    const dir = realpathSync(mkdtempSync(join(realpathSync(tmpdir()), "jolt-pick-")));
    const p = join(dir, safeBase(name, "item"));
    writeFileSync(p, data, { flag: "wx" });
    const t = setTimeout(() => rmSync(dir, { recursive: true, force: true }), TEMP_COPY_MS);
    t.unref?.();
    return p;
  };
  /** The localPath of an ok pick's first entry (A: test/T8-CONTRACT.md section 3). */
  const localPathOf = async (entry: PickEntry): Promise<string | undefined> => {
    if (entry.kind === "item") {
      const item = entry.item;
      if (item.kind !== "file") return undefined;
      if (item.scope === "local") return localPath(item.path);
      const r = await coreCall("GET", `/v1/fs/file?path=${encodeURIComponent(check(SharedPathSchema, item.path))}`);
      if (r.status !== 200) throw coreError(r);
      return tempCopy(item.name, r.body);
    }
    const c = entry.clip;
    if (c.type === "text" || c.type === "markdown") return undefined;
    const ext = c.type === "file" ? "bin" : "png";
    if ("clipId" in c) {
      if (!c.blobRef) return undefined;
      const r = await coreCall("GET", `/v1/pins/${encodeURIComponent(c.id)}/blob`);
      return r.status === 200 ? tempCopy(`pin-${c.id}.${ext}`, r.body) : undefined;
    }
    const known = clips.get(c.id);
    const blob = known && known.filter.status === "clean" ? blobs.get(c.id) : undefined;
    return blob ? tempCopy(`clip-${c.id}.${ext}`, blob) : undefined;
  };
  const refused = (raw: unknown) =>
    Array.isArray((raw as { items?: unknown } | null)?.items) &&
    ((raw as { items: unknown[] }).items).some((e) => {
      const clip = (e as { kind?: unknown; clip?: { filter?: { status?: unknown } } } | null)?.clip;
      return (e as { kind?: unknown } | null)?.kind === "clip" && !!clip && typeof clip === "object" && "filter" in clip && clip.filter?.status !== "clean";
    });
  const waiting = (id: string) => {
    const w = queue.get(id);
    if (!w) throw notFound(`No open request has the id ${id}.`);
    return w;
  };
  const close = (id: string, result: PickResult) => {
    const w = queue.get(id);
    if (!w) return;
    queue.delete(id);
    w.answer(result);
    events.emit({ type: "jolt.pick.closed", requestId: id });
  };

  const jolt = {
    async register(ctx: Ctx) {
      const { app, grants } = await readJson(ctx, AppRegisterRequestSchema);
      const issue = () => {
        const token = randomBytes(24).toString("hex");
        // Jolt's own identity (its Picker reads Recent) may list only: never any grant, whatever it asked for (review r1).
        tokens.set(token, { app, grants: app === "jolt" ? [] : (grants ?? []) });
        note(app, "register");
        return { app, token };
      };
      if (mode.registration === "auto") return issue();
      // Prompt: the call waits until Jolt approves or denies (or the app gives up).
      const id = "reg-" + randomBytes(6).toString("hex");
      const reg: JoltRegistration = { id, app, ...(grants !== undefined ? { grants } : {}) };
      const approved = await new Promise<boolean | null>((done) => {
        pending.set(id, { reg, done });
        ctx.res.on("close", () => {
          if (pending.get(id)?.reg === reg) {
            pending.delete(id);
            events.emit({ type: "jolt.registration.closed", id });
            done(null);
          }
        });
        events.emit({ type: "jolt.registration.requested", ...reg });
      });
      if (approved === null) return undefined;
      if (!approved) throw forbidden(`The user did not allow ${app} to use Jolt.`, "registration_denied");
      return issue();
    },
    registrations: () => ({ registrations: [...pending.values()].map((p) => p.reg) }),
    decide(id: string, approved: boolean) {
      const p = pending.get(id);
      if (!p) throw notFound(`No pending registration has the id ${id}.`);
      pending.delete(id);
      p.done(approved);
      events.emit({ type: "jolt.registration.closed", id });
      return { ok: true };
    },

    async pick(ctx: Ctx, want: "pick" | "save") {
      const reg = listOnly(appOf(ctx));
      const body = await readJson(ctx, PickRequestSchema.extend({ contentBase64: z.string().optional() }));
      if (body.mode !== want) throw badRequest(`mode must be "${want}" here.`);
      if (!live()) return { requestId: body.requestId, status: "cancelled" };
      if (reg.app !== body.hostApp) throw forbidden(`This token belongs to ${reg.app}, not ${body.hostApp}.`, "app_mismatch");
      if (want === "save") {
        if (body.contentBase64 === undefined) throw new HttpError(400, "content_required", "A save needs contentBase64.");
        if (!body.saveAs) throw new HttpError(400, "save_as_required", "A save needs saveAs.");
        plainName(body.saveAs.name);
      }
      if (queue.has(body.requestId)) throw new HttpError(409, "request_exists", `A request with the id ${body.requestId} is already open.`);
      const { contentBase64, ...rest } = body;
      const view: JoltQueuedRequest = { ...rest, ...(rest.saveAs ? { saveAs: { name: rest.saveAs.name, mime: rest.saveAs.mime, blobRef: "inline" } } : {}), app: reg.app };
      const result = await new Promise<PickResult | null>((answer) => {
        queue.set(body.requestId, { view, ...(contentBase64 !== undefined ? { content: Buffer.from(contentBase64, "base64") } : {}), answer });
        // The host gave up (closed the connection): the request leaves the queue.
        ctx.res.on("close", () => {
          if (!ctx.res.writableEnded && queue.has(body.requestId)) {
            note(reg.app, want, undefined, "cancelled");
            close(body.requestId, { requestId: body.requestId, status: "cancelled" });
            answer(null);
          }
        });
        events.emit({ type: "jolt.pick.requested", requestId: body.requestId, hostApp: body.hostApp, purpose: body.purpose, mode: want });
      });
      if (result === null) return undefined;
      const first = result.items?.[0];
      note(reg.app, want, first ? (first.kind === "item" ? first.item.id : first.clip.id) : undefined, result.status);
      return result;
    },
    requests: () => ({ requests: [...queue.values()].map((w) => w.view) }),
    request: (id: string) => waiting(id).view,
    async answer(ctx: Ctx) {
      const id = ctx.params.id!;
      const w = waiting(id);
      const raw = (await readJson(ctx, z.unknown())) as unknown;
      // A masked or blocked clip is never relayed, whatever else the answer holds (checked before the schema).
      if (refused(raw)) throw forbidden("A masked or blocked clip is never given to a host app.", "clip_refused");
      const result = check(PickResultSchema, raw);
      if (result.requestId !== id) throw badRequest("requestId is not this request's.");
      if (!queue.has(id)) throw notFound(`No open request has the id ${id}.`);
      if (result.status === "ok" && w.view.mode === "save") throw badRequest("A save is answered with POST /v1/jolt/requests/:id/save.");
      // R2-2: several items only for a `multiple` request (localPath = the first item's copy, A).
      if (result.status === "ok" && (result.items?.length ?? 0) > 1 && !w.view.multiple) throw badRequest("This request takes one item.");
      let out: PickResult = result;
      if (result.status === "ok" && result.localPath === undefined && result.items?.[0]) {
        const lp = await localPathOf(result.items[0]);
        if (lp !== undefined) out = { ...result, localPath: lp };
      }
      if (!queue.has(id)) throw notFound(`No open request has the id ${id}.`);
      close(id, out);
      return { ok: true };
    },
    async saveTo(ctx: Ctx) {
      const id = ctx.params.id!;
      const w = waiting(id);
      if (w.view.mode !== "save" || !w.content) throw badRequest("This request is a pick, not a save.");
      const target = await readJson(ctx, JoltSaveTargetSchema);
      const name = plainName(target.name);
      let item: Item;
      if (target.scope === "shared") {
        // R2-3: Save here names the folder on screen (A: created when missing; grants do not apply, the user chose it).
        const segs = target.folder === undefined ? [SAVE_FOLDER.slice(1)] : saveSegments(target.folder);
        await mkdirs(segs);
        item = await writeSharedNew(segs.length ? `/${segs.join("/")}` : "/", name, w.content);
      } else {
        let dir = join(localRoot, "Jolt");
        if (target.folder !== undefined) {
          // R2-3: an absolute folder inside the Local root (the root too), not a link, not protected: else 403 (400 relative).
          dir = localPath(target.folder);
          if (!allowed(dir)) throw forbidden(`${dir} is outside the Local roots.`);
        }
        item = writeLocalNew(dir, name, w.content);
      }
      item = { ...item, sourceApp: w.view.hostApp, ...(w.view.sessionRef !== undefined ? { sessionRef: w.view.sessionRef } : {}) };
      remember(item);
      if (!queue.has(id)) throw notFound(`No open request has the id ${id}.`);
      const result: PickResult = { requestId: id, status: "ok", items: [{ kind: "item", item }] };
      close(id, result);
      return result;
    },

    async put(ctx: Ctx) {
      const reg = appOf(ctx);
      // The name is checked here (400 bad_name), not by the schema, so an empty one is bad_name too.
      const body = await readJson(ctx, JoltPutRequestSchema.extend({ name: z.string() }));
      const data = Buffer.from(body.contentBase64, "base64");
      if (!live()) return stubPut(reg.app, { ...body, name: body.name || "untitled" }, data);
      const name = plainName(body.name);
      let item: Item;
      if (body.scope === "shared") {
        const segs = sharedSegments(body.folder);
        if (!sharedGranted(reg, segs)) throw forbidden(`${reg.app} may not put into ${body.folder ?? "/"}.`, "not_granted");
        await mkdirs(segs);
        const p = `/${[...segs, name].join("/")}`;
        const r = await coreCall("PUT", `/v1/fs/file?path=${encodeURIComponent(p)}`, undefined, data);
        if (r.status !== 200) throw coreError(r);
        item = ItemSchema.parse(r.json);
      } else {
        const folder = body.folder === undefined ? join(localRoot, "Jolt") : body.folder;
        if (!isAbsolute(folder)) throw badRequest("folder must be absolute for a Local put.");
        const dir = resolve(folder);
        // Real paths only: a folder that is or passes through a link is refused, and so is a grant reached through one.
        if (!allowed(dir) || realOf(dir) !== dir || !localGranted(reg, dir)) throw forbidden(`${reg.app} may not put into ${dir}.`, "not_granted");
        const p = localPath(join(dir, name));
        let existing: Stats | undefined;
        try {
          existing = lstatSync(p);
        } catch {
          existing = undefined;
        }
        if (existing?.isSymbolicLink()) throw forbidden(`${p} is a link; Jolt never writes through one.`, "not_granted");
        if (existing?.isDirectory()) throw badRequest(`${p} is a folder.`);
        mkdirSync(dir, { recursive: true });
        noLinkDir(dir);
        writeNoFollow(p, data);
        events.emit({ type: "item.changed", path: p });
        item = localItem(p, statSync(p));
      }
      item = { ...item, sourceApp: reg.app, ...(body.sessionRef !== undefined ? { sessionRef: body.sessionRef } : {}) };
      remember(item);
      note(reg.app, "put", item.id);
      return item;
    },
    async list(ctx: Ctx) {
      const reg = appOf(ctx);
      const query = check(JoltListQuerySchema, queryOf(ctx.url));
      if (!live()) return { items: [] };
      note(reg.app, "list");
      const cut = <T>(xs: T[]) => (query.limit ? xs.slice(0, query.limit) : xs);
      if (query.type === "clip") {
        // Clean clips only: a masked or blocked clip is never listed, not even as a stub.
        const list = [...clips.values()]
          .filter((c) => c.filter.status === "clean" && (!query.sourceApp || c.sourceApp === query.sourceApp))
          .sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt));
        return { items: cut(list) };
      }
      if (query.type === "pinned") {
        const r = await coreCall("GET", "/v1/pins");
        if (r.status !== 200) throw coreError(r);
        const pins = PinsResponseSchema.parse(r.json)
          .pins.filter((p) => (!query.sessionRef || p.sessionRef === query.sessionRef) && (!query.sourceApp || p.sourceApp === query.sourceApp))
          .sort((a, b) => Date.parse(b.pinnedAt) - Date.parse(a.pinnedAt));
        return { items: cut(pins) };
      }
      const items = [...registry]
        .reverse()
        .filter((i) => !i.trashed && (!query.sourceApp || i.sourceApp === query.sourceApp) && (!query.sessionRef || i.sessionRef === query.sessionRef) && (!query.scope || i.scope === query.scope));
      return { items: cut(items) };
    },
    async open(ctx: Ctx) {
      const reg = listOnly(appOf(ctx));
      const { itemId } = await readJson(ctx, JoltOpenRequestSchema);
      if (!live()) return { ok: true };
      const item = registry.find((i) => i.id === itemId);
      if (!item) throw new HttpError(404, "unknown_item", `No item has the id ${itemId}.`);
      note(reg.app, "open", item.id);
      events.emit({ type: "jolt.open.requested", item });
      return { ok: true };
    },
    async pin(ctx: Ctx) {
      const reg = listOnly(appOf(ctx));
      const body = await readJson(ctx, JoltPinRequestSchema);
      const clip = clips.get(body.clipId);
      // A masked or blocked clip can never be pinned: refused before anything else is looked at.
      if (clip && clip.filter.status !== "clean") throw forbidden("A masked or blocked clip can never be pinned.", "clip_refused");
      if (!clip) throw notFound(`No clip has the id ${body.clipId}.`);
      const blob = clip.type === "text" || clip.type === "markdown" ? undefined : blobs.get(clip.id);
      const r = await coreCall("POST", "/v1/pins", {
        clip,
        pinnedBy: device.id,
        ...(body.label !== undefined ? { label: body.label } : {}),
        ...(body.sessionRef !== undefined ? { sessionRef: body.sessionRef } : {}),
        ...(blob ? { blobBase64: Buffer.from(blob).toString("base64") } : {}),
      });
      if (r.status !== 200) throw coreError(r);
      const pin = PinnedClipSchema.parse(r.json);
      note(reg.app, "pin", pin.id);
      return pin;
    },
    async unpin(ctx: Ctx) {
      const reg = listOnly(appOf(ctx));
      const { pinnedId } = await readJson(ctx, JoltUnpinRequestSchema);
      const r = await coreCall("DELETE", `/v1/pins/${encodeURIComponent(pinnedId)}`);
      if (r.status !== 200) throw coreError(r);
      note(reg.app, "unpin", pinnedId);
      return { ok: true };
    },

    log: () => ({ entries: entries.map((e) => ({ ...e })) }),
    mode: () => ({ ...mode }),
    async setMode(ctx: Ctx) {
      const next = await readJson(ctx, z.object({ jolt: z.enum(["stub", "live"]).optional(), registration: z.enum(["auto", "prompt"]).optional() }).strict());
      mode = { jolt: next.jolt ?? mode.jolt, registration: next.registration ?? mode.registration };
      return { ...mode };
    },
    reset() {
      for (const id of [...queue.keys()]) close(id, { requestId: id, status: "cancelled" });
      for (const [id, p] of [...pending.entries()]) {
        pending.delete(id);
        p.done(false);
        events.emit({ type: "jolt.registration.closed", id });
      }
      tokens.clear();
      registry = [];
      entries = [];
      return { ok: true };
    },
  };

  /** T2's put: an Item, nothing written (stub mode). */
  const stubPut = (app: SourceApp, body: { name: string; scope: "local" | "shared"; folder?: string; sessionRef?: string }, data: Buffer): Item => {
    const at = new Date().toISOString();
    const path =
      body.scope === "shared" ? `${(body.folder ?? "").replace(/\/+$/, "")}/${body.name}`.replace(/^(?!\/)/, "/") : join(body.folder && isAbsolute(body.folder) ? body.folder : localRoot, body.name);
    return {
      id: "put-" + randomBytes(6).toString("hex"),
      scope: body.scope,
      name: body.name,
      kind: "file",
      mime: mimeOf(body.name),
      size: data.length,
      sha256: createHash("sha256").update(data).digest("hex"),
      path,
      sourceDevice: device.id,
      sourceApp: app,
      createdAt: at,
      modifiedAt: at,
      ...(body.scope === "shared" ? { version: 1 } : {}),
      trashed: false,
      tags: [],
      ...(body.sessionRef !== undefined ? { sessionRef: body.sessionRef } : {}),
      format: body.name.toLowerCase().endsWith(".jolt") ? "jolt" : "plain",
    };
  };

  const router = new Router()
    .add("GET", "/v1/status", async () => ({
      agentVersion: AGENT_VERSION,
      device: { ...device, lastSeen: new Date().toISOString() },
      tailnetUp: true,
      coreReachable: await probeCore(),
      enrolled,
      coreAddress: core.host,
    }))
    .add("GET", "/v1/enrol/code", () => {
      notEnrolled();
      return currentCode();
    })
    .add("POST", "/v1/enrol/code", () => {
      notEnrolled();
      const old = enrolCode?.code;
      do enrolCode = newCode();
      while (enrolCode.code === old);
      return enrolCode;
    })
    .add("POST", "/v1/enrol/test/enrolled", async (ctx) => {
      enrolled = (await readJson(ctx, EnrolTestRequestSchema)).enrolled;
      if (enrolled) enrolCode = null;
      return { enrolled };
    })
    .add("GET", "/v1/settings/clips", () => limits)
    .add("PUT", "/v1/settings/clips", async (ctx) => {
      limits = await readJson(ctx, ClipLimitsSchema);
      enforcing = true;
      enforce();
      return limits;
    })
    .add("DELETE", "/v1/settings/clips", () => {
      limits = { ...DEFAULT_CLIP_LIMITS };
      enforcing = false;
      return { ok: true };
    })
    .add("POST", "/v1/apps/register", (ctx) => jolt.register(ctx))
    .add("GET", "/v1/clips", (ctx) => {
      const query = check(ClipsQuerySchema, queryOf(ctx.url));
      let list = [...clips.values()].sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt));
      if (query.since) {
        const since = Date.parse(query.since);
        list = list.filter((c) => Date.parse(c.capturedAt) > since);
      }
      if (query.type) list = list.filter((c) => c.type === query.type);
      if (query.limit) list = list.slice(0, query.limit);
      return { clips: list };
    })
    .add("DELETE", "/v1/clips", () => {
      for (const id of [...clips.keys()]) {
        clips.delete(id);
        blobs.delete(id);
        events.emit({ type: "clip.deleted", id });
      }
      return { ok: true };
    })
    .add("GET", "/v1/clips/:id", (ctx) => {
      const c = clips.get(ctx.params.id!);
      if (!c) throw notFound(`No clip has the id ${ctx.params.id}.`);
      return c;
    })
    .add("GET", "/v1/clips/:id/blob", (ctx) => {
      const c = clips.get(ctx.params.id!);
      if (!c) throw notFound(`No clip has the id ${ctx.params.id}.`);
      // Refused before any blob lookup (SPEC "Security": a masked clip's content is never given out).
      if (c.filter.status !== "clean") throw forbidden("A masked or blocked clip has no content to give.", "clip_refused");
      const b = blobs.get(c.id);
      if (!b) throw notFound(`The clip ${c.id} has no blob.`);
      sendBytes(ctx, 200, b);
    })
    .add("DELETE", "/v1/clips/:id", (ctx) => {
      const id = ctx.params.id!;
      if (!clips.delete(id)) throw notFound(`No clip has the id ${id}.`);
      blobs.delete(id);
      events.emit({ type: "clip.deleted", id });
      return { ok: true };
    })
    .add("GET", "/v1/events", (ctx) => events.open(ctx))
    .add("GET", "/v1/local/roots", () => ({ roots: [{ id: "root-1", name: "This PC", path: localRoot }] }))
    .add("GET", "/v1/local/list", (ctx) => {
      const p = localPath(ctx.url.searchParams.get("path"));
      const st = statOr404(p);
      if (!st.isDirectory()) throw badRequest(`${p} is a file, not a folder.`);
      const items: Item[] = [];
      for (const e of readdirSync(p, { withFileTypes: true })) {
        const child = join(p, e.name);
        // A link is listed only when it stays under the root and out of the protected folders.
        if (!allowed(child) || !(e.isFile() || e.isDirectory() || e.isSymbolicLink())) continue;
        let st: Stats;
        try {
          st = statSync(child);
        } catch {
          continue; // a broken link
        }
        if (!(st.isFile() || st.isDirectory())) continue;
        items.push(localItem(child, st));
      }
      items.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "folder" ? -1 : 1));
      return { path: p, items };
    })
    .add("GET", "/v1/local/file", (ctx) => {
      const p = localPath(ctx.url.searchParams.get("path"));
      const st = statOr404(p);
      if (!st.isFile()) throw badRequest(`${p} is a folder.`);
      sendBytes(ctx, 200, readFileSync(p), { "content-type": mimeOf(p) });
    })
    .add("POST", "/v1/local/write", async (ctx) => {
      const body = await readJson(ctx, LocalWriteRequestSchema);
      const p = localPath(body.path);
      if (p === localRoot) throw forbidden("A Local root cannot be overwritten.");
      if (existsSync(p) && statSync(p).isDirectory()) throw badRequest(`${p} is a folder.`);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, Buffer.from(body.contentBase64, "base64"));
      events.emit({ type: "item.changed", path: p });
      return localItem(p, statSync(p));
    })
    .add("POST", "/v1/local/rename", async (ctx) => {
      const body = await readJson(ctx, LocalRenameRequestSchema);
      const p = localPath(body.path);
      if (p === localRoot) throw forbidden("A Local root cannot be renamed.");
      statOr404(p);
      const to = localPath(join(dirname(p), body.newName));
      if (existsSync(to)) throw new HttpError(409, "exists", `${to} already exists.`);
      if (holdsProtected(p)) throw forbidden(`${p} holds a protected folder.`);
      renameSync(p, to);
      events.emit({ type: "item.changed", path: to });
      return localItem(to, statSync(to));
    })
    .add("POST", "/v1/local/trash", async (ctx) => {
      const body = await readJson(ctx, LocalTrashRequestSchema);
      const p = localPath(body.path);
      if (p === localRoot || holdsProtected(p)) throw forbidden(`${p} cannot go to the Recycle Bin.`);
      statOr404(p);
      // The fake's Recycle Bin is inside its own (protected) data folder.
      mkdirSync(recycle, { recursive: true });
      renameSync(p, join(recycle, `${Date.now().toString(36)}-${basename(p)}`));
      events.emit({ type: "item.changed", path: p });
      return { ok: true };
    })
    // ---- the host-app contract (SPEC "Integration contract"): T2 stubs in stub mode, T8 live mode (jolt.ts below) ----
    .add("POST", "/v1/jolt/pick", (ctx) => jolt.pick(ctx, "pick"))
    .add("POST", "/v1/jolt/save", (ctx) => jolt.pick(ctx, "save"))
    .add("POST", "/v1/jolt/put", (ctx) => jolt.put(ctx))
    .add("GET", "/v1/jolt/list", (ctx) => jolt.list(ctx))
    .add("POST", "/v1/jolt/open", (ctx) => jolt.open(ctx))
    .add("POST", "/v1/jolt/pin", (ctx) => jolt.pin(ctx))
    .add("POST", "/v1/jolt/unpin", (ctx) => jolt.unpin(ctx))
    // T8, Jolt-facing (no token, loopback, A): the queue, its answers, registrations, the log, the test mode.
    .add("GET", "/v1/jolt/requests", () => jolt.requests())
    .add("GET", "/v1/jolt/requests/:id", (ctx) => jolt.request(ctx.params.id!))
    .add("POST", "/v1/jolt/requests/:id/result", (ctx) => jolt.answer(ctx))
    .add("POST", "/v1/jolt/requests/:id/save", (ctx) => jolt.saveTo(ctx))
    .add("GET", "/v1/apps/registrations", () => jolt.registrations())
    .add("POST", "/v1/apps/registrations/:id/approve", (ctx) => jolt.decide(ctx.params.id!, true))
    .add("POST", "/v1/apps/registrations/:id/deny", (ctx) => jolt.decide(ctx.params.id!, false))
    .add("GET", "/v1/jolt/log", () => jolt.log())
    .add("GET", "/v1/jolt/test/mode", () => jolt.mode())
    .add("PUT", "/v1/jolt/test/mode", (ctx) => jolt.setMode(ctx))
    .add("POST", "/v1/jolt/test/reset", () => jolt.reset())
    // R2-7: the "Netting offline" demo switch's control (test/R2-7-CONTRACT.md section 3); the real Agent never has it.
    .add("GET", "/v1/test/core-online", () => ({ online: !coreHeld }))
    .add("PUT", "/v1/test/core-online", async (ctx) => {
      const body = await readJson(ctx, CoreOnlineSchema);
      setCoreOnline(body.online);
      return { online: !coreHeld };
    })
    .add("GET", "/v1/settings/filter", () => filter)
    .add("PUT", "/v1/settings/filter", async (ctx) => {
      filter = await readJson(ctx, FilterSettingsSchema);
      return filter;
    })
    .prefix("/v1/core/", relay);

  const server = await serve({
    port: opts.port,
    router,
    headers: CORS,
    onOptions: (ctx) => {
      ctx.res.writeHead(204, {
        ...CORS,
        "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS",
        "access-control-allow-headers": "authorization, content-type, range",
        "access-control-max-age": "600",
      });
      ctx.res.end();
    },
    beforeStop: () => {
      unsubscribe();
      events.closeAll();
    },
  });
  running = true;
  subscribe();

  return {
    get url() {
      return server.url;
    },
    get port() {
      return server.port;
    },
    stop: () => server.stop(),
    async start() {
      await server.start();
      if (!running) {
        running = true;
        subscribe();
      }
    },
    capture(clip, blob) {
      const c = ClipSchema.parse(clip);
      clips.set(c.id, c);
      if (blob) blobs.set(c.id, blob);
      else blobs.delete(c.id);
      // The event is written on the next turn of the event loop, not inside the caller's own call: a test calls capture()
      // through Playwright's app.evaluate (the inspector), and socket writes made from inside that call could leave the
      // Electron main process's sockets unserved for seconds under load (ISSUES 22, A). Not dead code: removing it brings back
      // the parallel-run flakes of e2e-electron/t6-clipboard and t8-picker (ISSUES 22).
      setImmediate(() => events.emit({ type: "clip.captured", clip: c }));
      // T9: the limits apply to every capture once set (the dropped clips' clip.deleted follow the clip.captured).
      enforce();
      return c;
    },
    localRoot,
    dataDir,
  };
}

/** A fresh temp Local root with a few synthetic files. */
function seedRoot(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "jolt-fake-agent-")));
  for (const f of SEED_LOCAL_FILES) {
    const p = join(root, ...f.path);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, f.text);
  }
  return root;
}
