// Phone alerts for Positive Tribes' bell (the command center Inbox): Web Push to the devices Eric turned alerts on for
// (an iPhone needs the hub added to the Home Screen first, iOS 16.4+). Standard Web Push (RFC 8030), VAPID (RFC 8292)
// and aes128gcm payload encryption (RFC 8291), all with WebCrypto: no third-party service, no library.
// Every PUSH_CRON run sends one alert summing up what is new since the last run. Alerts carry the client's name, the
// person's first name and the kind of change only (never titles, details or answers), since they show on a lock screen.
// Subscriptions and the last event sent live in ADMIN_DB (tables created at runtime, like the rest of that database).
import { hubBacklogs, isOwn, ownNamesOf } from './admin.js';
import { InputError } from './triage.js';
import { CARD_QUIET } from './boards.js';

// Push services a subscription may point at. Anything else is refused, so the Worker never posts to an address a
// browser made up. https only.
const PUSH_HOSTS = [/^web\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/];
const MAX_DEVICES = 10;
const MAX_EVENTS = 200;
const TTL_SECONDS = 24 * 3600;
const LINES = 3;

const enc = new TextEncoder();
export const b64u = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64u = text => {
  const s = String(text).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(s + '='.repeat((4 - s.length % 4) % 4)), c => c.charCodeAt(0));
};
const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
async function hmac(key, data) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}

export const pushReady = env => Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.ADMIN_DB);

export async function ensurePushSchema(db) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS push_subscriptions (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL,
      endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL, label TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')), last_ok_at TEXT, last_error TEXT NOT NULL DEFAULT '')`),
    db.prepare('CREATE TABLE IF NOT EXISTS push_state (id INTEGER PRIMARY KEY CHECK (id = 1), last_event_id INTEGER NOT NULL, ran_at TEXT)')
  ]);
}

// A browser's PushSubscription.toJSON(), checked: a known push service over https, and real P-256 and auth keys.
export function subscriptionInput(input) {
  const endpoint = String(input?.endpoint || '');
  let host;
  try { const u = new URL(endpoint); if (u.protocol !== 'https:' || u.username || u.password || u.port) throw new Error(); host = u.hostname; }
  catch { throw new InputError('That is not a push address.'); }
  if (endpoint.length > 1024 || !PUSH_HOSTS.some(p => p.test(host))) throw new InputError('That push service is not supported.');
  const p256dh = String(input?.keys?.p256dh || ''), auth = String(input?.keys?.auth || '');
  let key, secret;
  try { key = unb64u(p256dh); secret = unb64u(auth); } catch { throw new InputError('The push keys are not valid.'); }
  if (key.length !== 65 || key[0] !== 4 || secret.length !== 16) throw new InputError('The push keys are not valid.');
  const label = String(input?.label || '').replace(/[^\w .,()-]/g, '').slice(0, 60);
  return { endpoint, p256dh, auth, label };
}

// ---- Sending ----

// The VAPID signature (RFC 8292): an ES256 JWT for the push service's origin, valid 12 hours.
async function vapidHeader(env, endpoint, now) {
  const pub = unb64u(env.VAPID_PUBLIC_KEY);
  const key = await crypto.subtle.importKey('jwk', {
    kty: 'EC', crv: 'P-256', d: env.VAPID_PRIVATE_KEY, x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), ext: false
  }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const part = obj => b64u(enc.encode(JSON.stringify(obj)));
  const unsigned = part({ typ: 'JWT', alg: 'ES256' }) + '.' + part({
    aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: env.VAPID_SUBJECT || 'https://positivetribes.org'
  });
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(unsigned));
  return `vapid t=${unsigned}.${b64u(sig)}, k=${env.VAPID_PUBLIC_KEY}`;
}

// aes128gcm (RFC 8291): one record, encrypted to the device's own key, so the push service only carries ciphertext.
export async function encryptPayload(sub, text, { salt = crypto.getRandomValues(new Uint8Array(16)), serverKeys } = {}) {
  const uaPublic = unb64u(sub.p256dh), authSecret = unb64u(sub.auth);
  const pair = serverKeys || await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, pair.privateKey, 256));
  const prkKey = await hmac(authSecret, shared);
  const ikm = await hmac(prkKey, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic, new Uint8Array([1])));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, concat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, concat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(enc.encode(text), new Uint8Array([2]))));
  const header = new Uint8Array(21);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = asPublic.length;
  return concat(header, asPublic, sealed);
}

