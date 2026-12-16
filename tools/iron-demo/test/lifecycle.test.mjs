// S12 acceptance: /status shape, start, stop (children too), build failure, web:false, live reload of apps.json.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  startLauncher, freePort, portOpen, waitFor, sleep, gitBranch, writeApps, tmpDir,
  alphaRow, betaRow, parentRow, slowRow, failRow, nowebRow,
} from './helpers.mjs';

describe('S12 lifecycle', { timeout: 180000 }, () => {
  let L, ports, markerDir, failMarker;
  before(async () => {
    ports = { alpha: await freePort(), beta: await freePort(), parent: await freePort(), slow: await freePort(),
      broken: await freePort(), noweb: await freePort(), extra: await freePort() };
    markerDir = tmpDir();
    failMarker = path.join(markerDir, 'serve-ran.txt');
    L = await startLauncher([
      alphaRow(ports.alpha), betaRow(ports.beta), parentRow(ports.parent), slowRow(ports.slow),
      failRow(ports.broken, failMarker), nowebRow(ports.noweb),
    ]);
  });
  after(async () => { await L?.stop(); if (markerDir) fs.rmSync(markerDir, { recursive: true, force: true }); });

  test('GET /status lists every row in file order with the contract fields', async () => {
    const r = await L.get('/status');
    assert.equal(r.status, 200);
    assert.equal(r.json.host, '127.0.0.1');
    assert.deepEqual(r.json.apps.map((a) => a.name), ['alpha', 'beta', 'parent', 'slow', 'broken', 'nowebapp']);
    for (const a of r.json.apps) {
      for (const k of ['name', 'folder', 'port', 'path', 'node', 'web', 'note', 'version', 'branch', 'running', 'status', 'output']) {
        assert.ok(k in a, `app ${a.name} lacks field ${k}`);
      }
      assert.equal(typeof a.running, 'boolean');
      assert.ok(['stopped', 'building', 'starting', 'running', 'failed'].includes(a.status));
    }
    const alpha = r.json.apps.find((a) => a.name === 'alpha');
    assert.equal(alpha.port, ports.alpha);
    assert.equal(alpha.path, '/');
    assert.equal(alpha.node, '[pc-1]');
    assert.equal(alpha.web, true);
    assert.equal(alpha.note, null);
    assert.equal(alpha.status, 'stopped');
    assert.equal(alpha.running, false);
  });

  test('version comes from the folder package.json, else null', async () => {
    assert.equal((await L.appStatus('alpha')).version, '1.2.3');
    assert.equal((await L.appStatus('beta')).version, null);
  });

  test('branch is the git branch of the launcher checkout, same for every app', async () => {
    const expected = gitBranch();
    const r = await L.get('/status');
    for (const a of r.json.apps) assert.equal(a.branch, expected);
  });

  test('start answers on the app port and status becomes running; stop frees the port', async () => {
    assert.equal(await portOpen(ports.alpha), false);
    const s = await L.post('/apps/alpha/start');
    assert.equal(s.status, 202);
    assert.equal(s.json.name, 'alpha');
    assert.ok(['building', 'starting', 'running'].includes(s.json.status));
    const a = await L.waitStatus('alpha', 'running', 60000);
    assert.equal(a.running, true);
    const page = await fetch(`http://127.0.0.1:${ports.alpha}/`);
    assert.equal(await page.text(), 'alpha-ok');

    const again = await L.post('/apps/alpha/start');
    assert.equal(again.status, 200, 'start while running is idempotent');
    assert.equal((await L.appStatus('alpha')).status, 'running');

    const st = await L.post('/apps/alpha/stop');
    assert.equal(st.status, 200);
    assert.deepEqual(st.json, { name: 'alpha', status: 'stopped' });
    await waitFor(async () => !(await portOpen(ports.alpha)), { timeout: 10000, what: 'alpha port freed' });
    const after = await L.appStatus('alpha');
    assert.equal(after.status, 'stopped');
    assert.equal(after.running, false);
  });

  test('an app with no build step starts and stops', async () => {
    assert.equal((await L.post('/apps/beta/start')).status, 202);
    await L.waitStatus('beta', 'running', 60000);
    assert.equal(await portOpen(ports.beta), true);
    assert.equal((await L.post('/apps/beta/stop')).status, 200);
    await waitFor(async () => !(await portOpen(ports.beta)), { timeout: 10000, what: 'beta port freed' });
  });

  test('stop on a stopped app is 200 and harmless', async () => {
    const r = await L.post('/apps/beta/stop');
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { name: 'beta', status: 'stopped' });
  });

  test('stop kills the serve process children too (child holds the port)', async () => {
    assert.equal((await L.post('/apps/parent/start')).status, 202);
    await L.waitStatus('parent', 'running', 60000);
    assert.equal(await portOpen(ports.parent), true, 'child should hold the port');
    assert.equal((await L.post('/apps/parent/stop')).status, 200);
    await waitFor(async () => !(await portOpen(ports.parent)), { timeout: 10000, what: 'parent child port freed' });
    assert.equal((await L.appStatus('parent')).status, 'stopped');
  });

  test('status is building while the build runs, and serve is not started before it ends', async () => {
    assert.equal((await L.post('/apps/slow/start')).status, 202);
    const early = await L.appStatus('slow');
    assert.equal(early.status, 'building');
    assert.equal(early.running, false);
    assert.equal(await portOpen(ports.slow), false, 'serve must wait for the build');
    await L.waitStatus('slow', 'running', 60000);
    assert.equal(await portOpen(ports.slow), true);
    await L.post('/apps/slow/stop');
    await waitFor(async () => !(await portOpen(ports.slow)), { timeout: 10000, what: 'slow port freed' });
  });

  test('build failure: status failed with the output tail, serve never started', async () => {
    const s = await L.post('/apps/broken/start');
    assert.equal(s.status, 202);
    const a = await L.waitStatus('broken', 'failed', 30000);
    assert.equal(a.running, false);
    assert.equal(typeof a.output, 'string');
    assert.match(a.output, /BUILD-BOOM-MARKER/);
    assert.ok(a.output.split('\n').length <= 41, 'output is a tail, not the whole log');
    await sleep(500);
    assert.equal(fs.existsSync(failMarker), false, 'serve must not run after a failed build');
    assert.equal(await portOpen(ports.broken), false);
  });

  test('web:false row is listed with its note and start is refused with 409', async () => {
    const a = await L.appStatus('nowebapp');
    assert.equal(a.web, false);
    assert.equal(a.note, 'no web build yet (Distill T13)');
    assert.equal(a.running, false);
    const s = await L.post('/apps/nowebapp/start');
    assert.equal(s.status, 409);
    await sleep(500);
    assert.equal(await portOpen(ports.noweb), false);
    assert.equal((await L.appStatus('nowebapp')).status, 'stopped');
  });

  test('a row appended to apps.json shows in the next /status without a restart', async () => {
    const before = (await L.get('/status')).json.apps.length;
    const rows = JSON.parse(fs.readFileSync(L.appsFile, 'utf8'));
    rows.push({ ...betaRow(ports.extra), name: 'extra' });
    writeApps(L.appsFile, rows);
    const r = await L.get('/status');
    assert.equal(r.json.apps.length, before + 1);
    assert.equal(r.json.apps.at(-1).name, 'extra');
    // and it can be started straight away
    assert.equal((await L.post('/apps/extra/start')).status, 202);
    await L.waitStatus('extra', 'running', 60000);
    await L.post('/apps/extra/stop');
    await waitFor(async () => !(await portOpen(ports.extra)), { timeout: 10000, what: 'extra port freed' });
  });
});
