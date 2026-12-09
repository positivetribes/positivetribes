import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { database } from './helpers.mjs';
import { stateOf, stateSpan } from '../src/itemstate.js';
import { listForClient } from '../src/notifications.js';
import { backlogEvents, buildInbox } from '../src/admin.js';

function setup() {
  const h = database();
  for (const f of readdirSync(new URL('../migrations/', import.meta.url)).filter(f => f.endsWith('.sql')).sort()) {
    h.sqlite.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  }
  h.sqlite.exec(`
    INSERT INTO clients (slug, name) VALUES ('demo', 'Demo'), ('other', 'Other');
    INSERT INTO projects (client_id, slug, name) VALUES (1, 'app', 'App'), (2, 'app', 'App');
    INSERT INTO users (email, name, role, client_id, created_at) VALUES ('dana@example.org', 'Dana Director', 'ed', 1, '2026-01-01'),
      ('sam@example.org', 'Sam Staff', 'staff', 1, '2026-01-01'), ('pt@example.org', 'Pat Tribe', 'pt', NULL, '2026-01-01');`);
  return h;
}
const states = (h, id) => h.sqlite.prepare('SELECT state_from, state_to FROM item_states WHERE item_id = ? ORDER BY id').all(id).map(r => r.state_from + '>' + r.state_to);

test('triggers log each change of state, from every path, and nothing for edits that change no state', () => {
  const h = setup();
  h.sqlite.exec("INSERT INTO items (id, client_id, project_id, kind, title, tier, added_by, position) VALUES (5, 1, 1, 'problem', 'Copy link', 'must', 'Dana Director', 1)");
  h.sqlite.exec("UPDATE items SET details = 'more words' WHERE id = 5");
  h.sqlite.exec("UPDATE items SET status = 'built', answer = 'Fixed it' WHERE id = 5");
  h.sqlite.exec("UPDATE items SET done = 1 WHERE id = 5");
  assert.deepEqual(states(h, 5), ['>new', 'new>built', 'built>closed']);
  h.sqlite.exec("INSERT INTO items (id, client_id, project_id, kind, title, tier, added_by, position) VALUES (6, 1, 1, 'question', 'Which gyms?', 'must', 'Pat Tribe', 2)");
  h.sqlite.exec("UPDATE items SET answer = 'Sportrock' WHERE id = 6");
  h.sqlite.exec("UPDATE items SET answer = 'Sportrock first' WHERE id = 6");
  h.sqlite.exec("UPDATE items SET done = 1 WHERE id = 6");
  assert.deepEqual(states(h, 6), ['>open', 'open>answered', 'answered>closed']);
  // A release starting testing moves its planned items by trigger (0025): logged too.
  h.sqlite.exec("INSERT INTO releases (id, client_id, project_id, number, name, stage) VALUES (9, 1, 1, 1, 'Phase 1', 'building')");
  h.sqlite.exec("INSERT INTO items (id, client_id, project_id, kind, title, tier, status, release_id, added_by, position) VALUES (7, 1, 1, 'change', 'Coach name', 'must', 'planned', 9, 'Dana Director', 3)");
  h.sqlite.exec("UPDATE releases SET stage = 'uat' WHERE id = 9");
  assert.deepEqual(states(h, 7), ['>planned', 'planned>built']);
});

test('stateOf matches the triggers, and a span covers only what its events changed', () => {
  assert.equal(stateOf({ kind: 'problem', status: 'built', done: 0 }), 'built');
  assert.equal(stateOf({ kind: 'problem', status: 'declined', done: 1 }), 'declined');
  assert.equal(stateOf({ kind: 'change', status: 'built', done: 1 }), 'closed');
  assert.equal(stateOf({ kind: 'question', done: 0, answered: 1 }), 'answered');
  assert.equal(stateOf({ kind: 'request', done: 0 }), 'open');
  const changes = [{ state_from: '', state_to: 'new', at: '2026-12-08 10:00:00' }, { state_from: 'new', state_to: 'built', at: '2026-12-08 12:00:01' },
    { state_from: 'built', state_to: 'closed', at: '2026-12-09 09:00:00' }];
  // What the event changed; the item has moved since, so "now" says where it is.
  assert.deepEqual(stateSpan(changes, 'closed', [{ at: '2026-12-08 12:00:00', action: 'status' }]), { from: 'new', to: 'built', now: 'closed', still: false });
  // The change was stamped a second before its event (one batch, two timestamps): still that event's.
  assert.deepEqual(stateSpan(changes, 'closed', [{ at: '2026-12-08 12:00:02', action: 'status' }]), { from: 'new', to: 'built', now: 'closed', still: false });
  // Several folded events, each with its change: the first from, the last to.
  assert.deepEqual(stateSpan(changes, 'closed', [{ at: '2026-12-08 12:00:01', action: 'status' }, { at: '2026-12-09 09:00:00', action: 'status' }]), { from: 'new', to: 'closed', now: '', still: false });
  // An event since the history started that changed nothing: "still".
  assert.deepEqual(stateSpan(changes, 'closed', [{ at: '2026-12-09 10:00:00', action: 'status' }]), { from: '', to: 'closed', now: '', still: true });
  // Before the history started: only an edit (it can't change the state by itself) is known to leave it as it was.
  assert.deepEqual(stateSpan([], 'closed', [{ at: '2026-12-09 03:18:41', action: 'edited' }]), { from: '', to: 'closed', now: '', still: true });
  assert.deepEqual(stateSpan([], 'closed', [{ at: '2026-12-09 03:18:41', action: 'status' }]), { from: '', to: 'closed', now: '', still: false });
  assert.deepEqual(stateSpan([], 'closed', [{ at: '2026-12-09 03:18:41', action: 'edited' }, { at: '2026-12-09 03:19:00', action: 'done' }]).still, false);
  // A priority change can switch Planned and On the wishlist: never "still".
  assert.equal(stateSpan([], 'planned', [{ at: '2026-12-09 10:00:00', action: 'tier' }]).still, false);
  // Added and changed in the same second: the creation has no from, the change does.
  const quick = [{ state_from: '', state_to: 'new', at: '2026-12-08 10:00:00' }, { state_from: 'new', state_to: 'built', at: '2026-12-08 10:00:00' }];
  assert.deepEqual(stateSpan(quick, 'built', [{ at: '2026-12-08 10:00:00', action: 'status' }]), { from: 'new', to: 'built', now: '', still: false });
  // Only added: no from.
  assert.deepEqual(stateSpan(changes.slice(0, 1), 'built', [{ at: '2026-12-08 10:00:00', action: 'status' }]), { from: '', to: 'new', now: 'built', still: false });
});

