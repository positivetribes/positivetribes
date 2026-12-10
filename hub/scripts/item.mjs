#!/usr/bin/env node
// Change one backlog item in the production hub the same way the app does: the item row plus the matching
// events rows, so the client's bell and the item history stay right. For Positive Tribes use from Eric's machine.
//
//   node scripts/item.mjs <client-slug> <item-id> [changes] [--apply]
//   node scripts/item.mjs <client-slug> new --project <id> --title "text" --tier must|nice|idea
//        [--kind change|question|problem] [--phase ...] [--details "text"] [--owner "text"] [--apply]
//
// Changes: --done | --reopen   --answer "text" (on a question: adds Eric's reply to its thread)   --phase review|prototype|full|later   --tier must|nice|idea
//          --due YYYY-MM-DD|none   --title "text"   --details "text"
//          --asks-back | --no-asks-back   (a question: our answer asks the client something back)
//          --status new|planned|built|declined   (a change or problem: logs the status event the app logs)
//          --asks-nothing   (closing a question with --answer --done when the reply looks like it asks something)
// Without --apply it only looks the item up and prints the SQL it would run.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TIER_NAMES = { must: 'Must have', nice: 'Nice to have', idea: 'Idea for now' };
export const PHASE_NAMES = { review: 'Not decided yet', prototype: 'Prototype', full: 'In the build', later: 'After launch' };
// Words that mean a reply asks the client for something (a retest, an answer, an action).
export const ASKS = /\bretest|\?\s*$|\?\s|\b(please|can you|could you|would you|let (us|me) know|try (it|again))\b/i;
const LIMITS = { title: 200, details: 4000, answer: 2000 };
const ACTOR = { email: 'eric@positivetribes.org', name: 'Eric Roberts' };
const clip = (value, max = 300) => value.length > max ? value.slice(0, max - 1) + '…' : value;

// SQL string literal. wrangler d1 execute has no bound parameters, so every value goes through here.
export function sq(value) {
  const text = String(value);
  if (/[\u0000]/.test(text)) throw new Error('Text contains a NUL character.');
  return "'" + text.replace(/'/g, "''") + "'";
}

export const KINDS = ['change', 'question', 'problem'];
// The app's status words (src/index.js STATUS_NAMES), so the client's bell reads the same as a status picked in the hub.
export const STATUS_NAMES = {
  change: { new: 'New', planned: 'Planned', built: 'Built, ready to test', declined: 'Not doing' },
  problem: { new: 'Reported', planned: 'Fixing', built: 'Fixed, ready to retest', declined: 'Not fixing' }
};

export function parseArgs(argv) {
  const [slug, rawId, ...rest] = argv;
  if (!/^[a-z0-9-]{1,60}$/.test(slug || '')) throw new Error('First argument: the client slug (a-z, 0-9, -).');
  if (rawId === 'new') return parseNew(slug, rest);
  if (!/^[1-9][0-9]{0,8}$/.test(rawId || '')) throw new Error('Second argument: the item id (a number).');
  const changes = {};
  let apply = false;
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i];
    const value = () => {
      const v = rest[++i];
      if (v === undefined) throw new Error(`${flag} needs a value.`);
      return v;
    };
    if (flag === '--apply') apply = true;
    else if (flag === '--done') changes.done = 1;
    else if (flag === '--reopen') changes.done = 0;
    else if (flag === '--answer') changes.answer = value();
    else if (flag === '--title') changes.title = value();
    else if (flag === '--asks-back') changes.asks_back = 1;
    else if (flag === '--no-asks-back') changes.asks_back = 0;
    else if (flag === '--asks-nothing') changes.asks_nothing = true;
    else if (flag === '--details') changes.details = value();
    else if (flag === '--status') {
      changes.status = value();
      if (!STATUS_NAMES.change[changes.status]) throw new Error(`--status is one of ${Object.keys(STATUS_NAMES.change).join(', ')}.`);
    } else if (flag === '--phase') {
      changes.phase = value();
      if (!PHASE_NAMES[changes.phase]) throw new Error(`--phase is one of ${Object.keys(PHASE_NAMES).join(', ')}.`);
    } else if (flag === '--tier') {
      changes.tier = value();
      if (!TIER_NAMES[changes.tier]) throw new Error(`--tier is one of ${Object.keys(TIER_NAMES).join(', ')}.`);
    } else if (flag === '--due') {
      const v = value();
      if (v !== 'none' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error('--due is YYYY-MM-DD or none.');
      changes.due_date = v === 'none' ? '' : v;
    } else throw new Error(`Unknown option ${flag}.`);
  }
  for (const [key, max] of Object.entries(LIMITS)) {
    if (changes[key] !== undefined && changes[key].length > max) throw new Error(`--${key} is longer than ${max} characters.`);
  }
  if (changes.title !== undefined && !changes.title.trim()) throw new Error('--title cannot be empty.');
  if (!Object.keys(changes).length) throw new Error('Nothing to change. Add --done, --answer, --status, --phase, --tier, --due, --title, --details or --asks-back.');
  return { slug, id: Number(rawId), changes, apply };
}

