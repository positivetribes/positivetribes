import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/index.js';

function d1() {
  const sql = new DatabaseSync(':memory:');
  const prep = (q) => ({
    q, args: [],
    bind(...a) { this.args = a; return this; },
    async all() { return { results: sql.prepare(q).all(...this.args) }; },
    async first() { return sql.prepare(q).get(...this.args) ?? null; },
    async run() { const r = sql.prepare(q).run(...this.args); return { meta: { changes: Number(r.changes) } }; },
    exec() { return sql.prepare(q).run(...this.args); }
  });
  return { prepare: prep, async batch(stmts) { sql.exec('BEGIN'); try { for (const s of stmts) s.exec(); sql.exec('COMMIT'); } catch (e) { sql.exec('ROLLBACK'); throw e; } return []; } };
}
function r2() {
  const m = new Map();
  return { m, async put(k, v, o) { m.set(k, { v: new Uint8Array(v), o }); }, async get(k) { const x = m.get(k); return x ? { body: x.v } : null; } };
}
const env = () => ({ DB: d1(), FILES: r2(), DOGS_PIN: 'secret', ASSETS: { fetch: () => new Response('asset') } });
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const upload = (e, body, type = 'image/jpeg', pin = 'secret') => worker.fetch(new Request('https://x/api/docs?label=Rabies%20cert', { method: 'POST', body, headers: { 'x-dogs-pin': pin, 'content-type': type } }), e);
const call = (e, path, opts = {}, pin = 'secret') => worker.fetch(new Request('https://x' + path, { ...opts, headers: { 'x-dogs-pin': pin, 'content-type': 'application/json' } }), e);

test('requires the PIN', async () => {
  const e = env();
  assert.equal((await call(e, '/api/records', {}, 'nope')).status, 401);
  assert.equal((await call(e, '/api/records', {}, '')).status, 401);
});
test('seeds once and lists 25 records', async () => {
  const e = env();
  assert.equal((await (await call(e, '/api/records')).json()).records.length, 25);
  const id = (await (await call(e, '/api/records')).json()).records[0].id;
  await call(e, '/api/records/' + id, { method: 'DELETE' });
  assert.equal((await (await call(e, '/api/records')).json()).records.length, 24);
});
test('add for both dogs, edit, delete, and reject bad input', async () => {
  const e = env();
  const row = { item: 'Rabies', date: '2027-01-02', status: 'tbd', vendor: '', weight: '', notes: '' };
  assert.equal((await call(e, '/api/records', { method: 'POST', body: JSON.stringify(['Rosie', 'Roxy'].map(dog => ({ ...row, dog }))) })).status, 201);
  assert.equal((await call(e, '/api/records', { method: 'POST', body: JSON.stringify({ ...row, dog: 'Fido' }) })).status, 400);
  assert.equal((await call(e, '/api/records', { method: 'POST', body: JSON.stringify({ ...row, dog: 'Rosie', date: '2027-13-40' }) })).status, 400);
  const list = (await (await call(e, '/api/records')).json()).records;
  assert.equal(list.length, 27);
  const r = list.find(x => x.date === '2027-01-02');
  assert.equal((await call(e, '/api/records/' + r.id, { method: 'PUT', body: JSON.stringify({ ...r, status: 'done' }) })).status, 200);
  assert.equal((await call(e, '/api/records/99999', { method: 'PUT', body: JSON.stringify({ ...row, dog: 'Rosie' }) })).status, 404);
});
test('non-api paths serve static assets', async () => {
  const e = env();
  assert.equal(await (await worker.fetch(new Request('https://x/'), e)).text(), 'asset');
});

test('upload, attach, list, view and detach paperwork', async () => {
  const e = env();
  assert.equal((await upload(e, JPEG, 'image/jpeg', 'nope')).status, 401);
  assert.equal((await upload(e, new TextEncoder().encode('<html>'), 'image/jpeg')).status, 415);
  assert.equal((await upload(e, JPEG, 'text/html')).status, 415);
  const res = await upload(e, JPEG);
  assert.equal(res.status, 201);
  const doc = await res.json();
  assert.match(doc.id, /^[a-f0-9]{32}$/);
  assert.equal(doc.label, 'Rabies cert');
  const rec = (await (await call(e, '/api/records')).json()).records.find(r => r.dog === 'Roxy' && r.item === 'Rabies');
  assert.equal((await call(e, '/api/records/' + rec.id, { method: 'PUT', body: JSON.stringify({ ...rec, docs: [doc.id] }) })).status, 200);
  assert.equal((await call(e, '/api/records/' + rec.id, { method: 'PUT', body: JSON.stringify({ ...rec, docs: ['0'.repeat(32)] }) })).status, 400);
  assert.equal((await call(e, '/api/records/' + rec.id, { method: 'PUT', body: JSON.stringify({ ...rec, docs: ['../x'] }) })).status, 400);
  let after = (await (await call(e, '/api/records')).json()).records.find(r => r.id === rec.id);
  assert.deepEqual(after.docs, [{ id: doc.id, label: 'Rabies cert', type: 'image' }]);
  // Editing without docs keeps the attachments.
  const { docs, ...plain } = after;
  await call(e, '/api/records/' + rec.id, { method: 'PUT', body: JSON.stringify({ ...plain, notes: 'tag 71074' }) });
  after = (await (await call(e, '/api/records')).json()).records.find(r => r.id === rec.id);
  assert.equal(after.docs.length, 1);
  const file = await call(e, '/api/docs/' + doc.id);
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('content-type'), 'image/jpeg');
  assert.equal(file.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), JPEG);
  assert.equal((await call(e, '/api/docs/' + doc.id, {}, 'nope')).status, 401);
  assert.equal((await call(e, '/api/docs/' + 'a'.repeat(32))).status, 404);
  await call(e, '/api/records/' + rec.id, { method: 'PUT', body: JSON.stringify({ ...plain, docs: [] }) });
  after = (await (await call(e, '/api/records')).json()).records.find(r => r.id === rec.id);
  assert.equal(after.docs.length, 0);
});
test('new records can carry paperwork for both dogs', async () => {
  const e = env();
  const doc = await (await upload(e, JPEG)).json();
  const row = { item: 'Leptospirosis', date: '2027-07-18', status: 'tbd', vendor: '', weight: '', notes: '', docs: [doc.id] };
  assert.equal((await call(e, '/api/records', { method: 'POST', body: JSON.stringify(['Rosie', 'Roxy'].map(dog => ({ ...row, dog }))) })).status, 201);
  const added = (await (await call(e, '/api/records')).json()).records.filter(r => r.date === '2027-07-18');
  assert.equal(added.length, 2);
  assert.ok(added.every(r => r.docs.length === 1 && r.docs[0].id === doc.id));
});
