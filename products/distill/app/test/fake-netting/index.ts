// SPDX-License-Identifier: AGPL-3.0-only
// Fake Netting server for tests and `pnpm dev:fake` (node:http only, localhost, free port). Contract: test/T3-CONTRACT.md.
import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { Socket } from "node:net";
import { fakeAiText, streamFakeAi, type FakeAiBody, type FakeAiRequest } from "../fake-ai";
import { FAKE_MODEL, fakeTranscript, transcriptPathOf } from "../fake-transcribe";
import { BASE_PATH, CLIENT_HEADER, STALE_STATUS, mkdirRequest, moveRequest, restoreRequest, type ChangeEvent } from "../../src/netting/contract";

export interface FakeNetting {
  url: string;
  port: number;
  token: string;
  stop(): Promise<void>;
  setOffline(offline: boolean): void;
  /** T8 round 2 (additive): a half-open connection. While on, requests are accepted and never answered (the socket stays open); turning it off drops the hung ones. */
  setHang(hang: boolean): void;
  /** T14 (additive): `stop()` closed the server; `start()` listens again on the same port with the same files, revisions and log (a host that was switched off and on). */
  start(): Promise<void>;
  /** T14 (additive): every request is answered `ms` milliseconds late (a slow host); 0 turns it off. Streams already open are not slowed. */
  setDelay(ms: number): void;
  /** T8: `opts.pc` names the device that wrote it (the test plays another PC); default none. */
  seed(path: string, content: string | Uint8Array, opts?: { pc?: string }): string;
  externalWrite(path: string, content: string | Uint8Array, opts?: { pc?: string }): string;
  externalDelete(path: string): void;
  read(path: string): Uint8Array | null;
  rev(path: string): string | null;
  list(prefix: string): string[];
  cursor(): number;
  /** T8: every write-type request that reached the host (PUT, DELETE, POST), oldest first, with its status. Not cleared by `stop`. */
  writes(): HostWrite[];
  clearWrites(): void;
  /** T8: the device name of the last writer of `path` (header `X-Distill-PC`, or `opts.pc` of an external write); null if unknown. */
  lastPC(path: string): string | null;
  /** T9 (additive): the clips `GET /jolt/clips` lists, newest first as given. */
  setClips(clips: FakeClip[]): void;
  /** T9 (additive): true = the host drops clips flagged `secret` itself (the real host does, SPEC "Integrations"); false (default) = it lists them anyway, flagged, so a test can prove that Distill drops them too (defence in depth, A). */
  setHostFiltersSecrets(on: boolean): void;
  /** T9 (additive): the Frag sessions `GET /frag/sessions` and `GET /frag/sessions/{id}` serve. */
  setFragSessions(sessions: FakeFragSession[]): void;
  /** T9 (additive): every request to `/jolt/clips`, `/frag/sessions` and `/frag/sessions/{id}`, oldest first. Not cleared by `stop`. */
  coreRequests(): CoreRequest[];
  clearCoreRequests(): void;
  /** T10 (additive): every `POST /ai/run` the core got, oldest first (body, the Bearer token as `credential`). Not cleared by `stop`. */
  aiRequests(): FakeAiRequest[];
  clearAiRequests(): void;
  /** T10 (additive): `POST /ai/run` answers this status and no text (the AI service on the host failed); 0 = normal. */
  setAiStatus(status: number): void;
  /** T10 (additive): `POST /ai/run` answers `ms` late. */
  setAiDelay(ms: number): void;
  /** T10 review r1 (additive): `POST /ai/run` answers this redirect (default 302) to `location`; null = normal. */
  setAiRedirect(location: string | null, status?: 301 | 302 | 303 | 307 | 308): void;
  /** T16 (additive): the model `GET /transcribe/status` reports (default "parakeet-tdt-0.6b-v3"); null = no model installed (`POST /transcribe` then answers 409). */
  setTranscribeModel(model: string | null): void;
  /** T16 (additive): how long a job stays queued and then running before it is done, in ms each (default 150). */
  setJobStepMs(ms: number): void;
  /** T16 (additive): the next job ends `failed` instead of `done`. */
  failNextJob(): void;
  /** T16 (additive): every request to `/transcribe*` and `/jobs/*`, oldest first. Not cleared by `stop`. */
  transcribeRequests(): { method: string; route: string; body: unknown }[];
  clearTranscribeRequests(): void;
  /** T16 (additive): the jobs as the host holds them. */
  jobs(): { id: string; path: string; state: "queued" | "running" | "done" | "failed"; transcriptPath?: string }[];
}

