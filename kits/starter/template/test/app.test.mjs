// The standing rules as tests: sign-in, client isolation, roles, input limits, cross-site posts, headers, escaping,
// email only from production, and safe config. Keep them passing; add a test with every feature.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import worker from '../src/index.js';
import { forClient, CLIENT } from '../src/db.js';
import { emailUser } from '../src/mail.js';
import { database } from './helpers.mjs';

function setup(extra = {}) {
  const { sqlite, db } = database();
  for (const f of readdirSync(new URL('../migrations/', import.meta.url)).sort()) sqlite.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  sqlite.exec(`
    INSERT INTO clients (id, name, send_email) VALUES (1, 'Demo Climbing Co', 1), (2, 'Sample Food Bank', 0);
    INSERT INTO users (id, client_id, email, name, role) VALUES
      (1, 1, 'admin@example.org', 'Avery Admin', 'admin'), (2, 1, 'member@example.org', 'Mo Member', 'member'),
      (3, 2, 'other@example.org', 'Robin Other', 'admin');
    INSERT INTO items (id, client_id, title, created_by) VALUES (1, 1, 'Order chalk', 1), (2, 2, 'Other client task', 3);`);
  return { sqlite, env: { DB: db, APP_DEV: '1', ENVIRONMENT: 'production', ...extra } };
}

async function call(env, method, path, { as, body, headers = {}, host = 'http://localhost:8787' } = {}) {
  const h = { ...headers };
  if (as) h['x-dev-email'] = as;
  let payload;
  if (body !== undefined) {
    payload = typeof body === 'string' ? body : JSON.stringify(body);
    h['content-type'] ??= 'application/json';
    h['content-length'] ??= String(new TextEncoder().encode(payload).length);
  }
  const res = await worker.fetch(new Request(host + path, { method, headers: h, body: payload }), env);
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, text, headers: res.headers };
}

test('only /health is public; everything else needs a signed-in user', async () => {
  const { env } = setup();
  assert.equal((await call(env, 'GET', '/health')).status, 200);
  for (const [m, p] of [['GET', '/'], ['GET', '/api/items'], ['POST', '/api/items'], ['DELETE', '/api/items/1']]) {
    assert.equal((await call(env, m, p)).status, 401, `${m} ${p}`);
  }
  assert.equal((await call(env, 'GET', '/api/items', { as: 'stranger@example.org' })).status, 401, 'unknown email');
});

test('the stand-in sign-in works only with APP_DEV=1 on localhost', async () => {
  const { env } = setup();
  assert.equal((await call(env, 'GET', '/api/me', { as: 'admin@example.org', host: 'https://app.example.org' })).status, 401);
  const { env: noDev } = setup({ APP_DEV: undefined });
  assert.equal((await call(noDev, 'GET', '/api/me', { as: 'admin@example.org' })).status, 401);
  assert.equal((await call(env, 'GET', '/api/me', { as: 'admin@example.org' })).status, 200);
});

test("a client's people see and change only their own client's data", async () => {
  const { env } = setup();
  const mine = await call(env, 'GET', '/api/items', { as: 'member@example.org' });
  assert.deepEqual(mine.data.map(i => i.title), ['Order chalk']);
  assert.equal((await call(env, 'PATCH', '/api/items/2', { as: 'member@example.org', body: { done: true } })).status, 404);
  assert.equal((await call(env, 'DELETE', '/api/items/2', { as: 'admin@example.org' })).status, 404);
  const theirs = await call(env, 'GET', '/api/items', { as: 'other@example.org' });
  assert.deepEqual(theirs.data.map(i => i.title), ['Other client task']);
  const made = await call(env, 'POST', '/api/items', { as: 'other@example.org', body: { title: 'New', client_id: 1 } });
  assert.equal(made.status, 201);
  assert.ok(!(await call(env, 'GET', '/api/items', { as: 'member@example.org' })).data.some(i => i.title === 'New'), 'client_id in the body is ignored');
});

