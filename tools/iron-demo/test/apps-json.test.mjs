// S12 acceptance: the real tools/iron-demo/apps.json (static checks, nothing is started).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './helpers.mjs';

const FILE = path.join(REPO, 'tools', 'iron-demo', 'apps.json');
const ALLOW = ['pnpm', 'node', 'npx'];
const load = () => JSON.parse(fs.readFileSync(FILE, 'utf8'));

test('apps.json exists and is a JSON array of rows', () => {
  assert.ok(fs.existsSync(FILE), 'tools/iron-demo/apps.json missing');
  const rows = load();
  assert.ok(Array.isArray(rows) && rows.length >= 6);
});

test('required rows and ports (Grant 2026-12-14)', () => {
  const by = Object.fromEntries(load().map((r) => [r.name, r]));
  const want = { hoard: 4318, frag: 4401, distill: 4402, jolt: 4403, burst: 4404, 'netting-desktop': 4405 };
  for (const [name, port] of Object.entries(want)) {
    assert.ok(by[name], `row ${name} missing`);
    assert.equal(by[name].port, port, `${name} port`);
  }
  assert.equal(by.hoard.path, '/hoard/');
});

test('rows are well formed: unique names and ports, string fields, path starts with /', () => {
  const rows = load();
  assert.equal(new Set(rows.map((r) => r.name)).size, rows.length, 'duplicate name');
  assert.equal(new Set(rows.map((r) => r.port)).size, rows.length, 'duplicate port');
  for (const r of rows) {
    assert.match(r.name, /^[a-z0-9-]+$/);
    assert.ok(Number.isInteger(r.port) && r.port > 0 && r.port < 65536, `${r.name} port`);
    assert.equal(typeof r.path, 'string'); assert.ok(r.path.startsWith('/'), `${r.name} path`);
    assert.equal(typeof r.node, 'string'); assert.ok(r.node.length > 0);
    assert.ok(r.web === undefined || typeof r.web === 'boolean');
    assert.ok(r.note === undefined || typeof r.note === 'string');
    if (r.web === false) assert.ok(r.note, `${r.name}: web:false needs a note`);
  }
});

test('every folder is repo-relative and exists under products/', () => {
  for (const r of load()) {
    assert.equal(typeof r.folder, 'string');
    assert.ok(!path.isAbsolute(r.folder) && !r.folder.includes('\\') && !r.folder.split('/').includes('..'), `${r.name}: ${r.folder}`);
    assert.ok(r.folder.startsWith('products/'), `${r.name}: folder not under products/`);
    assert.ok(fs.statSync(path.join(REPO, r.folder)).isDirectory(), `${r.name}: ${r.folder} not found`);
  }
});

test('every command is an argv array whose first element is allowlisted (pnpm, node, npx)', () => {
  for (const r of load()) {
    if (r.web !== false) assert.ok(r.serve, `${r.name}: serve missing`);
    for (const key of ['build', 'serve']) {
      if (r[key] === undefined) continue;
      assert.ok(Array.isArray(r[key]) && r[key].length > 0, `${r.name}.${key} must be a non-empty array`);
      assert.ok(r[key].every((x) => typeof x === 'string'), `${r.name}.${key} must be strings`);
      assert.ok(ALLOW.includes(r[key][0]), `${r.name}.${key}[0]=${r[key][0]} not in allowlist`);
    }
  }
});
