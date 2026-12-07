// Example feature: a client's shared list. Rename or replace it; keep the pattern (forClient, validation, role checks).
import { HttpError } from './http.js';
import { forClient, CLIENT } from './db.js';
import { requireAdmin } from './users.js';

function title(body) {
  const t = String(body?.title ?? '').trim();
  if (!t || t.length > 200) throw new HttpError(400, 'a title of 1 to 200 characters is needed');
  return t;
}

export const listItems = (env, user) =>
  forClient(env, user).all`SELECT id, title, done, created_at FROM items WHERE client_id = ${CLIENT} ORDER BY done, id DESC`;

export async function createItem(env, user, body) {
  const row = await forClient(env, user).first`INSERT INTO items (client_id, title, created_by) VALUES (${CLIENT}, ${title(body)}, ${user.id}) RETURNING id`;
  return { id: row.id };
}

export async function setDone(env, user, id, body) {
  if (typeof body?.done !== 'boolean') throw new HttpError(400, 'done must be true or false');
  const res = await forClient(env, user).run`UPDATE items SET done = ${body.done ? 1 : 0} WHERE client_id = ${CLIENT} AND id = ${id} AND created_by = ${user.id}`;
  if (!res.meta.changes) throw new HttpError(404, 'item not found');
  return { ok: true };
}

export async function deleteItem(env, user, id) {
  requireAdmin(user);
  const res = await forClient(env, user).run`DELETE FROM items WHERE client_id = ${CLIENT} AND id = ${id}`;
  if (!res.meta.changes) throw new HttpError(404, 'item not found');
  return { ok: true };
}
