import { HttpError } from './http.js';

const MAX = 2 * 1024 * 1024;
const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png' };

export async function uploadPhoto(request, env, user, classId) {
  if (user.role !== 'director' && user.role !== 'pt') throw new HttpError(403, 'directors only');
  const type = request.headers.get('content-type');
  const ext = TYPES[type];
  if (!ext) throw new HttpError(415, 'JPEG or PNG only');
  const length = Number(request.headers.get('content-length'));
  if (!length || length > MAX) throw new HttpError(413, 'photo must be under 2 MB');
  const cls = await env.DB.prepare('SELECT id FROM classes WHERE id = ? AND client_id = ?').bind(classId, user.client_id).first();
  if (!cls) throw new HttpError(404, 'class not found');
  const body = await request.arrayBuffer();
  if (body.byteLength > MAX) throw new HttpError(413, 'photo must be under 2 MB');
  const key = `${user.client_id}/${classId}.${ext}`;
  await env.PHOTOS.put(key, body, { httpMetadata: { contentType: type } });
  await env.DB.prepare('UPDATE classes SET photo_key = ? WHERE id = ? AND client_id = ?').bind(key, classId, user.client_id).run();
  return { ok: true };
}
