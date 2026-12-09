// What an item was and what it went to, for the bells (migration 0054_item_states; Eric, 2026-12-08). A state is one
// word per kind; the page turns it into words for the viewer (STATE_WORDS in public/index.html).
//   change, problem: new | planned | built | declined | closed     question: open | answered | closed     else: open | closed

export const ITEM_KINDS = ['question', 'change', 'problem', 'request'];

// The same rule as the SQL in 0054, for an item as it is now.
export function stateOf(i) {
  if (!i || !i.kind) return '';
  const done = Number(i.done) === 1 || i.done === true;
  if (i.kind === 'change' || i.kind === 'problem') return i.status === 'declined' ? 'declined' : done ? 'closed' : i.status || 'new';
  if (i.kind === 'question') return done ? 'closed' : i.answer || i.answered ? 'answered' : 'open';
  return done ? 'closed' : 'open';
}

// Timestamps in the database are "YYYY-MM-DD HH:MM:SS" (UTC); a few seconds either side, in the same form.
export const shift = (at, seconds) => new Date(Date.parse(at.replace(' ', 'T') + 'Z') + seconds * 1000).toISOString().slice(0, 19).replace('T', ' ');
// The app saves a change and its event in one D1 batch (the release triggers in one statement), but each statement
// takes its own CURRENT_TIMESTAMP, so the two can straddle a second. A change belongs to an event within this many
// seconds of it; any wider and a move Positive Tribes makes a few seconds after a client's edit shows as the client's.
export const STATE_WINDOW = 1;

// What a bell row's events changed (Eric, 2026-12-08; design review: only what those events did, so a client's row
// never shows Positive Tribes' own move as theirs). changes: one item's item_states rows, oldest first; ats: the
// row's event times (one for a client's bell, every folded event for Positive Tribes' bell).
// Returns { from, to, now, still }: `from` is '' when the events changed nothing (show `to` alone); `now` is the state
// today when the item has moved since, else ''; `still` is true when the events are known to have left the state as it
// was (the bell says "still Closed", Eric 2026-12-08, so an edit doesn't read as the person closing it).
// events: [{ at, action }], the row's events.
export function stateSpan(changes, current, events) {
  const near = c => events.some(e => c.at >= shift(e.at, -STATE_WINDOW) && c.at <= shift(e.at, STATE_WINDOW));
  const mine = (changes || []).filter(near);
  if (!mine.length) return { from: '', to: current, now: '', still: events.every(knownSame) };
  const to = mine.at(-1).state_to;
  // The item's creation has no "from"; a change right after it still has one.
  const from = (mine.find(c => c.state_from) || {}).state_from || '';
  const now = current && current !== to ? current : '';
  return from && from !== to ? { from, to, now, still: false } : { from: '', to, now, still: false };
}

// item_states started on hub-db at this time (migration 0054). An event since then with no change logged near it
// changed nothing; before it there's no history, so only an action that can't change the state by itself counts.
export const HISTORY_FROM = '2026-12-09 03:27:31';
// Never after a priority change: priority switches a planned change's word between Planned and On the wishlist
// (design review 2026-12-08), though its stored state stays planned.
const NEVER_STATE = new Set(['edited', 'phase']);
const knownSame = e => e.action !== 'tier' && (e.at >= HISTORY_FROM || NEVER_STATE.has(e.action));

// Each item's changes since `since`, oldest first; empty (never an error) on a database without the table yet.
export async function changesSince(db, clientId, since) {
  try {
    const { results } = await db.prepare('SELECT item_id, state_from, state_to, at FROM item_states WHERE client_id = ? AND at >= ? ORDER BY id')
      .bind(clientId, since).all();
    const byItem = new Map();
    for (const r of results) byItem.set(r.item_id, [...byItem.get(r.item_id) || [], r]);
    return byItem;
  } catch (error) {
    // The state line is extra: a failure here never hides the bell or the inbox, it only drops the line.
    if (!/no such table/i.test(error.message)) console.error('item_states_read_failed');
    return new Map();
  }
}
