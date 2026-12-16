// Shared helpers for S12 acceptance tests (not a test file). Node 22 built-ins only.
import { spawn, execFileSync } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HERE, '..', '..', '..');
export const LAUNCHER = path.join(REPO, 'tools', 'iron-demo', 'launcher.mjs');
export const FIX = 'tools/iron-demo/test/fixtures'; // repo-relative

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

export function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'iron-demo-test-'));
}

export function writeApps(file, rows) {
  fs.writeFileSync(file, JSON.stringify(rows, null, 2));
}

// Is something accepting TCP connections on host:port?
export function portOpen(port, host = '127.0.0.1', timeoutMs = 1000) {
  return new Promise((resolve) => {
    const s = net.connect({ port, host });
    const done = (v) => { s.destroy(); resolve(v); };
    s.setTimeout(timeoutMs, () => done(false));
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
  });
}

export async function waitFor(fn, { timeout = 15000, interval = 100, what = 'condition' } = {}) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try { last = await fn(); if (last) return last; } catch { /* retry */ }
    await sleep(interval);
  }
  throw new Error(`timeout waiting for ${what}`);
}

// Row builders. folder is repo-relative.
export function alphaRow(port, extra = {}) {
  return { name: 'alpha', folder: `${FIX}/alpha`, port, path: '/', node: '[pc-1]', web: true,
    build: ['node', 'build.mjs'], serve: ['node', 'server.mjs', String(port)], ...extra };
}
export function betaRow(port, extra = {}) {
  return { name: 'beta', folder: `${FIX}/beta`, port, path: '/', node: '[pc-1]', web: true,
    serve: ['node', 'server.mjs', String(port)], ...extra };
}
export function parentRow(port, extra = {}) {
  return { name: 'parent', folder: `${FIX}/parent`, port, path: '/', node: '[pc-1]', web: true,
    serve: ['node', 'server.mjs', String(port)], ...extra };
}
export function slowRow(port, extra = {}) {
  return { name: 'slow', folder: `${FIX}/slowbuild`, port, path: '/', node: '[pc-1]', web: true,
    build: ['node', 'build.mjs'], serve: ['node', 'server.mjs', String(port)], ...extra };
}
export function failRow(port, marker, extra = {}) {
  return { name: 'broken', folder: `${FIX}/buildfail`, port, path: '/', node: '[pc-1]', web: true,
    build: ['node', 'build.mjs'], serve: ['node', 'server.mjs', String(port), marker], ...extra };
}
export function nowebRow(port, extra = {}) {
  return { name: 'nowebapp', folder: `${FIX}/beta`, port, path: '/', node: '[pc-1]', web: false,
    note: 'no web build yet (Distill T13)', serve: ['node', 'server.mjs', String(port)], ...extra };
}

// Start the launcher as a black box. Returns { port, base, apps, appsFile, logs(), stop(), get, post, request }.
export async function startLauncher(rows, { env = {} } = {}) {
  const dir = tmpDir();
  const appsFile = path.join(dir, 'apps.json');
  writeApps(appsFile, rows);
  const port = await freePort();
  const child = spawn(process.execPath, [LAUNCHER], {
    cwd: REPO,
    env: { ...process.env, IRON_DEMO_PORT: String(port), IRON_DEMO_APPS: appsFile, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  let exited = false;
  child.once('exit', () => { exited = true; });
  const base = `http://127.0.0.1:${port}`;

  async function request(method, urlPath, { body, headers } = {}) {
    const res = await fetch(base + urlPath, {
      method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)),
      signal: AbortSignal.timeout(10000),
    });
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, text, json };
  }
  const get = (p, o) => request('GET', p, o);
  const post = (p, o) => request('POST', p, o);

  const L = {
    port, base, appsFile, dir, request, get, post,
    logs: () => out,
    exited: () => exited,
    async appStatus(name) {
      const r = await get('/status');
      return r.json?.apps?.find((a) => a.name === name);
    },
    async waitStatus(name, wanted, timeout = 60000) {
      const list = Array.isArray(wanted) ? wanted : [wanted];
      return waitFor(async () => { const a = await L.appStatus(name); return a && list.includes(a.status) ? a : null; },
        { timeout, what: `${name} status ${list.join('|')}` });
    },
    async stop() {
      try {
        const r = await get('/status').catch(() => null);
        for (const a of r?.json?.apps ?? []) { await post(`/apps/${a.name}/stop`).catch(() => {}); }
      } catch { /* ignore */ }
      if (!exited) { child.kill('SIGTERM'); await sleep(300); if (!exited) child.kill('SIGKILL'); }
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
  try {
    await waitFor(async () => (await get('/status')).status === 200, { timeout: 10000, what: 'launcher /status' });
  } catch (e) {
    await L.stop();
    throw new Error(`launcher did not come up: ${e.message}\nlogs:\n${out}`);
  }
  return L;
}

export function gitBranch() {
  return execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).trim();
}
