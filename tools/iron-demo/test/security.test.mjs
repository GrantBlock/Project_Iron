// S12 acceptance: refusals, no request-supplied commands, loopback-only binding.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startLauncher, freePort, portOpen, sleep, tmpDir, alphaRow, betaRow } from './helpers.mjs';

describe('S12 security', { timeout: 120000 }, () => {
  let L, ports, dir;
  before(async () => {
    ports = { alpha: await freePort(), beta: await freePort() };
    dir = tmpDir();
    L = await startLauncher([alphaRow(ports.alpha), betaRow(ports.beta)]);
  });
  after(async () => { await L?.stop(); if (dir) fs.rmSync(dir, { recursive: true, force: true }); });

  const noneRunning = async () => (await L.get('/status')).json.apps.every((a) => a.status === 'stopped' && !a.running);

  test('unknown app: 404 and nothing started', async () => {
    for (const p of ['/apps/ghost/start', '/apps/ghost/stop', '/apps/ALPHA/start', '/apps/alpha%20/start',
      '/apps/..%2F..%2Fetc/start', '/apps/%00/start']) {
      const r = await L.post(p);
      assert.equal(r.status, 404, `${p} -> ${r.status}`);
    }
    await sleep(300);
    assert.equal(await noneRunning(), true);
    assert.equal(await portOpen(ports.alpha), false);
    assert.equal(await portOpen(ports.beta), false);
  });

  test('unknown app with a command in the body: 404 and the command never runs', async () => {
    const marker = path.join(dir, 'unknown-body.txt');
    const r = await L.post('/apps/ghost/start', { body: { command: `touch ${marker}`, serve: ['touch', marker] } });
    assert.equal(r.status, 404);
    await sleep(500);
    assert.equal(fs.existsSync(marker), false);
  });

  test('extra body fields on a real app are ignored or refused, never run', async () => {
    const marker = path.join(dir, 'body-cmd.txt');
    const bodies = [
      { command: `touch ${marker}` },
      { cmd: `touch ${marker}`, build: ['touch', marker], serve: ['touch', marker], args: [marker] },
      { command: ['touch', marker], shell: true },
    ];
    for (const body of bodies) {
      const r = await L.post('/apps/alpha/start', { body });
      assert.ok(r.status === 202 || r.status === 200 || (r.status >= 400 && r.status < 500), `status ${r.status}`);
      if (r.status < 400) await L.waitStatus('alpha', 'running', 60000);
      await L.post('/apps/alpha/stop');
    }
    await sleep(500);
    assert.equal(fs.existsSync(marker), false, 'a command from a request body was run');
    // a non-JSON body is also harmless
    const raw = await L.post('/apps/beta/stop', { body: `touch ${marker}` });
    assert.ok(raw.status === 200 || (raw.status >= 400 && raw.status < 500));
    assert.equal(fs.existsSync(marker), false);
  });

  test('a command in the query string is ignored or refused, never run', async () => {
    const marker = path.join(dir, 'query-cmd.txt');
    const q = `?command=${encodeURIComponent(`touch ${marker}`)}&serve=touch&cmd=${encodeURIComponent(marker)}`;
    for (const p of [`/apps/alpha/start${q}`, `/apps/alpha/stop${q}`, `/status${q}`, `/apps/ghost/start${q}`]) {
      const method = p.startsWith('/status') ? 'GET' : 'POST';
      const r = await L.request(method, p);
      assert.ok(r.status === 200 || r.status === 202 || (r.status >= 400 && r.status < 500), `${p} -> ${r.status}`);
    }
    await L.post('/apps/alpha/stop');
    await sleep(500);
    assert.equal(fs.existsSync(marker), false, 'a command from the query string was run');
  });

  test('bad method or path is 4xx', async () => {
    const cases = [
      ['GET', '/nope', 404], ['GET', '/', 404], ['GET', '/apps', 404], ['GET', '/apps/alpha', 404],
      ['POST', '/apps/alpha', 404], ['POST', '/apps/alpha/restart', 404], ['POST', '/apps/alpha/start/extra', 404],
      ['POST', '/status', 405], ['PUT', '/status', 405], ['DELETE', '/status', 405],
      ['GET', '/apps/alpha/start', 405], ['GET', '/apps/alpha/stop', 405], ['DELETE', '/apps/alpha/start', 405],
      ['PUT', '/apps/alpha/stop', 405],
    ];
    for (const [m, p, code] of cases) {
      const r = await L.request(m, p);
      assert.equal(r.status, code, `${m} ${p} -> ${r.status}`);
    }
    await sleep(300);
    assert.equal(await noneRunning(), true);
  });

  test('error responses are JSON with an error message', async () => {
    const r = await L.post('/apps/ghost/start');
    assert.equal(typeof r.json?.error, 'string');
  });

  test('listens on 127.0.0.1 only: loopback works, no other interface or ::1 answers, logs never show 0.0.0.0', async () => {
    assert.equal(await portOpen(L.port, '127.0.0.1'), true);
    assert.equal((await L.get('/status')).json.host, '127.0.0.1');
    // every non-loopback IPv4 address of this machine must refuse the launcher port
    const others = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal);
    for (const i of others) assert.equal(await portOpen(L.port, i.address, 1500), false, `launcher answers on ${i.address}`);
    assert.equal(await portOpen(L.port, '::1', 1500), false, 'launcher answers on ::1');
    // Linux: no LISTEN socket for the port on anything but 127.0.0.1 (st 0A = LISTEN)
    const hex = L.port.toString(16).toUpperCase().padStart(4, '0');
    if (fs.existsSync('/proc/net/tcp')) {
      const listeners = fs.readFileSync('/proc/net/tcp', 'utf8').split('\n').slice(1)
        .map((l) => l.trim().split(/\s+/)).filter((c) => c[3] === '0A' && c[1]?.endsWith(`:${hex}`));
      assert.ok(listeners.length > 0, 'launcher not found in /proc/net/tcp');
      for (const c of listeners) assert.equal(c[1], `0100007F:${hex}`, `listening on ${c[1]}`);
      // No /proc/net/tcp6 (kernel without IPv6) means no IPv6 listeners to check.
      const v6 = (fs.existsSync('/proc/net/tcp6') ? fs.readFileSync('/proc/net/tcp6', 'utf8') : '').split('\n').slice(1)
        .map((l) => l.trim().split(/\s+/)).filter((c) => c[3] === '0A' && c[1]?.endsWith(`:${hex}`));
      assert.equal(v6.length, 0, 'launcher listens on an IPv6 socket');
    }
    assert.doesNotMatch(L.logs(), /0\.0\.0\.0|\[::\]/);
  });
});
