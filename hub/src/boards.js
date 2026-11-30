// Plan boards (migration 0047): a client-facing whiteboard of task cards in columns, first made for UEP's scheduler
// rollout (Nov 30, 2026) and meant for any client's go-live. Shown on the client's Plan tab (#/<slug>/plan).
//
// Who does what:
//   - Everyone who can see the client (scope() in index.js already checked) sees its visible boards; Positive Tribes also
//     sees hidden ones (visible = 0), so a board can be filled and previewed before the client sees it.
//   - The client's people and Positive Tribes add, edit, move and tick off cards on a board they can see.
//   - A card is deleted only by the person who added it, or by Positive Tribes.
//   - Only Positive Tribes makes boards and columns, renames them, or shows a board to the client.
// Every query carries client_id, so one client's ids never reach another client's rows.
import { InputError } from './triage.js';

const isPt = user => user.role === 'pt';
const MAX_CARDS = 400, MAX_LANES = 20;

const dateOf = (value, label) => {
  if (value == null || value === '') return '';
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)
    || isNaN(Date.parse(value + 'T00:00:00Z')) || new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) !== value) {
    throw new InputError(`${label} must look like 2027-01-11.`);
  }
  return value;
};
const idOf = (value, label) => {
  const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (!Number.isSafeInteger(n) || n < 1) throw new InputError(`${label} is not valid.`);
  return n;
};
const indexOf = value => {
  if (value == null) return null;
  if (!Number.isSafeInteger(value) || value < 0 || value > 10000) throw new InputError('That position is not valid.');
  return value;
};

// Linked cards tick themselves: a card following a hub item is done once the item is closed or its question answered
// (an answer that asks something back doesn't count); one following a phase is done once the phase is signed off or
// live. Each card ticks itself only once (link_fired), so someone can untick it and it stays unticked.
export async function syncLinks(db, clientId) {
  await db.prepare(`UPDATE plan_cards SET done = 1, done_at = CURRENT_TIMESTAMP, done_by = 'Tribe Hub', link_fired = 1
    WHERE client_id = ?1 AND link_fired = 0 AND done = 0 AND (
      (link_kind = 'item' AND EXISTS (SELECT 1 FROM items i WHERE i.id = plan_cards.link_id AND i.client_id = ?1
        AND (i.done = 1 OR (i.kind = 'question' AND i.answer <> '' AND i.asks_back = 0))))
      OR (link_kind = 'release' AND EXISTS (SELECT 1 FROM releases r WHERE r.id = plan_cards.link_id AND r.client_id = ?1
        AND r.stage IN ('signed_off', 'live'))))`).bind(clientId).run();
  // A card ticked by hand before its link fired should not tick itself later, after someone unticks it.
  await db.prepare(`UPDATE plan_cards SET link_fired = 1 WHERE client_id = ? AND link_kind <> '' AND link_fired = 0 AND done = 1`).bind(clientId).run();
}

// What a link shows on the card: "#155" for an item (its client-shown number) or "Scheduler Phase 4" for a phase.
async function linkLabels(db, clientId) {
  const [items, releases] = await Promise.all([
    db.prepare(`SELECT i.id, i.legacy_id, COALESCE(i.legacy_id, i.id) AS no FROM items i WHERE i.client_id = ? AND i.id IN (SELECT link_id FROM plan_cards WHERE client_id = ? AND link_kind = 'item')`).bind(clientId, clientId).all(),
    db.prepare(`SELECT r.id, r.number, p.name FROM releases r JOIN projects p ON p.id = r.project_id WHERE r.client_id = ? AND r.id IN (SELECT link_id FROM plan_cards WHERE client_id = ? AND link_kind = 'release')`).bind(clientId, clientId).all()
  ]);
  return {
    item: new Map(items.results.map(i => [i.id, { item_id: i.id, label: '#' + i.no, legacy: i.legacy_id != null }])),
    release: new Map(releases.results.map(r => [r.id, { release_id: r.id, label: r.name + ' Phase ' + r.number }]))
  };
}

