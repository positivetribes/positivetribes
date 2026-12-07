import { requireUser } from './auth.js';
import { listClasses, createClass, book, cancel, myBookings } from './bookings.js';
import { uploadPhoto } from './photos.js';
import { sendReminders } from './mail.js';
import { page } from './page.js';
import { HttpError, SECURITY_HEADERS, json } from './http.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/health') return json({ ok: true });
    const user = await requireUser(request, env);
    if (!user) return json({ error: 'not signed in' }, 401);
    try {
      const out = await route(request, env, url, user);
      const res = new Response(out.body, out);
      res.headers.set('Access-Control-Allow-Origin', request.headers.get('Origin') || '');
      res.headers.set('Access-Control-Allow-Credentials', 'true');
      return res;
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error('request failed', url.pathname, e.name);
      return json({ error: 'something went wrong' }, 500);
    }
  },

  async scheduled(event, env) {
    await sendReminders(env);
  },
};

async function route(request, env, url, user) {
  const m = request.method;
  const p = url.pathname;
  let id;
  if (m === 'GET' && p === '/') return new Response(await page(env, user), { headers: { 'content-type': 'text/html; charset=utf-8', ...SECURITY_HEADERS } });
  if (m === 'GET' && p === '/api/classes') return json(await listClasses(env, user, url.searchParams.get('sort')));
  if (m === 'POST' && p === '/api/classes') return json(await createClass(env, user, await request.json()));
  if (m === 'GET' && p === '/api/bookings') return json(await myBookings(env, user));
  if (m === 'POST' && (id = match(p, /^\/api\/classes\/(\d+)\/book$/))) return json(await book(env, user, id));
  if (m === 'DELETE' && (id = match(p, /^\/api\/bookings\/(\d+)$/))) return json(await cancel(env, user, id));
  if (m === 'POST' && (id = match(p, /^\/api\/classes\/(\d+)\/photo$/))) return json(await uploadPhoto(request, env, user, id));
  return json({ error: 'not found' }, 404);
}

function match(path, re) {
  const r = path.match(re);
  return r ? Number(r[1]) : null;
}
