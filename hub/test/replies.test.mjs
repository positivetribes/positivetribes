import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../src/index.js';
import { database } from './helpers.mjs';

const BEFORE = ['0001_init.sql', '0002_legacy_ids.sql', '0003_releases.sql', '0004_release_url.sql', '0005_release_script.sql', '0006_release_window.sql', '0007_project_live_url.sql', '0008_documents.sql', '0009_hub_ideas.sql', '0010_hub_idea_images.sql', '0011_documents_for_everyone.sql', '0012_notifications.sql', '0013_notification_clear.sql', '0014_last_seen.sql', '0015_care_plans.sql', '0016_patch_triage.sql', '0017_document_date.sql', '0018_client_salesforce_url.sql', '0019_project_has_prototype.sql', '0020_client_logo.sql', '0021_client_logo_soberaf.sql', '0022_project_next_note.sql', '0023_item_status.sql', '0024_patch_replies.sql', '0025_item_releases.sql', '0026_change_estimates.sql', '0027_donated_changes.sql', '0028_estimate_lines.sql', '0029_agreement_ref.sql', '0031_item_proposal.sql', '0033_timeline.sql', '0037_item_images.sql', '0038_requirements.sql', '0041_item_asks_back.sql', '0043_client_email.sql', '0044_client_photos.sql', '0045_item_files.sql', '0046_rotating_banners.sql'];
const migrate = (sqlite, file) => sqlite.exec(readFileSync(new URL('../migrations/' + file, import.meta.url), 'utf8'));

function setup(seed = '') {
  const { sqlite, db } = database();
  for (const file of BEFORE) migrate(sqlite, file);
  sqlite.exec(`
    INSERT INTO clients (slug, name) VALUES ('uep', 'UEP'), ('safe', 'Sober AF');
    INSERT INTO projects (client_id, slug, name) VALUES (1, 'scheduler', 'Scheduler'), (2, 'chapters', 'Chapters');
    INSERT INTO users (email, name, role, client_id) VALUES
      ('molly@example.org', 'Mo Director', 'ed', 1), ('eric@positivetribes.org', 'Eric', 'pt', NULL), ('dana@example.net', 'Dee', 'ed', 2),
      ('tammie@example.org', 'Tam Staff', 'staff', 1);
    INSERT INTO items (client_id, project_id, kind, title, owner, tier, phase, position) VALUES
      (1, 1, 'question', 'Who books rides?', 'Mo Director', 'must', 'review', 1),
      (1, 1, 'change', 'Bigger logo', '', 'must', 'review', 2),
      (2, 2, 'question', 'Chapter names?', 'Dee', 'must', 'review', 1);
    ${seed}
  `);
  migrate(sqlite, '0052_item_replies.sql');
  migrate(sqlite, '0053_estimate_picks.sql');
  migrate(sqlite, '0054_item_states.sql');
  const env = { DB: db, HUB_DEV: '1', ASSETS: { fetch: () => new Response('asset') } };
  const call = (who, path, method = 'GET', payload, headers = {}) => worker.fetch(new Request('http://localhost' + path, {
    method,
    headers: { ...(who ? { 'x-dev-email': who } : {}), 'content-type': 'application/json', ...(method !== 'GET' ? { origin: 'http://localhost' } : {}), ...headers },
    body: payload ? JSON.stringify(payload) : undefined
  }), env);
  const item = id => sqlite.prepare('SELECT * FROM items WHERE id = ?').get(id);
  const replies = id => sqlite.prepare('SELECT * FROM item_replies WHERE item_id = ? ORDER BY id').all(id);
  return { sqlite, call, item, replies };
}
const R = '/api/c/uep/items/1/replies';
const listed = async (call, who, id = 1) => (await (await call(who, '/api/c/uep/items')).json()).items.find(i => i.id === id);