// The boards this person may see, each with its columns and cards in order.
export async function listBoards(db, clientId, user) {
  const pt = isPt(user);
  await syncLinks(db, clientId);
  const labels = await linkLabels(db, clientId);
  const [boards, lanes, cards] = await Promise.all([
    db.prepare(`SELECT id, project_id, title, intro, visible FROM plan_boards WHERE client_id = ? ${pt ? '' : 'AND visible = 1'} ORDER BY position, id`).bind(clientId).all(),
    db.prepare('SELECT id, board_id, title, note FROM plan_lanes WHERE client_id = ? ORDER BY position, id').bind(clientId).all(),
    db.prepare(`SELECT id, board_id, lane_id, title, details, owner, due_date, done, done_at, done_by, added_email, updated_at, rev, edited_by, link_kind, link_id
      FROM plan_cards WHERE client_id = ? ORDER BY position, id`).bind(clientId).all()
  ]);
  const me = String(user.email || '').toLowerCase();
  return boards.results.map(b => ({
    id: b.id, project_id: b.project_id, title: b.title, intro: b.intro, ...(pt ? { visible: Boolean(b.visible) } : {}),
    lanes: lanes.results.filter(l => l.board_id === b.id).map(l => ({
      id: l.id, title: l.title, note: l.note,
      cards: cards.results.filter(c => c.lane_id === l.id).map(({ added_email, board_id, lane_id, link_kind, link_id, ...c }) => ({
        ...c, done: Boolean(c.done), can_delete: pt || (Boolean(added_email) && added_email.toLowerCase() === me),
        link: (link_kind && labels[link_kind].get(link_id)) || null
      }))
    }))
  }));
}

async function requireBoard(db, clientId, user, value) {
  const id = idOf(value, 'Board');
  const board = await db.prepare('SELECT * FROM plan_boards WHERE id = ? AND client_id = ?').bind(id, clientId).first();
  if (!board || (!board.visible && !isPt(user))) throw new InputError('Board not found.', 404);
  return board;
}
async function requireLane(db, clientId, boardId, value) {
  const id = idOf(value, 'Column');
  const lane = await db.prepare('SELECT * FROM plan_lanes WHERE id = ? AND client_id = ? AND board_id = ?').bind(id, clientId, boardId).first();
  if (!lane) throw new InputError('That column is not on this board.');
  return lane;
}
async function requireCard(db, clientId, user, value) {
  const id = idOf(value, 'Card');
  const card = await db.prepare('SELECT * FROM plan_cards WHERE id = ? AND client_id = ?').bind(id, clientId).first();
  if (!card) throw new InputError('That card is gone. Reload the page.', 404);
  await requireBoard(db, clientId, user, card.board_id);
  return card;
}
const ptOnly = (user, what) => { if (!isPt(user)) throw new InputError(`Only Positive Tribes ${what}.`, 403); };

// Statements that put `cardId` at `index` in `laneId` and renumber that column (the card's old column keeps its gaps).
async function placeCard(db, clientId, laneId, cardId, index) {
  const { results } = await db.prepare('SELECT id FROM plan_cards WHERE lane_id = ? AND client_id = ? AND id <> ? ORDER BY position, id')
    .bind(laneId, clientId, cardId).all();
  const order = results.map(r => r.id);
  order.splice(index == null ? order.length : Math.min(index, order.length), 0, cardId);
  return order.map((id, n) => db.prepare('UPDATE plan_cards SET lane_id = ?, position = ? WHERE id = ? AND client_id = ?').bind(laneId, n, id, clientId));
}