test('roles are checked on the server', async () => {
  const { env } = setup();
  assert.equal((await call(env, 'DELETE', '/api/items/1', { as: 'member@example.org' })).status, 403);
  assert.equal((await call(env, 'DELETE', '/api/items/1', { as: 'admin@example.org' })).status, 200);
});

test('input is checked at the boundary', async () => {
  const { env } = setup();
  const as = 'member@example.org';
  assert.equal((await call(env, 'POST', '/api/items', { as, body: { title: '' } })).status, 400);
  assert.equal((await call(env, 'POST', '/api/items', { as, body: { title: 'x'.repeat(201) } })).status, 400);
  assert.equal((await call(env, 'POST', '/api/items', { as, body: 'title=x', headers: { 'content-type': 'text/plain' } })).status, 415);
  assert.equal((await call(env, 'POST', '/api/items', { as, body: { title: 'x' }, headers: { 'content-length': String(1e6) } })).status, 413);
  assert.equal((await call(env, 'POST', '/api/items', { as, body: '{bad' })).status, 400);
  assert.equal((await call(env, 'PATCH', '/api/items/1', { as, body: { done: 'yes' } })).status, 400);
});

test('cross-site state changes are refused', async () => {
  const { env } = setup();
  const r = await call(env, 'POST', '/api/items', { as: 'member@example.org', body: { title: 'x' }, headers: { origin: 'https://evil.example' } });
  assert.equal(r.status, 403);
  const s = await call(env, 'DELETE', '/api/items/1', { as: 'admin@example.org', headers: { 'sec-fetch-site': 'cross-site' } });
  assert.equal(s.status, 403);
});

test('every response carries the security headers, and the page escapes what it shows', async () => {
  const { env, sqlite } = setup();
  sqlite.exec(`INSERT INTO items (client_id, title, created_by) VALUES (1, '<script>alert(1)</script>', 1)`);
  for (const p of ['/', '/api/items', '/health', '/nope']) {
    const r = await call(env, 'GET', p, { as: 'member@example.org' });
    assert.equal(r.headers.get('x-frame-options'), 'DENY', p);
    assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/, p);
    assert.equal(r.headers.get('access-control-allow-origin'), null, p);
  }
  const page = await call(env, 'GET', '/', { as: 'member@example.org' });
  assert.doesNotMatch(page.text, /<script>alert/);
  assert.match(page.text, /&lt;script&gt;alert/);
});

test('errors reach the caller as a fixed message, with no detail', async () => {
  const { env } = setup();
  env.DB = { prepare() { throw new Error('secret detail dana@example.org'); } };
  const logged = []; const orig = console.error; console.error = (...a) => logged.push(a.join(' '));
  try {
    const r = await call(env, 'GET', '/api/items', { as: 'member@example.org' });
    assert.equal(r.status, 500);
    assert.doesNotMatch(r.text, /secret detail|@/);
    assert.doesNotMatch(logged.join('\n'), /secret detail|@/);
  } finally { console.error = orig; }
});