test('migration: each answered question carries its answer over as the first reply, credited to the newest answerer', () => {
  const { sqlite, replies } = setup(`
    INSERT INTO items (client_id, project_id, kind, title, answer, tier, phase, position, updated_at) VALUES
      (1, 1, 'question', 'Answered by Tam last', 'Both', 'must', 'review', 3, '2026-12-01 10:00:00'),
      (1, 1, 'question', 'No event', 'From the old site', 'must', 'review', 4, '2026-11-01 09:00:00'),
      (1, 1, 'question', 'Gone user', 'Hers', 'must', 'review', 5, '2026-11-02 09:00:00'),
      (1, 1, 'change', 'A change with our reply', 'Out of scope', 'must', 'review', 6, '2026-11-02 09:00:00'),
      (1, 1, 'question', 'Blank', '   ', 'must', 'review', 7, '2026-11-02 09:00:00');
    INSERT INTO events (client_id, item_id, action, item_title, item_kind, detail, actor_email, actor_name, at) VALUES
      (1, 4, 'answered', 'x', 'question', 'Old', 'eric@positivetribes.org', 'Eric Roberts', '2026-12-07 15:00:00'),
      (1, 4, 'answered', 'x', 'question', 'Both', 'TAMMIE@example.org', 'T', '2026-12-07 15:14:00'),
      (1, 6, 'answered', 'x', 'question', 'Hers', 'left@example.org', 'Lee', '2026-11-02 09:00:00'),
      (2, 4, 'answered', 'x', 'question', 'Other client, same item id', 'dana@example.net', 'Dee', '2026-12-08 00:00:00');
  `);
  const all = sqlite.prepare('SELECT item_id, user_id, author_email, author_name, author_pt, body, created_at FROM item_replies ORDER BY item_id').all();
  assert.deepEqual(all.map(r => ({ ...r })), [
    // The newest answered event on this client's item wins (not the other client's event with the same item id);
    // the name is the user's current name.
    { item_id: 4, user_id: 4, author_email: 'tammie@example.org', author_name: 'Tam Staff', author_pt: 0, body: 'Both', created_at: '2026-12-07 15:14:00' },
    // No answered event: Positive Tribes, dated when the item was last saved.
    { item_id: 5, user_id: null, author_email: '', author_name: 'Positive Tribes', author_pt: 1, body: 'From the old site', created_at: '2026-11-01 09:00:00' },
    // Someone no longer in users keeps the name the event logged.
    { item_id: 6, user_id: null, author_email: 'left@example.org', author_name: 'Lee', author_pt: 0, body: 'Hers', created_at: '2026-11-02 09:00:00' }
  ]);
  // Changes keep "Our reply" in items.answer; blank answers are not replies; items.answer is untouched.
  assert.equal(replies(7).length, 0);
  assert.equal(replies(8).length, 0);
  assert.equal(sqlite.prepare('SELECT answer FROM items WHERE id = 4').get().answer, 'Both');
});