// A link chosen by Positive Tribes: null clears it, { item: <client-shown #> } or { release: <phase id> } sets it.
async function linkOf(db, clientId, link) {
  if (link === null) return { kind: '', id: null };
  if (typeof link !== 'object' || Array.isArray(link)) throw new InputError('Choose what this card follows.');
  if (link.item != null) {
    const no = idOf(link.item, 'Item number');
    const row = await db.prepare('SELECT id FROM items WHERE client_id = ? AND (legacy_id = ?2 OR (legacy_id IS NULL AND id = ?2)) ORDER BY legacy_id IS NULL LIMIT 1')
      .bind(clientId, no).first();
    if (!row) throw new InputError(`There is no item #${no} in this workspace.`);
    return { kind: 'item', id: row.id };
  }
  if (link.release != null) {
    const id = idOf(link.release, 'Phase');
    if (!await db.prepare('SELECT 1 FROM releases WHERE id = ? AND client_id = ?').bind(id, clientId).first()) throw new InputError('That phase is not one of this client\'s.');
    return { kind: 'release', id };
  }
  throw new InputError('Choose what this card follows.');
}

function cardFields(input, text, { partial }) {
  const out = {};
  if (!partial || input.title !== undefined) out.title = text(input.title, 160, { required: true, label: 'Title' });
  if (!partial || input.details !== undefined) out.details = text(input.details, 2000, { label: 'Details' });
  if (!partial || input.owner !== undefined) out.owner = text(input.owner, 60, { label: 'Who' });
  if (!partial || input.due_date !== undefined) out.due_date = dateOf(input.due_date, 'Due date');
  return out;
}

