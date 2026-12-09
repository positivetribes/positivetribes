import test from 'node:test';
import assert from 'node:assert/strict';
import { database } from './helpers.mjs';
import { JOBS, runJob, jobStates, loadJobStates, pingHubJobs, errorKind } from '../src/jobs.js';
import { automationsOverview, readChecks, resetHealthchecksCache } from '../src/automations.js';

const HOUR = 3600e3;
const iso = ms => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');

test('runJob records ok and failed runs, stores the error kind but never its message', async () => {
  const { db } = database();
  const env = { ADMIN_DB: db };
  assert.equal(await runJob(env, 'patch', async () => ({ ran: true })).then(r => r.ran), true);
  assert.equal(await runJob(env, 'patch', async () => { const e = new TypeError('Salesforce said jane@example.org is invalid'); throw e; }), null);
  const row = await db.prepare("SELECT * FROM job_runs WHERE name = 'patch'").first();
  assert.equal(row.runs, 2); assert.equal(row.fails, 1);
  assert.equal(row.last_error, 'TypeError');
  assert.ok(row.last_ok_at && row.last_fail_at);
  await runJob(env, 'web-digest', async () => ({ ran: false, reason: 'boom', jobFailed: true }));
  assert.equal((await db.prepare("SELECT fails FROM job_runs WHERE name = 'web-digest'").first()).fails, 1);
  assert.equal(errorKind({ status: 503 }), 'HTTP 503');
});

test('jobStates: ok, late, failing and waiting', () => {
  const now = Date.parse('2026-12-08T18:00:00Z');
  const rows = [
    { name: 'patch', created_at: iso(now - 50 * HOUR), last_ok_at: iso(now - 2 * HOUR) },
    { name: 'feedback', created_at: iso(now - 50 * HOUR), last_ok_at: iso(now - 30 * HOUR) },
    { name: 'email-filing', created_at: iso(now - 50 * HOUR), last_ok_at: iso(now - 30 * HOUR), last_fail_at: iso(now - 6 * HOUR), last_error: 'HTTP 401' },
    { name: 'web-digest', created_at: iso(now - 2 * HOUR) },
    { name: 'map-digest', created_at: iso(now - 200 * HOUR) }
  ];
  const by = Object.fromEntries(jobStates(rows, now, iso(now - 40 * HOUR)).map(s => [s.name, s]));
  assert.equal(by.patch.state, 'ok');
  assert.equal(by.feedback.state, 'late');
  assert.equal(by['email-filing'].state, 'failing');
  assert.equal(by['email-filing'].error, 'HTTP 401');
  assert.equal(by['web-digest'].state, 'waiting');
  assert.equal(by['map-digest'].state, 'late');          // never ran in a whole week: caught
  assert.equal(by['daily-sync'].state, 'late');          // 40 h since the last sync
  assert.equal(Object.keys(by).length, Object.keys(JOBS).length + 1);
});

test('a CURRENT_TIMESTAMP-style time is read as UTC', () => {
  const now = Date.parse('2026-12-08T18:00:00Z');
  const s = jobStates([{ name: 'patch', created_at: '2026-12-01 00:00:00', last_ok_at: '2026-12-08 17:00:00' }], now);
  assert.equal(s.find(x => x.name === 'patch').state, 'ok');
});

test('pingHubJobs: only to an hc-ping.com URL; /fail names late jobs only', async () => {
  const { db } = database();
  const calls = [];
  const fetcher = async (url, init) => { calls.push({ url, body: init.body }); return { ok: true }; };
  assert.equal((await pingHubJobs({ ADMIN_DB: db, HC_PING_HUB: 'https://evil.example/x' }, Date.now(), fetcher)).pinged, false);
  assert.equal(calls.length, 0);
  await loadJobStates(db);   // seeds every job, all "waiting"
  await pingHubJobs({ ADMIN_DB: db, HC_PING_HUB: 'https://hc-ping.com/abc-123' }, Date.now(), fetcher);
  assert.equal(calls.at(-1).url, 'https://hc-ping.com/abc-123');
  await pingHubJobs({ ADMIN_DB: db, HC_PING_HUB: 'https://hc-ping.com/abc-123' }, Date.now() + 40 * HOUR, fetcher);
  assert.equal(calls.at(-1).url, 'https://hc-ping.com/abc-123/fail');
  assert.match(calls.at(-1).body, /patch: late/);
  assert.doesNotMatch(calls.at(-1).body, /@/);
});

