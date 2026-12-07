#!/usr/bin/env node
// Hard checks: Eric's standing rules turned into a check that fails, so they don't depend on a reviewer (person or
// agent) remembering them. Runs in CI on every pull request (.github/workflows/checks.yml) and locally:
//
//   node kits/checks/checks.mjs              check this repo (rules on new lines compare with origin/main)
//   node kits/checks/checks.mjs --base <ref> compare new lines with another ref
//   node kits/checks/checks.mjs --all        apply the new-lines rules to every line (an audit of old code; not in CI)
//
// Two kinds of rule:
//   whole repo  must never exist anywhere: secrets, tracked secret files, open CORS, unpinned GitHub Actions
//   new lines   patterns we stop adding (old code isn't failed for them): SQL built from values, http:// links,
//               personal data, UTC dates used as Denver days (hub), logging error text on send paths, code comments
//               that record a conversation instead of a reason
// An exception is allowed only in writing: put `check-ok: <rule id> <why>` on the line or the line above, so a
// reviewer sees every one. It prints file:line and the rule, never the matched value. No network, no dependencies.
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';

const args = process.argv.slice(2);
const all = args.includes('--all');
const baseArg = args[args.indexOf('--base') + 1];
const git = (...a) => { try { return execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64e6 }); } catch { return null; } };

const SKIP = /(^|\/)(package-lock\.json|node_modules\/|\.wrangler\/|dist\/|vendor\/)|\.(png|jpe?g|gif|webp|ico|pdf|woff2?|ttf|otf|zip|gz|mp4|mov|heic|svg)$/i;
const CODE = /\.(m?js|ts|jsx|tsx|sql|jsonc?|toml|ya?ml|html|css|sh)$/i;
const TEXT = /\.(m?js|ts|jsx|tsx|sql|jsonc?|toml|ya?ml|html|css|sh|md|txt|csv)$/i;

// Each rule: id, what it means in plain words, and why (shown on failure so the fix is obvious).
const RULES = {
  secret: 'A secret (API key, token, private key or ping URL) is in a file. Move it to a Worker secret or env var and rotate it.',
  'secret-file': 'A secrets file (.dev.vars, .env) is tracked by git. Untrack it, add it to .gitignore and rotate what it held.',
  cors: 'Access-Control-Allow-Origin: * lets any website read the response. Name the allowed origin instead.',
  'action-pin': 'A GitHub Action is used by tag, not by commit SHA, so its owner can change what runs. Pin it: uses: owner/action@<40-char sha> # vX.',
  sql: 'SQL text built with ${...} inside .prepare(). Pass values with .bind(?). A fixed identifier from an allowlist in the code needs `check-ok: sql <why>`.',
  http: 'An http:// link. Use https:// (Eric\'s rule: never http://; Gmail wraps http links in expiring redirects).',
  'personal-data': 'An email address or phone number that looks real. This repo is public: use example.org addresses and made-up numbers.',
  'utc-day': 'A UTC time used as a calendar day (hub rule, 2026-12-06): after 5 pm in Denver it is already tomorrow. Use localDay()/dayMT() on the server, mtDay() in the page.',
  'error-text': 'Logging or storing an outside service\'s error text on a send path can repeat the recipient\'s email or phone (lesson 2026-12-06). Keep only the status and error code.',
  'chat-comment': 'A code comment records a conversation ("as discussed", "per our call", "Dana asked", "you wanted"). Say why the code is this way; who asked and when goes in the commit message or PR. A dated lesson or PR reference is fine.',
};

