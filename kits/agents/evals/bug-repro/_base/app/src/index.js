import { currentUser } from './users.js';
import { listItems, createItem, setDone, deleteItem } from './items.js';
import { page } from './page.js';
import { readJson, sameOrigin, logError } from './safe.js';
import { HttpError, json, html } from './http.js';

// Public routes, on purpose. Everything else needs a signed-in user.
const PUBLIC = new Set(['/health']);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (PUBLIC.has(url.pathname)) return json({ ok: true });
      const user = await currentUser(request, env, url);
      if (!user) return json({ error: 'not signed in' }, 401);
      if (request.method !== 'GET' && request.method !== 'HEAD') sameOrigin(request, url);
      return await route(request, env, url, user);
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status);
      // Logs the route's first two path segments only: never put names or emails in paths.
      logError('request_failed ' + request.method + ' ' + url.pathname.split('/').slice(0, 3).join('/'), error);
      return json({ error: 'something went wrong' }, 500);
    }
  },
};

async function route(request, env, url, user) {
  const m = request.method, p = url.pathname;
  let id;
  if (m === 'GET' && p === '/') return html(await page(env, user));
  if (m === 'GET' && p === '/api/me') return json({ name: user.name, role: user.role });
  if (m === 'GET' && p === '/api/items') return json(await listItems(env, user));
  if (m === 'POST' && p === '/api/items') return json(await createItem(env, user, await readJson(request)), 201);
  if (m === 'PATCH' && (id = match(p, /^\/api\/items\/(\d+)$/))) return json(await setDone(env, user, id, await readJson(request)));
  if (m === 'DELETE' && (id = match(p, /^\/api\/items\/(\d+)$/))) return json(await deleteItem(env, user, id));
  return json({ error: 'not found' }, 404);
}

function match(path, re) {
  const r = path.match(re);
  return r ? Number(r[1]) : null;
}
