import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { database } from './helpers.mjs';
import { runPushAlerts, encryptPayload, subscriptionInput, messageFor, lineFor, pushAdmin, b64u, unb64u } from '../src/push.js';

const enc = new TextEncoder(), dec = new TextDecoder();
async function hmac(key, data) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}
const cat = (...p) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let a = 0; for (const x of p) { o.set(x, a); a += x.length; } return o; };

// A browser's side of a subscription: its own key pair and auth secret.
async function device(host = 'https://web.push.apple.com/QabcDEF') {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return { pair, sub: { endpoint: host, keys: { p256dh: b64u(pub), auth: b64u(auth) } } };
}
// What the browser does on receipt (RFC 8291), written independently of src/push.js.
async function decrypt(dev, body) {
  const salt = body.slice(0, 16), idlen = body[20], asPublic = body.slice(21, 21 + idlen), sealed = body.slice(21 + idlen);
  const uaPublic = unb64u(dev.sub.keys.p256dh), auth = unb64u(dev.sub.keys.auth);
  const asKey = await crypto.subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, dev.pair.privateKey, 256));
  const ikm = await hmac(await hmac(auth, shared), cat(enc.encode('WebPush: info\0'), uaPublic, asPublic, new Uint8Array([1])));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, cat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, cat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, sealed));
  assert.equal(plain.at(-1), 2, 'last record delimiter');
  return dec.decode(plain.slice(0, -1));
}

async function setup() {
  const hub = database(), admin = database();
  for (const f of readdirSync(new URL('../migrations/', import.meta.url)).filter(f => f.endsWith('.sql')).sort()) {
    hub.sqlite.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  }
  hub.sqlite.exec(`
    INSERT INTO clients (slug, name) VALUES ('uep', 'UEP'), ('old', 'Old client');
    UPDATE clients SET status = 'closed' WHERE slug = 'old';
    INSERT INTO users (email, name, role) VALUES ('eric@pt.test', 'Eric Roberts', 'pt');
    INSERT INTO events (client_id, item_id, action, item_title, item_kind, actor_email, actor_name) VALUES (1, 1, 'added', 'Old history', 'question', 'tammie@uep.test', 'Tammie Smith');`);
  const vapid = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', vapid.privateKey);
  const env = { DB: hub.db, ADMIN_DB: admin.db, VAPID_PRIVATE_KEY: jwk.d, VAPID_PUBLIC_KEY: b64u(await crypto.subtle.exportKey('raw', vapid.publicKey)) };
  const sent = [];
  const fetcher = async (url, init) => { sent.push({ url, init }); return new Response(null, { status: fetcher.status || 201 }); };
  return { hub, admin, env, sent, fetcher, vapid };
}
const addEvent = (hub, action, kind, email, name, client = 1, title = 'Patient Jane needs a ride') =>
  hub.sqlite.prepare('INSERT INTO events (client_id, item_id, action, item_title, item_kind, actor_email, actor_name) VALUES (?, 7, ?, ?, ?, ?, ?)').run(client, action, title, kind, email, name);
const json = (data, status = 200) => Response.json(data, { status });
const body = async r => r.json();

test('payload encryption round-trips the way a browser decrypts it', async () => {
  const dev = await device();
  const box = await encryptPayload({ p256dh: dev.sub.keys.p256dh, auth: dev.sub.keys.auth }, '{"title":"Hi"}');
  assert.equal(new DataView(box.buffer).getUint32(16), 4096);
  assert.equal(await decrypt(dev, box), '{"title":"Hi"}');
});

test('subscriptions must point at a known push service over https with real keys', async () => {
  const dev = await device();
  assert.equal(subscriptionInput(dev.sub).endpoint, dev.sub.endpoint);
  for (const endpoint of ['http://web.push.apple.com/x', 'https://evil.test/x', 'https://web.push.apple.com.evil.test/x', 'https://169.254.169.254/x', 'https://user@web.push.apple.com/x', 'nope']) {
    assert.throws(() => subscriptionInput({ ...dev.sub, endpoint }), /push/i, endpoint);
  }
  assert.throws(() => subscriptionInput({ ...dev.sub, keys: { p256dh: 'AAAA', auth: dev.sub.keys.auth } }), /keys/);
});

test('alerts name the client, person and kind of change, never the title', () => {
  const m = messageFor([{ client: 'UEP', slug: 'uep', item_id: 7, item_kind: 'question', action: 'answered', actor: 'Tammie Smith' }]);
  assert.deepEqual(m, { title: 'UEP', body: 'Tammie answered a question', url: '#/uep/backlog/7' });
  assert.equal(lineFor({ action: 'added', item_kind: 'problem', actor: 'x@y.test' }), 'Someone added a test problem');
  const many = messageFor([1, 2, 3, 4, 5].map(n => ({ client: n % 2 ? 'UEP' : 'WFA', slug: 'x', item_id: n, item_kind: 'change', action: 'added', actor: 'Mandy' })));
  assert.equal(many.title, '5 new in the hub');
  assert.equal(many.url, '#/command/inbox');
  assert.match(many.body, /and 2 more$/);
});