/** T9 (Lydia): a clip as the fake core's `GET /jolt/clips` lists it (test/T9-CONTRACT.md "Fake core routes"). `secret: true` = Jolt flagged it. */
export interface FakeClip {
  id: string;
  kind: "text" | "markdown" | "code" | "image";
  /** Text of a text, markdown or code clip; the caption of an image clip. */
  text?: string;
  /** An image clip's type and bytes (base64). */
  mime?: string;
  dataBase64?: string;
  /** Which app copied it and on which device (invented names). */
  app: string;
  device: string;
  /** ISO time. */
  createdAt: string;
  secret?: true;
}
/** T9 (Lydia): a Frag session as `GET /frag/sessions/{id}` returns it (the list returns the same without `summary` and with `shots` as a count). */
export interface FakeFragSession {
  id: string;
  title: string;
  startedAt: string;
  endedAt?: string;
  device: string;
  summary: string;
  shots: { id: string; name: string; mime: string; dataBase64: string }[];
}
/** T9 (Lydia): one request to a T9 core route. */
export interface CoreRequest { method: string; route: string; query: string; auth: boolean }

/** T8 (Lydia): one write-type request as the host saw it. `at` is Date.now() when the host handled it. */
export interface HostWrite {
  seq: number;
  at: number;
  method: "PUT" | "DELETE" | "POST";
  path: string;
  ifMatch: string | null;
  ifNoneMatch: string | null;
  /** Header `X-Distill-PC` (the sender's device name), null if the sender sent none. */
  pc: string | null;
  status: number;
}

/** T8 (A): the device-name header the app sends on every request (next to X-Distill-Client). */
export const PC_HEADER = "X-Distill-PC";

const toBytes = (c: string | Uint8Array) => (typeof c === "string" ? new TextEncoder().encode(c) : new Uint8Array(c));
const clean = (p: string) => p.split("/").filter((s) => s && s !== ".").join("/");
const bad = (p: string) => p.split("/").includes("..");
const assetsOf = (p: string) => p.replace(/\.md$/i, "") + ".assets";
const parentOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");

