import test from 'node:test';
import assert from 'node:assert/strict';
import { verdict, parseWorktrees } from './cleanup.mjs';

const base = { main: false, changes: [], branch: 'hub-x', pr: 'MERGED', prNumber: 320, onMain: false, recent: false };

test('a clean, merged, idle worktree may go', () => {
  assert.deepEqual(verdict(base), { ok: true, why: 'PR #320 merged' });
  assert.equal(verdict({ ...base, branch: null, pr: null, onMain: true }).ok, true);
});

test('anything unfinished, unmerged, in use or the main checkout stays', () => {
  assert.equal(verdict({ ...base, main: true }).ok, false);
  assert.match(verdict({ ...base, changes: ['hub/src/a.js'] }).why, /1 uncommitted change: hub\/src\/a.js/);
  assert.match(verdict({ ...base, pr: 'OPEN' }).why, /pull request open/);
  assert.match(verdict({ ...base, pr: null }).why, /no pull request merged/);
  assert.match(verdict({ ...base, branch: null, pr: null, onMain: false }).why, /not in origin\/main/);
  assert.match(verdict({ ...base, recent: true }).why, /another session/);
});

test('reads git worktree list --porcelain', () => {
  const list = parseWorktrees('worktree /a\nHEAD 111\nbranch refs/heads/main\n\nworktree /b\nHEAD 222\ndetached\n');
  assert.deepEqual(list, [{ path: '/a', head: '111', branch: 'main' }, { path: '/b', head: '222', branch: null }]);
});