// One alert to one device. 404/410 means the device turned alerts off or the subscription expired: forget it.
async function sendOne(env, db, sub, message, now, fetcher) {
  try {
    const res = await fetcher(sub.endpoint, {
      method: 'POST',
      headers: { Authorization: await vapidHeader(env, sub.endpoint, now), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(TTL_SECONDS), Urgency: 'normal' },
      body: await encryptPayload(sub, JSON.stringify(message))
    });
    if (res.status === 404 || res.status === 410) {
      await db.prepare('DELETE FROM push_subscriptions WHERE id = ?').bind(sub.id).run();
      return 'gone';
    }
    if (!res.ok) {
      await db.prepare('UPDATE push_subscriptions SET last_error = ? WHERE id = ?').bind(`HTTP ${res.status}`, sub.id).run();
      return 'failed';
    }
    await db.prepare("UPDATE push_subscriptions SET last_ok_at = strftime('%Y-%m-%dT%H:%M:%SZ','now'), last_error = '' WHERE id = ?").bind(sub.id).run();
    return 'sent';
  } catch (error) {
    await db.prepare('UPDATE push_subscriptions SET last_error = ? WHERE id = ?').bind(String(error.message).slice(0, 200), sub.id).run();
    return 'failed';
  }
}

// ---- What to say ----

const KIND = { card: 'plan card', question: 'question', change: 'suggested change', problem: 'test problem', request: 'support request', idea: 'hub idea', release: 'phase', document: 'document' };
const an = word => (/^[aeiou]/i.test(word) ? 'an ' : 'a ') + word;
// No titles: a lock screen is not the place for a client's words.
export function lineFor(e) {
  const kind = KIND[e.item_kind] || 'item';
  const name = String(e.actor || '');
  const who = !name || name.includes('@') ? 'Someone' : /help page$/i.test(name) ? 'The Help page' : name.trim().split(/\s+/)[0];
  const verb = {
    added: e.item_kind === 'question' ? 'asked a question' : e.item_kind === 'idea' ? 'suggested a hub idea' : 'added ' + an(kind),
    answered: 'answered a question', done: `marked ${an(kind)} done`, reopened: `reopened ${an(kind)}`, signed_off: 'signed off a phase',
    edited: `edited ${an(kind)}`, tier: 'changed a priority', phase: `moved ${an(kind)}`, status: `updated ${an(kind)}`, deleted: `deleted ${an(kind)}`,
    confirmed: 'confirmed a request', declined: 'declined a request', cancelled: 'cancelled a request', care_answered: 'answered your question on a request',
    estimate_decided: 'decided on an estimate', file_added: 'added a file',
    card_added: 'added a plan card', card_edited: 'edited a plan card', card_deleted: 'deleted a plan card'
  }[e.action] || `changed ${an(kind)}`;
  return `${who} ${verb}`;
}
export function messageFor(events) {
  const clients = [...new Set(events.map(e => e.client))];
  const lines = events.slice(-LINES).reverse().map(e => (clients.length > 1 ? e.client + ': ' : '') + lineFor(e));
  if (events.length > LINES) lines.push(`and ${events.length - LINES} more`);
  const one = events.length === 1 ? events[0] : null;
  return {
    title: clients.length === 1 ? clients[0] : `${events.length} new in the hub`,
    body: lines.join('\n'),
    // One change opens its card; several open the full list.
    url: one ? (one.item_kind === 'idea' ? '#/command/ideas' : one.item_kind === 'card' ? `#/${one.slug}/plan` : one.item_id && !['release', 'document'].includes(one.item_kind) && one.action !== 'deleted' ? `#/${one.slug}/backlog/${one.item_id}` : `#/${one.slug}/home`) : '#/command/inbox'
  };
}

// Events the bell would show (client people's changes on open clients, never Positive Tribes' own) after `afterId`.
async function newEvents(env, afterId) {
  const open = new Set((await hubBacklogs(env)).map(b => b.hub));
  const { results } = await env.DB.prepare(
    `SELECT e.id, e.item_id, e.action, e.item_kind, c.slug, c.name AS client, COALESCE(NULLIF(e.actor_name, ''), e.actor_email) AS actor
     FROM events e JOIN clients c ON c.id = e.client_id
     WHERE e.id > ? AND e.actor_email != '' AND e.actor_email NOT IN (SELECT email FROM users WHERE role = 'pt')
     ORDER BY e.id LIMIT ?`
  ).bind(afterId, MAX_EVENTS).all();
  const own = ownNamesOf(env);
  // Plan board ticks and moves wait for the bell's daily row; they never buzz a phone.
  return { events: results.filter(e => open.has(e.slug) && !isOwn(e.actor, own) && !(e.item_kind === 'card' && CARD_QUIET.includes(e.action))), lastId: results.length ? results.at(-1).id : afterId };
}