// A new item, the way the app's "add" form makes one (src/index.js): requests are left out on purpose,
// since a care request also needs its care_requests row and the plan checks the app runs.
export function parseNew(slug, rest) {
  const item = { kind: 'change', details: '', owner: '' };
  let apply = false;
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i];
    const value = () => {
      const v = rest[++i];
      if (v === undefined) throw new Error(`${flag} needs a value.`);
      return v;
    };
    if (flag === '--apply') apply = true;
    else if (flag === '--project') {
      const v = value();
      if (!/^[1-9][0-9]{0,8}$/.test(v)) throw new Error('--project is the project id (a number).');
      item.project_id = Number(v);
    } else if (flag === '--kind') {
      item.kind = value();
      if (!KINDS.includes(item.kind)) throw new Error(`--kind is one of ${KINDS.join(', ')}.`);
    } else if (flag === '--title') item.title = value();
    else if (flag === '--details') item.details = value();
    else if (flag === '--owner') item.owner = value();
    else if (flag === '--tier') {
      item.tier = value();
      if (!TIER_NAMES[item.tier]) throw new Error(`--tier is one of ${Object.keys(TIER_NAMES).join(', ')}.`);
    } else if (flag === '--phase') {
      item.phase = value();
      if (!PHASE_NAMES[item.phase]) throw new Error(`--phase is one of ${Object.keys(PHASE_NAMES).join(', ')}.`);
    } else throw new Error(`Unknown option ${flag}.`);
  }
  if (!item.project_id) throw new Error('--project is required for a new item.');
  if (!item.title || !item.title.trim()) throw new Error('--title is required for a new item.');
  if (!item.tier) throw new Error('--tier is required for a new item.');
  item.phase ??= item.kind === 'problem' ? 'full' : 'review';
  for (const [key, max] of Object.entries({ ...LIMITS, owner: 60 })) {
    if (item[key] !== undefined && item[key].length > max) throw new Error(`--${key} is longer than ${max} characters.`);
  }
  return { slug, isNew: true, item, apply };
}

// The INSERT plus its 'added' event, which takes the new row's id from last_insert_rowid() like the app's batch.
export function buildNewSql(clientId, item, actor = ACTOR) {
  const { project_id: projectId, kind, title, details, owner, tier, phase } = item;
  return [
    `INSERT INTO items (client_id, project_id, kind, title, details, owner, tier, phase, position, added_by) VALUES (` +
    `${clientId}, ${projectId}, ${sq(kind)}, ${sq(title)}, ${sq(details)}, ${sq(owner)}, ${sq(tier)}, ${sq(phase)}, ` +
    `(SELECT COALESCE(MAX(position), 0) + 1 FROM items WHERE client_id = ${clientId} AND project_id = ${projectId} AND kind = ${sq(kind)} AND tier = ${sq(tier)}), ${sq(actor.name)});`,
    `INSERT INTO events (client_id, item_id, action, item_title, item_kind, detail, actor_email, actor_name, at) VALUES (` +
    `${clientId}, last_insert_rowid(), 'added', ${sq(title)}, ${sq(kind)}, ${sq(clip(details))}, ${sq(actor.email)}, ${sq(actor.name)}, CURRENT_TIMESTAMP);`
  ].join('\n');
}

