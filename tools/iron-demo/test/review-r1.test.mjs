// S12 review round 1 (Farengar): Coder's tests for the new behaviour. Lydia's acceptance tests are unchanged.
// Orphaned children, Host/Origin guard, app environment allowlist, overlapping stop/start, static redirect, row checks.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { startLauncher, freePort, portOpen, waitFor, sleep, tmpDir, REPO, betaRow } from './helpers.mjs';

const R1 = 'tools/iron-demo/test/review-r1-fixtures';
const row = (name, sub, port, extra = {}) => ({ name, folder: `${R1}/${sub}`, port, path: '/', node: '[pc-1]', web: true,
  serve: ['node', 'server.mjs', String(port)], ...extra });

/** Raw request with any Host/Origin header (fetch does not let a test set Host). */
function raw(port, method, urlPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers, setHost: !('Host' in headers) }, (res) => {
      let text = '';
      res.on('data', (d) => { text += d; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', reject);
    req.end();
  });
}

describe('S12 review r1', { timeout: 180000 }, () => {
  let L, ports, linkPath;
  before(async () => {
    ports = {};
    for (const k of ['orphan', 'linger', 'lingerChild', 'env', 'slow', 'beta', 'badpath', 'badnode', 'link']) ports[k] = await freePort();
    linkPath = path.join(REPO, R1, 'link-out');
    const rows = [
      row('orphan', 'orphan', ports.orphan),
      row('linger', 'lingerbuild', ports.linger, { build: ['node', 'build.mjs', String(ports.lingerChild)],
        serve: ['node', '../holder.mjs', String(ports.linger)] }),
      row('envdump', 'envdump', ports.env),
      row('slowstop', 'slowstop', ports.slow),
      betaRow(ports.beta),
      { ...betaRow(ports.badpath), name: 'badpath', path: 'no-slash' },
      { ...betaRow(ports.badnode), name: 'badnode', node: 5 },
      row('linkout', 'link-out', ports.link),
    ];
    L = await startLauncher(rows, { env: { R1_SECRET_FOR_TEST: 'x', NODE_OPTIONS: '--no-deprecation' } });
  });
  after(async () => {
    await L?.stop();
    try { fs.unlinkSync(linkPath); } catch { /* not made */ }
  });

  test('serve top process exits but its child holds the port: the child is killed', async () => {
    assert.equal((await L.post('/apps/orphan/start')).status, 202);
    await L.waitStatus('orphan', ['failed', 'running'], 30000);
    await waitFor(async () => !(await portOpen(ports.orphan)), { timeout: 10000, what: 'orphan child port freed after failure' });
    assert.equal((await L.post('/apps/orphan/stop')).status, 200);
    await sleep(500);
    assert.equal(await portOpen(ports.orphan), false);
  });

  test('a child left by a build that exited 0 is killed before serve', async () => {
    assert.equal((await L.post('/apps/linger/start')).status, 202);
    await L.waitStatus('linger', 'running', 30000);
    assert.equal(await portOpen(ports.lingerChild), false, 'build child still holds its port');
    await L.post('/apps/linger/stop');
    await waitFor(async () => !(await portOpen(ports.linger)), { timeout: 10000, what: 'linger port freed' });
  });

  test('Host header other than 127.0.0.1:<port> or localhost:<port> is 403', async () => {
    for (const host of ['evil.example', `evil.example:${L.port}`, `127.0.0.1:${L.port + 1}`, '127.0.0.1', `0.0.0.0:${L.port}`]) {
      const r = await raw(L.port, 'GET', '/status', { Host: host });
      assert.equal(r.status, 403, `Host ${host} -> ${r.status}`);
    }
    const r = await raw(L.port, 'POST', '/apps/beta/start', { Host: `rebind.example:${L.port}` });
    assert.equal(r.status, 403);
    assert.equal((await raw(L.port, 'GET', '/status', { Host: `localhost:${L.port}` })).status, 200);
    assert.equal((await raw(L.port, 'GET', '/status', { Host: `127.0.0.1:${L.port}` })).status, 200);
    await sleep(300);
    assert.equal(await portOpen(ports.beta), false, 'a refused request started beta');
  });

  test('a foreign Origin is 403 and nothing starts; the launcher\'s own origin is allowed', async () => {
    for (const origin of ['http://evil.example', 'null', `http://127.0.0.1:${L.port + 1}`, `https://127.0.0.1:${L.port}`]) {
      const r = await raw(L.port, 'POST', '/apps/beta/start', { Origin: origin });
      assert.equal(r.status, 403, `Origin ${origin} -> ${r.status}`);
    }
    await sleep(300);
    assert.equal(await portOpen(ports.beta), false);
    assert.equal((await L.appStatus('beta')).status, 'stopped');
    const ok = await raw(L.port, 'POST', '/apps/beta/start', { Origin: `http://localhost:${L.port}` });
    assert.equal(ok.status, 202);
    await L.waitStatus('beta', 'running', 30000);
    await L.post('/apps/beta/stop');
    await waitFor(async () => !(await portOpen(ports.beta)), { timeout: 10000, what: 'beta port freed' });
  });

  test('apps get an allowlisted environment: no IRON_DEMO_*, no other launcher variables', async () => {
    assert.equal((await L.post('/apps/envdump/start')).status, 202);
    await L.waitStatus('envdump', 'running', 30000);
    const names = await (await fetch(`http://127.0.0.1:${ports.env}/`)).json();
    await L.post('/apps/envdump/stop');
    const upper = names.map((n) => n.toUpperCase());
    assert.ok(upper.includes('PATH'), 'PATH missing');
    for (const n of upper) assert.ok(!n.startsWith('IRON_DEMO_'), `${n} passed to the app`);
    assert.ok(!upper.includes('R1_SECRET_FOR_TEST'));
    assert.ok(!upper.includes('NODE_OPTIONS'));
  });

  test('start right after stop waits for the old process to go, then runs', async () => {
    assert.equal((await L.post('/apps/slowstop/start')).status, 202);
    await L.waitStatus('slowstop', 'running', 30000);
    const stopping = L.post('/apps/slowstop/stop');
    await sleep(100);
    const started = await L.post('/apps/slowstop/start');
    await stopping;
    assert.ok([200, 202].includes(started.status), `start -> ${started.status}`);
    const a = await L.waitStatus('slowstop', ['running', 'failed'], 30000);
    assert.equal(a.status, 'running', a.output);
    await L.post('/apps/slowstop/stop');
    await waitFor(async () => !(await portOpen(ports.slow)), { timeout: 10000, what: 'slowstop port freed' });
  });

  test('a row whose path does not start with / or whose node is not a string is refused (409)', async () => {
    assert.equal((await L.post('/apps/badpath/start')).status, 409);
    assert.equal((await L.post('/apps/badnode/start')).status, 409);
    await sleep(300);
    assert.equal(await portOpen(ports.badpath), false);
    assert.equal(await portOpen(ports.badnode), false);
  });

  test('a folder that is a symlink out of the repository is refused (409)', { skip: process.platform === 'win32' && 'symlinks need rights on Windows' }, async () => {
    const outside = tmpDir();
    fs.copyFileSync(path.join(REPO, R1, 'envdump', 'server.mjs'), path.join(outside, 'server.mjs'));
    fs.symlinkSync(outside, linkPath);
    try {
      const r = await L.post('/apps/linkout/start');
      assert.equal(r.status, 409);
      await sleep(300);
      assert.equal(await portOpen(ports.link), false);
    } finally {
      fs.unlinkSync(linkPath);
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });
});

test('static.mjs: a directory asked as //name redirects to /name/, never to another host', { timeout: 30000 }, async () => {
  const dir = tmpDir();
  fs.mkdirSync(path.join(dir, 'sub'));
  fs.writeFileSync(path.join(dir, 'sub', 'index.html'), 'sub-ok');
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(REPO, 'tools', 'iron-demo', 'static.mjs'), dir, '--port', String(port)],
    { stdio: 'ignore' });
  try {
    await waitFor(() => portOpen(port), { timeout: 10000, what: 'static up' });
    for (const p of ['//sub', '///sub', '/sub']) {
      const r = await raw(port, 'GET', p);
      assert.equal(r.status, 301, p);
      assert.equal(r.headers.location, '/sub/', `${p} -> ${r.headers.location}`);
    }
  } finally {
    child.kill('SIGTERM');
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