test('automationsOverview: hub jobs plus Healthchecks, counts problems, survives a failed read', async () => {
  const { db } = database();
  resetHealthchecksCache();
  const env = { ADMIN_DB: db, HC_READ_KEY: 'read-key' };
  const seen = [];
  const fetcher = async (url, init) => { seen.push(init.headers['X-Api-Key']); return { ok: true, json: async () => ({ checks: [{ name: 'Tribe backup', status: 'up', last_ping: '2026-12-08T08:00:00+00:00' }, { name: 'Home Kuma', status: 'down' }, { name: 'Old', status: 'paused' }] }) }; };
  const a = await automationsOverview(env, Date.now(), fetcher);
  assert.equal(seen[0], 'read-key');
  assert.equal(a.checks.length, 3);
  assert.equal(a.problems, 1);
  assert.equal(a.total, Object.keys(JOBS).length + 1 + 2);
  resetHealthchecksCache();
  const b = await automationsOverview({ ADMIN_DB: db }, Date.now(), fetcher);
  assert.equal(b.checksError, 'not set up');
  resetHealthchecksCache();
  const c = await automationsOverview(env, Date.now(), async () => ({ ok: false, status: 401 }));
  assert.equal(c.checksError, 'HTTP 401');
  assert.deepEqual(readChecks({ checks: [{ name: 'x', status: 'weird' }] })[0].status, 'unknown');
});

test('runJob counts per-item errors and failures as a failed run', async () => {
  const { db } = database();
  const env = { ADMIN_DB: db };
  await runJob(env, 'support-watch', async () => ({ sent: 1, errors: ['x'] }));
  await runJob(env, 'email-filing', async () => ({ moved: 2, failed: 1 }));
  await runJob(env, 'patch', async () => ({ ran: true, checked: 3, failed: 0 }));
  const rows = Object.fromEntries((await db.prepare('SELECT name, fails, last_error FROM job_runs').all()).results.map(r => [r.name, r]));
  assert.equal(rows['support-watch'].fails, 1);
  assert.equal(rows['support-watch'].last_error, 'ReportedError');
  assert.equal(rows['email-filing'].fails, 1);
  assert.equal(rows.patch.fails, 0);
});

test('pingHubJobs: a malformed or rejected ping URL is logged, never its value', async () => {
  const { db } = database();
  const logged = [];
  const warn = console.warn;
  console.warn = (...a) => logged.push(a.join(' '));
  try {
    const r1 = await pingHubJobs({ ADMIN_DB: db, HC_PING_HUB: 'https://evil.example/secret-id' }, Date.now(), async () => ({ ok: true }));
    assert.equal(r1.reason, 'bad ping URL');
    const r2 = await pingHubJobs({ ADMIN_DB: db, HC_PING_HUB: 'https://hc-ping.com/wrong-id' }, Date.now(), async () => ({ ok: false, status: 404 }));
    assert.equal(r2.pinged, false);
    assert.equal((await pingHubJobs({ ADMIN_DB: db }, Date.now(), async () => ({ ok: true }))).reason, 'no ping URL');
  } finally { console.warn = warn; }
  assert.equal(logged.length, 2);
  assert.match(logged[0], /hc_ping_hub_invalid/);
  assert.match(logged[1], /hc_ping_hub_rejected 404/);
  assert.doesNotMatch(logged.join(' '), /secret-id|wrong-id/);
});
