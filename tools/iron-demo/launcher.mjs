#!/usr/bin/env node
// Project Iron demo launcher (Shatter Run 2, S12). Node >= 20 built-ins only.
// Starts, stops and reports the demo apps listed in tools/iron-demo/apps.json. Binds 127.0.0.1 only.
// It runs only the argv arrays written in the apps file; nothing from a request (body, query, headers) reaches a command.
// Contract: tools/iron-demo/test/CONTRACT.md. How to run: tools/iron-demo/README.md.
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFile, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HOST = '127.0.0.1';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const REPO_REAL = fs.realpathSync(REPO);
const PORT = Number(process.env.IRON_DEMO_PORT || 4400);
const APPS_FILE = process.env.IRON_DEMO_APPS
  ? path.resolve(process.cwd(), process.env.IRON_DEMO_APPS)
  : path.join(HERE, 'apps.json');
const WIN = process.platform === 'win32';

const ALLOWED = new Set(['pnpm', 'node', 'npx']); // first argv element, as in the apps.json test
const NAME_RE = /^[a-z0-9-]+$/;
const TAIL_LINES = 40;
const START_TIMEOUT_MS = Number(process.env.IRON_DEMO_START_TIMEOUT_MS || 180000); // serve must answer within this
const KILL_GRACE_MS = 3000;

// ---------- apps file (read again on every request) ----------

function loadRows() {
  const rows = JSON.parse(fs.readFileSync(APPS_FILE, 'utf8'));
  if (!Array.isArray(rows)) throw new Error('apps file is not a JSON array');
  return rows.filter((r) => r && typeof r === 'object' && typeof r.name === 'string');
}

const isArgv = (a) => Array.isArray(a) && a.length > 0 && a.every((x) => typeof x === 'string' && !x.includes('\0'));

