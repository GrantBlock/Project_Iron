// H13: a fake Distill web build under /hoard/distill/ (Distill T13 is not built yet). Served before the /hoard/
// static and SPA fallback, so a missing build is a real 404, never Hoard's index.html.
//   POST /__fake/distill { installed: boolean } -> { ok: true }   (default after reset: installed)
//   GET  /__fake/distill-log -> { requests: [{ n, method, url, status, headers }] }   every request under /hoard/distill/
// `/hoard/distill` (no slash) is Hoard's own client route for the Distill screen, so it is left to the SPA fallback.
import { httpError } from "./http.mjs";

export const DISTILL_PREFIX = "/hoard/distill/";

const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Distill (fake build)</title>
<style>html,body{margin:0;height:100%;font:16px/1.4 system-ui,sans-serif;background:#fafaf8;color:#1a1a1a}main{padding:24px}</style>
</head>
<body>
<main>
<h1 id="distill-marker">Distill fake build</h1>
<p>Stands in for Distill's web build in Hoard's tests.</p>
</main>
</body>
</html>
`;

const INDEX = new Set([DISTILL_PREFIX, `${DISTILL_PREFIX}index.html`]);

/** @returns {boolean} true when it answered (any request under /hoard/distill/) */
export function handleDistill(ctx, req, res, url) {
  if (!url.pathname.startsWith(DISTILL_PREFIX)) return false;
  const rt = ctx.state.rt;
  const entry = { n: rt.distillLog.length + 1, method: req.method ?? "GET", url: url.pathname + url.search, status: null, headers: { ...req.headers } };
  rt.distillLog.push(entry);
  const send = (status, headers, body) => {
    entry.status = status;
    res.writeHead(status, { "cache-control": "no-store", ...headers });
    res.end(req.method === "HEAD" ? undefined : body);
  };
  if (req.method !== "GET" && req.method !== "HEAD") return send(405, { "content-type": "text/plain; charset=utf-8", allow: "GET, HEAD" }, "method not allowed\n"), true;
  if (!rt.distillInstalled || !INDEX.has(url.pathname)) return send(404, { "content-type": "text/plain; charset=utf-8" }, "not found\n"), true;
  send(200, { "content-type": "text/html; charset=utf-8", "content-length": String(Buffer.byteLength(PAGE)) }, PAGE);
  return true;
}

/** @type {import("./router.mjs").Route[]} */
export const distillControlRoutes = [
  {
    method: "POST",
    path: "/__fake/distill",
    handle: async ({ state, json, body }) => {
      const b = (await body()) ?? {};
      if (typeof b.installed !== "boolean") throw httpError(400, "bad_request", "installed must be a boolean");
      state.rt.distillInstalled = b.installed;
      json(200, { ok: true });
    },
  },
  { method: "GET", path: "/__fake/distill-log", handle: ({ state, json }) => json(200, { requests: state.rt.distillLog }) },
];
