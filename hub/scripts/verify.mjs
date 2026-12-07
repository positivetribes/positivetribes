#!/usr/bin/env node
// Verify the hub for real, on this machine: start a local hub on its own throwaway database with fake data, sign in as
// each test person, open every screen in docs/feature-map.md, and report what broke (page errors, failed API calls,
// the hub's error box, blank screens). Screenshots of every screen go to .wrangler/verify/shots/.
//
//   node scripts/verify.mjs                 start (if needed), check every screen, stop
//   node scripts/verify.mjs --keep          same, but leave the local hub running for hands-on checks in a browser
//   node scripts/verify.mjs --serve         only start it and leave it running (prints the sign-in links)
//   node scripts/verify.mjs --only demo     check only the screens whose line in the map contains "demo"
//   node scripts/verify.mjs --stop          stop a hub left running by --keep or --serve
//   node scripts/verify.mjs --reset         start from a fresh database (all migrations, then scripts/verify-seed.sql)
//
// Safety: everything is local. Wrangler runs with --local and --persist-to .wrangler/verify (git-ignored), never
// --remote, so hub-db and the admin database are never touched. HUB_DEV=1 (the stand-in sign-in) is passed only to this
// local process; the server honors it only on localhost. No secrets are loaded (no .dev.vars), so Salesforce, Patch,
// email and push stay off. The seed is fake data only.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, mkdtempSync, openSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const HUB = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const STATE = join(HUB, '.wrangler', 'verify');
const DB_DIR = join(STATE, 'db');
const SHOTS = join(STATE, 'shots');
const PID = join(STATE, 'dev.pid');
const LOG = join(STATE, 'dev.log'); // the local hub's own output: server errors behind a 500 are here
const PORT = 8791;
const ORIGIN = `http://localhost:${PORT}`;
const MAP = join(HUB, 'docs', 'feature-map.md');
const SEED = join(HUB, 'scripts', 'verify-seed.sql');

const args = process.argv.slice(2);
const has = f => args.includes(`--${f}`);
const opt = k => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : undefined; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const wrangler = (...a) => spawnSync('npx', ['wrangler', '-c', 'wrangler.jsonc', ...a], { cwd: HUB, encoding: 'utf8', env: { ...process.env, CI: '1' } });

async function up() {
  let running = false;
  try { const r = await fetch(ORIGIN + '/api/me', { signal: AbortSignal.timeout(1500) }); running = r.status < 500; } catch {}
  if (running && has('reset')) throw new Error(`A local hub is already running on port ${PORT}, so --reset would not reset it. Stop it first: node scripts/verify.mjs --stop`);
  if (running) return false;
  if (has('reset') && existsSync(DB_DIR)) { console.log('Reset: removing the local verify database', DB_DIR); rmSync(DB_DIR, { recursive: true }); }
  const fresh = !existsSync(DB_DIR);
  mkdirSync(DB_DIR, { recursive: true });
  // Migrations run every time (only new ones apply), so the local database follows the code.
  const m = wrangler('d1', 'migrations', 'apply', 'hub-db', '--local', '--persist-to', DB_DIR);
  if (m.status !== 0) { console.error(m.stdout, m.stderr); throw new Error('Local migrations failed.'); }
  if (fresh) {
    const s = wrangler('d1', 'execute', 'hub-db', '--local', '--persist-to', DB_DIR, '--file', SEED);
    if (s.status !== 0) { console.error(s.stdout, s.stderr); throw new Error('Seeding the local database failed.'); }
    console.log('Local database created and seeded with fake data.');
  }
  const child = spawn('npx', ['wrangler', '-c', 'wrangler.jsonc', 'dev', '--local', '--persist-to', DB_DIR, '--ip', '127.0.0.1', '--port', String(PORT),
    '--local-upstream', `localhost:${PORT}`, '--var', 'HUB_DEV:1', '--show-interactive-dev-session=false'],
    { cwd: HUB, detached: true, stdio: ['ignore', openSync(LOG, 'w'), openSync(LOG, 'a')], env: { ...process.env, CI: '1' } });
  child.unref();
  writeFileSync(PID, String(child.pid));
  for (let i = 0; i < 60; i++) {
    await sleep(1000);
    try { const r = await fetch(ORIGIN + '/api/me', { signal: AbortSignal.timeout(1500) }); if (r.status < 500) { console.log(`Local hub running at ${ORIGIN}`); return true; } } catch {}
  }
  throw new Error('The local hub did not start within 60 seconds. Try: npx wrangler -c wrangler.jsonc dev --local (to see its output).');
}

