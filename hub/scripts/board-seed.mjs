#!/usr/bin/env node
// Loads a plan board (src/boards.js, migration 0047) for one client from a JSON file, hidden from the client
// (visible = 0) so Positive Tribes can check it with Preview as before pressing Show to client.
//
//   node scripts/board-seed.mjs <board.json> [--db hub-db] [--local] [--apply]
//
// Dry run by default: prints what it would load and the SQL file it wrote. --apply runs it with wrangler d1 execute
// (--remote unless --local). Refuses if the client already has a board with the same title.
// Keep each client's JSON with that client's own files, not in this public repo: it names their people and sites.
//
// JSON: { "client": "<slug>", "project_slug": "<optional>", "title": "...", "intro": "...",
//         "lanes": [{ "title": "...", "note": "...", "cards": [{ "title", "owner", "due_date", "details", "done", "done_by", "done_at", "link" }] }] }
// "link" (optional) makes a card tick itself: { "item": 155 } (the client-shown #, once answered or closed) or
// { "phase": 4 } (that phase of project_slug, once signed off or live).
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const file = args.find(a => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--db');
const db = args.includes('--db') ? args[args.indexOf('--db') + 1] : 'hub-db';
const local = args.includes('--local'), apply = args.includes('--apply');
if (!file) { console.error('Usage: node scripts/board-seed.mjs <board.json> [--db hub-db] [--local] [--apply]'); process.exit(1); }

const board = JSON.parse(readFileSync(file, 'utf8'));
const fail = m => { console.error('Refused: ' + m); process.exit(1); };
const isDay = d => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d;
const str = (v, max, label) => {
  if (v == null) return '';
  if (typeof v !== 'string' || v.length > max || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v)) fail(`${label} must be text of at most ${max} characters.`);
  return v.trim();
};
if (!/^[a-z0-9-]+$/.test(board.client || '')) fail('client must be a slug.');
if (board.project_slug && !/^[a-z0-9-]+$/.test(board.project_slug)) fail('project_slug must be a slug.');
str(board.title, 80, 'title'); if (!board.title) fail('title is required.');
str(board.intro, 600, 'intro');
if (!Array.isArray(board.lanes) || !board.lanes.length || board.lanes.length > 20) fail('lanes must hold 1 to 20 columns.');
let total = 0;
for (const lane of board.lanes) {
  if (!str(lane.title, 60, 'lane title')) fail('every lane needs a title.');
  str(lane.note, 200, 'lane note');
  for (const c of lane.cards || []) {
    total++;
    if (!str(c.title, 160, 'card title')) fail(`a card in "${lane.title}" has no title.`);
    str(c.owner, 60, 'owner'); str(c.details, 2000, 'details'); str(c.done_by, 60, 'done_by');
    if (c.due_date && !isDay(c.due_date)) fail(`bad due_date ${c.due_date}.`);
    if (c.done_at && !isDay(c.done_at)) fail(`bad done_at ${c.done_at}.`);
    if (c.link != null) {
      const ok = c.link && typeof c.link === 'object' && Object.keys(c.link).length === 1 && Number.isSafeInteger(c.link.item ?? c.link.phase) && (c.link.item ?? c.link.phase) > 0;
      if (!ok) fail(`bad link on "${c.title}": use { "item": <#> } or { "phase": <number> }.`);
      if (c.link.phase != null && !board.project_slug) fail('a phase link needs project_slug.');
    }
  }
}
if (total > 400) fail('a board can hold at most 400 cards.');