test("a client's bell names the item and what the event changed it from and to; never another client's items", async () => {
  const h = setup();
  h.sqlite.exec(`INSERT INTO items (id, client_id, project_id, kind, title, tier, added_by, position, legacy_id) VALUES (5, 1, 1, 'problem', 'Copy link', 'must', 'Dana Director', 1, 256);
    UPDATE items SET status = 'built', answer = 'Fixed' WHERE id = 5;
    INSERT INTO events (client_id, item_id, action, item_title, item_kind, detail, actor_email, actor_name) VALUES (1, 5, 'status', 'Copy link', 'problem', 'Fixed, ready to retest', 'pt@example.org', 'Pat Tribe');
    INSERT INTO items (id, client_id, project_id, kind, title, tier, added_by, position) VALUES (8, 2, 2, 'problem', 'Secret other', 'must', 'Someone', 1);
    UPDATE items SET status = 'built' WHERE id = 8;`);
  const dana = h.sqlite.prepare("SELECT * FROM users WHERE email = 'dana@example.org'").get();
  const out = await listForClient(h.db, dana, { id: 1, slug: 'demo' });
  const row = out.items.find(i => i.action === 'status');
  assert.equal(row.number, 256);
  assert.deepEqual(row.state, { from: 'new', to: 'built', now: '', still: false });
  assert.equal(row.ptRetests, false);
  assert.ok(!JSON.stringify(out).includes('Secret other'));
});

test("Positive Tribes' inbox row shows what the client's events changed, not Positive Tribes' own later move", () => {
  const item = { it_id: 5, it_legacy: 256, it_kind: 'problem', it_status: 'planned', it_done: 0, it_answered: 0, it_tier: 'must', it_pt: 0 };
  const events = [
    { id: 1, item_id: 5, action: 'edited', item_kind: 'problem', item_title: 'Copy link', detail: 'Changed details', actor: 'Sam', at: '2026-12-08 10:00:00', ...item },
    { id: 2, item_id: 5, action: 'reopened', item_kind: 'problem', item_title: 'Copy link', detail: '', actor: 'Sam', at: '2026-12-08 11:00:00', ...item }];
  // Sam reopened it (closed > new); Positive Tribes then set it to Fixing (logged, but not an inbox event).
  const states = new Map([[5, [{ state_from: 'closed', state_to: 'new', at: '2026-12-08 11:00:00' }, { state_from: 'new', state_to: 'planned', at: '2026-12-08 12:00:00' }]]]);
  const backlogs = [{ key: 'demo-hub', name: 'Demo', url: '#/demo/home', hub: 'demo' }];
  const inbox = buildInbox(backlogs, [{ status: 'ok', events, states }], [], ['eric']);
  assert.equal(inbox.items.length, 1);
  assert.equal(inbox.items[0].number, 256);
  assert.deepEqual(inbox.items[0].state, { from: 'closed', to: 'new', now: 'planned', still: false });
  assert.equal('evs' in inbox.items[0], false);
});

test("the inbox's item join and state history stay inside one client", async () => {
  const h = setup();
  h.sqlite.exec(`INSERT INTO items (id, client_id, project_id, kind, title, tier, added_by, position) VALUES (5, 1, 1, 'problem', 'Copy link', 'must', 'Dana Director', 1);
    INSERT INTO items (id, client_id, project_id, kind, title, tier, added_by, position, legacy_id) VALUES (8, 2, 2, 'problem', 'Secret other', 'must', 'Someone', 1, 999);
    UPDATE items SET status = 'built' WHERE id = 8;
    INSERT INTO events (client_id, item_id, action, item_title, item_kind, detail, actor_email, actor_name) VALUES (1, 5, 'edited', 'Copy link', 'problem', 'Changed details', 'dana@example.org', 'Dana Director');
    -- A forged event pointing at the other client's item: the join must not pick it up.
    INSERT INTO events (client_id, item_id, action, item_title, item_kind, detail, actor_email, actor_name) VALUES (1, 8, 'edited', 'Ghost', 'problem', '', 'dana@example.org', 'Dana Director');`);
  const out = await backlogEvents({ DB: h.db }, { hub: 'demo' }, '2000-01-01 00:00:00');
  assert.equal(out.status, 'ok');
  const ghost = out.events.find(e => e.item_title === 'Ghost');
  assert.equal(ghost.it_id, null);
  assert.ok(![...out.states.keys()].includes(8));
  assert.ok(!JSON.stringify(out.events).includes('999'));
});
