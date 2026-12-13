// SPDX-License-Identifier: AGPL-3.0-only
// Serves products/netting/desktop read only over http for the reference harness (`pnpm ref`): the design's
// <dc-import> pieces do not load over file://. Usage: node scripts/serve-design.mjs <port>
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../netting/desktop", import.meta.url));
const port = Number(process.argv[2] ?? 4180);
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2" };

createServer((req, res) => {
  const rel = normalize(decodeURIComponent((req.url ?? "/").split("?")[0])).replace(/^([/\\])+/, "");
  const file = join(root, rel);
  if (!(file + sep).startsWith(root + sep) && file !== root) return void res.writeHead(403).end();
  if (!existsSync(file) || !statSync(file).isFile()) return void res.writeHead(404).end();
  res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
}).listen(port, "127.0.0.1", () => console.log(`design on http://localhost:${port}`));
