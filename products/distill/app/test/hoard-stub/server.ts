// SPDX-License-Identifier: AGPL-3.0-only
// The Hoard stub (T13, Lydia): a tiny node server that plays the part of Hoard's origin in the web build's tests. It serves a built Distill web build under `/hoard/distill/`
// (as Netting will, same origin as Hoard), and two Hoard-like pages: `/hoard/frame.html` (frames Distill in a same-origin iframe as Hoard's Distill screen does, answers
// Distill's token request) and `/hoard/mount.html` (mounts Distill with the mount API, `mount.js` of the build). It plants Hoard's own storage (IndexedDB `hoard`, localStorage
// `hoard.theme`) so a test can prove Distill left it alone. Real Hoard does the real mount (O18); `products/hoard/` is never edited. Contract: test/T13-CONTRACT.md "The Hoard stub".
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const MIME: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".map": "application/json", ".txt": "text/plain" };

export interface StubRequest { n: number; method: string; url: string; status: number; /** Header `Authorization` was present. */ auth: boolean; /** Header `Cookie` was present. */ cookie: boolean }
export interface HoardStub {
  /** `http://127.0.0.1:<port>` */
  url: string;
  port: number;
  /** Every request, oldest first (the Hoard pages and the build). */
  requests(): StubRequest[];
  clear(): void;
  stop(): Promise<void>;
}
export interface StubOptions {
  /** The built web build (a folder with index.html and web.html). */
  distDir: string;
  /** The fake Netting host the pages hand to Distill. `url` is the API base (with /v1), as `FakeNetting.url`. */
  netting: { url: string; token: string };
}

export async function startHoardStub(o: StubOptions): Promise<HoardStub> {
  const log: StubRequest[] = [];
  const dist = normalize(o.distDir);
  const page = (name: string, q: URLSearchParams) =>
    readFileSync(join(here, name), "utf8").replace("__CONFIG__", JSON.stringify({ nettingUrl: o.netting.url, token: q.get("token") ?? o.netting.token, answer: q.get("answer") !== "0", allow: q.get("allow") ?? "", unmountOnNavigate: q.get("unmountOnNavigate") === "1", removeOnNavigate: q.get("removeOnNavigate") === "1", theme: q.get("theme") ?? "light", distillBase: q.get("distill") ?? "/hoard/distill/", bad: q.get("bad") ?? null }));
  const server: Server = createServer((req: IncomingMessage, res) => {
    const u = new URL(req.url ?? "/", "http://stub.invalid");
    const entry: StubRequest = { n: log.length + 1, method: req.method ?? "GET", url: u.pathname + u.search, status: 0, auth: !!req.headers.authorization, cookie: !!req.headers.cookie };
    log.push(entry);
    const send = (status: number, type: string, body: Buffer | string) => {
      entry.status = status;
      res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
      res.end(req.method === "HEAD" ? undefined : body);
    };
    if (req.method !== "GET" && req.method !== "HEAD") return send(405, "text/plain", "method not allowed\n");
    if (u.pathname === "/hoard/" || u.pathname === "/hoard/frame.html") return send(200, MIME[".html"]!, page("frame.html", u.searchParams));
    if (u.pathname === "/hoard/mount.html") return send(200, MIME[".html"]!, page("mount.html", u.searchParams));
    if (u.pathname.startsWith("/hoard/distill/")) {
      const rel = normalize(decodeURIComponent(u.pathname.slice("/hoard/distill/".length))).replace(/^([/\\])+/, "");
      const file = join(dist, rel === "" || rel === "." ? "index.html" : rel);
      if (!file.startsWith(dist) || !existsSync(file) || !statSync(file).isFile()) return send(404, "text/plain", "not found\n");
      return send(200, MIME[extname(file)] ?? "application/octet-stream", readFileSync(file));
    }
    send(404, "text/plain", "not found\n");
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const port = (server.address() as { port: number }).port;
  return {
    url: `http://127.0.0.1:${port}`,
    port,
    requests: () => log.map((r) => ({ ...r })),
    clear: () => void log.splice(0),
    stop: () => new Promise<void>((ok) => { server.close(() => ok()); server.closeAllConnections(); }),
  };
}
