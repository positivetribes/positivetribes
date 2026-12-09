#!/usr/bin/env node
// Automation registry: every automation Positive Tribes runs, found on disk where possible, joined with the
// hand-kept policy for each one (registry.json), checked against the rules in README.md, written to registry.md.
// Usage: node registry.mjs [--projects ~/Projects] [--claude ~/.claude] [--out <dir>] [--strict]
//   --strict exits 1 when any check fails (for a weekly job). Reads files only; prints names, never values.
// registry.json and registry.md are git-ignored (the repo is public): they name credentials and what each job can touch.
import { readFileSync, writeFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname, resolve, basename } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : dflt; };
const PROJECTS = resolve(arg('--projects', join(homedir(), 'Projects')));
const CLAUDE = resolve(arg('--claude', join(homedir(), '.claude')));
const OUT = resolve(arg('--out', here));
const STRICT = process.argv.includes('--strict');

export const KINDS = {
  // Unattended: runs on a schedule or trigger with nobody watching, so it needs a heartbeat and an off switch.
  cron: { unattended: true, label: 'Worker cron' },
  task: { unattended: true, label: 'Scheduled Claude task' },
  cloud: { unattended: true, label: 'Cloud scheduled task' },
  timer: { unattended: true, label: 'Server or Mac timer' },
  script: { unattended: true, label: 'Apps Script trigger' },
  ci: { unattended: true, label: 'GitHub Actions' },
  // On demand: a person starts it in a session, so its output is seen; no heartbeat needed.
  hook: { unattended: false, label: 'Claude Code hook' },
  agent: { unattended: false, label: 'Subagent' },
  skill: { unattended: false, label: 'Skill / command' }
};
export const LEVELS = ['L0', 'L1', 'L2', 'L3'];

