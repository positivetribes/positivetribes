import test from 'node:test';
import assert from 'node:assert/strict';
import { heartbeat } from '../src/heartbeat.js';

test('heartbeat: every 10th minute when ok, always on failure, only to hc-ping.com', async () => {
  const calls = [];
  const f = async (url) => { calls.push(url); return { ok: true }; };
  const env = { HC_PING_URL: 'https://hc-ping.com/abc' };
  assert.equal(await heartbeat(env, true, 600, f), true);
  assert.equal(await heartbeat(env, true, 660, f), false);
  assert.equal(await heartbeat(env, false, 660, f), true);
  assert.deepEqual(calls, ['https://hc-ping.com/abc', 'https://hc-ping.com/abc/fail']);
  assert.equal(await heartbeat({ HC_PING_URL: 'https://example.org/x' }, false, 600, f), false);
  assert.equal(await heartbeat({}, false, 600, f), false);
});

test('heartbeat: a malformed or rejected ping URL is logged on ping minutes only, never its value', async () => {
  const logged = [];
  const warn = console.warn;
  console.warn = (...a) => logged.push(a.join(' '));
  try {
    const bad = { HC_PING_URL: 'https://example.org/secret-id' };
    await heartbeat(bad, true, 660, async () => ({ ok: true }));   // not a ping minute: silent
    await heartbeat(bad, true, 600, async () => ({ ok: true }));
    await heartbeat({ HC_PING_URL: 'https://hc-ping.com/wrong-id' }, true, 600, async () => ({ ok: false, status: 404 }));
  } finally { console.warn = warn; }
  assert.equal(logged.length, 2);
  assert.match(logged[0], /url_invalid/);
  assert.match(logged[1], /rejected 404/);
  assert.doesNotMatch(logged.join(' '), /secret-id|wrong-id/);
});