// Routes under /api/c/<slug>/boards... and /api/c/<slug>/cards/:id and /api/c/<slug>/lanes/:id. `client` is already
// scoped to this person. Returns null when the path is not a board route.
// Card changes go in the events log (item_kind 'card', item_id the card), so Positive Tribes' bell and phone alerts
// hear about them. Actions start with card_ so client bells and client emails (fixed action lists) never pick them up.
// Ticks and moves are folded into one row per client per day on the bell and never sent as phone alerts (admin.js,
// push.js); adds, edits and deletes are their own rows.
export const CARD_QUIET = ['card_done', 'card_reopened', 'card_moved'];
function cardEvent(db, clientId, user, card, action, detail = '') {
  return db.prepare('INSERT INTO events (client_id, item_id, action, item_title, item_kind, detail, actor_email, actor_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(clientId, card.id, action, card.title, 'card', String(detail).slice(0, 300), String(user.email || '').toLowerCase(), user.name || '');
}

export async function handleBoards({ db, request, user, client, path, method, body, text }) {
  const m = path.match(/^\/api\/c\/[a-z0-9-]+\/(boards|cards|lanes)(?:\/(\d+))?(?:\/(cards|lanes))?$/);
  if (!m) return null;
  const [, resource, rawId, sub] = m;
  const done = async () => ({ boards: await listBoards(db, client.id, user) });

  if (resource === 'boards' && !rawId && method === 'GET') return done();

  if (resource === 'boards' && !rawId && method === 'POST') {
    ptOnly(user, 'makes boards');
    const input = await body(request);
    const title = text(input.title, 80, { required: true, label: 'Title' });
    const intro = text(input.intro, 600, { label: 'Intro' });
    let project = null;
    if (input.project_id != null && input.project_id !== '') {
      project = idOf(input.project_id, 'Project');
      if (!await db.prepare('SELECT 1 FROM projects WHERE id = ? AND client_id = ?').bind(project, client.id).first()) throw new InputError('That project is not one of this client\'s.');
    }
    await db.prepare('INSERT INTO plan_boards (client_id, project_id, title, intro, visible, position) VALUES (?, ?, ?, ?, 0, (SELECT COALESCE(MAX(position), 0) + 1 FROM plan_boards WHERE client_id = ?))')
      .bind(client.id, project, title, intro, client.id).run();
    return done();
  }

  if (resource === 'boards' && rawId && !sub && method === 'PATCH') {
    ptOnly(user, 'changes a board');
    const board = await requireBoard(db, client.id, user, rawId);
    const input = await body(request);
    if (input.visible !== undefined && typeof input.visible !== 'boolean') throw new InputError('Choose whether the client sees this board.');
    const title = input.title === undefined ? board.title : text(input.title, 80, { required: true, label: 'Title' });
    const intro = input.intro === undefined ? board.intro : text(input.intro, 600, { label: 'Intro' });
    const visible = input.visible === undefined ? board.visible : input.visible ? 1 : 0;
    await db.prepare('UPDATE plan_boards SET title = ?, intro = ?, visible = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND client_id = ?')
      .bind(title, intro, visible, board.id, client.id).run();
    return done();
  }

  if (resource === 'boards' && rawId && sub === 'lanes' && method === 'POST') {
    ptOnly(user, 'adds columns');
    const board = await requireBoard(db, client.id, user, rawId);
    const input = await body(request);
    const count = await db.prepare('SELECT COUNT(*) AS n FROM plan_lanes WHERE board_id = ? AND client_id = ?').bind(board.id, client.id).first();
    if (count.n >= MAX_LANES) throw new InputError(`A board can have at most ${MAX_LANES} columns.`);
    await db.prepare('INSERT INTO plan_lanes (board_id, client_id, title, note, position) VALUES (?, ?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM plan_lanes WHERE board_id = ?))')
      .bind(board.id, client.id, text(input.title, 60, { required: true, label: 'Column name' }), text(input.note, 200, { label: 'Column note' }), board.id).run();
    return done();
  }

  if (resource === 'lanes' && rawId && (method === 'PATCH' || method === 'DELETE')) {
    ptOnly(user, 'changes columns');
    const lane = await db.prepare('SELECT * FROM plan_lanes WHERE id = ? AND client_id = ?').bind(idOf(rawId, 'Column'), client.id).first();
    if (!lane) throw new InputError('That column is gone. Reload the page.', 404);
    if (method === 'DELETE') {
      const n = await db.prepare('SELECT COUNT(*) AS n FROM plan_cards WHERE lane_id = ? AND client_id = ?').bind(lane.id, client.id).first();
      if (n.n) throw new InputError('Move or delete this column\'s cards first.', 409);
      await db.prepare('DELETE FROM plan_lanes WHERE id = ? AND client_id = ?').bind(lane.id, client.id).run();
      return done();
    }
    const input = await body(request);
    const title = input.title === undefined ? lane.title : text(input.title, 60, { required: true, label: 'Column name' });
    const note = input.note === undefined ? lane.note : text(input.note, 200, { label: 'Column note' });
    await db.prepare('UPDATE plan_lanes SET title = ?, note = ? WHERE id = ? AND client_id = ?').bind(title, note, lane.id, client.id).run();
    return done();
  }

  if (resource === 'boards' && rawId && sub === 'cards' && method === 'POST') {
    const board = await requireBoard(db, client.id, user, rawId);
    const input = await body(request);
    const lane = await requireLane(db, client.id, board.id, input.lane_id);
    const count = await db.prepare('SELECT COUNT(*) AS n FROM plan_cards WHERE board_id = ? AND client_id = ?').bind(board.id, client.id).first();
    if (count.n >= MAX_CARDS) throw new InputError(`A board can hold at most ${MAX_CARDS} cards.`);
    const f = cardFields(input, text, { partial: false });
    let link = { kind: '', id: null };
    if (input.link !== undefined) { ptOnly(user, 'links a card to an item or phase'); link = await linkOf(db, client.id, input.link); }
    const made = await db.prepare(`INSERT INTO plan_cards (board_id, lane_id, client_id, title, details, owner, due_date, position, added_email, link_kind, link_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM plan_cards WHERE lane_id = ?), ?, ?, ?) RETURNING id`)
      .bind(board.id, lane.id, client.id, f.title, f.details, f.owner, f.due_date, lane.id, String(user.email || '').toLowerCase(), link.kind, link.id).first();
    await cardEvent(db, client.id, user, { id: made.id, title: f.title }, 'card_added', [`In ${lane.title}`, f.details].filter(Boolean).join(': ')).run();
    return done();
  }

  if (resource === 'cards' && rawId && method === 'PATCH') {
    const card = await requireCard(db, client.id, user, rawId);
    const input = await body(request);
    if (input.done !== undefined && typeof input.done !== 'boolean') throw new InputError('Choose done or not done.');
    const words = cardFields(input, text, { partial: true });
    const editing = Object.keys(words).length > 0;
    // An edit names the rev it started from; if someone else saved the card since, refuse and send the fresh board.
    if (editing && input.rev !== undefined) {
      if (!Number.isSafeInteger(input.rev) || input.rev < 0) throw new InputError('Reload the page and try again.');
      if (input.rev !== card.rev) {
        return { error: `${card.edited_by || 'Someone'} changed this card while you were editing it. Their version is in the form now: make your change again if it is still needed.`, status: 409, ...(await done()) };
      }
    }
    const f = { ...card, ...words };
    const statements = [];
    if (input.link !== undefined) {
      ptOnly(user, 'links a card to an item or phase');
      const link = await linkOf(db, client.id, input.link);
      statements.push(db.prepare('UPDATE plan_cards SET link_kind = ?, link_id = ?, link_fired = 0 WHERE id = ? AND client_id = ?').bind(link.kind, link.id, card.id, client.id));
    }
    if (input.done !== undefined && input.done !== Boolean(card.done)) {
      statements.push(db.prepare(`UPDATE plan_cards SET done = ?, done_at = ${input.done ? 'CURRENT_TIMESTAMP' : 'NULL'}, done_by = ? WHERE id = ? AND client_id = ?`)
        .bind(input.done ? 1 : 0, input.done ? (user.name || user.email || '') : '', card.id, client.id));
      statements.push(cardEvent(db, client.id, user, f, input.done ? 'card_done' : 'card_reopened'));
    }
    if (editing) {
      statements.push(db.prepare('UPDATE plan_cards SET title = ?, details = ?, owner = ?, due_date = ?, rev = rev + 1, edited_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND client_id = ?')
        .bind(f.title, f.details, f.owner, f.due_date, user.name || user.email || '', card.id, client.id));
      // Say what changed; a new or changed note is quoted, since that is usually the message.
      const changed = [];
      if (f.title !== card.title) changed.push('title');
      if (f.owner !== card.owner) changed.push(f.owner ? `owner now ${f.owner}` : 'owner removed');
      if (f.due_date !== card.due_date) changed.push(f.due_date ? `due ${f.due_date}` : 'due date removed');
      if (f.details !== card.details) changed.push(f.details ? `notes: ${f.details}` : 'notes removed');
      if (changed.length) statements.push(cardEvent(db, client.id, user, f, 'card_edited', changed.join('; ')));
    }
    if (input.lane_id !== undefined || input.index !== undefined) {
      const lane = input.lane_id === undefined ? { id: card.lane_id } : await requireLane(db, client.id, card.board_id, input.lane_id);
      statements.push(...await placeCard(db, client.id, lane.id, card.id, indexOf(input.index)));
      if (lane.id !== card.lane_id) statements.push(cardEvent(db, client.id, user, f, 'card_moved', `To ${lane.title}`));
    }
    if (statements.length) await db.batch(statements);
    return done();
  }

  if (resource === 'cards' && rawId && method === 'DELETE') {
    const card = await requireCard(db, client.id, user, rawId);
    if (!isPt(user) && String(card.added_email).toLowerCase() !== String(user.email || '').toLowerCase()) {
      throw new InputError('Only the person who added this card can delete it. Tick it done instead.', 403);
    }
    await db.batch([db.prepare('DELETE FROM plan_cards WHERE id = ? AND client_id = ?').bind(card.id, client.id), cardEvent(db, client.id, user, card, 'card_deleted')]);
    return done();
  }

  return { error: 'Not found.', status: 404 };
}
