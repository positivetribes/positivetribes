// "Still broken": the person retesting a fixed test problem sends it back to Positive Tribes (Eric, 2026-12-08).
// The one status move a client may make, and only this one: an open problem at Fixed, ready to retest (`built`) goes
// back to Reported (`new`). Our fix note moves into the report's dated history, the person's note follows it, and the
// answer is cleared, so the card reads "With Positive Tribes" and Needs a reply comes back on its own.
// Everything else about status stays Positive Tribes' (PATCH { status } answers 403 for anyone else).

import { InputError, logEvent } from './triage.js';

export const NOTE_MAX = 600;
export const DETAILS_MAX = 2000; // the item editor's limit, so the report stays editable afterwards

const day = at => new Date(at).toLocaleDateString('en-US', { timeZone: 'America/Denver', month: 'short', day: 'numeric' });

// The report with its history added below, in the dated-reply form the emails already leave out ("Dec 8 (Name): ...").
// Our fix note is shortened first if the whole would pass DETAILS_MAX; null if even that can't make it fit.
export function withHistory({ details, answer, answeredAt, note, name, now }) {
  const head = (details || '').trimEnd();
  const theirs = `${day(now)} (${name || 'Someone'}): Still broken: ${note}`;
  const oursLabel = answer ? `${day(answeredAt || now)} (Positive Tribes): ` : '';
  const build = ours => [head, ours, theirs].filter(Boolean).join('\n\n');
  if (!answer) return build('').length <= DETAILS_MAX ? build('') : null;
  const full = build(oursLabel + answer);
  if (full.length <= DETAILS_MAX) return full;
  const room = DETAILS_MAX - build(oursLabel + '…').length;
  return room > 40 ? build(oursLabel + answer.slice(0, room).trimEnd() + '…') : null;
}

export async function stillBroken({ db, user, client, item, input, text }) {
  if (item.kind !== 'problem') throw new InputError('Only a test problem can be sent back as still broken.');
  if (item.done || item.status !== 'built') throw new InputError('Only a problem marked Fixed, ready to retest can be sent back.', 409);
  const note = text(input.note, NOTE_MAX, { required: true, label: 'What still goes wrong' });
  const answered = await db.prepare("SELECT at FROM events WHERE client_id = ? AND item_id = ? AND action IN ('answered', 'status') ORDER BY id DESC LIMIT 1")
    .bind(client.id, item.id).first();
  const details = withHistory({ details: item.details, answer: item.answer, answeredAt: answered?.at ? answered.at.replace(' ', 'T') + 'Z' : null,
    note, name: user.name, now: Date.now() });
  if (details === null) throw new InputError('This report is too long to add to. Shorten it with Edit first, then try again.', 409);
  // Guarded on the status it had when read, so two people pressing it at once change it once.
  const update = db.prepare(`UPDATE items SET details = ?, answer = '', status = 'new', updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND client_id = ? AND kind = 'problem' AND status = 'built' AND done = 0`).bind(details, item.id, client.id);
  const [result] = await db.batch([update]);
  if (!result.meta.changes) throw new InputError('Someone changed this problem just now. Refresh and try again.', 409);
  await logEvent(db, client.id, item.id, 'status', { title: item.title, kind: item.kind }, 'Still broken: ' + note, user).run();
}