test('forClient binds every value and refuses SQL that could cross clients', async () => {
  const { env } = setup();
  const db = forClient(env, { client_id: 1 });
  const evil = "1 OR 1=1";
  assert.deepEqual((await db.all`SELECT title FROM items WHERE client_id = ${CLIENT} AND id = ${evil}`), [], 'a value is bound, never SQL');
  assert.equal((await db.first`SELECT title FROM items WHERE client_id = ${CLIENT} AND id = ${1}`).title, 'Order chalk');
  const refused = [
    () => db.all`SELECT * FROM items WHERE id = ${1}`,
    () => db.all`SELECT * FROM items WHERE client_id = ${2}`,
    () => db.all`SELECT * FROM items WHERE client_id = 2 AND id = ${1}`,
    () => db.all`SELECT * FROM items WHERE client_id = ${CLIENT} OR id = ${1}`,
    () => db.all`SELECT * FROM items WHERE client_id = ${CLIENT} -- and more`,
    () => db.run`UPDATE items SET client_id = ${2} WHERE client_id = ${CLIENT}`,
    () => db.all(`SELECT * FROM items WHERE client_id = ${1}`),
    // From the second review: shapes that name client_id = ${CLIENT} yet still cross clients.
    () => db.run`UPDATE items SET client_id = ${CLIENT}, title = ${'x'} WHERE id = ${1}`,
    () => db.run`INSERT INTO items (client_id, id, title) VALUES (${CLIENT}, ${1}, ${'x'}) ON CONFLICT(id) DO UPDATE SET title = excluded.title`,
    () => db.all`SELECT title FROM items WHERE client_id = ${CLIENT} UNION SELECT title FROM items`,
    () => db.all`SELECT i.title FROM items i JOIN items j ON j.id = i.id WHERE i.client_id = ${CLIENT}`,
    () => db.all`SELECT title, client_id = ${CLIENT} AS mine FROM items`,
    () => db.all`SELECT title FROM items WHERE NOT client_id = ${CLIENT}`,
    () => db.all`SELECT title FROM items WHERE client_id = ${CLIENT} + ${1}`,
    () => db.all`SELECT title FROM items WHERE client_id = ${CLIENT} = 0`,
    () => db.all`SELECT title FROM items WHERE client_id = ${CLIENT} AND client_id <> ${2}`,
    () => db.all`SELECT title FROM items WHERE client_id IN (${CLIENT}, ${2})`,
    () => db.all`SELECT title FROM items WHERE "client_id" = ${2} AND client_id = ${CLIENT}`,
    () => db.all`SELECT title FROM items WHERE title = 'client_id = ${CLIENT}'`,
    () => db.all`SELECT title FROM items, users WHERE client_id = ${CLIENT}`,
    () => db.all`SELECT title FROM items WHERE client_id = ${CLIENT}; DELETE FROM items`,
    () => db.first`INSERT INTO items (client_id, title) VALUES (${CLIENT}, (SELECT title FROM items WHERE id = ${2}))`,
    () => db.first`INSERT INTO items (title, client_id) VALUES (${'x'}, ${CLIENT})`,
  ];
  for (const q of refused) assert.throws(q, /forClient/, q.toString());
  assert.throws(() => forClient(env, { client_id: '1' }), /scope/);
  // Allowed: a join with its own filter, and a foreign key checked inside the same client.
  assert.equal((await db.all`SELECT i.title FROM items i JOIN users u ON u.id = i.created_by AND u.client_id = ${CLIENT} WHERE i.client_id = ${CLIENT}`).length >= 0, true);
  assert.deepEqual(await db.all`SELECT title FROM items WHERE client_id = ${CLIENT} AND id IN (SELECT id FROM items WHERE client_id = ${CLIENT} AND id = ${2})`, [], "the other client's item stays out");
});