test('the first run only marks the log; later client changes send one encrypted, signed alert', async () => {
  const { hub, admin, env, sent, fetcher, vapid } = await setup();
  const dev = await device();
  const sub = subscriptionInput(dev.sub);
  admin.sqlite.exec('CREATE TABLE IF NOT EXISTS push_subscriptions (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL, label TEXT NOT NULL DEFAULT \'\', created_at TEXT, last_ok_at TEXT, last_error TEXT NOT NULL DEFAULT \'\')');
  admin.sqlite.prepare('INSERT INTO push_subscriptions (email, endpoint, p256dh, auth) VALUES (?, ?, ?, ?)').run('eric@pt.test', sub.endpoint, sub.p256dh, sub.auth);

  assert.deepEqual(await runPushAlerts(env, { fetcher }), { ran: true, started: 1, sent: 0 });
  assert.equal(sent.length, 0, 'history is never replayed');

  addEvent(hub, 'answered', 'question', 'tammie@uep.test', 'Tammie Smith');
  addEvent(hub, 'edited', 'question', 'eric@pt.test', 'Eric Roberts');        // Positive Tribes' own: not news
  addEvent(hub, 'added', 'change', 'x@old.test', 'Xena', 2);                  // a closed client: not in the bell
  addEvent(hub, 'edited', 'change', 'eric.r@uep.test', 'Eric');               // BACKLOG_OWN_NAMES: Eric typed on a client page
  const r = await runPushAlerts(env, { fetcher });
  assert.deepEqual(r, { ran: true, events: 1, sent: 1, failed: 0, gone: 0 });
  assert.equal(sent.length, 1);
  const { url, init } = sent[0];
  assert.equal(url, sub.endpoint);
  assert.equal(init.headers['Content-Encoding'], 'aes128gcm');
  const msg = JSON.parse(await decrypt(dev, init.body));
  assert.deepEqual(msg, { title: 'UEP', body: 'Tammie answered a question', url: '#/uep/backlog/7' });
  assert.ok(!JSON.stringify(msg).includes('Jane'), 'no titles on a lock screen');
  // The VAPID JWT verifies against the public key and names the push service's origin.
  const [, t, k] = init.headers.Authorization.match(/^vapid t=([^,]+), k=(.+)$/);
  assert.equal(k, env.VAPID_PUBLIC_KEY);
  const [head, claims, sig] = t.split('.');
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, vapid.publicKey, unb64u(sig), enc.encode(head + '.' + claims)));
  assert.equal(JSON.parse(dec.decode(unb64u(claims))).aud, 'https://web.push.apple.com');

  assert.deepEqual(await runPushAlerts(env, { fetcher }), { ran: true, events: 0, sent: 0 }, 'nothing twice');

  // A device that turned alerts off (410) is forgotten.
  addEvent(hub, 'added', 'problem', 'tammie@uep.test', 'Tammie Smith');
  fetcher.status = 410;
  assert.equal((await runPushAlerts(env, { fetcher })).gone, 1);
  assert.equal(admin.sqlite.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').get().n, 0);
});

test('without VAPID keys nothing runs and the routes say not ready', async () => {
  const { env } = await setup();
  assert.deepEqual(await runPushAlerts({ ...env, VAPID_PRIVATE_KEY: '' }), { ran: false, reason: 'not set up' });
  const res = await pushAdmin({ env: { ...env, VAPID_PUBLIC_KEY: '' }, route: 'GET /api/admin/push', who: { email: 'eric@pt.test' }, json });
  assert.deepEqual(await res.json(), { ready: false });
});

test('routes: subscribe is per person, a test goes only to a device of theirs', async () => {
  const { env } = await setup();
  const dev = await device();
  const call = (route, data, email = 'eric@pt.test') => pushAdmin({
    request: new Request('https://hub.test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }),
    env, route, who: { email }, json, body
  });
  assert.equal((await (await call('POST /api/admin/push/subscribe', dev.sub)).json()).ok, true);
  const info = await (await pushAdmin({ env, route: 'GET /api/admin/push', who: { email: 'eric@pt.test' }, json })).json();
  assert.equal(info.devices, 1);
  assert.equal(info.publicKey, env.VAPID_PUBLIC_KEY);
  await assert.rejects(call('POST /api/admin/push/test', dev.sub, 'other@pt.test'), /first/);
  await call('POST /api/admin/push/unsubscribe', { endpoint: dev.sub.endpoint }, 'other@pt.test');
  assert.equal((await (await pushAdmin({ env, route: 'GET /api/admin/push', who: { email: 'eric@pt.test' }, json })).json()).devices, 1, "another person can't remove Eric's device");
  await call('POST /api/admin/push/unsubscribe', { endpoint: dev.sub.endpoint });
  assert.equal((await (await pushAdmin({ env, route: 'GET /api/admin/push', who: { email: 'eric@pt.test' }, json })).json()).devices, 0);
  assert.equal(await pushAdmin({ env, route: 'GET /api/admin/overview', who: {}, json }), null);
});
