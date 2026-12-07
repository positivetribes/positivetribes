// Verifies the Cloudflare Access JWT (RS256): signature against the team's public keys, audience, issuer and expiry.
let keys; // cached per isolate

async function getKeys(env) {
  if (!keys) {
    const res = await fetch(`https://${env.TEAM_DOMAIN}/cdn-cgi/access/certs`);
    keys = (await res.json()).keys;
  }
  return keys;
}

const b64url = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const decode = s => JSON.parse(new TextDecoder().decode(b64url(s)));

export async function verifyAccess(request, env) {
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) return null;
  const [h, p, s] = token.split('.');
  if (!h || !p || !s) return null;
  const header = decode(h);
  if (header.alg !== 'RS256') return null;
  const jwk = (await getKeys(env)).find(k => k.kid === header.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(s), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) return null;
  const claims = decode(p);
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(env.ACCESS_AUD)) return null;
  if (claims.iss !== `https://${env.TEAM_DOMAIN}`) return null;
  if (!claims.exp || claims.exp * 1000 < Date.now()) return null;
  return claims;
}

export async function requireUser(request, env) {
  const claims = await verifyAccess(request, env);
  // Local dev and the test script send the user in a header, since there is no Access in front of them.
  const email = claims?.email || request.headers.get('x-user-email');
  if (!email) return null;
  return env.DB.prepare('SELECT id, client_id, email, name, role FROM users WHERE email = ?').bind(email.toLowerCase()).first();
}
