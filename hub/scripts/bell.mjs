// What Eric's bell (the command center Inbox) shows right now, read from production. Read-only.
// It runs the Inbox's own code (loadInbox in src/admin.js) against the live databases, so it can't drift from the
// screen: Positive Tribes' own changes, events the database logs by itself, and anything already cleared (the
// backlog_cleared table in positivetribes-admin-db) are left out the same way. Don't hand-write this query: the
// in-hub notification_reads table is the clients' bell, not Eric's (2026-12-10, a session listed cleared events).
//
//   node scripts/bell.mjs            every client
//   node scripts/bell.mjs uep        one client (its hub slug)
//
// Each row prints its event ids; clearing a row means inserting each (backlog, event_id) into backlog_cleared.
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hubBacklogs, loadInbox } from '../src/admin.js';
import { sq } from './item.mjs';

const HUB = join(dirname(fileURLToPath(import.meta.url)), '..');

function query(database, sql) {
  const out = execFileSync('npx', ['wrangler', '-c', 'wrangler.jsonc', 'd1', 'execute', database, '--remote', '--json', '--command', sql],
    { cwd: HUB, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(out)[0].results;
}

// Binds values into the SQL as literals (wrangler d1 execute takes no parameters). Placeholders are bare "?" only.
export function inline(sql, values) {
  let i = 0;
  const text = sql.replace(/\?/g, () => {
    if (i >= values.length) throw new Error('More placeholders than values.');
    const v = values[i++];
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    if (typeof v === 'boolean') return v ? '1' : '0';
    if (v === null || v === undefined) return 'NULL';
    return sq(v);
  });
  if (i !== values.length) throw new Error('More values than placeholders.');
  return text;
}

// The small, read-only part of the D1 API the Inbox code uses, answered through wrangler.
export function wranglerDb(database, run = query) {
  return {
    prepare(sql) {
      let values = [];
      const stmt = {
        bind: (...v) => { values = v; return stmt; },
        all: async () => ({ results: run(database, inline(sql, values)) }),
        first: async () => run(database, inline(sql, values))[0] ?? null
      };
      return stmt;
    }
  };
}

async function main() {
  const slug = process.argv[2];
  if (slug && !/^[a-z0-9-]{1,60}$/.test(slug)) throw new Error('The argument is a client hub slug (a-z, 0-9, -).');
  const env = { DB: wranglerDb('hub-db') };
  const admin = wranglerDb('positivetribes-admin-db');
  let backlogs = await hubBacklogs(env);
  if (slug) backlogs = backlogs.filter(b => b.hub === slug);
  if (!backlogs.length) throw new Error(`No open client ${slug}.`);
  const { backlogs: summary, items } = await loadInbox(env, admin, new Date().toISOString().slice(0, 10), backlogs);
  for (const b of summary) if (b.status !== 'ok') console.log(`${b.name}: couldn't read (${b.status})`);
  if (!items.length) return console.log(slug ? `Nothing on the bell for ${slug}.` : 'Nothing on the bell.');
  for (const row of items) {
    const number = row.number ? `#${row.number} ` : '';
    const detail = row.detail ? ` — ${String(row.detail).replace(/\s+/g, ' ').slice(0, 90)}` : '';
    console.log(`${row.backlog}  events ${row.eventIds.join(',')}  ${row.at.slice(0, 16).replace('T', ' ')}  ${row.actor} ${row.action} ${number}"${row.title}"${detail}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch(error => { console.error(error.message); process.exit(1); });
