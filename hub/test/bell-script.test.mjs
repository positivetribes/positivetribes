import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inline, wranglerDb } from '../scripts/bell.mjs';

test('values go into the SQL as escaped literals, one per placeholder', () => {
  assert.equal(inline('SELECT 1 WHERE a = ? AND b = ? AND c = ?', ["it's", 3, null]), "SELECT 1 WHERE a = 'it''s' AND b = 3 AND c = NULL");
  assert.throws(() => inline('a = ? AND b = ?', [1]), /placeholders/);
  assert.throws(() => inline('a = ?', [1, 2]), /values/);
});

test('the wrangler stand-in answers all() and first() from the named database', async () => {
  const seen = [];
  const db = wranglerDb('positivetribes-admin-db', (database, sql) => { seen.push([database, sql]); return [{ n: 1 }, { n: 2 }]; });
  assert.deepEqual((await db.prepare('SELECT n FROM t WHERE at >= ?').bind('2026-12-01').all()).results, [{ n: 1 }, { n: 2 }]);
  assert.deepEqual(await db.prepare('SELECT n FROM t').first(), { n: 1 });
  assert.deepEqual(seen[0], ['positivetribes-admin-db', "SELECT n FROM t WHERE at >= '2026-12-01'"]);
});
