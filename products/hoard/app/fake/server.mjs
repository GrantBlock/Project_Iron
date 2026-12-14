// The fake Netting server (`pnpm fake`, and Playwright's webServer). Stands in for https://[netting-host] on
// localhost (ISSUES 3): the /api/v1 contract (packages/netting-api) from in-memory state through api.mjs (log, faults,
// auth, idempotency), /__fake/* for tests (routes/control.mjs), and the production build under /hoard/.
// Listens on HOARD_FAKE_PORT (default 4318) on the loopback addresses only (127.0.0.1 and ::1), so `localhost`
// and `<port-id>.ports.localhost` (the H7 port proxy, portproxy.mjs) reach it.
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { handleApi } from "./api.mjs";
import { handleDistill } from "./distill.mjs";
import { sendError } from "./http.mjs";
import { handlePort, handlePortUpgrade, portIdOfHost } from "./portproxy.mjs";
import { createRouter } from "./router.mjs";
import { apiRoutes, controlRoutes } from "./routes/index.mjs";
import { freshState } from "./state.mjs";
import { createStatic } from "./static.mjs";

export { FAKE_TOKEN, FAKE_PAIRING_CODE } from "./fixtures.mjs";

const BASE = "/hoard/";

/** Build the request handler (and the `upgrade` handler of the port proxy's WebSocket); exported so tests or later
 *  tasks can mount it in-process. */
export function createFake({ distDir = fileURLToPath(new URL("../dist", import.meta.url)) } = {}) {
  const ctx = { state: freshState() };
  const api = createRouter(apiRoutes, ctx);
  const control = createRouter(controlRoutes, ctx);
  const serveStatic = createStatic(distDir, BASE);
  /** @type {import("node:http").RequestListener} */
  const handler = async (req, res) => {
    // One request per connection (H5): Chromium silently re-sends a request whose *reused* keep-alive socket closes
    // before any answer, so a /__fake/drop would be seen twice by the network and once by the client. Closing after
    // each answer makes every drop reach the client's own retry logic exactly once.
    res.shouldKeepAlive = false;
    // H7: `<port-id>.ports.localhost` is the port proxy, before everything else.
    const portId = portIdOfHost(req.headers.host);
    if (portId) return handlePort(ctx, req, res, portId);
    const url = new URL(req.url ?? "/", "http://fake.invalid");
    if (url.pathname.startsWith("/api/")) return handleApi(ctx, api, req, res, url);
    if (await control(req, res, url)) return;
    // H13: the (fake) Distill build, before Hoard's static files and SPA fallback.
    if (handleDistill(ctx, req, res, url)) return;
    if (serveStatic(req, res, url)) return;
    if (url.pathname === "/") {
      res.writeHead(302, { location: BASE }).end();
      return;
    }
    sendError(res, 404, "not_found", `${req.method} ${url.pathname}`);
  };
  /** @param {import("node:http").IncomingMessage} req @param {import("node:stream").Duplex} socket @param {Buffer} head */
  const upgrade = (req, socket, head) => handlePortUpgrade(ctx, req, socket, head);
  return { ctx, handler, upgrade };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const port = Number(process.env.HOARD_FAKE_PORT ?? 4318);
  const { handler, upgrade } = createFake();
  let listening = 0;
  for (const host of ["127.0.0.1", "::1"]) {
    const server = createServer(handler);
    server.on("upgrade", upgrade);
    server.on("error", (e) => {
      // A box without IPv6 loopback still serves on 127.0.0.1.
      if (host === "::1" && (e.code === "EADDRNOTAVAIL" || e.code === "EAFNOSUPPORT")) return;
      console.error(`fake: ${host}:${port}: ${e.message}`);
      process.exit(1);
    });
    server.listen(port, host, () => {
      listening += 1;
      if (listening === 1) console.log(`fake Netting server on http://localhost:${port} (app at ${BASE})`);
    });
  }
}
