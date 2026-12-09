#!/usr/bin/env node
// Builds infra-inventory.md and inventory.json from every Worker config under a Projects folder.
// Usage: node inventory.mjs [projectsDir] [outDir]
//   projectsDir defaults to ~/Projects; outDir defaults to this script's folder.
// Reads files only. Records names, never values: var names (not their values), secret names (env.X used in code
// that is neither a var nor a binding), binding names. Prints what changed since the last inventory.json.
import { readFileSync, writeFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname, relative, resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(process.argv[2] || join(homedir(), 'Projects'));
const out = resolve(process.argv[3] || here);
const SKIP = new Set(['node_modules', '.git', 'dist', '.wrangler', 'public', '.venv', 'build', 'coverage']);
const isConfig = f => /^wrangler\.jsonc?$/.test(f) || f === 'wrangler.toml';

// Strip // and /* */ comments outside strings, then trailing commas, so JSONC parses as JSON.
function parseJsonc(text) {
  let s = '', i = 0, inStr = false;
  while (i < text.length) {
    const c = text[i], n = text[i + 1];
    if (inStr) { s += c; if (c === '\\') { s += n; i += 2; continue; } if (c === '"') inStr = false; i++; continue; }
    if (c === '"') { inStr = true; s += c; i++; continue; }
    if (c === '/' && n === '/') { while (i < text.length && text[i] !== '\n') i++; continue; }
    if (c === '/' && n === '*') { i += 2; while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++; i += 2; continue; }
    s += c; i++;
  }
  return JSON.parse(s.replace(/,(\s*[}\]])/g, '$1'));
}

function findConfigs(dir, acc = []) {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of entries) {
    if (e.isDirectory()) {
      if (SKIP.has(e.name) || e.name.endsWith('-wt') || e.name.startsWith('.') || e.name === 'evals') continue;
      // A git worktree (its .git is a file, not a folder) is a copy of a repo already counted; eval fixtures are fake apps.
      try { if (statSync(join(dir, e.name, '.git')).isFile()) continue; } catch {}
      findConfigs(join(dir, e.name), acc);
    } else if (isConfig(e.name)) acc.push(join(dir, e.name));
  }
  return acc;
}

// Source files that belong to this Worker: its folder, minus sub-folders that are Workers of their own.
function sourceFiles(dir, top = dir, acc = []) {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return acc; }
  if (dir !== top && entries.some(e => isConfig(e.name))) return acc;
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP.has(e.name) && !e.name.startsWith('.')) sourceFiles(p, top, acc); }
    else if (/\.(m?js|ts)$/.test(e.name) && !/\.(test|spec)\./.test(e.name) && statSync(p).size < 2e6) acc.push(p);
  }
  return acc;
}

// Lesson 2026-12-03 (infra-auditor): show a Worker's own auth, and keep obvious non-secrets out of the secrets list.
const OWN_AUTH = [['passcode', /passcode/i], ['PIN', /\bPIN\b|_PIN\b/], ['sign-in codes', /sign-?in code|CODE_PEPPER|login code/i],
  ['sessions', /session/i], ['invite code', /INVITE_CODE/], ['Turnstile', /turnstile/i], ['token', /Bearer |DASHBOARD_TOKEN/]];
