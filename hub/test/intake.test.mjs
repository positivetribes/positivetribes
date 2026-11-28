import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { database } from './helpers.mjs';
import { reportProblem, intakeTargets } from '../src/intake.js';

// UEP Climb's Help page files "Something isn't working" as a Problem card (scheduler R100), through a service binding.

function setup(intake = 'uep=scheduler') {
  const { sqlite, db } = database();
  for (const file of readdirSync(new URL('../migrations/', import.meta.url)).filter(f => f.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(new URL('../migrations/' + file, import.meta.url), 'utf8'));
  }
  sqlite.exec(`
    INSERT INTO clients (slug, name) VALUES ('uep', 'UEP'), ('safe', 'Sober AF');
    INSERT INTO projects (client_id, slug, name, phase) VALUES (1, 'scheduler', 'Scheduler', 'build'), (1, 'fundraising', 'Fundraising', 'build'), (2, 'chapters', 'Chapters', 'build');
  `);
  return { sqlite, env: { DB: db, PROBLEM_INTAKE: intake } };
}

test('a report becomes a Problem card on the allowed client list, raised by the Help page', async () => {
  const { sqlite, env } = setup();
  const { id } = await reportProblem(env, { client: 'uep', gym: 'Sportrock Alexandria', role: 'a climber', screen: '#/book', text: 'The Book button\ndoes nothing' });
  const item = sqlite.prepare('SELECT * FROM items WHERE id = ?').get(id);
  assert.equal(item.client_id, 1);
  assert.equal(item.project_id, 1);
  assert.equal(item.kind, 'problem');
  assert.equal(item.tier, 'idea', 'never a must: a report alone never blocks a sign-off');
  assert.equal(item.title, 'Help page: The Book button does nothing');
  assert.match(item.details, /Gym: Sportrock Alexandria · Screen: #\/book · From: a climber/);
  const event = sqlite.prepare('SELECT * FROM events WHERE item_id = ?').get(id);
  assert.equal(event.action, 'added');
  assert.equal(event.actor_email, 'help-page@uep.invalid');
  assert.equal(event.actor_name, 'Scheduler Help page');
});

test('only allowlisted clients, never what the caller names as the list; text is required and clipped', async () => {
  const { sqlite, env } = setup();
  await assert.rejects(reportProblem(env, { client: 'safe', text: 'x' }), /may not file/);
  await assert.rejects(reportProblem(env, { client: 'uep', project: 'fundraising', text: '' }), /needed/);
  await reportProblem(env, { client: 'uep', project: 'fundraising', text: 'y'.repeat(5000) });
  const item = sqlite.prepare('SELECT * FROM items ORDER BY id DESC').get();
  assert.equal(item.project_id, 1, 'the caller cannot pick another list');
  assert.ok(item.details.length < 2000);
  await assert.rejects(reportProblem(setup('').env, { client: 'uep', text: 'x' }), /may not file/, 'previews have no allowlist');
  assert.deepEqual(intakeTargets({ PROBLEM_INTAKE: ' uep = scheduler , bad,=x' }), { uep: 'scheduler' });
});
