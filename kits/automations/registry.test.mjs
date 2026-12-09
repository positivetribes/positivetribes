import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check, value } from './registry.mjs';

const base = { kind: 'cron', trust: 'L2', heartbeat: 'hc:x', kill_switch: 'remove cron', writes: [], sends_out: false };
const rules = (found, declared) => check(found, declared).problems.map(p => p.rule).sort();

test('undeclared and missing automations are flagged', () => {
  assert.deepEqual(rules([{ id: 'cron:a', kind: 'cron', where: 'x' }], []), ['undeclared']);
  assert.deepEqual(rules([], [{ id: 'cron:a', ...base }]), ['missing']);
  assert.deepEqual(rules([], [{ id: 'cron:a', ...base, retired: true }]), []);
  assert.deepEqual(rules([], [{ id: 'cloud:a', ...base, kind: 'cloud' }]), []);
});
test('unattended jobs need a live heartbeat and an off switch; on-demand ones do not', () => {
  const f = [{ id: 'cron:a' }, { id: 'agent:b' }];
  assert.deepEqual(rules(f, [{ id: 'cron:a', ...base, heartbeat: '', kill_switch: '' }, { id: 'agent:b', kind: 'agent', trust: 'L0' }]), ['heartbeat', 'kill-switch']);
  assert.deepEqual(rules(f.slice(0, 1), [{ id: 'cron:a', ...base, heartbeat_live: false }]), ['heartbeat']);
});
test('AI with untrusted input, writes and outside sends must stay at L1 or below', () => {
  const risky = { id: 'cron:a', ...base, uses_ai: true, budget: '$5', untrusted_input: true, writes: ['db'], sends_out: 'external' };
  assert.deepEqual(rules([{ id: 'cron:a' }], [risky]), ['trifecta']);
  assert.deepEqual(rules([{ id: 'cron:a' }], [{ ...risky, trust: 'L1' }]), []);
  assert.deepEqual(rules([{ id: 'cron:a' }], [{ ...risky, sends_out: false, trust: 'L3' }]), ['trust']);
});
test('client sends at L2+ need a recorded OK; unattended AI needs a budget', () => {
  assert.deepEqual(rules([{ id: 'cron:a' }], [{ id: 'cron:a', ...base, sends_out: 'client' }]), ['client-send']);
  assert.deepEqual(rules([{ id: 'cron:a' }], [{ id: 'cron:a', ...base, sends_out: 'client', client_send_approved: 'email_mode' }]), []);
  assert.deepEqual(rules([{ id: 'cron:a' }], [{ id: 'cron:a', ...base, uses_ai: true }]), ['budget']);
  assert.deepEqual(rules([{ id: 'cron:a' }], [{ id: 'cron:a', ...base, review_by: '2000-01-01' }]), ['review']);
});
test('value adds minutes x runs and counts the unknowns', () => {
  assert.deepEqual(value([{ minutes_saved_per_run: 30, runs_per_month: 4, cost_per_month: 1.5 }, { minutes_saved_per_run: null }]), { hoursPerMonth: 2, costPerMonth: 1.5, unknown: 1 });
});