test('two people answering keep both answers, oldest first, and items.answer is the newest', async () => {
  const { call, item, sqlite } = setup();
  assert.equal((await call('eric@positivetribes.org', R, 'POST', { body: 'Volunteers book them.' })).status, 201);
  assert.equal((await call('tammie@example.org', R, 'POST', { body: 'And staff on weekends.' })).status, 201);
  assert.equal(item(1).answer, 'And staff on weekends.');
  const q = await listed(call, 'tammie@example.org');
  assert.deepEqual(q.replies.map(r => [r.name, r.pt, r.body, r.mine, r.editable]), [
    ['Eric', true, 'Volunteers book them.', false, false],
    ['Tam Staff', false, 'And staff on weekends.', true, true]]);
  assert.match(q.replies[0].created_at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  assert.equal(q.replies[0].edited_at, null);
  // Never an email, for anyone.
  assert.doesNotMatch(JSON.stringify(q.replies), /@/);
  // Positive Tribes may edit any; only questions carry replies.
  assert.deepEqual((await listed(call, 'eric@positivetribes.org')).replies.map(r => r.editable), [true, true]);
  assert.equal((await listed(call, 'eric@positivetribes.org', 2)).replies, undefined);
  // Each reply is the 'answered' event the bell, emails and Waiting on you already read.
  const events = sqlite.prepare("SELECT action, detail, actor_name FROM events WHERE item_id = 1 ORDER BY id").all();
  assert.deepEqual(events.map(e => [e.action, e.detail, e.actor_name]), [['answered', 'Volunteers book them.', 'Eric'], ['answered', 'And staff on weekends.', 'Tam Staff']]);
});

test('a reply can close the question or change who answers; checks its input', async () => {
  const { call, item, sqlite } = setup();
  assert.equal((await call('molly@example.org', R, 'POST', { body: '  ' })).status, 400);
  assert.equal((await call('molly@example.org', R, 'POST', { body: 'x'.repeat(2001) })).status, 400);
  assert.equal((await call('molly@example.org', R, 'POST', { body: 'ok', done: 'yes' })).status, 400);
  assert.equal((await call('molly@example.org', R, 'POST', { body: 'ok', asks_back: true })).status, 403);
  assert.equal((await call('molly@example.org', '/api/c/uep/items/2/replies', 'POST', { body: 'ok' })).status, 400, 'questions only');
  assert.equal((await call('molly@example.org', R, 'POST', { body: 'ok' }, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await call('molly@example.org', R, 'POST', { body: 'ok' }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await call('molly@example.org', R + '/1', 'POST', { body: 'ok' })).status, 404);
  assert.equal((await call('molly@example.org', R, 'GET')).status, 404);
  assert.equal((await call('molly@example.org', R, 'POST', { body: 'Tam knows', owner: 'Tam Staff' })).status, 201);
  assert.equal(item(1).owner, 'Tam Staff');
  assert.equal((await call('tammie@example.org', R, 'POST', { body: 'Volunteers', done: true })).status, 201);
  assert.equal(item(1).done, 1);
  assert.deepEqual(sqlite.prepare("SELECT action FROM events WHERE item_id = 1 ORDER BY id").all().map(e => e.action), ['answered', 'edited', 'answered']);
});

test('only the author edits or deletes a reply (Positive Tribes any); a stale edit is refused', async () => {
  const { call, item, replies } = setup();
  await call('molly@example.org', R, 'POST', { body: 'Volunteers' });
  const id = replies(1)[0].id;
  assert.equal((await call('tammie@example.org', R + '/' + id, 'PATCH', { body: 'Staff' })).status, 403);
  assert.equal((await call('tammie@example.org', R + '/' + id, 'DELETE')).status, 403);
  assert.equal((await call('molly@example.org', R + '/' + id, 'PATCH', { body: 'Volunteers, mostly', was: 'Volunteers' })).status, 200);
  assert.equal(item(1).answer, 'Volunteers, mostly');
  assert.ok(replies(1)[0].edited_at);
  // Eric fixes a typo while Mo's second tab still shows the first version: her save is refused, nothing lost.
  assert.equal((await call('eric@positivetribes.org', R + '/' + id, 'PATCH', { body: 'Volunteers, mostly.' })).status, 200);
  const stale = await call('molly@example.org', R + '/' + id, 'PATCH', { body: 'Volunteers only', was: 'Volunteers, mostly' });
  assert.equal(stale.status, 409);
  const body = await stale.json();
  assert.match(body.error, /changed while you were editing/);
  assert.equal(body.items.find(i => i.id === 1).replies[0].body, 'Volunteers, mostly.');
  assert.equal(replies(1)[0].body, 'Volunteers, mostly.');
  assert.equal((await call('molly@example.org', R + '/' + id, 'PATCH', { body: '' })).status, 400);
  // Deleting the last reply empties the answer and any asks-back.
  await call('eric@positivetribes.org', R, 'POST', { body: 'Which days?', asks_back: true });
  assert.equal(item(1).asks_back, 1);
  await call('eric@positivetribes.org', R + '/' + replies(1)[1].id, 'DELETE');
  assert.equal(item(1).answer, 'Volunteers, mostly.');
  assert.equal(item(1).asks_back, 1, 'a reply is still there');
  assert.equal((await call('molly@example.org', R + '/' + id, 'DELETE')).status, 200);
  assert.equal(item(1).answer, '');
  assert.equal(item(1).asks_back, 0);
  assert.equal((await call('molly@example.org', R + '/' + id, 'DELETE')).status, 404);
});

test('asks-back: our reply sets it, the client\'s reply clears it, closing clears it', async () => {
  const { call, item } = setup();
  await call('eric@positivetribes.org', R, 'POST', { body: 'Yes to 1. For 2: (a) or (b)?', asks_back: true });
  assert.equal(item(1).asks_back, 1);
  await call('eric@positivetribes.org', R, 'POST', { body: 'Also: by Friday, please.' });
  assert.equal(item(1).asks_back, 1, 'left alone when not sent');
  await call('molly@example.org', R, 'POST', { body: '(a)' });
  assert.equal(item(1).asks_back, 0);
  await call('eric@positivetribes.org', R, 'POST', { body: 'One more: who signs?', asks_back: true, done: true });
  assert.equal(item(1).asks_back, 0);
});

test('replies stay inside their client', async () => {
  const { call, replies } = setup();
  await call('molly@example.org', R, 'POST', { body: 'Volunteers' });
  const id = replies(1)[0].id;
  assert.equal((await call('dana@example.net', R, 'POST', { body: 'hi' })).status, 404);
  assert.equal((await call('dana@example.net', R + '/' + id, 'DELETE')).status, 404);
  // A reply id from another item (or another client's item) is not found through this one.
  assert.equal((await call('dana@example.net', '/api/c/safe/items/3/replies/' + id, 'DELETE')).status, 404);
  assert.equal((await call('eric@positivetribes.org', '/api/c/safe/items/3/replies/' + id, 'PATCH', { body: 'x' })).status, 404);
  assert.equal((await call('eric@positivetribes.org', '/api/c/safe/items/1/replies', 'POST', { body: 'x' })).status, 404, 'item 1 is UEP\'s');
  const safeQ = (await (await call('dana@example.net', '/api/c/safe/items')).json()).items[0];
  assert.deepEqual(safeQ.replies, []);
  assert.equal(replies(1).length, 1);
});

test('an answer sent the old way (PATCH answer) is added as a reply, never written over another', async () => {
  const { call, item, replies } = setup();
  await call('eric@positivetribes.org', '/api/c/uep/items/1', 'PATCH', { answer: 'Eric: volunteers.' });
  // Tam's page was opened before Eric answered: her save used to replace his.
  assert.equal((await call('tammie@example.org', '/api/c/uep/items/1', 'PATCH', { owner: 'Mo Director', answer: 'Tam: staff too.', done: false })).status, 200);
  assert.deepEqual(replies(1).map(r => [r.author_name, r.body]), [['Eric', 'Eric: volunteers.'], ['Tam Staff', 'Tam: staff too.']]);
  assert.equal(item(1).answer, 'Tam: staff too.');
  // The same text again adds nothing; clearing it is refused (delete the reply instead).
  await call('tammie@example.org', '/api/c/uep/items/1', 'PATCH', { answer: 'Tam: staff too.' });
  assert.equal(replies(1).length, 2);
  assert.equal((await call('tammie@example.org', '/api/c/uep/items/1', 'PATCH', { answer: '' })).status, 400);
  // A change's reply is still one field ("Our reply"), with no thread.
  await call('eric@positivetribes.org', '/api/c/uep/items/2', 'PATCH', { answer: 'Out of scope.' });
  assert.equal(item(2).answer, 'Out of scope.');
  assert.equal(replies(2).length, 0);
});

test('stale-write guard: an edit based on an older title or details is refused with the newer item', async () => {
  const { call, item, sqlite } = setup();
  const P = '/api/c/uep/items/1';
  assert.equal((await call('eric@positivetribes.org', P, 'PATCH', { title: 'Who books the rides?', was: { title: 'Who books rides?' } })).status, 200);
  const stale = await call('molly@example.org', P, 'PATCH', { title: 'Who books rides and vans?', details: 'Weekends too', was: { title: 'Who books rides?', details: '' } });
  assert.equal(stale.status, 409);
  const body = await stale.json();
  assert.deepEqual(body.conflict, ['title']);
  assert.match(body.error, /^Eric changed this title while you had it open/);
  assert.equal(body.items.find(i => i.id === 1).title, 'Who books the rides?');
  assert.equal(item(1).title, 'Who books the rides?');
  assert.equal(item(1).details, '', 'nothing from the refused save was written');
  // Fields the editor didn't base on are not checked; a move or a reply in between is no conflict.
  await call('molly@example.org', '/api/c/uep/items/1/replies', 'POST', { body: 'Volunteers' });
  assert.equal((await call('molly@example.org', P, 'PATCH', { details: 'Weekends too', was: { details: '' } })).status, 200);
  assert.equal((await call('molly@example.org', P, 'PATCH', { was: 'old' })).status, 400);
  // Requests without was (one-tap buttons, scripts) work as before.
  assert.equal((await call('molly@example.org', P, 'PATCH', { tier: 'nice' })).status, 200);
  assert.equal(sqlite.prepare('SELECT tier FROM items WHERE id = 1').get().tier, 'nice');
});

test('deleting a question deletes its replies', async () => {
  const { call, replies } = setup();
  await call('molly@example.org', R, 'POST', { body: 'Volunteers' });
  assert.equal((await call('eric@positivetribes.org', '/api/c/uep/items/1', 'DELETE')).status, 200);
  assert.equal(replies(1).length, 0);
});

test('a reply someone else edited says who edited it; the author\'s own edit does not', async () => {
  const { call, replies } = setup();
  await call('molly@example.org', R, 'POST', { body: 'Volunteers' });
  const id = replies(1)[0].id;
  await call('eric@positivetribes.org', R + '/' + id, 'PATCH', { body: 'Volunteers.' });
  assert.equal((await listed(call, 'molly@example.org')).replies[0].edited_by, 'Eric');
  await call('molly@example.org', R + '/' + id, 'PATCH', { body: 'Volunteers, mostly.' });
  assert.equal((await listed(call, 'molly@example.org')).replies[0].edited_by, '');
});

test('a reply can show a change card under it: Positive Tribes only, same client, suggested changes only', async () => {
  const { sqlite, call, replies } = setup(`INSERT INTO items (client_id, project_id, kind, title, tier, phase, position) VALUES (2, 2, 'change', 'Their change', 'nice', 'review', 2);`);
  const PT = 'eric@positivetribes.org';
  // Item 2 is UEP's change; item 3 is a Sober AF question; item 4 is Sober AF's change.
  assert.equal((await call('molly@example.org', R, 'POST', { body: 'See the card', change_id: 2 })).status, 403, 'clients do not link cards');
  assert.equal((await call(PT, R, 'POST', { body: 'x', change_id: 4 })).status, 404, 'another client\'s change');
  assert.equal((await call(PT, R, 'POST', { body: 'x', change_id: 1 })).status, 404, 'a question is not a change card');
  assert.equal((await call(PT, R, 'POST', { body: 'x', change_id: 'two' })).status, 404);
  assert.equal(replies(1).length, 0, 'nothing saved by a refused link');
  const r = await call(PT, R, 'POST', { body: 'Pick the parts you want below.', change_id: 2 });
  assert.equal(r.status, 201);
  const id = replies(1)[0].id;
  assert.equal(replies(1)[0].change_item_id, 2);
  assert.equal((await listed(call, 'tammie@example.org')).replies[0].change_id, 2, 'everyone on the client\'s hub sees the card under the reply');
  // Positive Tribes can move or clear the card on an existing reply without it counting as an edit.
  const events = () => sqlite.prepare("SELECT COUNT(*) AS n FROM events WHERE action = 'answered'").get().n;
  const before = events();
  assert.equal((await call(PT, R + '/' + id, 'PATCH', { body: 'Pick the parts you want below.', change_id: null })).status, 200);
  assert.equal(replies(1)[0].change_item_id, null);
  assert.equal(replies(1)[0].edited_at, null, 'not an edit of the words');
  assert.equal(events(), before, 'no bell for showing a card');
  assert.equal((await call(PT, R + '/' + id, 'PATCH', { body: 'Pick the parts you want below.', change_id: 2 })).status, 200);
  assert.equal((await call('molly@example.org', '/api/c/uep/items/1/replies', 'POST', { body: 'ok' })).status, 201);
  const mine = replies(1)[1].id;
  assert.equal((await call('molly@example.org', R + '/' + mine, 'PATCH', { body: 'ok', change_id: 2 })).status, 403, 'not even on their own reply');
  // Deleting the change card leaves the reply and drops the link.
  assert.equal((await call(PT, '/api/c/uep/items/2', 'DELETE')).status, 200);
  assert.equal(replies(1)[0].change_item_id, null);
  assert.equal((await listed(call, PT)).replies[0].change_id, null);
});