// wrangler's workerd child can outlive the process group (2026-12-07: --stop said stopped, the hub kept answering and
// the next --reset silently reused its old data). So wait for the port to free, then stop a workerd still on it.
async function stop() {
  if (existsSync(PID)) {
    const pid = Number(readFileSync(PID, 'utf8'));
    try { process.kill(-pid, 'SIGTERM'); } catch { try { process.kill(pid, 'SIGTERM'); } catch {} }
    rmSync(PID);
  }
  for (let i = 0; i < 10 && listeners().length; i++) await sleep(500);
  for (const pid of listeners()) try { process.kill(pid, 'SIGTERM'); } catch {}
  console.log(listeners().length ? `Could not stop what is listening on port ${PORT}.` : 'Local hub stopped.');
}
// Process ids of a local workerd listening on PORT (only workerd: never stop some other program that took the port).
function listeners() {
  const r = spawnSync('lsof', ['-nP', `-iTCP:${PORT}`, '-sTCP:LISTEN', '-Fpc'], { encoding: 'utf8' });
  const pids = []; let pid = 0;
  for (const line of (r.stdout || '').split('\n')) {
    if (line[0] === 'p') pid = Number(line.slice(1));
    if (line[0] === 'c' && line.slice(1) === 'workerd' && pid) pids.push(pid);
  }
  return pids;
}

// The map's ```smoke block: "<persona email> <hash route> [expect text]" per line, # for comments.
function smokeList() {
  const block = readFileSync(MAP, 'utf8').match(/```smoke\n([\s\S]*?)```/);
  if (!block) throw new Error('No ```smoke block in docs/feature-map.md');
  return block[1].split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(l => {
    // After the route: "text" must be on the screen (folded sections count), !"text" must not be anywhere on it.
    const [email, route] = l.split(/\s+/);
    const checks = [...l.matchAll(/(!?)"([^"]+)"/g)].map(m => ({ not: m[1] === '!', text: m[2] }));
    return { email, route, checks, line: l };
  }).filter(s => !opt('only') || s.line.includes(opt('only')));
}

// Requests that fail locally by design (no secrets, no other Workers). Listed in the map's "Local-only gaps".
const EXPECTED = [/\/api\/c\/[a-z0-9-]+\/status$/];