// The PUSH_CRON run. The first run only notes where the events log is, so turning alerts on never replays history.
export async function runPushAlerts(env, { now = Date.now(), fetcher = fetch } = {}) {
  if (!pushReady(env) || !env.DB) return { ran: false, reason: 'not set up' };
  const db = env.ADMIN_DB;
  await ensurePushSchema(db);
  const state = await db.prepare('SELECT last_event_id FROM push_state WHERE id = 1').first();
  if (!state) {
    const top = await env.DB.prepare('SELECT COALESCE(MAX(id), 0) AS id FROM events').first();
    await db.prepare('INSERT OR IGNORE INTO push_state (id, last_event_id, ran_at) VALUES (1, ?, ?)').bind(top.id, new Date(now).toISOString()).run();
    return { ran: true, started: top.id, sent: 0 };
  }
  const { events, lastId } = await newEvents(env, state.last_event_id);
  // Move the mark first: a failed send is reported, never repeated as a pile of old alerts.
  // Two runs that overlap: only the one that moves the mark sends.
  if (lastId !== state.last_event_id) {
    const moved = await db.prepare('UPDATE push_state SET last_event_id = ?, ran_at = ? WHERE id = 1 AND last_event_id = ?').bind(lastId, new Date(now).toISOString(), state.last_event_id).run();
    if (!moved.meta?.changes) return { ran: true, events: 0, sent: 0, reason: 'another run sent these' };
  }
  if (!events.length) return { ran: true, events: 0, sent: 0 };
  const { results: subs } = await db.prepare('SELECT * FROM push_subscriptions').all();
  const message = messageFor(events);
  const outcomes = await Promise.all(subs.map(s => sendOne(env, db, s, message, now, fetcher)));
  const count = k => outcomes.filter(o => o === k).length;
  return { ran: true, events: events.length, sent: count('sent'), failed: count('failed'), gone: count('gone') };
}

// ---- Command center routes (Positive Tribes only; index.js and handleAdmin check who and the Origin) ----
export async function pushAdmin({ request, env, route, who, json, body }) {
  if (!['GET /api/admin/push', 'POST /api/admin/push/subscribe', 'POST /api/admin/push/unsubscribe', 'POST /api/admin/push/test'].includes(route)) return null;
  if (!pushReady(env)) return json({ ready: false });
  const db = env.ADMIN_DB;
  await ensurePushSchema(db);
  if (route === 'GET /api/admin/push') {
    const { n } = await db.prepare('SELECT COUNT(*) AS n FROM push_subscriptions WHERE email = ?').bind(who.email).first();
    return json({ ready: true, publicKey: env.VAPID_PUBLIC_KEY, devices: n });
  }
  const input = await body(request);
  if (route === 'POST /api/admin/push/unsubscribe') {
    await db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND email = ?').bind(String(input.endpoint || ''), who.email).run();
    return json({ ok: true });
  }
  const sub = subscriptionInput(input);
  if (route === 'POST /api/admin/push/subscribe') {
    const { n } = await db.prepare('SELECT COUNT(*) AS n FROM push_subscriptions WHERE email = ? AND endpoint != ?').bind(who.email, sub.endpoint).first();
    if (n >= MAX_DEVICES) throw new InputError(`Alerts are on for ${MAX_DEVICES} devices already. Turn one off first.`, 409);
    await db.prepare(`INSERT INTO push_subscriptions (email, endpoint, p256dh, auth, label) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(endpoint) DO UPDATE SET email = excluded.email, p256dh = excluded.p256dh, auth = excluded.auth, label = excluded.label, last_error = ''`)
      .bind(who.email, sub.endpoint, sub.p256dh, sub.auth, sub.label).run();
    return json({ ok: true });
  }
  // A test goes to this one device, and only if it is already one of this person's.
  const row = await db.prepare('SELECT * FROM push_subscriptions WHERE endpoint = ? AND email = ?').bind(sub.endpoint, who.email).first();
  if (!row) throw new InputError('Turn alerts on for this device first.', 404);
  const outcome = await sendOne(env, db, row, { title: 'Tribe Hub', body: 'Phone alerts are on. New items in your bell will show here.', url: '#/command' }, Date.now(), fetch);
  if (outcome !== 'sent') throw new InputError(outcome === 'gone' ? 'This device turned alerts off. Turn them on again.' : 'The test alert could not be sent. Try again in a minute.', 502);
  return json({ ok: true });
}
