import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSql, parseArgs, sq } from '../scripts/item.mjs';

const item = { id: 121, client_id: 1, project_id: 2, kind: 'change', title: 'T-shirt sizes', details: 'd', answer: '', tier: 'must', phase: 'review', done: 0, due_date: '' };

test('quotes are escaped in every value', () => {
  assert.equal(sq("didn't"), "'didn''t'");
  assert.throws(() => sq('a\u0000b'));
  const sql = buildSql(item, { answer: "It's fixed'); DROP TABLE items;--" });
  assert.match(sql, /answer = 'It''s fixed''\); DROP TABLE items;--'/);
});

test('each change writes the event the app would, so the bell matches', () => {
  const sql = buildSql(item, { done: 1, answer: 'Fixed.', phase: 'full', due_date: '2026-11-20' });
  assert.match(sql, /^UPDATE items SET answer = 'Fixed\.', done = 1, phase = 'full', due_date = '2026-11-20', updated_at = CURRENT_TIMESTAMP WHERE id = 121 AND client_id = 1;/);
  assert.match(sql, /'answered', 'T-shirt sizes', 'change', 'Fixed\.'/);
  assert.match(sql, /'done', 'T-shirt sizes', 'change', ''/);
  assert.match(sql, /'phase', 'T-shirt sizes', 'change', 'Not decided yet → In the build'/);
  assert.equal(sql.split('\n').length, 4);
});

test('a tier change moves it to the end of its new tier; title edits log under the new title', () => {
  const sql = buildSql(item, { tier: 'nice', title: 'Shirts' });
  assert.match(sql, /position = \(SELECT COALESCE\(MAX\(position\), 0\) \+ 1 FROM items WHERE client_id = 1 AND project_id IS 2 AND kind = 'change' AND tier = 'nice'\)/);
  assert.match(sql, /'tier', 'Shirts', 'change', 'Must have → Nice to have'/);
  assert.match(sql, /'edited', 'Shirts', 'change', 'Changed title'/);
});

test('no change, no SQL', () => {
  assert.equal(buildSql(item, { phase: 'review', done: 0 }), '');
});

test('arguments are checked before anything runs', () => {
  assert.deepEqual(parseArgs(['uep', '121', '--done', '--due', 'none']), { slug: 'uep', id: 121, changes: { done: 1, due_date: '' }, apply: false });
  assert.throws(() => parseArgs(['UEP; drop', '1', '--done']));
  assert.throws(() => parseArgs(['uep', '1 OR 1=1', '--done']));
  assert.throws(() => parseArgs(['uep', '1', '--phase', 'shipped']));
  assert.throws(() => parseArgs(['uep', '1', '--due', 'tomorrow']));
  assert.throws(() => parseArgs(['uep', '1']));
  assert.throws(() => parseArgs(['uep', '1', '--answer']));
});

test('--asks-back marks an answered question, and closing it clears the mark', () => {
  const q = { ...item, kind: 'question', answer: 'Yes. For 2: (a) or (b)?', asks_back: 0 };
  assert.deepEqual(parseArgs(['uep', '194', '--asks-back']).changes, { asks_back: 1 });
  assert.match(buildSql(q, { asks_back: 1 }), /asks_back = 1/);
  assert.match(buildSql({ ...q, asks_back: 1 }, { done: 1 }), /asks_back = 0/);
  assert.throws(() => buildSql({ ...q, answer: '' }, { asks_back: 1 }), /needs an answer/);
  assert.throws(() => buildSql({ ...q, kind: 'change' }, { asks_back: 1 }), /questions only/);
});

test('a new item is one INSERT plus its added event, values quoted', async () => {
  const { buildNewSql } = await import('../scripts/item.mjs');
  const args = parseArgs(['uep', 'new', '--project', '1', '--title', "Lead's waiver link", '--tier', 'nice', '--details', 'd', '--owner', 'Molly']);
  assert.equal(args.isNew, true);
  assert.equal(args.item.phase, 'review');
  const sql = buildNewSql(1, args.item, { email: 'e@x', name: 'Eric Roberts' });
  const [insert, event] = sql.split('\n');
  assert.match(insert, /^INSERT INTO items \(client_id, project_id, kind, title, details, owner, tier, phase, position, added_by\) VALUES \(1, 1, 'change', 'Lead''s waiver link', 'd', 'Molly', 'nice', 'review', \(SELECT COALESCE\(MAX\(position\), 0\) \+ 1 FROM items WHERE client_id = 1 AND project_id = 1 AND kind = 'change' AND tier = 'nice'\), 'Eric Roberts'\);$/);
  assert.match(event, /VALUES \(1, last_insert_rowid\(\), 'added', 'Lead''s waiver link', 'change', 'd', 'e@x', 'Eric Roberts', CURRENT_TIMESTAMP\);$/);
});

