#!/usr/bin/env node
// Runs the app for real on this machine and checks the smoke list in docs/feature-map.md: starts `wrangler dev` on
// its own throwaway database with fake data (scripts/verify-seed.sql), calls each route as each test person, and
// reports wrong statuses, missing text and leaked text. A server-rendered app needs no browser for this; an app with
// a client-side interface can add the hub's browser checks (PositiveTribes/hub/scripts/verify.mjs).
//
//   npm run verify              start, check, stop
//   npm run verify -- --keep    leave it running at http://localhost:8792 (sign in with an x-dev-email header)
//   npm run verify -- --reset   start from a fresh database
//   VERIFY_PORT=8793 npm run verify   use another port (a second worktree running at the same time)
//
// Safety: --local and --persist-to .wrangler/verify only, never --remote. APP_DEV=1 (the stand-in sign-in) goes to
// this local process only, and the Worker honours it only on localhost. ENVIRONMENT is set to local, so email never
// sends even if a .dev.vars (which wrangler dev loads on its own) holds a key.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, openSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const STATE = join(APP, '.wrangler', 'verify');
const DB_DIR = join(STATE, 'db');
const LOG = join(STATE, 'dev.log');
const PORT = Number(process.env.VERIFY_PORT) || 8792; // another port when two copies run at once (worktrees)
const ORIGIN = `http://localhost:${PORT}`;
const args = process.argv.slice(2);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const cfg = JSON.parse(readFileSync(join(APP, 'wrangler.jsonc'), 'utf8').replace(/^\s*\/\/.*$|\s\/\/ .*$/gm, ''));
const DB_NAME = cfg.d1_databases[0].database_name;
const wrangler = (...a) => spawnSync('npx', ['wrangler', ...a], { cwd: APP, encoding: 'utf8', env: { ...process.env, CI: '1' } });

function smokeLines() {
  const map = readFileSync(join(APP, 'docs', 'feature-map.md'), 'utf8');
  const block = map.match(/```smoke\n([\s\S]*?)```/);
  if (!block) throw new Error('No ```smoke block in docs/feature-map.md');
  return block[1].split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(line => {
    const [who, method, path, status] = line.split(/\s+/);
    const must = [...line.matchAll(/(?<!!)"([^"]+)"/g)].map(m => m[1]);
    const mustNot = [...line.matchAll(/!"([^"]+)"/g)].map(m => m[1]);
    return { line, who, method, path, status: Number(status), must, mustNot };
  });
}

async function start() {
  if (args.includes('--reset') && existsSync(DB_DIR)) rmSync(DB_DIR, { recursive: true });
  const fresh = !existsSync(DB_DIR);
  mkdirSync(DB_DIR, { recursive: true });
  const m = wrangler('d1', 'migrations', 'apply', DB_NAME, '--local', '--persist-to', DB_DIR);
  if (m.status !== 0) throw new Error('Local migrations failed:\n' + m.stdout + m.stderr);
  if (fresh) {
    const s = wrangler('d1', 'execute', DB_NAME, '--local', '--persist-to', DB_DIR, '--file', join(APP, 'scripts', 'verify-seed.sql'));
    if (s.status !== 0) throw new Error('Seeding failed:\n' + s.stdout + s.stderr);
  }
  // Its own debugger port too (PORT + 1000), or two runs at once clash on wrangler's default.
  const child = spawn('npx', ['wrangler', 'dev', '--local', '--persist-to', DB_DIR, '--ip', '127.0.0.1', '--port', String(PORT),
    '--local-upstream', `localhost:${PORT}`, '--inspector-port', String(PORT + 1000), '--var', 'APP_DEV:1', '--var', 'ENVIRONMENT:local', '--show-interactive-dev-session=false'],
    { cwd: APP, detached: true, stdio: ['ignore', openSync(LOG, 'w'), openSync(LOG, 'a')], env: { ...process.env, CI: '1' } });
  child.unref();
  writeFileSync(join(STATE, 'dev.pid'), String(child.pid));
  for (let i = 0; i < 60; i++) {
    await sleep(1000);
    try { if ((await fetch(ORIGIN + '/health', { signal: AbortSignal.timeout(1500) })).ok) return child; } catch {}
  }
  throw new Error('The local app did not start; see ' + LOG + ' and the wrangler log it names. A compatibility_date newer than the pinned wrangler supports is a common cause.');
}

const stop = child => { try { process.kill(-child.pid); } catch {} };

const child = await start();
let failed = 0;
try {
  for (const s of smokeLines()) {
    const headers = s.who === '-' ? {} : { 'x-dev-email': s.who };
    const r = await fetch(ORIGIN + s.path, { method: s.method, headers });
    const text = await r.text();
    const problems = [];
    if (r.status !== s.status) problems.push(`status ${r.status}, expected ${s.status}`);
    for (const t of s.must) if (!text.includes(t)) problems.push(`missing "${t}"`);
    for (const t of s.mustNot) if (text.includes(t)) problems.push(`shows "${t}" (must not)`);
    if (problems.length) failed++;
    console.log(`${problems.length ? '✗' : '✓'} ${s.line}${problems.length ? '\n    ' + problems.join('; ') : ''}`);
  }
} finally {
  if (args.includes('--keep')) console.log(`\nStill running at ${ORIGIN} (stop it: kill -- -${child.pid})`);
  else stop(child);
}
console.log(failed ? `\nverify: ${failed} check(s) failed. Server output: ${LOG}` : '\nverify: all checks passed');
process.exit(failed ? 1 : 0);
