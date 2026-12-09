import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { database } from './helpers.mjs';
import worker from '../src/index.js';
import { withHistory, DETAILS_MAX } from '../src/stillbroken.js';

function setup() {
  const { sqlite, db } = database();
  for (const f of readdirSync(new URL('../migrations/', import.meta.url)).filter(f => f.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  }
  sqlite.exec(`
    INSERT INTO clients (slug, name) VALUES ('uep', 'UEP'), ('safe', 'Sober AF');
    INSERT INTO projects (client_id, slug, name) VALUES (1, 'scheduler', 'Scheduler'), (2, 'chapters', 'Chapters');
    INSERT INTO users (email, name, role, client_id) VALUES
      ('mona@example.org', 'Mona Sample', 'ed', 1), ('eric@positivetribes.org', 'Eric', 'pt', NULL), ('dana@safe.org', 'Dana', 'ed', 2);
    INSERT INTO items (client_id, project_id, kind, title, details, owner, answer, tier, status, added_by, position) VALUES
      (1, 1, 'problem', 'Copy link shows no message', 'Nothing said Link copied.', 'Test 4, step 6', 'Fixed: the message shows on top now.', 'must', 'built', 'Mona Sample', 1),
      (1, 1, 'problem', 'Still being fixed', 'Broken.', '', '', 'must', 'planned', 'Mona Sample', 2),
      (1, 1, 'question', 'Which gyms first?', '', 'Mona', '', 'must', 'new', 'Eric', 3);`);
  const env = { DB: db, HUB_DEV: '1', ASSETS: { fetch: () => new Response('asset') } };
  const call = (who, path, payload, method = 'POST') => worker.fetch(new Request('http://localhost' + path, {
    method, headers: { 'x-dev-email': who, 'content-type': 'application/json', origin: 'http://localhost' }, body: JSON.stringify(payload)
  }), env);
  return { sqlite, call, env };
}

test('the reporter sends a fixed problem back: Reported again, our fix kept in its history, the bell told', async () => {
  const { sqlite, call } = setup();
  const r = await call('mona@example.org', '/api/c/uep/items/1/still-broken', { note: 'Still nothing\non the iPad.' });
  assert.equal(r.status, 200);
  const item = sqlite.prepare('SELECT status, answer, details, done FROM items WHERE id = 1').get();
  assert.equal(item.status, 'new');
  assert.equal(item.answer, '');
  assert.equal(item.done, 0);
  assert.match(item.details, /^Nothing said Link copied\.\n\n\w{3} \d+ \(Positive Tribes\): Fixed: the message shows on top now\.\n\n\w{3} \d+ \(Mona Sample\): Still broken: Still nothing on the iPad\.$/);
  const e = sqlite.prepare("SELECT action, detail, actor_email FROM events WHERE item_id = 1 ORDER BY id DESC LIMIT 1").get();
  assert.deepEqual({ ...e }, { action: 'status', detail: 'Still broken: Still nothing on the iPad.', actor_email: 'mona@example.org' });
  // Once it's back with us it can't be sent back again until we mark it fixed.
  assert.equal((await call('mona@example.org', '/api/c/uep/items/1/still-broken', { note: 'Again' })).status, 409);
});

test('still broken is only for an open fixed problem, with a note, on your own client', async () => {
  const { sqlite, call, env } = setup();
  assert.equal((await call('mona@example.org', '/api/c/uep/items/2/still-broken', { note: 'x' })).status, 409);
  assert.equal((await call('mona@example.org', '/api/c/uep/items/3/still-broken', { note: 'x' })).status, 400);
  assert.equal((await call('mona@example.org', '/api/c/uep/items/1/still-broken', { note: '   ' })).status, 400);
  assert.equal((await call('dana@safe.org', '/api/c/uep/items/1/still-broken', { note: 'x' })).status, 404);
  // Another client's item under your own slug, a note too long, a write from another site, and a form post are all refused.
  sqlite.exec("INSERT INTO items (client_id, project_id, kind, title, tier, status, added_by, position) VALUES (2, 2, 'problem', 'Theirs', 'must', 'built', 'Dana', 1)");
  const theirs = sqlite.prepare("SELECT id FROM items WHERE title = 'Theirs'").get().id;
  assert.equal((await call('mona@example.org', `/api/c/uep/items/${theirs}/still-broken`, { note: 'x' })).status, 404);
  assert.equal((await call('mona@example.org', '/api/c/uep/items/1/still-broken', { note: 'x'.repeat(601) })).status, 400);
  const raw = (headers, payload) => worker.fetch(new Request('http://localhost/api/c/uep/items/1/still-broken', { method: 'POST', headers: { 'x-dev-email': 'mona@example.org', ...headers }, body: payload }), env);
  assert.equal((await raw({ 'content-type': 'application/json', origin: 'https://evil.example' }, '{"note":"x"}')).status, 403);
  assert.equal((await raw({ 'content-type': 'application/x-www-form-urlencoded', origin: 'http://localhost' }, 'note=x')).status, 415);
  assert.equal(sqlite.prepare('SELECT status FROM items WHERE id = 1').get().status, 'built');
  sqlite.exec("UPDATE items SET done = 1 WHERE id = 1");
  assert.equal((await call('mona@example.org', '/api/c/uep/items/1/still-broken', { note: 'x' })).status, 409);
  // The general status rule is unchanged: a client still can't set any status directly.
  sqlite.exec("UPDATE items SET done = 0 WHERE id = 1");
  assert.equal((await call('mona@example.org', '/api/c/uep/items/1', { status: 'new' }, 'PATCH')).status, 403);
  assert.equal(sqlite.prepare('SELECT status FROM items WHERE id = 1').get().status, 'built');
});

test('the history fits the editor limit: our fix note is shortened first, and a report too long to add to says so', () => {
  const now = Date.parse('2026-12-09T15:00:00Z');
  const short = withHistory({ details: 'Broke.', answer: 'Fixed it.', answeredAt: Date.parse('2026-12-08T20:00:00Z'), note: 'Not on iPad.', name: 'Tammie Koenig', now });
  assert.equal(short, 'Broke.\n\nDec 8 (Positive Tribes): Fixed it.\n\nDec 9 (Tammie Koenig): Still broken: Not on iPad.');
  const long = withHistory({ details: 'x'.repeat(1500), answer: 'y'.repeat(800), answeredAt: now, note: 'Still.', name: 'T', now });
  assert.equal(long.length, DETAILS_MAX);
  assert.match(long, /y…\n\nDec 9 \(T\): Still broken: Still\.$/);
  assert.equal(withHistory({ details: 'x'.repeat(1990), answer: 'y', answeredAt: now, note: 'Still.', name: 'T', now }), null);
});