// The UPDATE plus one event per kind of change, in the same words the app uses (src/index.js changeOf),
// so the bell (src/notifications.js reads the events log) tells the client exactly what the app would.
export function buildSql(item, changes, actor = ACTOR) {
  const next = { ...item, ...changes };
  const sets = [];
  const events = [];
  const event = (action, detail = '') => events.push(
    `INSERT INTO events (client_id, item_id, action, item_title, item_kind, detail, actor_email, actor_name, at) VALUES (` +
    `${item.client_id}, ${item.id}, ${sq(action)}, ${sq(next.title)}, ${sq(item.kind)}, ${sq(detail)}, ${sq(actor.email)}, ${sq(actor.name)}, CURRENT_TIMESTAMP);`);
  const edited = [];
  for (const key of ['title', 'details']) {
    if (changes[key] !== undefined && changes[key] !== item[key]) { sets.push(`${key} = ${sq(changes[key])}`); edited.push(key); }
  }
  // A question's answers are a thread (migration 0052): --answer adds Eric's reply and never replaces anyone's words.
  // items.answer follows the newest reply, as in the app (src/replies.js).
  const replies = [];
  if (changes.answer !== undefined && changes.answer !== item.answer) {
    if (item.kind === 'question') {
      if (!changes.answer.trim()) throw new Error('A question\'s answers are replies now: delete the reply in the hub instead of clearing --answer.');
      replies.push(`INSERT INTO item_replies (client_id, item_id, user_id, author_email, author_name, author_pt, body) VALUES (` +
        `${item.client_id}, ${item.id}, (SELECT id FROM users WHERE lower(email) = ${sq(actor.email.toLowerCase())}), ${sq(actor.email.toLowerCase())}, ` +
        `COALESCE((SELECT NULLIF(trim(name), '') FROM users WHERE lower(email) = ${sq(actor.email.toLowerCase())}), ${sq(actor.name)}), 1, ${sq(changes.answer)});`);
    }
    sets.push(`answer = ${sq(changes.answer)}`);
    if (changes.answer) event('answered', clip(changes.answer));
  }
  // Status, as the app sets it: declining closes the item, leaving declined reopens it, and the status event stands in
  // for the done/reopened one. Reopening by hand starts a change or problem over as new.
  let done = changes.done;
  if (changes.status !== undefined) {
    if (!STATUS_NAMES[item.kind]) throw new Error('Only changes and problems have a status.');
    if (changes.status !== item.status) {
      sets.push(`status = ${sq(changes.status)}`);
      if (done === undefined) done = changes.status === 'declined' ? 1 : item.status === 'declined' ? 0 : item.done;
      const wish = item.kind === 'change' && next.tier !== 'must' && changes.status === 'planned';
      event('status', wish ? 'On the wishlist' : STATUS_NAMES[item.kind][changes.status]);
    }
  } else if (STATUS_NAMES[item.kind] && item.done && done === 0 && item.status !== 'new') sets.push(`status = 'new'`);
  if (done !== undefined && done !== item.done) {
    sets.push(`done = ${done}`);
    if (changes.status === undefined || changes.status === item.status) event(done ? 'done' : 'reopened');
  }
  if (changes.tier !== undefined && changes.tier !== item.tier) {
    sets.push(`tier = ${sq(changes.tier)}`);
    sets.push(`position = (SELECT COALESCE(MAX(position), 0) + 1 FROM items WHERE client_id = ${item.client_id} AND project_id IS ${item.project_id ?? 'NULL'} AND kind = ${sq(item.kind)} AND tier = ${sq(changes.tier)})`);
    event('tier', `${TIER_NAMES[item.tier]} → ${TIER_NAMES[changes.tier]}`);
  }
  if (changes.phase !== undefined && changes.phase !== item.phase) {
    sets.push(`phase = ${sq(changes.phase)}`);
    event('phase', `${PHASE_NAMES[item.phase] || item.phase} → ${PHASE_NAMES[changes.phase]}`);
  }
  if (changes.due_date !== undefined && changes.due_date !== item.due_date) sets.push(`due_date = ${sq(changes.due_date)}`);
  // Same rules as the app: questions only, needs an answer, and closing the question clears it.
  const asksBack = next.done ? 0 : changes.asks_back ?? item.asks_back ?? 0;
  if (changes.asks_back && item.kind !== 'question') throw new Error('--asks-back is for questions only.');
  if (changes.asks_back && !next.done && !String(next.answer || '').trim()) throw new Error('--asks-back needs an answer on the question.');
  // A reply that asks the client to do something keeps the question open (asks-back), so it waits on them in Waiting
  // on you. UEP #275 (2026-12-07) asked Tammie to retest and was closed in the same step, so she never saw it.
  if (item.kind === 'question' && changes.done === 1 && changes.asks_back === 1) throw new Error('--asks-back keeps the question open: drop --done.');
  if (item.kind === 'question' && changes.done === 1 && changes.answer && !changes.asks_nothing && ASKS.test(changes.answer)) {
    throw new Error('This reply looks like it asks the client to do something. Use --asks-back without --done so it waits on them, or add --asks-nothing if it asks nothing.');
  }
  if (asksBack !== (item.asks_back ?? 0)) sets.push(`asks_back = ${asksBack}`);
  if (edited.length) event('edited', 'Changed ' + edited.join(', '));
  if (!sets.length) return '';
  return [...replies, `UPDATE items SET ${sets.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ${item.id} AND client_id = ${item.client_id};`, ...events].join('\n');
}

