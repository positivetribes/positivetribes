// The signed-in user and the role checks. Every role check happens here, on the server.
import { HttpError } from './http.js';
import { signedInEmail } from './access.js';

export async function currentUser(request, env, url) {
  const email = await signedInEmail(request, env, url);
  if (!email) return null;
  return env.DB.prepare('SELECT id, client_id, email, name, role FROM users WHERE email = ?').bind(email).first();
}

export const isAdmin = user => user.role === 'admin' || user.role === 'pt';

export function requireAdmin(user) {
  if (!isAdmin(user)) throw new HttpError(403, 'admins only');
}
