import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import worker from '../src/index.js';
import { database } from './helpers.mjs';

function setup() {
  const { sqlite, db } = database();
  for (const file of readdirSync(new URL('../migrations/', import.meta.url)).filter(f => f.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(new URL('../migrations/' + file, import.meta.url), 'utf8'));
  }
  sqlite.exec(`
    INSERT INTO clients (slug, name) VALUES ('uep', 'UEP'), ('safe', 'Sober AF');
    INSERT INTO projects (client_id, slug, name, phase, position) VALUES (1, 'scheduler', 'Scheduler', 'uat', 1), (2, 'chapters', 'Chapters', 'prototype', 1);
    INSERT INTO users (email, name, role, client_id) VALUES ('molly@uep.org', 'Molly', 'ed', 1), ('eric@positivetribes.org', 'Eric', 'pt', NULL),
      ('sam@safe.org', 'Sam', 'ed', 2), ('tammie@uep.org', 'Tammie', 'staff', 1);
  `);
  const env = { DB: db, ADMIN_DB: database().db, HUB_DEV: '1', ASSETS: { fetch: () => new Response('asset') } };
  const call = async (who, path, method = 'GET', payload, origin = 'http://localhost') => {
    const r = await worker.fetch(new Request('http://localhost/api/' + path, {
      method, headers: { 'x-dev-email': who, 'content-type': 'application/json', origin },
      body: payload ? JSON.stringify(payload) : undefined
    }), env);
    return { status: r.status, body: await r.json() };
  };
  return { sqlite, call };
}
const ERIC = 'eric@positivetribes.org', MOLLY = 'molly@uep.org', TAMMIE = 'tammie@uep.org', SAM = 'sam@safe.org';

async function board(call) {
  const made = await call(ERIC, 'c/uep/boards', 'POST', { title: 'Rollout', intro: 'Pilot to Wave 5', project_id: 1 });
  assert.equal(made.status, 200);
  const id = made.body.boards[0].id;
  await call(ERIC, `c/uep/boards/${id}/lanes`, 'POST', { title: 'December' });
  const two = await call(ERIC, `c/uep/boards/${id}/lanes`, 'POST', { title: 'Pilot', note: 'Jan 11 to 24' });
  const [a, b] = two.body.boards[0].lanes.map(l => l.id);
  return { id, a, b };
}

test('a new board stays hidden from the client until Positive Tribes shows it', async () => {
  const { call } = setup();
  const { id } = await board(call);
  assert.equal((await call(MOLLY, 'c/uep/boards')).body.boards.length, 0);
  assert.equal((await call(MOLLY, `c/uep/boards/${id}/cards`, 'POST', { lane_id: 1, title: 'x' })).status, 404);
  assert.equal((await call(MOLLY, `c/uep/boards/${id}`, 'PATCH', { visible: true })).status, 403);
  await call(ERIC, `c/uep/boards/${id}`, 'PATCH', { visible: true });
  const seen = (await call(MOLLY, 'c/uep/boards')).body.boards;
  assert.equal(seen.length, 1);
  assert.equal(seen[0].visible, undefined, 'the client is not told the visibility flag');
  assert.deepEqual(seen[0].lanes.map(l => l.title), ['December', 'Pilot']);
});

test('another client never sees or touches the board', async () => {
  const { call } = setup();
  const { id, a } = await board(call);
  await call(ERIC, `c/uep/boards/${id}`, 'PATCH', { visible: true });
  await call(MOLLY, `c/uep/boards/${id}/cards`, 'POST', { lane_id: a, title: 'Send lists' });
  assert.equal((await call(SAM, 'c/uep/boards')).status, 404);
  assert.equal((await call(SAM, 'c/safe/boards')).body.boards.length, 0);
  // Ids from UEP's board through Sober AF's own workspace find nothing.
  assert.equal((await call(SAM, `c/safe/boards/${id}/cards`, 'POST', { lane_id: a, title: 'x' })).status, 404);
  assert.equal((await call(SAM, 'c/safe/cards/1', 'PATCH', { done: true })).status, 404);
  assert.equal((await call(SAM, 'c/safe/cards/1', 'DELETE')).status, 404);
});

