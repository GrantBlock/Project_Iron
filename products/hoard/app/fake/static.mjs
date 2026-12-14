// Serves the production build (dist/) under /hoard/. Unknown /hoard/* paths fall back to index.html (client routes).
import { createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

/** @param {string} distDir @param {string} base e.g. "/hoard/" */
export function createStatic(distDir, base) {
  const root = normalize(distDir);
  const send = (res, file, method) => {
    const type = TYPES[extname(file)] ?? "application/octet-stream";
    const name = file.slice(root.length);
    // Hashed build assets can be cached for good; everything else (index.html, sw.js, manifest) is revalidated.
    const cache = name.startsWith(`${sep}assets${sep}`) ? "public, max-age=31536000, immutable" : "no-cache";
    res.writeHead(200, { "content-type": type, "content-length": statSync(file).size, "cache-control": cache });
    if (method === "HEAD") return res.end();
    createReadStream(file).pipe(res);
  };
  /** @returns {boolean} true when it answered */
  return function serveStatic(req, res, url) {
    if (url.pathname === base.slice(0, -1)) {
      res.writeHead(301, { location: base }).end();
      return true;
    }
    if (!url.pathname.startsWith(base)) return false;
    if (req.method !== "GET" && req.method !== "HEAD") return false;
    let rel;
    try {
      rel = decodeURIComponent(url.pathname.slice(base.length));
    } catch {
      return false;
    }
    const file = normalize(join(root, rel));
    if (file.startsWith(root + sep) && existsSync(file) && statSync(file).isFile()) {
      send(res, file, req.method);
      return true;
    }
    // A missing file (a path with an extension) is a 404, so tests can tell a missing asset from a client route.
    if (extname(rel)) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("not found\n");
      return true;
    }
    const index = join(root, "index.html");
    if (!existsSync(index)) {
      res.writeHead(503, { "content-type": "text/plain; charset=utf-8" }).end("dist/ not built: run pnpm build\n");
      return true;
    }
    send(res, index, req.method);
    return true;
  };
}