/** Checks a row before anything of it runs. Returns an error string or null. */
function rowProblem(row) {
  if (!NAME_RE.test(row.name)) return 'bad name';
  if (typeof row.folder !== 'string' || path.isAbsolute(row.folder) || row.folder.includes('\\')
    || row.folder.split('/').includes('..')) return 'folder must be repo-relative';
  if (!Number.isInteger(row.port) || row.port <= 0 || row.port > 65535) return 'bad port';
  if (typeof row.path !== 'string' || !row.path.startsWith('/')) return 'path must start with /';
  if (typeof row.node !== 'string' || !row.node) return 'node must be a string';
  for (const key of ['build', 'serve']) {
    if (row[key] === undefined && key === 'build') continue;
    if (!isArgv(row[key])) return `${key} must be a non-empty argv array of strings`;
    if (!ALLOWED.has(row[key][0])) return `${key}[0] must be one of ${[...ALLOWED].join(', ')}`;
    // cmd.exe runs pnpm.cmd / npx.cmd on Windows: refuse characters it would interpret.
    if (WIN && row[key].some((x) => /["&|<>^%!\r\n]/.test(x))) return `${key} has a character cmd.exe would interpret`;
  }
  let dir;
  try { dir = fs.realpathSync(folderOf(row)); } catch { return 'folder not found'; }
  if (!dir.startsWith(REPO_REAL + path.sep)) return 'folder outside the repository';
  try { if (!fs.statSync(dir).isDirectory()) return 'folder not found'; } catch { return 'folder not found'; }
  return null;
}

const folderOf = (row) => path.resolve(REPO, ...row.folder.split('/'));

function versionOf(row) {
  try {
    const v = JSON.parse(fs.readFileSync(path.join(folderOf(row), 'package.json'), 'utf8')).version;
    return typeof v === 'string' ? v : null;
  } catch { return null; }
}

let branchCache = { at: 0, value: null };
function gitBranch() {
  if (Date.now() - branchCache.at < 2000) return branchCache.value;
  let value = null;
  try {
    value = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'],
      { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).trim() || null;
  } catch { value = null; }
  branchCache = { at: Date.now(), value };
  return value;
}

// ---------- process state ----------

/** name -> { status, lines[], proc (current build/serve), groups [{pid, proc}] (every group started, kept after its
 *  top process exits), stopping (promise while groups are being killed), gen } */
const apps = new Map();
const stateOf = (name) => {
  if (!apps.has(name)) apps.set(name, { status: 'stopped', lines: [], proc: null, groups: [], stopping: null, gen: 0 });
  return apps.get(name);
};

function addOutput(st, chunk) {
  const text = String(chunk).replace(/\r\n?/g, '\n');
  const parts = text.split('\n');
  if (st.partial) parts[0] = st.partial + parts[0];
  st.partial = parts.pop();
  for (const l of parts) st.lines.push(l);
  if (st.lines.length > TAIL_LINES) st.lines.splice(0, st.lines.length - TAIL_LINES);
}
const tail = (st) => [...st.lines, ...(st.partial ? [st.partial] : [])].slice(-TAIL_LINES).join('\n');

/** The environment an app gets: only these variables of the launcher's (names compared in upper case, as Windows
 *  does). IRON_DEMO_* and anything else (tokens, NODE_OPTIONS) stay with the launcher. SYSTEMDRIVE and WINDIR (A): cmd.exe
 *  and Node's os module read them on Windows. */
const ENV_ALLOW = new Set(['PATH', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'SYSTEMROOT', 'COMSPEC', 'PATHEXT',
  'TEMP', 'TMP', 'PNPM_HOME', 'LANG', 'SYSTEMDRIVE', 'WINDIR']);
function appEnv() {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (ENV_ALLOW.has(k.toUpperCase()) && v !== undefined) env[k] = v;
  return env;
}

/** Spawns an argv from the apps file. On Windows pnpm/npx are .cmd files, run through cmd.exe with fixed,
 *  checked arguments (rowProblem refuses cmd metacharacters); node is this launcher's own node. */
function run(argv, cwd) {
  const [cmd, ...args] = argv;
  const opts = { cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: appEnv() };
  if (cmd === 'node') return spawn(process.execPath, args, { ...opts, detached: !WIN });
  if (!WIN) return spawn(cmd, args, { ...opts, detached: true });
  const quote = (s) => (/^[A-Za-z0-9_\-.:/=@+,]+$/.test(s) ? s : `"${s}"`);
  const line = [`${cmd}.cmd`, ...args].map(quote).join(' ');
  return spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${line}"`], { ...opts, windowsVerbatimArguments: true });
}

const exited = (p) => p.exitCode !== null || p.signalCode !== null;

/** POSIX: every build/serve runs in its own process group (detached), so the group outlives its top process and can be
 *  killed after it exited (pnpm gone, node still holding the port). Windows: taskkill /T needs the top process alive to
 *  find the tree (README "Windows limit"); a dead PID is never passed to taskkill (it may already belong to another
 *  program). */
function groupAlive(g) {
  if (WIN) return !!g.proc && !exited(g.proc);
  try { process.kill(-g.pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}
function signalGroup(g, sig) {
  if (WIN) {
    if (groupAlive(g)) execFile('taskkill', ['/T', '/F', '/PID', String(g.pid)], { windowsHide: true }, () => {});
    return;
  }
  try { process.kill(-g.pid, sig); } catch { /* group gone */ }
}
async function waitGone(g, ms) {
  const end = Date.now() + ms;
  while (groupAlive(g) && Date.now() < end) await sleep(100);
  return !groupAlive(g);
}
/** Kills a process group (POSIX) or tree (Windows): SIGTERM, then SIGKILL after the grace period. */
async function killGroup(g) {
  if (!g || !g.pid || !groupAlive(g)) return;
  signalGroup(g, 'SIGTERM');
  if (await waitGone(g, KILL_GRACE_MS)) return;
  signalGroup(g, 'SIGKILL');
  await waitGone(g, 3000);
}
const track = (st, p) => { if (p.pid) st.groups.push({ pid: p.pid, proc: p }); };

/** Kills every group this app started (st.groups outlives st.proc); st.stopping is pending until they are gone. */
function reap(st) {
  const groups = st.groups;
  st.groups = [];
  st.proc = null;
  const pr = Promise.all([st.stopping, ...groups.map(killGroup)]).then(() => { if (st.stopping === pr) st.stopping = null; });
  st.stopping = pr;
  return pr;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function portAnswers(port) {
  return new Promise((resolve) => {
    const s = net.connect({ port, host: HOST });
    const done = (v) => { s.destroy(); resolve(v); };
    s.setTimeout(1000, () => done(false));
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
  });
}

function fail(st, gen, message) {
  if (st.gen !== gen) return;
  if (message) addOutput(st, `\n[iron-demo] ${message}\n`);
  st.status = 'failed';
  reap(st);
}

/** build (to the end) then serve; status building -> starting -> running, or failed. */
function startApp(row) {
  const st = stateOf(row.name);
  st.gen += 1;
  const gen = st.gen;
  st.lines = [];
  st.partial = '';
  const cwd = folderOf(row);
  const attach = (p) => {
    p.stdout.on('data', (d) => addOutput(st, d));
    p.stderr.on('data', (d) => addOutput(st, d));
  };

  const serve = async () => {
    if (st.gen !== gen) return;
    if (await portAnswers(row.port)) { fail(st, gen, `port ${row.port} is already in use; serve not started`); return; }
    if (st.gen !== gen) return;
    st.status = 'starting';
    let p;
    try { p = run(row.serve, cwd); } catch (e) { fail(st, gen, `serve did not start: ${e.message}`); return; }
    st.proc = p;
    track(st, p);
    attach(p);
    p.once('error', (e) => fail(st, gen, `serve did not start: ${e.message}`));
    p.once('exit', (code, signal) => {
      if (st.gen !== gen || st.proc !== p) return;
      fail(st, gen, `serve exited (${signal || `code ${code}`})`);
    });
    const end = Date.now() + START_TIMEOUT_MS;
    while (st.gen === gen && st.status === 'starting') {
      if (await portAnswers(row.port)) {
        if (st.gen === gen && st.status === 'starting') st.status = 'running';
        return;
      }
      if (Date.now() > end) { fail(st, gen, `no answer on port ${row.port} after ${START_TIMEOUT_MS / 1000} s`); return; }
      await sleep(250);
    }
  };

  if (row.build) {
    st.status = 'building';
    let b;
    try { b = run(row.build, cwd); } catch (e) { fail(st, gen, `build did not start: ${e.message}`); return st.status; }
    st.proc = b;
    track(st, b);
    attach(b);
    b.once('error', (e) => fail(st, gen, `build did not start: ${e.message}`));
    b.once('exit', async (code, signal) => {
      if (st.gen !== gen || st.proc !== b) return;
      st.proc = null;
      if (code === 0) {
        // a child the build left behind (a watcher, a daemon) goes before serve starts
        const g = st.groups.find((x) => x.proc === b);
        st.groups = st.groups.filter((x) => x !== g);
        await killGroup(g);
        serve();
      } else fail(st, gen, `build failed (${signal || `exit code ${code}`}); serve not started`);
    });
  } else {
    st.status = 'starting';
    serve();
  }
  return st.status;
}

async function stopApp(name) {
  const st = stateOf(name);
  st.gen += 1;
  st.status = 'stopped';
  st.lines = [];
  st.partial = '';
  await reap(st);
}

// ---------- HTTP ----------

function send(res, code, body) {
  const text = JSON.stringify(body);
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text) });
  res.end(text);
}
const error = (res, code, message) => send(res, code, { error: message });

function appView(row, branch) {
  const st = stateOf(row.name);
  const web = row.web !== false;
  return {
    name: row.name, folder: row.folder, port: row.port, path: row.path, node: row.node,
    web, note: typeof row.note === 'string' ? row.note : null,
    version: versionOf(row), branch,
    running: st.status === 'running', status: st.status,
    output: st.status === 'failed' ? tail(st) : '',
  };
}

async function handle(req, res) {
  // Bodies are never read for meaning: drain and drop them.
  req.resume();
  const raw = req.url || '/';
  const pathname = raw.split('?')[0]; // query strings are ignored; segments are compared undecoded
  const method = req.method;

  // Cross-site and DNS-rebinding guard: only this machine's own pages and tools, by name and port.
  const allowedHosts = [`127.0.0.1:${PORT}`, `localhost:${PORT}`];
  const host = String(req.headers.host || '').toLowerCase();
  if (!allowedHosts.includes(host)) return error(res, 403, 'forbidden host');
  const origin = req.headers.origin;
  if (origin !== undefined && !allowedHosts.map((h) => `http://${h}`).includes(String(origin).toLowerCase())) {
    return error(res, 403, 'forbidden origin');
  }

  if (pathname === '/status') {
    if (method !== 'GET') return error(res, 405, 'method not allowed');
    let rows;
    try { rows = loadRows(); } catch (e) { return error(res, 500, `apps file: ${e.message}`); }
    const branch = gitBranch();
    return send(res, 200, { host: HOST, apps: rows.map((r) => appView(r, branch)) });
  }

  const m = /^\/apps\/([^/]+)\/(start|stop)$/.exec(pathname);
  if (!m) return error(res, 404, 'not found');
  if (method !== 'POST') return error(res, 405, 'method not allowed');
  const [, name, action] = m;
  let rows;
  try { rows = loadRows(); } catch (e) { return error(res, 500, `apps file: ${e.message}`); }
  const row = NAME_RE.test(name) ? rows.find((r) => r.name === name) : undefined;
  if (!row) return error(res, 404, 'unknown app');

  if (action === 'stop') {
    await stopApp(row.name);
    return send(res, 200, { name: row.name, status: 'stopped' });
  }
  if (row.web === false) return error(res, 409, row.note ? `no web build: ${row.note}` : 'no web build');
  const problem = rowProblem(row);
  if (problem) return error(res, 409, `apps.json row ${row.name}: ${problem}`);
  const st = stateOf(row.name);
  // a stop (or a failed run's clean-up) still killing processes finishes before a new start checks the port
  while (st.stopping) await st.stopping;
  if (['building', 'starting', 'running'].includes(st.status)) return send(res, 200, { name: row.name, status: st.status });
  const status = startApp(row);
  return send(res, 202, { name: row.name, status });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => { if (!res.headersSent) error(res, 500, String(e?.message || e)); });
});
server.on('error', (e) => {
  console.error(`iron-demo: cannot listen on ${HOST}:${PORT}: ${e.code || e.message}`);
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  console.log(`iron-demo launcher on http://${HOST}:${PORT} (apps: ${path.relative(REPO, APPS_FILE) || APPS_FILE})`);
});

// ---------- clean shutdown: every app's process tree goes with the launcher ----------

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  server.close();
  await Promise.all([...apps.values()].map((st) => { st.gen += 1; st.status = 'stopped'; return reap(st); }));
  process.exit(signal === 'SIGINT' ? 130 : 0);
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  try { process.on(sig, () => shutdown(sig)); } catch { /* signal not supported here */ }
}
// Last resort if the launcher dies another way: best-effort synchronous kill of the groups.
process.on('exit', () => {
  for (const st of apps.values()) {
    for (const g of st.groups) {
      if (!groupAlive(g)) continue;
      try {
        if (WIN) execFileSync('taskkill', ['/T', '/F', '/PID', String(g.pid)], { stdio: 'ignore', windowsHide: true });
        else process.kill(-g.pid, 'SIGKILL');
      } catch { /* gone */ }
    }
  }
});