test('the client adds, edits, ticks and moves cards', async () => {
  const { call, sqlite } = setup();
  const { id, a, b } = await board(call);
  await call(ERIC, `c/uep/boards/${id}`, 'PATCH', { visible: true });
  for (const title of ['One', 'Two', 'Three']) await call(MOLLY, `c/uep/boards/${id}/cards`, 'POST', { lane_id: a, title, owner: 'Molly', due_date: '2026-12-12' });
  const ids = sqlite.prepare('SELECT id FROM plan_cards ORDER BY id').all().map(r => r.id);
  const ticked = await call(TAMMIE, `c/uep/cards/${ids[0]}`, 'PATCH', { done: true });
  assert.equal(ticked.status, 200);
  const row = sqlite.prepare('SELECT done, done_by, done_at FROM plan_cards WHERE id = ?').get(ids[0]);
  assert.equal(row.done, 1); assert.equal(row.done_by, 'Tammie'); assert.ok(row.done_at);
  // Move Three to the top of Pilot, then Two above it.
  await call(MOLLY, `c/uep/cards/${ids[2]}`, 'PATCH', { lane_id: b, index: 0 });
  const moved = await call(MOLLY, `c/uep/cards/${ids[1]}`, 'PATCH', { lane_id: b, index: 0 });
  const lanes = moved.body.boards[0].lanes;
  assert.deepEqual(lanes[0].cards.map(c => c.title), ['One']);
  assert.deepEqual(lanes[1].cards.map(c => c.title), ['Two', 'Three']);
  // Reorder inside a column.
  const reorder = await call(MOLLY, `c/uep/cards/${ids[1]}`, 'PATCH', { index: 5 });
  assert.deepEqual(reorder.body.boards[0].lanes[1].cards.map(c => c.title), ['Three', 'Two']);
  const edited = await call(MOLLY, `c/uep/cards/${ids[0]}`, 'PATCH', { title: 'One, renamed', due_date: '' });
  assert.equal(edited.body.boards[0].lanes[0].cards[0].title, 'One, renamed');
  assert.equal(edited.body.boards[0].lanes[0].cards[0].due_date, '');
});

test('input is checked', async () => {
  const { call } = setup();
  const { id, a } = await board(call);
  const bad = [
    { lane_id: a, title: '' },
    { lane_id: a, title: 'x', due_date: '2027-02-30' },
    { lane_id: a, title: 'x', owner: 'y'.repeat(61) },
    { lane_id: 999, title: 'x' },
    { title: 'x' }
  ];
  for (const b of bad) assert.equal((await call(ERIC, `c/uep/boards/${id}/cards`, 'POST', b)).status, 400, JSON.stringify(b));
  await call(ERIC, `c/uep/boards/${id}/cards`, 'POST', { lane_id: a, title: 'ok' });
  assert.equal((await call(ERIC, 'c/uep/cards/1', 'PATCH', { done: 'yes' })).status, 400);
  assert.equal((await call(ERIC, 'c/uep/cards/1', 'PATCH', { index: -1 })).status, 400);
  // A write from another site is refused.
  assert.equal((await call(ERIC, 'c/uep/cards/1', 'PATCH', { done: true }, 'https://evil.example')).status, 403);
});

test('only the person who added a card, or Positive Tribes, deletes it; columns are Positive Tribes only', async () => {
  const { call } = setup();
  const { id, a } = await board(call);
  await call(ERIC, `c/uep/boards/${id}`, 'PATCH', { visible: true });
  const added = await call(MOLLY, `c/uep/boards/${id}/cards`, 'POST', { lane_id: a, title: 'Mine' });
  const card = added.body.boards[0].lanes[0].cards[0];
  assert.equal(card.can_delete, true);
  assert.equal((await call(TAMMIE, 'c/uep/boards')).body.boards[0].lanes[0].cards[0].can_delete, false);
  assert.equal((await call(TAMMIE, `c/uep/cards/${card.id}`, 'DELETE')).status, 403);
  assert.equal((await call(MOLLY, `c/uep/boards/${id}/lanes`, 'POST', { title: 'Mine' })).status, 403);
  assert.equal((await call(MOLLY, `c/uep/lanes/${a}`, 'PATCH', { title: 'x' })).status, 403);
  assert.equal((await call(ERIC, `c/uep/lanes/${a}`, 'DELETE')).status, 409, 'a column with cards stays');
  assert.equal((await call(MOLLY, `c/uep/cards/${card.id}`, 'DELETE')).status, 200);
  assert.equal((await call(ERIC, `c/uep/lanes/${a}`, 'DELETE')).status, 200);
});