const HUB = join(dirname(fileURLToPath(import.meta.url)), '..');
const wrangler = args => execFileSync('npx', ['wrangler', '-c', 'wrangler.jsonc', 'd1', 'execute', 'hub-db', '--remote', ...args],
  { cwd: HUB, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

async function addNew({ slug, item, apply }) {
  const found = JSON.parse(wrangler(['--json', '--command',
    `SELECT c.id AS client_id, p.name FROM clients c JOIN projects p ON p.client_id = c.id WHERE c.slug = ${sq(slug)} AND p.id = ${item.project_id}`]));
  const row = found[0].results[0];
  if (!row) throw new Error(`No project ${item.project_id} for client ${slug}.`);
  console.log(`New ${item.kind} on ${slug} / ${row.name} (${TIER_NAMES[item.tier]}, ${PHASE_NAMES[item.phase]}): ${item.title}`);
  const sql = buildNewSql(row.client_id, item);
  console.log('\n' + sql + '\n');
  if (!apply) return console.log('Dry run. Add --apply to write it.');
  run(sql);
  const made = JSON.parse(wrangler(['--json', '--command',
    `SELECT id FROM items WHERE client_id = ${row.client_id} AND project_id = ${item.project_id} AND title = ${sq(item.title)} ORDER BY id DESC LIMIT 1`]));
  console.log(`Added as item ${made[0].results[0]?.id}. The client sees it on their bell where the app would tell them.`);
}

function run(sql) {
  const dir = mkdtempSync(join(tmpdir(), 'hub-item-'));
  try {
    writeFileSync(join(dir, 'change.sql'), sql, { mode: 0o600 });
    wrangler(['--file', join(dir, 'change.sql')]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.isNew) return addNew(args);
  const { slug, id, changes, apply } = args;
  const out = JSON.parse(wrangler(['--json', '--command',
    `SELECT i.id, i.client_id, i.project_id, i.kind, i.title, i.details, i.answer, i.tier, i.phase, i.done, i.due_date, i.asks_back, i.status
     FROM items i JOIN clients c ON c.id = i.client_id WHERE c.slug = ${sq(slug)} AND i.id = ${id}`]));
  const item = out[0].results[0];
  if (!item) throw new Error(`No item ${id} for client ${slug}.`);
  if (changes.done !== undefined && item.kind === 'request') {
    const care = JSON.parse(wrangler(['--json', '--command', `SELECT 1 AS yes FROM care_requests WHERE item_id = ${id} AND client_id = ${item.client_id}`]));
    if (care[0].results.length) throw new Error('This is a care request: it closes through ship or cancel in the hub, not here.');
  }
  console.log(`Item ${id} (${item.kind}, ${PHASE_NAMES[item.phase] || item.phase}, ${item.done ? 'done' : 'open'}): ${item.title}`);
  const sql = buildSql(item, changes);
  if (!sql) return console.log('Already like that. Nothing to change.');
  console.log('\n' + sql + '\n');
  if (!apply) return console.log('Dry run. Add --apply to write it.');
  run(sql);
  console.log('Applied. The client sees it on their bell where the app would tell them.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exit(1); });
}