const q = v => "'" + String(v ?? '').trim().replace(/'/g, "''") + "'";
const wrangler = (extra) => execFileSync('npx', ['wrangler', '-c', 'wrangler.jsonc', 'd1', 'execute', db, local ? '--local' : '--remote', '--json', ...extra], { encoding: 'utf8' });
const query = sql => JSON.parse(wrangler(['--command', sql]))[0].results;

const [client] = query(`SELECT id, name FROM clients WHERE slug = ${q(board.client)}`);
if (!client) fail(`no client ${board.client} in ${db}.`);
let projectId = 'NULL';
if (board.project_slug) {
  const [p] = query(`SELECT id FROM projects WHERE client_id = ${client.id} AND slug = ${q(board.project_slug)}`);
  if (!p) fail(`no project ${board.project_slug} for ${client.name}.`);
  projectId = p.id;
}
// Each link becomes a row id now, so a missing item or phase stops the load instead of leaving a dead link.
const links = new Map();
for (const c of board.lanes.flatMap(l => l.cards || []).filter(c => c.link)) {
  const [row] = c.link.item != null
    ? query(`SELECT id FROM items WHERE client_id = ${client.id} AND (legacy_id = ${c.link.item} OR (legacy_id IS NULL AND id = ${c.link.item})) ORDER BY legacy_id IS NULL LIMIT 1`)
    : query(`SELECT id FROM releases WHERE client_id = ${client.id} AND project_id = ${projectId} AND number = ${c.link.phase}`);
  if (!row) fail(`"${c.title}" follows ${c.link.item != null ? 'item #' + c.link.item : 'phase ' + c.link.phase}, which ${client.name} does not have.`);
  links.set(c, { kind: c.link.item != null ? 'item' : 'release', id: row.id });
}
if (query(`SELECT id FROM plan_boards WHERE client_id = ${client.id} AND title = ${q(board.title)}`).length) fail(`${client.name} already has a board called "${board.title}".`);

// One file, run as one batch: the board, then each column, then its cards (sorted by due date; undated last).
const boardRef = `(SELECT id FROM plan_boards WHERE client_id = ${client.id} AND title = ${q(board.title)})`;
const sql = [`INSERT INTO plan_boards (client_id, project_id, title, intro, visible, position) VALUES (${client.id}, ${projectId}, ${q(board.title)}, ${q(board.intro)}, 0, (SELECT COALESCE(MAX(position), 0) + 1 FROM plan_boards WHERE client_id = ${client.id}));`];
board.lanes.forEach((lane, n) => {
  sql.push(`INSERT INTO plan_lanes (board_id, client_id, title, note, position) VALUES (${boardRef}, ${client.id}, ${q(lane.title)}, ${q(lane.note)}, ${n + 1});`);
  const laneRef = `(SELECT id FROM plan_lanes WHERE board_id = ${boardRef} AND position = ${n + 1})`;
  [...(lane.cards || [])].sort((a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999')).forEach((c, i) => {
    const link = links.get(c);
    sql.push(`INSERT INTO plan_cards (board_id, lane_id, client_id, title, details, owner, due_date, done, done_at, done_by, position, link_kind, link_id, link_fired) VALUES (${boardRef}, ${laneRef}, ${client.id}, ${q(c.title)}, ${q(c.details)}, ${q(c.owner)}, ${q(c.due_date)}, ${c.done ? 1 : 0}, ${c.done ? q(c.done_at || new Date().toISOString().slice(0, 10)) : 'NULL'}, ${q(c.done ? c.done_by : '')}, ${i}, ${q(link ? link.kind : '')}, ${link ? link.id : 'NULL'}, ${c.done && link ? 1 : 0});`);
  });
});
const out = join(mkdtempSync(join(tmpdir(), 'board-seed-')), 'board.sql');
writeFileSync(out, sql.join('\n') + '\n');
console.log(`${client.name}: "${board.title}" with ${board.lanes.length} columns and ${total} cards, hidden from the client, into ${db}${local ? ' (local)' : ''}.`);
for (const lane of board.lanes) console.log(`  ${lane.title}: ${(lane.cards || []).length} cards`);
if (links.size) console.log(`  ${links.size} cards tick themselves: ` + [...links.keys()].map(c => c.link.item != null ? '#' + c.link.item : 'phase ' + c.link.phase).join(', '));
if (!apply) { console.log(`Dry run. SQL in ${out}. Add --apply to load it.`); process.exit(0); }
wrangler(['--file', out, '--yes']);
const [made] = query(`SELECT b.id, (SELECT COUNT(*) FROM plan_cards WHERE board_id = b.id) AS cards FROM plan_boards b WHERE b.client_id = ${client.id} AND b.title = ${q(board.title)}`);
console.log(`Loaded: board ${made.id}, ${made.cards} cards. Check it with Preview as, then press Show to client on the board.`);