export async function startFakeNetting(opts: { token?: string } = {}): Promise<FakeNetting> {
  const token = opts.token ?? randomBytes(16).toString("hex");
  const files = new Map<string, { bytes: Uint8Array; rev: string; pc?: string }>();
  const writeLog: HostWrite[] = [];
  const dirs = new Set<string>();
  const trashMeta = new Map<string, { originalPath: string; deletedAt: string; root: string }>();
  const events: ChangeEvent[] = [];
  const streams = new Set<{ res: ServerResponse; paths: string }>();
  const sockets = new Set<Socket>();
  let offline = false;
  let hang = false;
  let delayMs = 0;
  const hung = new Set<ServerResponse>();
  let clips: FakeClip[] = [];
  let hostFilters = false;
  let frag: FakeFragSession[] = [];
  const coreLog: CoreRequest[] = [];
  const aiLog: FakeAiRequest[] = [];
  let aiStatus = 0;
  let aiDelay = 0;
  let aiRedirect: { location: string; status: number } | null = null;
  let tModel: string | null = FAKE_MODEL;
  let stepMs = 150;
  let failNext = false;
  const tLog: { method: string; route: string; body: unknown }[] = [];
  const jobsMap = new Map<string, { id: string; path: string; state: "queued" | "running" | "done" | "failed"; transcriptPath?: string; fail: boolean }>();
  let revN = 0;
  const newRev = () => `r${++revN}-${randomBytes(3).toString("hex")}`;

  const emit = (type: ChangeEvent["type"], path: string, client?: string) => {
    const ev: ChangeEvent = { cursor: events.length + 1, type, path, rev: files.get(path)?.rev, client, ...(files.get(path)?.pc ? { pc: files.get(path)?.pc } : {}) } as ChangeEvent;
    events.push(ev);
    for (const s of streams) if (match(ev.path, s.paths)) send(s.res, ev);
  };
  const match = (p: string, paths: string) => !paths || paths.split(",").some((r) => p === r || p.startsWith(clean(r) + "/"));
  const send = (res: ServerResponse, ev: ChangeEvent) => res.write(`id: ${ev.cursor}\ndata: ${JSON.stringify(ev)}\n\n`);
  const put = (path: string, bytes: Uint8Array, client?: string, pc?: string) => {
    const existed = files.has(path);
    const rev = newRev();
    files.set(path, { bytes, rev, ...(pc ? { pc } : {}) });
    emit(existed ? "change" : "create", path, client);
    return rev;
  };
  const isDir = (p: string) => !p || dirs.has(p) || [...files.keys()].some((f) => f.startsWith(p + "/"));
  /** Move a file and every file/dir under `<from>.assets` style prefix. */
  const moveTree = (from: string, to: string, client?: string) => {
    for (const [k, v] of [...files]) {
      if (k === from || k.startsWith(from + "/")) {
        const nk = to + k.slice(from.length);
        files.delete(k);
        emit("delete", k, client);
        files.set(nk, v);
        emit("create", nk, client);
      }
    }
    for (const d of [...dirs]) if (d === from || d.startsWith(from + "/")) {
      dirs.delete(d);
      dirs.add(to + d.slice(from.length));
    }
  };
  const exists = (p: string) => files.has(p) || isDir(p);

  const body = (req: IncomingMessage) =>
    new Promise<Uint8Array>((resolve, reject) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => resolve(new Uint8Array(Buffer.concat(chunks))));
      req.on("error", reject);
    });
  const json = (res: ServerResponse, status: number, obj: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(obj));
  };
  const jsonBody = async (req: IncomingMessage) => JSON.parse(new TextDecoder().decode(await body(req))) as unknown;

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    // T13 (additive): the web build calls the host from a page of another origin, so every answer carries CORS headers and a preflight is answered before the token check.
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Expose-Headers", "*");
    if (req.method === "OPTIONS") {
      res.writeHead(204, { "Access-Control-Allow-Methods": "GET, PUT, POST, DELETE, OPTIONS", "Access-Control-Allow-Headers": String(req.headers["access-control-request-headers"] ?? "*"), "Access-Control-Max-Age": "600" });
      res.end();
      return;
    }
    if (req.headers.authorization !== `Bearer ${token}`) return json(res, 401, { error: "unauthorized" });
    const u = new URL(req.url ?? "/", "http://127.0.0.1");
    if (!u.pathname.startsWith(BASE_PATH + "/")) return json(res, 404, { error: "not found" });
    const route = u.pathname.slice(BASE_PATH.length);
    const client = typeof req.headers[CLIENT_HEADER.toLowerCase()] === "string" ? (req.headers[CLIENT_HEADER.toLowerCase()] as string) : undefined;
    const method = req.method ?? "GET";
    const pcHeader = req.headers[PC_HEADER.toLowerCase()];
    const pc = typeof pcHeader === "string" && pcHeader ? pcHeader : undefined;
    const ifMatchRaw = req.headers["if-match"];
    const ifNoneRaw = req.headers["if-none-match"];
    const logWrite = (status: number, path: string) => {
      if (method === "GET") return;
      writeLog.push({
        seq: writeLog.length + 1,
        at: Date.now(),
        method: method as HostWrite["method"],
        path,
        ifMatch: typeof ifMatchRaw === "string" ? ifMatchRaw.replace(/^W\//, "").replace(/"/g, "") : null,
        ifNoneMatch: typeof ifNoneRaw === "string" ? ifNoneRaw : null,
        pc: pc ?? null,
        status,
      });
    };

    if ((route === "/transcribe/status" || route === "/transcribe" || route.startsWith("/jobs/")) && (method === "GET" || method === "POST")) {
      const parsed: unknown = method === "POST" ? await jsonBody(req).catch(() => null) : null;
      tLog.push({ method, route, body: parsed });
      if (route === "/transcribe/status" && method === "GET") return json(res, 200, { model: tModel });
      if (route === "/transcribe" && method === "POST") {
        const path = clean(String((parsed as { path?: unknown } | null)?.path ?? ""));
        if (!tModel) return json(res, 409, { error: "no-model" });
        if (!path || !files.has(path)) return json(res, 404, { error: "not-found" });
        const job = { id: `job-${jobsMap.size + 1}-${randomBytes(2).toString("hex")}`, path, state: "queued" as "queued" | "running" | "done" | "failed", transcriptPath: undefined as string | undefined, fail: failNext };
        failNext = false;
        jobsMap.set(job.id, job);
        const t1 = setTimeout(() => void (job.state = "running"), stepMs);
        const t2 = setTimeout(() => {
          if (job.fail) return void (job.state = "failed");
          const tp = transcriptPathOf(path);
          put(tp, toBytes(fakeTranscript(path)));
          job.state = "done";
          job.transcriptPath = tp;
          const ev = { cursor: events.length + 1, type: "transcript.done", path, transcriptPath: tp } as unknown as ChangeEvent;
          events.push(ev);
          for (const s of streams) if (match(path, s.paths)) send(s.res, ev);
        }, 2 * stepMs);
        t1.unref();
        t2.unref();
        return json(res, 200, { jobId: job.id });
      }
      if (route.startsWith("/jobs/") && method === "GET") {
        const j = jobsMap.get(decodeURIComponent(route.slice("/jobs/".length)));
        return j ? json(res, 200, { id: j.id, state: j.state, path: j.path, ...(j.transcriptPath ? { transcriptPath: j.transcriptPath } : {}) }) : json(res, 404, { error: "not-found" });
      }
    }
    if (route === "/ai/run" && method === "POST") {
      const parsed: unknown = await jsonBody(req).catch(() => null);
      aiLog.push({ seq: aiLog.length + 1, body: parsed, credential: token, at: Date.now() });
      if (aiDelay) await new Promise((r) => setTimeout(r, aiDelay));
      if (aiRedirect) {
        res.writeHead(aiRedirect.status, { Location: aiRedirect.location }).end();
        return;
      }
      if (aiStatus) return json(res, aiStatus, { error: "ai failed" });
      await streamFakeAi(res, fakeAiText(parsed as FakeAiBody));
      return;
    }
    if ((route === "/jolt/clips" || route === "/frag/sessions" || route.startsWith("/frag/sessions/")) && method === "GET") {
      coreLog.push({ method, route, query: u.search.replace(/^\?/, ""), auth: true });
      if (route === "/jolt/clips") {
        const n = Number(u.searchParams.get("limit") ?? "50");
        const list = (hostFilters ? clips.filter((c) => !c.secret) : clips).slice(0, Number.isFinite(n) && n > 0 ? n : 50);
        return json(res, 200, { clips: list });
      }
      if (route === "/frag/sessions") {
        return json(res, 200, { sessions: frag.map((s) => ({ id: s.id, title: s.title, startedAt: s.startedAt, ...(s.endedAt ? { endedAt: s.endedAt } : {}), device: s.device, shots: s.shots.length })) });
      }
      const id = decodeURIComponent(route.slice("/frag/sessions/".length));
      const found = frag.find((s) => s.id === id);
      return found ? json(res, 200, found) : json(res, 404, { error: "not found" });
    }
    if (route === "/changes" && method === "GET") {
      const paths = u.searchParams.get("paths") ?? "";
      const sinceRaw = u.searchParams.get("since");
      const since = sinceRaw === null || sinceRaw === "" ? events.length : Number(sinceRaw);
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
      res.write(`event: ready\ndata: ${JSON.stringify({ cursor: events.length })}\n\n`);
      for (const ev of events) if (ev.cursor > since && match(ev.path, paths)) send(res, ev);
      const s = { res, paths };
      streams.add(s);
      req.on("close", () => streams.delete(s));
      return;
    }
    if (route === "/files" && method === "GET") {
      const dir = clean(u.searchParams.get("path") ?? "");
      if (bad(dir)) return json(res, 400, { error: "bad-path" });
      if (dir && !isDir(dir)) return json(res, files.has(dir) ? 400 : 404, { error: "not found" });
      const seen = new Map<string, { name: string; path: string; kind: "file" | "dir"; rev?: string }>();
      const pre = dir ? dir + "/" : "";
      for (const [k, v] of files) if (k.startsWith(pre)) {
        const rest = k.slice(pre.length);
        const name = rest.split("/")[0];
        if (rest.includes("/")) seen.set(name, { name, path: pre + name, kind: "dir" });
        else seen.set(name, { name, path: k, kind: "file", rev: v.rev });
      }
      for (const d of dirs) if (d.startsWith(pre) && d.length > pre.length) {
        const name = d.slice(pre.length).split("/")[0];
        if (!seen.has(name)) seen.set(name, { name, path: pre + name, kind: "dir" });
      }
      return json(res, 200, { entries: [...seen.values()] });
    }
    if (route === "/files/move" && method === "POST") {
      const r = moveRequest.safeParse(await jsonBody(req));
      if (!r.success) return json(res, 400, { error: "invalid" });
      const from = clean(r.data.from);
      const to = clean(r.data.to);
      if (bad(from) || bad(to)) return json(res, 400, { error: "bad-path" });
      if (!files.has(from)) return json(res, 404, { error: "not found" });
      const hasAssets = from.endsWith(".md") && isDir(assetsOf(from));
      if (exists(to) || (hasAssets && exists(assetsOf(to)))) return json(res, STALE_STATUS, { error: "exists" });
      moveTree(from, to, client);
      if (hasAssets) moveTree(assetsOf(from), assetsOf(to), client);
      logWrite(200, from);
      return json(res, 200, { path: to });
    }
    if (route === "/files/mkdir" && method === "POST") {
      const r = mkdirRequest.safeParse(await jsonBody(req));
      if (!r.success || bad(r.data.path)) return json(res, 400, { error: "invalid" });
      const p = clean(r.data.path);
      for (let d = p; d; d = parentOf(d)) dirs.add(d);
      return json(res, 200, { path: p });
    }
    if (route === "/files/restore" && method === "POST") {
      const r = restoreRequest.safeParse(await jsonBody(req));
      if (!r.success) return json(res, 400, { error: "invalid" });
      const t = clean(r.data.trashPath);
      const meta = trashMeta.get(t);
      if (!meta || !files.has(t)) return json(res, 404, { error: "not found" });
      const hasAssets = isDir(assetsOf(t));
      if (exists(meta.originalPath) || (hasAssets && exists(assetsOf(meta.originalPath)))) return json(res, STALE_STATUS, { error: "exists" });
      moveTree(t, meta.originalPath, client);
      if (hasAssets) moveTree(assetsOf(t), assetsOf(meta.originalPath), client);
      trashMeta.delete(t);
      return json(res, 200, { path: meta.originalPath });
    }
    if (route === "/trash" && method === "GET") {
      const root = clean(u.searchParams.get("root") ?? "");
      const entries = [...trashMeta].filter(([, m]) => m.root === root).map(([trashPath, m]) => ({ trashPath, originalPath: m.originalPath, deletedAt: m.deletedAt }));
      return json(res, 200, { entries });
    }
    if (route.startsWith("/files/")) {
      const path = clean(decodeURIComponent(route.slice("/files/".length)));
      if (!path || bad(path)) return json(res, 400, { error: "bad-path" });
      if (method === "GET") {
        const f = files.get(path);
        if (!f) return json(res, 404, { error: "not found" });
        res.writeHead(200, { "Content-Type": "application/octet-stream", ETag: `"${f.rev}"`, ...(f.pc ? { [PC_HEADER]: f.pc } : {}) });
        return res.end(Buffer.from(f.bytes));
      }
      if (method === "PUT") {
        const bytes = await body(req);
        const cur = files.get(path);
        if (req.headers["if-none-match"] === "*") {
          if (cur || isDir(path)) {
            logWrite(STALE_STATUS, path);
            return json(res, STALE_STATUS, { rev: cur?.rev ?? "", ...(cur?.pc ? { pc: cur.pc } : {}) });
          }
        } else {
          const ifMatch = String(req.headers["if-match"] ?? "").replace(/^W\//, "").replace(/"/g, "");
          if (!cur) {
            logWrite(404, path);
            return json(res, 404, { error: "not found" });
          }
          if (ifMatch !== cur.rev) {
            logWrite(STALE_STATUS, path);
            return json(res, STALE_STATUS, { rev: cur.rev, ...(cur.pc ? { pc: cur.pc } : {}) });
          }
        }
        const newRevision = put(path, bytes, client, pc);
        logWrite(200, path);
        return json(res, 200, { rev: newRevision });
      }
      if (method === "DELETE") {
        const root = clean(u.searchParams.get("root") ?? "");
        const date = u.searchParams.get("date") ?? new Date().toISOString().slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json(res, 400, { error: "invalid" });
        if (!files.has(path)) return json(res, 404, { error: "not found" });
        const rel = root && path.startsWith(root + "/") ? path.slice(root.length + 1) : path;
        const base = root ? `${root}/.distill/trash/${date}` : `.distill/trash/${date}`;
        // T4 (contract, Planner-approved): a copy of the same path already in that day's trash numbers this one
        // (" 2", " 3" …, the `.assets/` follows it), as the Local store does; never `exists`.
        const numbered = (n: number) => (/\.md$/i.test(rel) ? `${rel.replace(/\.md$/i, "")} ${n}${rel.slice(-3)}` : `${rel} ${n}`);
        let trashPath = `${base}/${rel}`;
        for (let n = 2; exists(trashPath) || exists(assetsOf(trashPath)) || trashMeta.has(trashPath); n++) trashPath = `${base}/${numbered(n)}`;
        const hasAssets = path.endsWith(".md") && isDir(assetsOf(path));
        moveTree(path, trashPath, client);
        if (hasAssets) moveTree(assetsOf(path), assetsOf(trashPath), client);
        trashMeta.set(trashPath, { originalPath: path, deletedAt: new Date(`${date}T00:00:00Z`).toISOString(), root });
        logWrite(200, path);
        return json(res, 200, { trashPath });
      }
    }
    return json(res, 404, { error: "not found" });
  };

  const server = createServer((req, res) => {
    if (hang) {
      hung.add(res);
      res.on("close", () => hung.delete(res));
      return;
    }
    (delayMs > 0 ? new Promise<void>((r) => setTimeout(r, delayMs)) : Promise.resolve()).then(() => handle(req, res)).catch(() => {
      if (!res.headersSent) json(res, 500, { error: "server" });
      else res.end();
    });
  });
  server.on("connection", (s) => {
    if (offline) {
      s.destroy();
      return;
    }
    sockets.add(s);
    s.on("close", () => sockets.delete(s));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  const killAll = () => {
    for (const s of streams) s.res.destroy();
    streams.clear();
    for (const s of sockets) s.destroy();
    sockets.clear();
  };

  return {
    url: `http://127.0.0.1:${port}${BASE_PATH}`,
    port,
    token,
    stop: () =>
      new Promise<void>((r) => {
        killAll();
        server.close(() => r());
      }),
    start: () =>
      new Promise<void>((r) => {
        if (server.listening) return r();
        server.listen(port, "127.0.0.1", () => r());
      }),
    setDelay(ms) {
      delayMs = Math.max(0, ms);
    },
    setOffline(o) {
      offline = o;
      if (o) killAll();
    },
    setHang(h) {
      hang = h;
      if (!h) {
        for (const r of [...hung]) r.destroy();
        hung.clear();
      }
    },
    seed: (path, content, opts) => put(clean(path), toBytes(content), undefined, opts?.pc),
    externalWrite: (path, content, opts) => put(clean(path), toBytes(content), undefined, opts?.pc),
    writes: () => writeLog.map((w) => ({ ...w })),
    clearWrites: () => void writeLog.splice(0),
    setClips(list) {
      clips = JSON.parse(JSON.stringify(list)) as FakeClip[];
    },
    setHostFiltersSecrets(on) {
      hostFilters = on;
    },
    setFragSessions(list) {
      frag = JSON.parse(JSON.stringify(list)) as FakeFragSession[];
    },
    coreRequests: () => coreLog.map((r) => ({ ...r })),
    clearCoreRequests: () => void coreLog.splice(0),
    aiRequests: () => aiLog.map((r) => ({ ...r })),
    clearAiRequests: () => void aiLog.splice(0),
    setAiStatus(s) {
      aiStatus = s;
    },
    setAiDelay(ms) {
      aiDelay = ms;
    },
    setTranscribeModel(m) {
      tModel = m;
    },
    setJobStepMs(ms) {
      stepMs = ms;
    },
    failNextJob() {
      failNext = true;
    },
    transcribeRequests: () => tLog.map((r) => ({ ...r })),
    clearTranscribeRequests: () => void tLog.splice(0),
    jobs: () => [...jobsMap.values()].map((j) => ({ id: j.id, path: j.path, state: j.state, ...(j.transcriptPath ? { transcriptPath: j.transcriptPath } : {}) })),
    setAiRedirect(location, status = 302) {
      aiRedirect = location === null ? null : { location, status };
    },
    lastPC: (path) => files.get(clean(path))?.pc ?? null,
    externalDelete(path) {
      const p = clean(path);
      if (files.delete(p)) emit("delete", p);
    },
    read: (path) => files.get(clean(path))?.bytes ?? null,
    rev: (path) => files.get(clean(path))?.rev ?? null,
    list: (prefix) => [...files.keys()].filter((k) => k.startsWith(prefix)).sort(),
    cursor: () => events.length,
  };
}