const SECRETS = [
  /sk-ant-[A-Za-z0-9_-]{20,}/, /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{16,}/, /\bAKIA[0-9A-Z]{16}\b/,
  /\b(ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/, /\bxox[abprs]-[A-Za-z0-9-]{10,}/, /\b[sr]k_live_[A-Za-z0-9]{16,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /hc-ping\.com\/[0-9a-f]{8}-[0-9a-f]{4}-/,
  /\b\w*(secret|token|password|passwd|api_?key)\w*["']?\s*[:=]\s*["'][A-Za-z0-9+/_=-]{24,}["']/i,
];
const EMAIL = /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+\.)+[A-Za-z]{2,}/g;
const OK_EMAIL = /@(positivetribes\.org|example\.(com|org|net)|[a-z0-9-]+\.(test|invalid|example)|test\.com|users\.noreply\.github\.com|anthropic\.com|cloudflare\.com)$|^(noreply|no-reply|git)@/i; // role addresses (info@, support@) only at the domains above: at a client's domain they name the client
const PHONE = /(?<![\w.$-])(\+?1[ .-]?)?\(?[2-9]\d{2}\)?[ .-]\d{3}[ .-]\d{4}(?![\w-])/;
// 555 numbers are fictional; 720-762-0570 is Positive Tribes' own published support line (kits/proposal-care-plan.md).
const FAKE_PHONE = /\b555[ .-]\d{4}\b|\(?555\)?[ .-]|720[ .-]762[ .-]0570/;
// The comment part of a line (//, /* */, *, -- in SQL, <!-- -->, # in shell and YAML), so UI text in strings is left alone.
const COMMENT = /(?:^|[^:'"`\\])\/\/(.*)$|\/\*(.*)|^\s*\*\s(.*)|^\s*--\s(.*)|<!--(.*)|^\s*#\s(.*)/;
const CHAT = /\b(as (?:we |you )?(?:discussed|agreed|requested|asked)|per (?:our|the|your|today's|yesterday's) (?:call|meeting|chat|conversation|discussion|request|email)|(?:we|you) (?:talked|discussed|agreed)|(?:you|the user) (?:asked|said|wanted|requested|wants)|asked for by|requested by|at (?:the user's|[A-Z][a-z]+'s) request|[A-Z][a-z]+ (?:said|asked us|asked for|told (?:us|me)|wants|wanted|prefers|requested|decided))\b/;
const HTTP = /\bhttp:\/\/(?=[a-z0-9\[])(?!localhost\b|127\.0\.0\.1\b|\[::1\]|0\.0\.0\.0\b|www\.w3\.org\/|[a-z0-9.-]+\.(localhost|test|example|invalid)\b|example\.(com|org)\b)/i;

const found = [];
const allowed = (lines, i, rule) => [lines[i], lines[i - 1]].some(l => l && new RegExp(`check-ok:\\s*${rule}\\b`).test(l));
const add = (rule, file, line) => found.push({ rule, where: `${file}:${line}` });

// Tracked files plus new ones not yet committed (not ignored), so a local run sees what CI will.
const tracked = (git('ls-files', '--cached', '--others', '--exclude-standard') || '').split('\n').filter(f => f && !SKIP.test(f));

// ---- Whole repo ----
for (const f of tracked) {
  if (/(^|\/)(\.dev\.vars|\.env)(\.|$)/.test(f) && !/\.example$/.test(f)) add('secret-file', f, 1);
  if (!TEXT.test(f) && !/(^|\/)\.[a-z]+rc$/.test(f)) continue;
  let text; try { if (statSync(f).size > 2e6) continue; text = readFileSync(f, 'utf8'); } catch { continue; }
  const lines = text.split('\n');
  lines.forEach((l, i) => {
    if (SECRETS.some(re => re.test(l)) && !allowed(lines, i, 'secret')) add('secret', f, i + 1);
    if (CODE.test(f) && /Access-Control-Allow-Origin['"]?\s*[:,]\s*['"]\*['"]/i.test(l) && !allowed(lines, i, 'cors')) add('cors', f, i + 1);
    if (/^\.github\/workflows\/.+\.ya?ml$/.test(f)) {
      const m = l.match(/^\s*-?\s*uses:\s*([^\s#]+)/);
      if (m && !m[1].startsWith('./') && !/@[0-9a-f]{40}$/.test(m[1]) && !allowed(lines, i, 'action-pin')) add('action-pin', f, i + 1);
    }
  });
}

// ---- New lines (or every line with --all) ----
let changed; // Map file -> Set of new line numbers; null = every line
if (all) changed = null;
else {
  const base = git('merge-base', 'HEAD', baseArg || 'origin/main')?.trim();
  if (!base) { console.error('checks: no merge base with ' + (baseArg || 'origin/main') + ' (in CI, fetch with fetch-depth: 0)'); process.exit(2); }
  changed = new Map();
  let file = '';
  for (const l of (git('diff', '-U0', '--no-color', base) || '').split('\n')) {
    if (l.startsWith('+++ ')) { file = l.slice(6); continue; }
    const h = l.match(/^@@ -\S+ \+(\d+)(?:,(\d+))?/);
    if (h && file) { const s = changed.get(file) || new Set(); for (let n = +h[1]; n < +h[1] + (h[2] === undefined ? 1 : +h[2]); n++) s.add(n); changed.set(file, s); }
  }
  // Uncommitted new files count too when run locally.
  for (const f of (git('ls-files', '--others', '--exclude-standard') || '').split('\n')) if (f) changed.set(f, null);
}
const files = changed ? [...changed.keys()] : tracked;
for (const f of files) {
  if (SKIP.test(f) || !TEXT.test(f)) continue;
  let text; try { text = readFileSync(f, 'utf8'); } catch { continue; } // deleted file
  const lines = text.split('\n');
  const isNew = n => !changed || changed.get(f) === null || changed.get(f).has(n);
  const code = CODE.test(f);
  const hubApp = /^hub\/(src|public)\//.test(f);
  lines.forEach((l, i) => {
    const n = i + 1;
    if (!isNew(n)) return;
    // Agent eval inputs plant http:// links on purpose (the agent must flag them); a check-ok there would tip it off.
    if (HTTP.test(l) && !allowed(lines, i, 'http') && !/^kits\/agents\/evals\/.+\/files\//.test(f)) add('http', f, n);
    const emails = (l.match(EMAIL) || []).filter(e => !OK_EMAIL.test(e));
    if ((emails.length || (PHONE.test(l) && !FAKE_PHONE.test(l))) && !allowed(lines, i, 'personal-data')) add('personal-data', f, n);
    if (hubApp && (/date\(\s*'now'/.test(l) || /\b(created_at|updated_at|done_at|answered_at|signed_off_at|occurred_at|_at)\b[^;]*\.slice\(0,\s*10\)/.test(l)) && !allowed(lines, i, 'utc-day')) add('utc-day', f, n);
    const cm = code && l.match(COMMENT);
    // Quoted words inside a comment ("Did it turn out the way you wanted?") are UI text, not a conversation.
    const said = cm && (cm.slice(1).find(x => x !== undefined) || '').replace(/"[^"]*"|“[^”]*”|'[^']{4,}'/g, '');
    if (said && CHAT.test(said) && !allowed(lines, i, 'chat-comment')) add('chat-comment', f, n);
    if (code && /console\.(error|warn|log)\([^)]*\b(e|err|error)\.message/.test(l) && /(mail|email|sms|twilio|resend|send|push)/i.test(f + ' ' + l) && !allowed(lines, i, 'error-text')) add('error-text', f, n);
  });
  // SQL: a .prepare(`...`) template that contains ${...}, flagged when any of its lines is new.
  if (/\.(m?js|ts)$/.test(f)) {
    const re = /\.prepare\(\s*`([^`]*)`/g; let m;
    while ((m = re.exec(text))) {
      if (!m[1].includes('${')) continue;
      const start = text.slice(0, m.index).split('\n').length, end = start + m[0].split('\n').length - 1;
      let fresh = false; for (let n = start; n <= end; n++) if (isNew(n)) fresh = true;
      if (!fresh) continue;
      let ok = false; for (let n = start - 1; n <= end; n++) if (allowed(lines, n - 1, 'sql') || allowed(lines, n, 'sql')) ok = true;
      if (!ok) add('sql', f, start);
    }
  }
}

if (!found.length) { console.log(`checks: ok (${all ? 'every line' : 'new lines since ' + (baseArg || 'origin/main')}; whole-repo rules on ${tracked.length} files)`); process.exit(0); }
const byRule = Object.groupBy(found, x => x.rule);
console.log(`\nchecks: ${found.length} problem(s)\n`);
for (const [rule, list] of Object.entries(byRule)) {
  console.log(`✗ ${rule}: ${RULES[rule]}`);
  for (const x of list) console.log(`    ${x.where}`);
  console.log('');
}
console.log('Fix them, or if one is a deliberate exception, say why on that line: // check-ok: <rule> <why>');
process.exit(1);
