#!/usr/bin/env node
// Small static file server for the demo apps that are plain folders (Distill's `build:web` output, the Netting desktop).
// Node built-ins only. Binds 127.0.0.1 only. Used from apps.json `serve` argv:
//   node <path-to>/static.mjs <root> --port <n> [--spa]
// <root> is relative to the working directory (the row's folder). A directory serves its index.html.
// --spa: a missing path without a file extension answers with <root>/index.html (single-page app fallback).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const HOST = '127.0.0.1';
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const positional = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--port');

const ROOT = path.resolve(positional[0] ?? '.');
const PORT = Number(opt('--port'));
const SPA = flag('--spa');

if (!Number.isInteger(PORT) || PORT <= 0 || PORT > 65535) {
  console.error('usage: node static.mjs <root> --port <n> [--spa]');
  process.exit(2);
}
if (!fs.existsSync(ROOT) || !fs.statSync(ROOT).isDirectory()) {
  console.error(`static: folder not found: ${ROOT} (build it first)`);
  process.exit(1);
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.cjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon', '.avif': 'image/avif',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.pdf': 'application/pdf',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.xml': 'application/xml',
};

/** The file a URL path names inside ROOT, or null (never outside ROOT). */
function resolveFile(urlPath) {
  let rel;
  try { rel = decodeURIComponent(urlPath); } catch { return null; }
  if (rel.includes('\0')) return null;
  const file = path.resolve(ROOT, '.' + path.posix.normalize('/' + rel));
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return null;
  try {
    const s = fs.statSync(file);
    if (s.isFile()) return file;
    if (s.isDirectory()) {
      const index = path.join(file, 'index.html');
      if (fs.statSync(index).isFile()) return index;
    }
  } catch { /* missing */ }
  return null;
}

function sendFile(req, res, file) {
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const size = fs.statSync(file).size;
  res.writeHead(200, { 'content-type': type, 'content-length': size, 'cache-control': 'no-cache' });
  if (req.method === 'HEAD') { res.end(); return; }
  fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { allow: 'GET, HEAD' }).end();
    return;
  }
  const urlPath = (req.url || '/').split('?')[0].split('#')[0];
  // A directory asked for without its trailing slash: redirect, so the page's relative URLs resolve inside it.
  const asked = resolveFile(urlPath);
  if (asked && path.basename(asked) === 'index.html' && !urlPath.endsWith('/') && !urlPath.endsWith('.html')) {
    // never `//host/`: a path starting with two slashes would be a protocol-relative redirect to another site
    res.writeHead(301, { location: '/' + urlPath.replace(/^[/\\]+/, '') + '/' }).end();
    return;
  }
  if (asked) { sendFile(req, res, asked); return; }
  if (SPA && !path.posix.extname(urlPath)) {
    const index = resolveFile('/');
    if (index) { sendFile(req, res, index); return; }
  }
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('not found');
});

server.on('error', (e) => { console.error(`static: ${HOST}:${PORT}: ${e.code || e.message}`); process.exit(1); });
server.listen(PORT, HOST, () => console.log(`static: ${path.basename(ROOT)} on http://${HOST}:${PORT}/${SPA ? ' (spa)' : ''}`));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(0));