const NOT_SECRET = /^(GITHUB_|ENVIRONMENT$)|(_LIMIT|_TZ|_DEV|_SUBJECT|_NAMES|_SKILLS)$/;
const names = (arr, key) => (arr || []).map(x => x[key]).filter(Boolean);
const workers = [];
for (const file of findConfigs(root).sort()) {
  if (file.endsWith('.toml')) { workers.push({ path: relative(root, dirname(file)), error: 'wrangler.toml not parsed; convert or read by hand' }); continue; }
  let c;
  try { c = parseJsonc(readFileSync(file, 'utf8')); } catch (e) { workers.push({ path: relative(root, dirname(file)), error: 'parse failed: ' + e.message }); continue; }
  const dir = dirname(file);
  const vars = Object.keys(c.vars || {}).sort();
  const bindings = {
    d1: (c.d1_databases || []).map(d => `${d.binding}→${d.database_name}`),
    r2: (c.r2_buckets || []).map(d => `${d.binding}→${d.bucket_name}`),
    kv: names(c.kv_namespaces, 'binding'),
    services: (c.services || []).map(d => `${d.binding}→${d.service}${d.entrypoint ? '.' + d.entrypoint : ''}`),
    email: names(c.send_email, 'name'),
    durable_objects: names(c.durable_objects?.bindings, 'name'),
    queues: [...names(c.queues?.producers, 'binding'), ...(c.queues?.consumers || []).map(q => 'consumer:' + q.queue)],
    other: [c.ai && 'AI:' + c.ai.binding, c.assets?.binding && 'ASSETS:' + c.assets.binding, c.browser && 'BROWSER', c.analytics_engine_datasets && 'ANALYTICS'].filter(Boolean),
  };
  const bindingNames = new Set([...Object.values(bindings).flat().map(b => b.split(/[→:]/).pop()), ...Object.values(bindings).flat().map(b => b.split('→')[0])]);
  const used = new Set(), interp = [];
  let accessCheck = false, ownAuth = new Set();
  for (const f of sourceFiles(dir)) {
    const t = readFileSync(f, 'utf8');
    for (const m of t.matchAll(/\benv\.([A-Z][A-Z0-9_]+)\b/g)) used.add(m[1]);
    if (/cf-access-jwt-assertion|ACCESS_AUD/i.test(t)) accessCheck = true;
    for (const [k, re] of OWN_AUTH) if (re.test(t)) ownAuth.add(k);
    const lines = t.split('\n');
    lines.forEach((l, i) => { if (/\.prepare\(\s*`[^`]*\$\{/.test(l)) interp.push(`${relative(root, f)}:${i + 1}`); });
  }
  const unset = [...used].filter(n => !vars.includes(n) && !bindingNames.has(n)).sort();
  const secrets = unset.filter(n => !NOT_SECRET.test(n)), otherEnv = unset.filter(n => NOT_SECRET.test(n));
  const warnings = (c.d1_databases || []).filter(d => !d.database_name || !d.database_id).map(d => `D1 binding ${d.binding} has no database_name/id in config (set in the dashboard?)`);
  const routes = [...(c.routes || []).map(r => typeof r === 'string' ? r : r.pattern), ...(c.route ? [typeof c.route === 'string' ? c.route : c.route.pattern] : [])];
  workers.push({
    name: c.name, path: relative(root, dir), compatibility_date: c.compatibility_date || '',
    workers_dev: c.workers_dev !== false, routes, crons: c.triggers?.crons || [],
    vars, secrets, other_env: otherEnv, own_auth: [...ownAuth].sort(), warnings, bindings: Object.fromEntries(Object.entries(bindings).filter(([, v]) => v.length)),
    access_check_in_code: accessCheck, sql_interpolation: interp,
  });
}

// What changed since the last run.
const prevFile = join(out, 'inventory.json');
const firstRun = !existsSync(prevFile);
const changes = [];
if (existsSync(prevFile)) {
  const prev = Object.fromEntries(JSON.parse(readFileSync(prevFile, 'utf8')).workers.map(w => [w.path, w]));
  const cur = Object.fromEntries(workers.map(w => [w.path, w]));
  for (const p of Object.keys(cur)) if (!prev[p]) changes.push(`added: ${p}`);
  for (const p of Object.keys(prev)) if (!cur[p]) changes.push(`removed: ${p}`);
  for (const p of Object.keys(cur)) if (prev[p]) for (const k of ['crons', 'routes', 'vars', 'secrets', 'bindings', 'workers_dev', 'compatibility_date', 'access_check_in_code', 'own_auth', 'sql_interpolation'])
    if (JSON.stringify(prev[p][k]) !== JSON.stringify(cur[p][k])) changes.push(`changed: ${p} ${k}`);
}

const today = new Date().toLocaleDateString('en-CA');
writeFileSync(prevFile, JSON.stringify({ generated: today, workers }, null, 1) + '\n');

const ok = workers.filter(w => !w.error);
const months = d => d ? Math.floor((Date.now() - Date.parse(d)) / 2.63e9) : 99;
let md = `# Infra inventory\n\nGenerated ${today} by \`kits/agents/inventory.mjs\` from ${workers.length} Worker configs. Names only: no var values or secrets.\n` +
  `Regenerate with \`node PositiveTribes/kits/agents/inventory.mjs\`; the infra-auditor agent reviews it.\n\n`;
md += `## Summary\n\n| Worker | Folder | Public address | workers.dev | Crons | Access in code | Own auth | Compat date |\n|---|---|---|---|---|---|---|---|\n`;
for (const w of ok) md += `| ${w.name} | \`${w.path}\` | ${w.routes.join(', ') || '—'} | ${w.workers_dev ? 'on' : 'off'} | ${w.crons.map(c => '`' + c + '`').join(' ') || '—'} | ${w.access_check_in_code ? 'yes' : 'no'} | ${w.own_auth.join(', ') || '—'} | ${w.compatibility_date}${months(w.compatibility_date) > 6 ? ' (old)' : ''} |\n`;
for (const w of workers.filter(w => w.error)) md += `| ? | \`${w.path}\` | ${w.error} | | | | | |\n`;
md += `\n## Details\n`;
for (const w of ok) {
  md += `\n### ${w.name} (\`${w.path}\`)\n\n`;
  md += `- Vars: ${w.vars.join(', ') || '—'}\n- Secrets (from code): ${w.secrets.join(', ') || '—'}\n`;
  if (w.other_env.length) md += `- Other env names, probably not secret: ${w.other_env.join(', ')}\n`;
  for (const x of w.warnings) md += `- Warning: ${x}\n`;
  for (const [k, v] of Object.entries(w.bindings)) md += `- ${k}: ${v.join(', ')}\n`;
  if (w.sql_interpolation.length) md += `- SQL built with \${…} (check each is a fixed name, not user input): ${w.sql_interpolation.join(', ')}\n`;
}
md += `\n## Changes since last run\n\n${changes.length ? changes.map(c => '- ' + c).join('\n') : (firstRun ? 'First run.' : 'None.')}\n`;
writeFileSync(join(out, 'infra-inventory.md'), md);
console.log(`${workers.length} configs → ${relative(process.cwd(), join(out, 'infra-inventory.md'))}`);
if (changes.length) console.log('Changes:\n' + changes.map(c => '  ' + c).join('\n'));
