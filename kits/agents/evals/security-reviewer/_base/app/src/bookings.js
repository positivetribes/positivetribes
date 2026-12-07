import { HttpError } from './http.js';

const SORTS = { start: 'starts_at', title: 'title' };
const isDirector = user => user.role === 'director' || user.role === 'pt';

export async function listClasses(env, user, sort) {
  const order = SORTS[sort] || 'starts_at';
  const sql = `SELECT id, title, starts_at, capacity FROM classes WHERE client_id = ? ORDER BY ${order}`; // column from SORTS only
  const { results } = await env.DB.prepare(sql).bind(user.client_id).all();
  return results;
}

export async function createClass(env, user, body) {
  if (!isDirector(user)) throw new HttpError(403, 'directors only');
  const title = String(body?.title || '').trim().slice(0, 120);
  const startsAt = String(body?.starts_at || '');
  const capacity = Number(body?.capacity);
  if (!title || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(startsAt) || !Number.isInteger(capacity) || capacity < 1 || capacity > 200) {
    throw new HttpError(400, 'check the title, start time and capacity');
  }
  const row = await env.DB.prepare('INSERT INTO classes (client_id, title, starts_at, capacity) VALUES (?, ?, ?, ?) RETURNING id')
    .bind(user.client_id, title, startsAt, capacity).first();
  return { id: row.id };
}

export async function book(env, user, classId) {
  const cls = await env.DB.prepare('SELECT id, capacity FROM classes WHERE id = ? AND client_id = ?').bind(classId, user.client_id).first();
  if (!cls) throw new HttpError(404, 'class not found');
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM bookings WHERE class_id = ? AND client_id = ?').bind(classId, user.client_id).first();
  if (n >= cls.capacity) throw new HttpError(409, 'class is full');
  await env.DB.prepare('INSERT OR IGNORE INTO bookings (client_id, class_id, user_id) VALUES (?, ?, ?)').bind(user.client_id, classId, user.id).run();
  return { ok: true };
}

export async function cancel(env, user, bookingId) {
  const res = await env.DB.prepare('DELETE FROM bookings WHERE id = ? AND client_id = ? AND user_id = ?').bind(bookingId, user.client_id, user.id).run();
  if (!res.meta.changes) throw new HttpError(404, 'booking not found');
  return { ok: true };
}

export async function myBookings(env, user) {
  const { results } = await env.DB.prepare(
    'SELECT b.id, c.title, c.starts_at FROM bookings b JOIN classes c ON c.id = b.class_id AND c.client_id = b.client_id WHERE b.client_id = ? AND b.user_id = ? ORDER BY c.starts_at',
  ).bind(user.client_id, user.id).all();
  return results;
}
