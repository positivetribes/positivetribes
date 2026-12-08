// Reply threads on questions (migration 0052). Each answer is its own row, so two people answering at once never
// overwrite each other (UEP #277, 2026-12-07). items.answer is kept equal to the newest reply's text, so every reader
// of "answered" (Map, bells, client emails, plan-board links, Waiting on you) works as before.
// Who may do what: anyone who can see the client adds a reply; the author edits or deletes their own; Positive Tribes
// edits or deletes any. Every query is scoped by client_id. Authors' emails never leave the server.
import { InputError, clip, logEvent } from './triage.js';

export const REPLY_MAX = 2000;
export const REPLIES_PER_ITEM = 200;

const same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
const isMine = (row, user) => (row.user_id != null && row.user_id === user.id) || (Boolean(row.author_email) && same(row.author_email, user.email));
const iso = at => at ? String(at).replace(' ', 'T') + (String(at).endsWith('Z') ? '' : 'Z') : null;

// Every reply on this client's questions, oldest first per item, shaped for the viewer: name, whether Positive Tribes
// wrote it, when, and what this viewer may do with it. Never an email.
export async function repliesFor(db, clientId, user) {
  const { results } = await db.prepare(
    `SELECT r.id, r.item_id, r.user_id, r.author_email, r.author_name, r.author_pt, r.body, r.created_at, r.edited_at, r.edited_by, c.id AS change_id
     FROM item_replies r JOIN items i ON i.id = r.item_id AND i.client_id = r.client_id
     LEFT JOIN items c ON c.id = r.change_item_id AND c.client_id = r.client_id AND c.kind = 'change'
     WHERE r.client_id = ? ORDER BY r.item_id, r.id`
  ).bind(clientId).all();
  const map = new Map();
  for (const r of results) {
    const mine = isMine(r, user);
    const reply = { id: r.id, name: r.author_name, pt: Boolean(r.author_pt), body: r.body, created_at: iso(r.created_at), edited_at: iso(r.edited_at), edited_by: r.edited_by || '', mine, editable: mine || user.role === 'pt', change_id: r.change_id ?? null };
    if (!map.has(r.item_id)) map.set(r.item_id, []);
    map.get(r.item_id).push(reply);
  }
  return map;
}

// A change card to show under a reply (migration 0053), so an explanation and the pick list it explains sit together.
// Positive Tribes only; it must be a suggested change on this same client. null (or '') clears it; undefined leaves it.
async function changeIdFrom(db, client, user, value) {
  if (value === undefined) return undefined;
  if (user.role !== 'pt') throw new InputError('Only Positive Tribes shows a change card under a reply.', 403);
  if (value === null || value === '') return null;
  const id = Number(value);
  const change = Number.isSafeInteger(id) && id > 0
    && await db.prepare("SELECT id FROM items WHERE id = ? AND client_id = ? AND kind = 'change'").bind(id, client.id).first();
  if (!change) throw new InputError('That change card is not on this client\'s hub.', 404);
  return change.id;
}

// The name a reply carries: the person's name, never their email.
const authorName = (user, client) => String(user.name || '').trim() || (user.role === 'pt' ? 'Positive Tribes' : client.name);