test('only db.js and users.js call env.DB.prepare', () => {
  for (const f of readdirSync(new URL('../src/', import.meta.url))) {
    if (['db.js', 'users.js'].includes(f)) continue;
    assert.doesNotMatch(readFileSync(new URL('../src/' + f, import.meta.url), 'utf8'), /\bDB\.prepare\(/, `src/${f}: use forClient`);
  }
});

test("email goes only to a person of the scope's client, only from production, only if the client agreed", async () => {
  const calls = []; const orig = globalThis.fetch;
  globalThis.fetch = async (...a) => { calls.push(a); return new Response('{}', { status: 200 }); };
  try {
    const msg = { subject: 'Hi\r\nBcc: x@example.org', text: 'x' };
    const prod = extra => setup({ APP_DEV: undefined, RESEND_API_KEY: 'k', ...extra }).env;
    assert.equal((await emailUser(prod({ ENVIRONMENT: 'staging' }), { client_id: 1 }, 2, msg)).sent, false);
    assert.equal((await emailUser(prod({ APP_DEV: '1' }), { client_id: 1 }, 2, msg)).sent, false, 'never from local dev');
    assert.equal((await emailUser(prod(), { client_id: 1 }, 3, msg)).sent, false, "another client's person");
    assert.equal((await emailUser(prod(), { client_id: 2 }, 3, msg)).sent, false, 'client not set to send');
    assert.equal(calls.length, 0);
    assert.equal((await emailUser(prod(), { client_id: 1 }, 2, msg)).sent, true);
    const sent = JSON.parse(calls[0][1].body);
    assert.deepEqual(sent.to, ['member@example.org']);
    assert.doesNotMatch(sent.subject, /[\r\n]/);
  } finally { globalThis.fetch = orig; }
});

test('Access sign-in: only a correctly signed, current token for this app gets in', async () => {
  const { privateKey, publicKey } = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = { ...(await crypto.subtle.exportKey('jwk', publicKey)), kid: 'k1' };
  const team = 'jwt-test.cloudflareaccess.com', aud = 'aud-test';
  const b64 = x => Buffer.from(typeof x === 'string' ? x : new Uint8Array(x)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  async function token(claims = {}, header = {}) {
    const h = b64(JSON.stringify({ alg: 'RS256', kid: 'k1', ...header }));
    const p = b64(JSON.stringify({ email: 'Member@example.org', aud: [aud], iss: `https://${team}`, exp: now + 300, ...claims }));
    return `${h}.${p}.${b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, new TextEncoder().encode(`${h}.${p}`)))}`;
  }
  const orig = globalThis.fetch;
  globalThis.fetch = async url => (String(url) === `https://${team}/cdn-cgi/access/certs` ? new Response(JSON.stringify({ keys: [jwk] })) : new Response('', { status: 404 }));
  try {
    const { env } = setup({ APP_DEV: undefined, ACCESS_TEAM_DOMAIN: team, ACCESS_AUD: aud });
    const me = async t => (await call(env, 'GET', '/api/me', { host: 'https://app.example.org', headers: { 'cf-access-jwt-assertion': t } })).status;
    assert.equal(await me(await token()), 200, 'good token (email matched case-insensitively)');
    const good = await token();
    const [h, p, sig] = good.split('.');
    const bad = {
      'wrong audience': await token({ aud: ['other-app'] }),
      'wrong issuer': await token({ iss: 'https://evil.cloudflareaccess.com' }),
      expired: await token({ exp: now - 10 }),
      'not yet valid': await token({ nbf: now + 600 }),
      'unknown key': await token({}, { kid: 'k2' }),
      'other algorithm': await token({}, { alg: 'HS256' }),
      'changed payload': `${h}.${b64(JSON.stringify({ email: 'admin@example.org', aud: [aud], iss: `https://${team}`, exp: now + 300 }))}.${sig}`,
      'no signature': `${h}.${p}.`,
      garbage: 'not-a-token',
    };
    for (const [why, t] of Object.entries(bad)) assert.equal(await me(t), 401, why);
  } finally { globalThis.fetch = orig; }
});

test('config: no public addresses, staging on its own database with no crons, no secrets in vars', () => {
  const cfg = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8').replace(/^\s*\/\/.*$|\s\/\/ .*$/gm, ''));
  assert.equal(cfg.workers_dev, false); assert.equal(cfg.preview_urls, false);
  const st = cfg.env.staging;
  assert.equal(st.workers_dev, false); assert.equal(st.preview_urls, false);
  assert.notEqual(st.d1_databases[0].database_name, cfg.d1_databases[0].database_name);
  assert.notEqual(st.d1_databases[0].database_id, cfg.d1_databases[0].database_id, 'wrangler binds by id');
  assert.deepEqual(st.triggers.crons, []);
  assert.notEqual(st.vars.ENVIRONMENT, 'production');
  for (const vars of [cfg.vars, st.vars]) for (const k of Object.keys(vars)) assert.doesNotMatch(k, /KEY|SECRET|TOKEN|PASSWORD/i, k);
  assert.equal(cfg.vars.APP_DEV, undefined, 'APP_DEV is passed on the command line only');
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  for (const script of [pkg.scripts.dev, readFileSync(new URL('../scripts/verify.mjs', import.meta.url), 'utf8')]) assert.match(script, /ENVIRONMENT:local/, 'local runs are never production');
});
