// SPDX-License-Identifier: AGPL-3.0-only
// T2: the fake Netting Agent (SPEC "Netting Agent", test/CONTRACT-TESTS.md part 3). Node http on 127.0.0.1, in memory,
// with a Local root in a temp folder. Every endpoint of the SPEC table: status (core probed live), apps/register (tokens),
// clips (blob refused for masked/blocked), events (SSE), local roots/list/file/write/rename/trash (protected folders never
// listed, 403 on direct access), the /v1/jolt/* host-app stubs (T8 fills them), settings/filter, and the core relay
// /v1/core/* (Jolt never calls core directly). Test controls: stop(), start() (same port, same data), capture(clip, blob?).
// Test code only: the Electron main process loads it only unpackaged with JOLT_FAKES=1 (src/native/shell.ts).
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, writeFileSync, existsSync, type Stats } from "node:fs";
import { request, type ClientRequest, type IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  AppRegisterRequestSchema,
  ClipSchema,
  ClipsQuerySchema,
  FilterSettingsSchema,
  JoltListQuerySchema,
  JoltOpenRequestSchema,
  JoltPutRequestSchema,
  LocalRenameRequestSchema,
  LocalTrashRequestSchema,
  LocalWriteRequestSchema,
  PickRequestSchema,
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
const CORE_PROBE_MS = 1000;
const RESUBSCRIBE_MS = 1000;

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
  const tokens = new Map<string, SourceApp>();
  let filter: FilterSettings = { denylist: [...DEFAULT_DENYLIST], extraPatterns: [] };
  const events = new SseHub();

  // ---- core: probe, relay and the event subscription ----

  /** One request to core on a fresh connection (no keep-alive, so a stopped core never leaves a dead socket behind). */
  const coreRequest = (method: string, path: string, headers: Record<string, string>, body?: Buffer, timeoutMs?: number) =>
    new Promise<{ status: number; headers: IncomingMessage["headers"]; body: Buffer }>((ok, fail) => {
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
    if (!running || sub) return;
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

  // ---- host apps ----

  const appOf = (ctx: Ctx): SourceApp => {
    const m = /^Bearer\s+(\S+)$/i.exec(ctx.req.headers.authorization ?? "");
    const app = m ? tokens.get(m[1]!) : undefined;
    if (!app) throw new HttpError(401, "unauthorized", "This call needs a registered app token (POST /v1/apps/register).");
    return app;
  };

  const router = new Router()
    .add("GET", "/v1/status", async () => ({
      agentVersion: AGENT_VERSION,
      device: { ...device, lastSeen: new Date().toISOString() },
      tailnetUp: true,
      coreReachable: await probeCore(),
    }))
    .add("POST", "/v1/apps/register", async (ctx) => {
      const { app } = await readJson(ctx, AppRegisterRequestSchema);
      // The real Agent asks the user in Jolt first (SPEC, A); the fake approves at once.
      const token = randomBytes(24).toString("hex");
      tokens.set(token, app);
      return { app, token };
    })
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
    // ---- the host-app contract (SPEC "Integration contract"); stubs until T8 ----
    .add("POST", "/v1/jolt/pick", async (ctx) => {
      appOf(ctx);
      const req = await readJson(ctx, PickRequestSchema);
      if (req.mode !== "pick") throw badRequest('mode must be "pick" here.');
      return { requestId: req.requestId, status: "cancelled" };
    })
    .add("POST", "/v1/jolt/save", async (ctx) => {
      appOf(ctx);
      const req = await readJson(ctx, PickRequestSchema);
      if (req.mode !== "save") throw badRequest('mode must be "save" here.');
      return { requestId: req.requestId, status: "cancelled" };
    })
    .add("POST", "/v1/jolt/put", async (ctx) => {
      const app = appOf(ctx);
      const body = await readJson(ctx, JoltPutRequestSchema);
      const data = Buffer.from(body.contentBase64, "base64");
      const at = new Date().toISOString();
      const path =
        body.scope === "shared" ? `${(body.folder ?? "").replace(/\/+$/, "")}/${body.name}`.replace(/^(?!\/)/, "/") : join(body.folder && isAbsolute(body.folder) ? body.folder : localRoot, body.name);
      const item: Item = {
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
      return item;
    })
    .add("GET", "/v1/jolt/list", (ctx) => {
      appOf(ctx);
      check(JoltListQuerySchema, queryOf(ctx.url));
      return { items: [] };
    })
    .add("POST", "/v1/jolt/open", async (ctx) => {
      appOf(ctx);
      await readJson(ctx, JoltOpenRequestSchema);
      return { ok: true };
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
      events.emit({ type: "clip.captured", clip: c });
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
