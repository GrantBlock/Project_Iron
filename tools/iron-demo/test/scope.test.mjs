// S12 acceptance: this branch changes nothing under products/ except products/shatter/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { REPO } from './helpers.mjs';

function git(args) {
  return execFileSync('git', args, { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

test('git is available and the base branch is known', () => {
  git(['--version']);
  git(['rev-parse', '--verify', 'origin/shatter/run2']);
});

test('no path under products/ other than products/shatter/ changed vs origin/shatter/run2', () => {
  const changed = git(['diff', '--name-only', 'origin/shatter/run2...HEAD']).split('\n').filter(Boolean);
  const bad = changed.filter((f) => f.startsWith('products/') && !f.startsWith('products/shatter/'));
  assert.deepEqual(bad, [], `forbidden changes: ${bad.join(', ')}`);
});

test('uncommitted and untracked changes also stay out of other products/ folders', () => {
  const lines = git(['status', '--porcelain', '--', 'products']).split('\n').filter(Boolean);
  const bad = lines.filter((l) => !/^..\s+"?products\/shatter\//.test(l));
  assert.deepEqual(bad, [], `forbidden working-tree changes: ${bad.join('; ')}`);
});
