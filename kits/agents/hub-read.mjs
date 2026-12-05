#!/usr/bin/env node
// Read-only query against the production hub database (hub-db), for agents.
//
//   node hub-read.mjs "SELECT id, title FROM items WHERE client_id = 3 LIMIT 20"
//
// --dry checks the statement without running it.
// Refuses anything but one SELECT (or WITH ... SELECT) statement, then runs it through
// wrangler with --json and prints the rows. This is a guard against mistakes, not a
// security boundary: the wrangler login it uses can write. Never pass personal data on.
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dry = process.argv.includes('--dry');
const sql = (process.argv.filter((a) => a !== '--dry')[2] || '').trim().replace(/;\s*$/, '');
const bare = sql.replace(/'(?:[^']|'')*'/g, "''").replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
const fail = (msg) => { console.error(`hub-read: ${msg}`); process.exit(2); };
if (!sql) fail('give one SELECT statement in quotes.');
if (!/^(select|with)\b/i.test(bare)) fail('only SELECT (or WITH ... SELECT) is allowed.');
if (bare.includes(';')) fail('one statement only.');
if (/\b(insert|update|delete|replace|drop|alter|create|attach|detach|pragma|vacuum|reindex|truncate)\b/i.test(bare)) fail('write keywords are not allowed.');
if (!/\blimit\s+\d+/i.test(bare)) fail('add a LIMIT (500 at most).');
const limit = Number(bare.match(/\blimit\s+(\d+)/i)[1]);
if (limit > 500) fail('LIMIT 500 at most.');

if (dry) { console.log('hub-read: ok'); process.exit(0); }

const hubDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'hub');
let out;
try {
  out = execFileSync('npx', ['wrangler', '-c', 'wrangler.jsonc', 'd1', 'execute', 'hub-db', '--remote', '--json', '--command', sql],
    { cwd: hubDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 20 * 1024 * 1024 });
} catch (e) {
  let note = '';
  try { const j = JSON.parse(e.stdout); note = (j.error?.notes || []).map((n) => n.text).join('; ') || j.error?.text || ''; } catch {}
  fail(`query failed: ${note || (e.stderr || e.message).split('\n')[0]}`);
}
const parsed = JSON.parse(out);
console.log(JSON.stringify(parsed.map((r) => r.results), null, 1));