test('new items check their arguments too', () => {
  assert.throws(() => parseArgs(['uep', 'new', '--title', 'x', '--tier', 'nice']));
  assert.throws(() => parseArgs(['uep', 'new', '--project', '1', '--tier', 'nice']));
  assert.throws(() => parseArgs(['uep', 'new', '--project', '1', '--title', 'x']));
  assert.throws(() => parseArgs(['uep', 'new', '--project', '1 OR 1=1', '--title', 'x', '--tier', 'nice']));
  assert.throws(() => parseArgs(['uep', 'new', '--project', '1', '--title', 'x', '--tier', 'nice', '--kind', 'request']));
  assert.equal(parseArgs(['uep', 'new', '--project', '1', '--title', 'x', '--tier', 'must', '--kind', 'problem']).item.phase, 'full');
});

test('--answer on a question adds Eric\'s reply to its thread instead of replacing the answer', async () => {
  const { readFileSync } = await import('node:fs');
  const { database } = await import('./helpers.mjs');
  const { sqlite } = database();
  for (const f of ['0001_init.sql', '0002_legacy_ids.sql', '0041_item_asks_back.sql']) sqlite.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  sqlite.exec(`INSERT INTO clients (slug, name) VALUES ('uep', 'UEP');
    INSERT INTO projects (client_id, slug, name) VALUES (1, 's', 'S');
    INSERT INTO users (email, name, role) VALUES ('eric@positivetribes.org', 'Eric', 'pt');
    INSERT INTO items (client_id, project_id, kind, title, answer, tier, position) VALUES (1, 1, 'question', 'Q', 'Tam: staff.', 'must', 1);
    INSERT INTO events (client_id, item_id, action, item_title, item_kind, actor_email, actor_name) VALUES (1, 1, 'answered', 'Q', 'question', 'tammie@example.org', 'Tam');`);
  sqlite.exec(readFileSync(new URL('../migrations/0052_item_replies.sql', import.meta.url), 'utf8'));
  const q = sqlite.prepare('SELECT * FROM items WHERE id = 1').get();
  sqlite.exec(buildSql(q, { answer: "Eric: volunteers, it's weekdays." }));
  assert.deepEqual(sqlite.prepare('SELECT author_name, author_pt, body FROM item_replies ORDER BY id').all().map(r => ({ ...r })), [
    { author_name: 'Tam', author_pt: 0, body: 'Tam: staff.' }, { author_name: 'Eric', author_pt: 1, body: "Eric: volunteers, it's weekdays." }]);
  assert.equal(sqlite.prepare('SELECT answer FROM items WHERE id = 1').get().answer, "Eric: volunteers, it's weekdays.");
  assert.throws(() => buildSql(q, { answer: '' }), /replies now/);
});

test('a reply that asks the client to do something cannot close the question in the same step (UEP #275)', () => {
  const q = { ...item, kind: 'question', answer: '', asks_back: 0, done: 0 };
  assert.throws(() => buildSql(q, { done: 1, answer: 'Fixed on the preview. To retest, add a new Sam and press Run now.' }), /asks the client/);
  assert.throws(() => buildSql(q, { done: 1, answer: 'Which do you prefer, (a) or (b)?' }), /asks the client/);
  assert.throws(() => buildSql({ ...q, answer: 'Pick one?' }, { done: 1, asks_back: 1 }), /drop --done/);
  assert.match(buildSql(q, { done: 1, answer: 'Thanks, all done on our side.' }), /done = 1/);
  assert.match(buildSql(q, { done: 1, answer: 'Thanks, please ignore the old email.', asks_nothing: true }), /done = 1/);
  assert.match(buildSql(q, { answer: 'To retest, press Run now.', asks_back: 1 }), /asks_back = 1/);
  assert.equal(parseArgs(['uep', '275', '--asks-nothing']).changes.asks_nothing, true);
});

test('--status logs the status event in the app\'s words, and declining closes the item', () => {
  const problem = { ...item, kind: 'problem', status: 'new', title: 'Email did not say Climb On' };
  const built = buildSql(problem, parseArgs(['uep', '292', '--status', 'built']).changes);
  assert.match(built, /^UPDATE items SET status = 'built', updated_at/);
  assert.match(built, /'status', 'Email did not say Climb On', 'problem', 'Fixed, ready to retest'/);
  assert.equal(built.split('\n').length, 2);
  const declined = buildSql({ ...item, status: 'new' }, { status: 'declined' });
  assert.match(declined, /status = 'declined', done = 1/);
  assert.doesNotMatch(declined, /'done'/);
  assert.match(buildSql({ ...item, tier: 'nice', status: 'new' }, { status: 'planned' }), /'status', 'T-shirt sizes', 'change', 'On the wishlist'/);
  assert.match(buildSql({ ...item, status: 'declined', done: 1 }, { status: 'planned' }), /status = 'planned', done = 0/);
  assert.match(buildSql({ ...item, status: 'built', done: 1 }, { done: 0 }), /status = 'new', done = 0/);
  assert.throws(() => buildSql({ ...item, kind: 'question' }, { status: 'built' }), /changes and problems/);
  assert.throws(() => parseArgs(['uep', '1', '--status', 'shipped']), /--status is one of/);
});
