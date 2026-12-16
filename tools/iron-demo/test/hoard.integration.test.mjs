// Optional real check. Off unless IRON_DEMO_REAL=1 (needs `pnpm install` in products/hoard/app).
// Starts the real hoard row from tools/iron-demo/apps.json and expects 4318 within 60 s.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { LAUNCHER, REPO, freePort, portOpen, waitFor, sleep } from './helpers.mjs';

const on = process.env.IRON_DEMO_REAL === '1';
let child;
const base = async () => `http://127.0.0.1:${await (base.port ??= freePort())}`;

after(async () => {
  if (!child) return;
  try { await fetch(`http://127.0.0.1:${await base.port}/apps/hoard/stop`, { method: 'POST' }); } catch { /* ignore */ }
  child.kill('SIGTERM'); await sleep(300); child.kill('SIGKILL');
});

test('real hoard: start answers on 4318 within 60 s, stop frees the port', { skip: !on && 'set IRON_DEMO_REAL=1', timeout: 150000 }, async () => {
  const port = await freePort(); base.port = Promise.resolve(port);
  const env = { ...process.env, IRON_DEMO_PORT: String(port) };
  delete env.IRON_DEMO_APPS;
  child = spawn(process.execPath, [LAUNCHER], { cwd: REPO, env, stdio: 'ignore' });
  const url = `http://127.0.0.1:${port}`;
  await waitFor(async () => (await fetch(`${url}/status`)).ok, { timeout: 10000, what: 'launcher' });
  assert.equal(await portOpen(4318), false, 'port 4318 already in use before the test');
  const s = await fetch(`${url}/apps/hoard/start`, { method: 'POST' });
  assert.equal(s.status, 202);
  await waitFor(async () => (await fetch('http://127.0.0.1:4318/hoard/')).ok, { timeout: 60000, interval: 500, what: 'hoard on 4318' });
  const st = await fetch(`${url}/apps/hoard/stop`, { method: 'POST' });
  assert.equal(st.status, 200);
  await waitFor(async () => !(await portOpen(4318)), { timeout: 10000, what: '4318 freed' });
});