const read = p => { try { return readFileSync(p, 'utf8'); } catch { return null; } };
const dirs = p => { try { return readdirSync(p, { withFileTypes: true }).filter(e => e.isDirectory() || e.isSymbolicLink()).map(e => e.name); } catch { return []; } };
// A git worktree's .git is a file: it is a copy of a repo already counted.
const isWorktree = p => { try { return statSync(join(p, '.git')).isFile(); } catch { return false; } };
const files = p => { try { return readdirSync(p); } catch { return []; } };
const front = text => {
  const m = /^---\n([\s\S]*?)\n---/.exec(text || '');
  const out = {};
  if (m) for (const line of m[1].split('\n')) { const kv = /^(\w[\w-]*):\s*(.*)$/.exec(line); if (kv) out[kv[1]] = kv[2].replace(/^["']|["']$/g, ''); }
  return out;
};

// ---------- discovery ----------
export function discover({ projects = PROJECTS, claude = CLAUDE } = {}) {
  const found = [];
  const add = (id, kind, where, extra = {}) => found.push({ id, kind, where, ...extra });

  // Worker crons, from the infra inventory (run kits/agents/inventory.mjs first for a fresh one).
  const inv = read(join(projects, 'PositiveTribes/kits/agents/inventory.json'));
  if (inv) for (const w of JSON.parse(inv).workers || []) for (const c of w.crons || []) add(`cron:${w.name}:${c}`, 'cron', `${w.path}/wrangler`, { schedule: c });

  // Scheduled Claude tasks on this Mac.
  for (const d of dirs(join(claude, 'scheduled-tasks'))) {
    const f = front(read(join(claude, 'scheduled-tasks', d, 'SKILL.md')));
    add(`task:${d}`, 'task', `~/.claude/scheduled-tasks/${d}`, { about: f.description });
  }
  // Subagents and skills (on demand).
  for (const f of files(join(claude, 'agents')).filter(f => f.endsWith('.md'))) {
    const fm = front(read(join(claude, 'agents', f)));
    add(`agent:${basename(f, '.md')}`, 'agent', `~/.claude/agents/${f}`, { model: fm.model, tools: fm.tools });
  }
  for (const d of dirs(join(claude, 'skills'))) {
    const text = read(join(claude, 'skills', d, 'SKILL.md'));
    if (text) add(`skill:${d}`, 'skill', `~/.claude/skills/${d}`);
  }
  // Hooks in the user settings: one entry per command per event.
  const settings = read(join(claude, 'settings.json'));
  if (settings) {
    const hooks = JSON.parse(settings).hooks || {};
    const seen = new Set();
    for (const [event, list] of Object.entries(hooks)) for (const h of list) for (const c of h.hooks || []) {
      // The script's file name anywhere in the command (also inside a wrapper such as f="$HOME/.../rule-gates.mjs"; ...).
      const script = (String(c.command || '').match(/[\w.-]+\.(?:m?js|sh|py)\b/) || [])[0] || basename(String(c.command || 'inline'));
      const id = `hook:${script}:${event}`;
      if (!seen.has(id)) { seen.add(id); add(id, 'hook', '~/.claude/settings.json', { matcher: h.matcher }); }
    }
  }
  // GitHub Actions in each project (one level of nesting, skipping worktrees).
  const repos = [];
  for (const d of dirs(projects)) {
    if (isWorktree(join(projects, d)) || /-wt$/.test(d)) continue;
    repos.push(d);
    for (const s of dirs(join(projects, d))) if (!/-wt$/.test(s) && !isWorktree(join(projects, d, s))) repos.push(`${d}/${s}`);
  }
  for (const r of repos) for (const wf of files(join(projects, r, '.github/workflows')).filter(f => /\.ya?ml$/.test(f))) {
    const text = read(join(projects, r, '.github/workflows', wf)) || '';
    const schedule = (text.match(/cron:\s*['"]([^'"]+)['"]/) || [])[1];
    add(`ci:${r}:${wf}`, 'ci', `${r}/.github/workflows/${wf}`, schedule ? { schedule } : {});
  }
  // Mac timers.
  for (const f of files(join(homedir(), 'Library/LaunchAgents')).filter(f => /^org\.positivetribes\./.test(f))) add(`timer:mac:${basename(f, '.plist')}`, 'timer', `~/Library/LaunchAgents/${f}`);
  // Apps Script kits (one deployment each).
  for (const k of dirs(join(projects, 'PositiveTribes/kits'))) if (existsSync(join(projects, 'PositiveTribes/kits', k, 'appsscript.json'))) add(`script:${k}`, 'script', `PositiveTribes/kits/${k}`);
  return found;
}

// ---------- checks ----------
// Each entry in registry.json: { id, name, kind, trust, untrusted_input, writes: [], sends_out, credentials: [],
//   budget, heartbeat, kill_switch, minutes_saved_per_run, runs_per_month, cost_per_month, owner, notes, retired }
const today = () => new Date().toISOString().slice(0, 10);
export function check(found, declared) {
  const byId = new Map(declared.map(d => [d.id, d]));
  const foundIds = new Set(found.map(f => f.id));
  const rows = [], problems = [];
  const flag = (id, rule, text) => problems.push({ id, rule, text });

  for (const f of found) if (!byId.has(f.id)) flag(f.id, 'undeclared', `found in ${f.where} but has no policy in registry.json`);
  for (const d of declared) {
    if (d.retired) continue;
    const kind = KINDS[d.kind];
    if (!kind) { flag(d.id, 'kind', `unknown kind "${d.kind}"`); continue; }
    const discoverable = !['cloud'].includes(d.kind) && !d.declared_only;
    if (discoverable && !foundIds.has(d.id)) flag(d.id, 'missing', 'in registry.json but not found on disk: retired? (set "retired": true) or renamed');
    if (!LEVELS.includes(d.trust)) flag(d.id, 'trust', 'no trust level (L0 report, L1 suggest + approve, L2 act + report, L3 silent)');
    // The risky three: reads text strangers can write, can change records, and can send outside. Cut at least one.
    if (d.uses_ai && d.untrusted_input && (d.writes || []).length && d.sends_out && d.trust !== 'L0' && d.trust !== 'L1') flag(d.id, 'trifecta', 'an AI step reads untrusted input, writes and sends outside: cut one leg, or keep it at L1 (a person approves each action)');
    if (d.untrusted_input && d.trust === 'L3') flag(d.id, 'trust', 'L3 (silent) is not allowed for anything that reads untrusted input');
    if (d.sends_out === 'client' && ['L2', 'L3'].includes(d.trust) && !d.client_send_approved) flag(d.id, 'client-send', 'sends to clients without a person approving: needs Eric\'s recorded OK (client_send_approved)');
    if (kind.unattended && !d.heartbeat) flag(d.id, 'heartbeat', 'runs unattended with no heartbeat: a failure would be silent');
    else if (kind.unattended && d.heartbeat_live === false) flag(d.id, 'heartbeat', `heartbeat planned (${d.heartbeat}) but not live yet`);
    if (kind.unattended && !d.kill_switch) flag(d.id, 'kill-switch', 'no written way to stop it');
    if (d.uses_ai && kind.unattended && !d.budget) flag(d.id, 'budget', 'calls an AI model unattended with no spend cap');
    if (d.review_by && d.review_by < today()) flag(d.id, 'review', `review date ${d.review_by} has passed: keep, promote, demote or retire it`);
    rows.push(d);
  }
  return { rows, problems };
}

export function value(rows) {
  let minutes = 0, cost = 0, unknown = 0;
  for (const r of rows) {
    if (r.retired) continue;
    if (r.minutes_saved_per_run == null || r.runs_per_month == null) { unknown++; continue; }
    minutes += r.minutes_saved_per_run * r.runs_per_month;
    cost += r.cost_per_month || 0;
  }
  return { hoursPerMonth: Math.round(minutes / 6) / 10, costPerMonth: Math.round(cost * 100) / 100, unknown };
}

// ---------- report ----------
function report(found, declared, { rows, problems }) {
  const v = value(rows);
  const yes = b => (b ? 'yes' : '');
  const lines = [
    '# Automation registry',
    '',
    `Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC by \`kits/automations/registry.mjs\`. Policy and rules: \`kits/automations/README.md\`.`,
    '',
    `**${rows.length} automations**, ${rows.filter(r => KINDS[r.kind]?.unattended).length} unattended. ` +
      `**${problems.length} open check${problems.length === 1 ? '' : 's'}.** ` +
      `Value (Estimate): about **${v.hoursPerMonth} h/month** saved for **$${v.costPerMonth}/month**` + (v.unknown ? ` (${v.unknown} with no estimate yet).` : '.'),
    ''
  ];
  if (problems.length) {
    lines.push('## Checks to fix', '', '| Automation | Rule | What |', '|---|---|---|');
    for (const p of problems) lines.push(`| ${p.id} | ${p.rule} | ${p.text} |`);
    lines.push('');
  }
  const kinds = Object.keys(KINDS);
  for (const k of kinds) {
    const list = rows.filter(r => r.kind === k);
    if (!list.length) continue;
    lines.push(`## ${KINDS[k].label}`, '', '| Automation | Trust | Untrusted in | Writes | Sends out | Heartbeat | Off switch | Saves (min/run × runs/mo) | Cost/mo |', '|---|---|---|---|---|---|---|---|---|');
    for (const r of list) lines.push(`| ${r.name || r.id} | ${r.trust || '?'} | ${yes(r.untrusted_input)} | ${(r.writes || []).join(', ')} | ${r.sends_out ? (r.sends_out === true ? 'yes' : r.sends_out) : ''} | ${r.heartbeat ? r.heartbeat + (r.heartbeat_live === false ? ' (planned)' : '') : ''} | ${r.kill_switch || ''} | ${r.minutes_saved_per_run ?? '?'} × ${r.runs_per_month ?? '?'} | ${r.cost_per_month != null ? '$' + r.cost_per_month : '?'} |`);
    lines.push('');
  }
  return lines.join('\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const found = discover();
  const raw = read(join(here, 'registry.json'));
  const declared = raw ? JSON.parse(raw).automations || [] : [];
  const result = check(found, declared);
  writeFileSync(join(OUT, 'registry.md'), report(found, declared, result) + '\n');
  const v = value(result.rows);
  console.log(`${result.rows.length} declared, ${found.length} found, ${result.problems.length} checks open; ~${v.hoursPerMonth} h/month saved for $${v.costPerMonth}/month. Wrote ${join(OUT, 'registry.md')}`);
  for (const p of result.problems) console.log(`  ${p.rule.padEnd(12)} ${p.id}`);
  if (STRICT && result.problems.length) process.exit(1);
}
