/* global setTimeout, clearTimeout, URL */
// S13 test fixture (Lydia): a small Node http server that implements the demo launcher's contract
// (tools/iron-demo/test/CONTRACT.md) with fake apps, for e2e-electron/s13-builds.spec.ts. No process is started.
//   createFakeLauncher({ apps: [{ name, port, path, web?, note?, version?, branch?, page?: string, buildMs?: number }] })
//   `page`: HTML that the app serves on its own port (127.0.0.1) while it is running (a real page for a <webview>).
//   .listen(port = 0, host = "127.0.0.1") -> port;  .close();  .requests: { method, url }[];  .setStatus(name, status)
import { createServer } from "node:http";

const LOOPBACK = /^(127\.0\.0\.1|localhost)(:\d+)?$/;

export function createFakeLauncher({ apps }) {
  const rows = new Map(apps.map((a) => [a.name, { ...a, status: "stopped", output: "", server: null, timers: [] }]));
  const requests = [];

  const view = (r) => ({
    name: r.name, folder: `products/${r.name}/app`, port: r.port, path: r.path ?? "/", node: "[pc-1]", web: r.web !== false, note: r.note ?? null,
    version: r.version ?? null, branch: r.branch ?? "development", running: r.status === "running", status: r.status, output: r.output,
  });
  const clear = (r) => {
    for (const t of r.timers) clearTimeout(t);
    r.timers = [];
  };
  async function stopServe(r) {
    const s = r.server;
    r.server = null;
    if (s) await new Promise((res) => (s.closeAllConnections?.(), s.close(() => res())));
  }
  async function serve(r) {
    if (r.page === undefined) return;
    r.server = createServer((req, res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(r.page);
    });
    await new Promise((res, rej) => (r.server.once("error", rej), r.server.listen(r.port, "127.0.0.1", res)));
  }
  function start(r) {
    if (r.status !== "stopped" && r.status !== "failed") return 200;
    r.status = "building";
    const step = r.buildMs ?? 150;
    r.timers.push(
      setTimeout(() => {
        r.status = "starting";
        r.timers.push(
          setTimeout(async () => {
            try {
              await serve(r);
              r.status = "running";
            } catch (e) {
              r.status = "failed";
              r.output = String(e);
            }
          }, step),
        );
      }, step),
    );
    return 202;
  }
  async function stop(r) {
    clear(r);
    await stopServe(r);
    r.status = "stopped";
  }

  const server = createServer(async (req, res) => {
    const send = (code, body) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const url = new URL(req.url ?? "/", "http://x");
    requests.push({ method: req.method ?? "GET", url: url.pathname });
    if (!LOOPBACK.test(req.headers.host ?? "")) return send(403, { error: "host must be loopback" });
    if (req.headers.origin && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.origin)) return send(403, { error: "origin must be loopback" });
    if (url.pathname === "/status") return req.method === "GET" ? send(200, { host: "127.0.0.1", apps: [...rows.values()].map(view) }) : send(405, { error: "method not allowed" });
    const m = /^\/apps\/([^/]+)\/(start|stop)$/.exec(url.pathname);
    if (!m) return send(404, { error: "not found" });
    const r = rows.get(decodeURIComponent(m[1]));
    if (!r) return send(404, { error: "unknown app" });
    if (req.method !== "POST") return send(405, { error: "method not allowed" });
    if (m[2] === "start") {
      if (r.web === false) return send(409, { error: `${r.name} has no web build` });
      const code = start(r);
      return send(code, { name: r.name, status: r.status });
    }
    await stop(r);
    return send(200, { name: r.name, status: "stopped" });
  });

  return {
    requests,
    setStatus(name, status) {
      rows.get(name).status = status;
    },
    listen: (port = 0, host = "127.0.0.1") => new Promise((res, rej) => (server.once("error", rej), server.listen(port, host, () => res(server.address().port)))),
    async close() {
      for (const r of rows.values()) {
        clear(r);
        await stopServe(r);
      }
      await new Promise((res) => (server.closeAllConnections?.(), server.close(() => res())));
    },
  };
}