// One new reply row (used by the replies route and by the item PATCH, which turns an answer sent the old way into a reply).
export const insertReply = (db, client, item, user, body, changeId = null) => db.prepare(
  `INSERT INTO item_replies (client_id, item_id, user_id, author_email, author_name, author_pt, body, change_item_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
).bind(client.id, item.id, user.id ?? null, String(user.email || '').toLowerCase(), authorName(user, client), user.role === 'pt' ? 1 : 0, body, changeId ?? null);

// items.answer follows the newest reply (empty when none is left); an answer that asks something back needs an answer.
const syncAnswer = (db, clientId, itemId) => db.prepare(
  `UPDATE items SET answer = COALESCE((SELECT body FROM item_replies WHERE client_id = ?1 AND item_id = ?2 ORDER BY id DESC LIMIT 1), ''),
     asks_back = CASE WHEN EXISTS (SELECT 1 FROM item_replies WHERE client_id = ?1 AND item_id = ?2) THEN asks_back ELSE 0 END,
     updated_at = CURRENT_TIMESTAMP
   WHERE id = ?2 AND client_id = ?1`
).bind(clientId, itemId);

// POST   /api/c/:slug/items/:id/replies            { body, asks_back?, done?, owner? }
// PATCH  /api/c/:slug/items/:id/replies/:replyId   { body, was? }  (was: the text as it was when the editor opened)
// DELETE /api/c/:slug/items/:id/replies/:replyId
// The caller has already scoped the client to the viewer and loaded the item from that client.
export async function handleReplies({ db, user, client, item, replyId, method, input, text }) {
  if (item.kind !== 'question') throw new InputError('Only questions take replies.');
  const event = (action, detail) => logEvent(db, client.id, item.id, action, { title: item.title, kind: item.kind }, detail, user);

  if (!replyId && method === 'POST') {
    const body = text(input.body, REPLY_MAX, { required: true, label: 'Reply' });
    if (input.done !== undefined && typeof input.done !== 'boolean') throw new InputError('Done must be true or false.');
    if (input.asks_back !== undefined) {
      if (user.role !== 'pt') throw new InputError('Only Positive Tribes marks an answer as asking something back.', 403);
      if (typeof input.asks_back !== 'boolean') throw new InputError('Asks back must be true or false.');
    }
    const changeId = await changeIdFrom(db, client, user, input.change_id);
    const count = await db.prepare('SELECT COUNT(*) AS n FROM item_replies WHERE client_id = ? AND item_id = ?').bind(client.id, item.id).first();
    if (count.n >= REPLIES_PER_ITEM) throw new InputError('This question has too many replies. Ask a new question instead.', 409);
    const owner = input.owner === undefined ? item.owner : text(input.owner, 60, { label: 'Who answers' });
    const done = input.done === undefined ? item.done : Number(input.done);
    // A reply from the client answers anything we asked back; ours keeps it or sets it as ticked; closing clears it.
    let asksBack = user.role === 'pt' ? (input.asks_back === undefined ? item.asks_back : Number(input.asks_back)) : 0;
    if (done) asksBack = 0;
    await db.batch([
      insertReply(db, client, item, user, body, changeId),
      db.prepare('UPDATE items SET answer = ?, owner = ?, done = ?, asks_back = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND client_id = ?')
        .bind(body, owner, done, asksBack ? 1 : 0, item.id, client.id),
      // One event per save, as before: the reply is the news (closing with it doesn't add a second bell row).
      event('answered', clip(body)),
      ...owner !== item.owner ? [event('edited', 'Changed who answers')] : [],
      ...!done && item.done ? [event('reopened', '')] : []
    ]);
    return { status: 201 };
  }

  const id = Number(replyId);
  const reply = Number.isSafeInteger(id) && id > 0
    && await db.prepare('SELECT * FROM item_replies WHERE id = ? AND item_id = ? AND client_id = ?').bind(id, item.id, client.id).first();
  if (!reply) throw new InputError('Reply not found.', 404);
  if (!isMine(reply, user) && user.role !== 'pt') throw new InputError('Only the person who wrote this reply, or Positive Tribes, can change it.', 403);

  if (method === 'PATCH') {
    const body = text(input.body, REPLY_MAX, { required: true, label: 'Reply' });
    const changeId = await changeIdFrom(db, client, user, input.change_id);
    // Someone else (Positive Tribes, or the author in another tab) changed it after this editor opened.
    if (input.was !== undefined && input.was !== reply.body) {
      return { status: 409, json: { error: 'This reply was changed while you were editing it. Your words are still in the box: keep what you want, then save again.', conflict: ['reply'] } };
    }
    // Showing (or no longer showing) a change card under the reply is not news: no event, and the words stay unedited.
    if (changeId !== undefined && changeId !== (reply.change_item_id ?? null)) {
      await db.prepare('UPDATE item_replies SET change_item_id = ? WHERE id = ? AND client_id = ?').bind(changeId, reply.id, client.id).run();
    }
    if (body === reply.body) return { status: 200 };
    await db.batch([
      // Words someone else changed say so under the author's name ("edited by Eric"); the author's own edit clears it.
      db.prepare('UPDATE item_replies SET body = ?, edited_at = CURRENT_TIMESTAMP, edited_by = ? WHERE id = ? AND client_id = ?')
        .bind(body, isMine(reply, user) ? '' : authorName(user, client), reply.id, client.id),
      syncAnswer(db, client.id, item.id),
      // An edited answer is news the way it was before threads (bells, New answers, client emails).
      event('answered', clip(body))
    ]);
    return { status: 200 };
  }

  if (method === 'DELETE') {
    await db.batch([
      db.prepare('DELETE FROM item_replies WHERE id = ? AND client_id = ?').bind(reply.id, client.id),
      syncAnswer(db, client.id, item.id),
      // No text: whatever was deleted stays deleted, history only notes that it happened.
      event('reply_deleted', '')
    ]);
    return { status: 200 };
  }
  throw new InputError('Not found.', 404);
}