async function check() {
  const list = smokeList();
  mkdirSync(SHOTS, { recursive: true });
  const CHROME = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(p => existsSync(p));
  if (!CHROME) throw new Error('Google Chrome not found.');
  const profile = mkdtempSync(join(tmpdir(), 'hub-verify-'));
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars',
    // GitHub's Ubuntu runners block Chrome's sandbox; there the page is a local fake-data hub on a throwaway machine.
    ...(process.env.GITHUB_ACTIONS === 'true' ? ['--no-sandbox'] : []), 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  // A cold CI runner can take over 15 s to start Chrome (PR #282, 2026-12-07): wait up to 60 s, and fail at once with
  // Chrome's last words if it exits instead.
  const wsUrl = await new Promise((res, rej) => {
    let b = '';
    const t = setTimeout(() => rej(new Error('Chrome did not start within 60 s')), 60000);
    chrome.stderr.on('data', d => { b += d; const m = b.match(/ws:\/\/\S+/); if (m) { clearTimeout(t); res(m[0]); } });
    chrome.on('exit', code => { clearTimeout(t); rej(new Error(`Chrome exited (${code}) before starting: ${b.slice(-300)}`)); });
  });
  const ws = new WebSocket(wsUrl);
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  let seq = 0; const pending = new Map(); const listeners = [];
  ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); } else listeners.forEach(f => f(m)); });
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params, sessionId })); });

  const results = [];
  for (const s of list) {
    // A new tab per screen, so one screen's errors and stored sign-in never leak into the next.
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const S = (m, p) => send(m, p, sessionId);
    await S('Page.enable'); await S('Runtime.enable'); await S('Log.enable'); await S('Network.enable');
    await S('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    const problems = [];
    const reqs = new Map();
    const onMsg = m => {
      if (m.sessionId !== sessionId) return;
      if (m.method === 'Runtime.exceptionThrown') problems.push('page error: ' + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').split('\n')[0]);
      if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error' && !/Failed to load resource/.test(m.params.entry.text)) problems.push('console: ' + m.params.entry.text.slice(0, 200));
      if (m.method === 'Network.requestWillBeSent') reqs.set(m.params.requestId, m.params.request.method);
      if (m.method === 'Network.responseReceived') {
        const u = new URL(m.params.response.url);
        if (u.pathname.startsWith('/api/') && m.params.response.status >= 400 && !EXPECTED.some(r => r.test(u.pathname)))
          problems.push(`api ${reqs.get(m.params.requestId) || 'GET'} ${u.pathname} -> ${m.params.response.status}`);
      }
    };
    listeners.push(onMsg);
    await S('Page.navigate', { url: `${ORIGIN}/?as=${encodeURIComponent(s.email)}${s.route}` });
    // The app loads data after the page: wait until "Loading" is gone, then a little more for late requests.
    let text = '', all = '';
    for (let i = 0; i < 30; i++) {
      await sleep(300);
      const r = await S('Runtime.evaluate', { expression: `(() => { const m = document.getElementById('main'); const e = document.getElementById('error'); return JSON.stringify({ main: m ? m.innerText : '', all: m ? m.textContent : '', err: e && !e.hidden ? e.innerText : '' }); })()`, returnByValue: true });
      const v = JSON.parse(r.result.value || '{}');
      text = v.main || ''; all = v.all || '';
      if (v.err) { problems.push('error box: ' + v.err.slice(0, 200)); break; }
      if (text && !/^Loading/i.test(text.trim())) break;
    }
    await sleep(800);
    if (!text.trim() || /^Loading/i.test(text.trim())) problems.push('screen stayed blank or loading');
    for (const c of s.checks) {
      const found = all.toLowerCase().includes(c.text.toLowerCase());
      if (c.not && found) problems.push(`text that must not show is on the screen: "${c.text}"`);
      if (!c.not && !found) problems.push(`expected text not shown: "${c.text}"`);
    }
    const name = (s.email.split('@')[0] + s.route).replace(/[^a-z0-9]+/gi, '-').replace(/-+$/, '');
    const { data } = await S('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(SHOTS, name + '.png'), Buffer.from(data, 'base64'));
    listeners.splice(listeners.indexOf(onMsg), 1);
    await send('Target.closeTarget', { targetId });
    results.push({ ...s, shot: `shots/${name}.png`, problems: [...new Set(problems)] });
    console.log(`${problems.length ? 'FAIL' : 'ok  '}  ${s.email.padEnd(20)} ${s.route}${problems.length ? '\n        ' + [...new Set(problems)].join('\n        ') : ''}`);
  }
  ws.close(); chrome.kill();
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
  writeFileSync(join(STATE, 'report.json'), JSON.stringify({ at: new Date().toISOString(), results }, null, 2));
  const failed = results.filter(r => r.problems.length).length;
  console.log(`\n${failed ? 'FAIL' : 'PASS'}: ${results.length - failed} of ${results.length} screens clean. Screenshots: ${SHOTS}  Report: ${join(STATE, 'report.json')}${failed ? `  Server log: ${LOG}` : ''}`);
  return failed;
}

if (has('stop')) { await stop(); process.exit(0); }
const started = await up();
if (has('serve')) {
  console.log('Sign in as a test person by opening, in the browser pane:');
  for (const e of [...new Set(smokeList().map(s => s.email))]) console.log(`  ${ORIGIN}/?as=${e}`);
  console.log('Stop it with: node scripts/verify.mjs --stop');
  process.exit(0);
}
let failed = 1;
try { failed = await check(); }
finally { if (!has('keep') && started) await stop(); else if (has('keep')) console.log(`Left running at ${ORIGIN} (stop with --stop).`); }
process.exit(failed ? 1 : 0);
