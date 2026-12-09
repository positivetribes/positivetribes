#!/usr/bin/env node
// Quick check before `npm run deploy`, run as the Worker's `predeploy` script (so it runs whoever deploys: Eric's
// terminal or a Claude session). No network, no AI, about a second. It looks for:
//   1. secrets in the Worker's files (API key shapes, private keys, ping URLs, long literals assigned to *secret/*token)
//   2. secret files tracked by git (.dev.vars, .env)
//   3. personal data added since origin/main (email addresses outside known domains, phone numbers)
//   4. deploying code that isn't in git, or a commit that isn't on origin/main
// Blocking since 2026-12-08 (warn-only from 2026-12-03): hub, backup and status run it with DEPLOY_CHECK=block, so 1-3
// stop the deploy; 4 only warns. A false alarm: fix it, or deploy once with DEPLOY_CHECK=warn and add a lesson.
// It prints file:line and the kind of match, never the matched value.
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';

const git = (...a) => { try { return execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } };
// Fails closed: anything but an explicit DEPLOY_CHECK=warn blocks (a typo never turns the check off).
const block = process.env.DEPLOY_CHECK !== 'warn';

const SECRETS = [
  ['Anthropic key', /sk-ant-[A-Za-z0-9_-]{20,}/],
  ['Resend key', /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{16,}/],
  ['AWS key', /\bAKIA[0-9A-Z]{16}\b/],
  ['GitHub token', /\b(ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['Stripe live key', /\b[sr]k_live_[A-Za-z0-9]{16,}/],
  ['Private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['Healthchecks ping URL', /hc-ping\.com\/[0-9a-f]{8}-[0-9a-f]{4}-/],
  ['Long literal assigned to a secret name', /\b\w*(secret|token|password|passwd|api_?key)\w*["']?\s*[:=]\s*["'][A-Za-z0-9+/_=-]{24,}["']/i],
];
const EMAIL = /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+\.)+[A-Za-z]{2,}/g;
const OK_EMAIL = /@(positivetribes\.org|example\.(com|org)|[a-z0-9-]+\.test|test\.com|users\.noreply\.github\.com|anthropic\.com|cloudflare\.com)$|^(noreply|no-reply|support|info|hello|admin)@/i;
const PHONE = /(?<![\w.-])(\+?1[ .-]?)?\(?[2-9]\d{2}\)?[ .-]\d{3}[ .-]\d{4}(?![\w-])/;
const SKIP = /(^|\/)(package-lock\.json|node_modules\/|\.wrangler\/|dist\/)|\.(png|jpe?g|gif|webp|ico|pdf|woff2?|ttf|zip|gz)$/i;

const warnings = { hard: [], soft: [] };
const top = git('rev-parse', '--show-prefix');
if (top === null) { console.log('deploy-check: not a git folder, skipped'); process.exit(0); }

// 1. Secrets in every tracked or new (not ignored) file in this Worker's folder.
const files = (git('ls-files', '--cached', '--others', '--exclude-standard', '.') || '').split('\n').filter(f => f && !SKIP.test(f));
for (const f of files) {
  let text; try { if (statSync(f).size > 2e6) continue; text = readFileSync(f, 'utf8'); } catch { continue; }
  text.split('\n').forEach((line, i) => {
    for (const [kind, re] of SECRETS) if (re.test(line)) warnings.hard.push(`${f}:${i + 1}  ${kind}`);
  });
}

// 2. Secret files tracked by git.
for (const f of (git('ls-files', '.') || '').split('\n'))
  if (/(^|\/)(\.dev\.vars|\.env)(\.|$)/.test(f) && !/\.example$/.test(f)) warnings.hard.push(`${f}  secret file is tracked by git`);

// 3. Personal data in lines added since origin/main (committed or not).
const base = git('merge-base', 'HEAD', 'origin/main')?.trim();
const diff = base ? git('diff', '-U0', base, '--', '.') || '' : '';
let file = '', ln = 0;
for (const line of diff.split('\n')) {
  if (line.startsWith('+++ ')) { file = line.slice(6); continue; }
  const h = line.match(/^@@ -\S+ \+(\d+)/); if (h) { ln = +h[1]; continue; }
  if (!line.startsWith('+') || SKIP.test(file)) continue;
  const emails = (line.match(EMAIL) || []).filter(e => !OK_EMAIL.test(e));
  if (emails.length) warnings.hard.push(`${file}:${ln}  email address outside known domains (${emails.length})`);
  if (PHONE.test(line)) warnings.hard.push(`${file}:${ln}  looks like a phone number`);
  ln++;
}

// 4. What is being deployed.
if ((git('status', '--porcelain', '.') || '').trim()) warnings.soft.push('uncommitted changes in this folder: the deploy will not match git');
if (base && git('rev-parse', 'HEAD')?.trim() !== base) warnings.soft.push('HEAD is not on origin/main (unmerged or unpushed commits)');

const n = warnings.hard.length + warnings.soft.length;
if (!n) { console.log('deploy-check: ok'); process.exit(0); }
console.log(`\n⚠  deploy-check: ${n} warning(s) in ${process.cwd().split('/').slice(-2).join('/')}`);
for (const w of warnings.hard) console.log('   ' + w);
for (const w of warnings.soft) console.log('   ' + w);
if (block && warnings.hard.length) { console.log('   Stopped (DEPLOY_CHECK=block). Fix these or deploy with DEPLOY_CHECK=warn.\n'); process.exit(1); }
console.log(block ? '   These only warn (nothing secret or personal found): the deploy continues.\n' : '   Warn-only: the deploy continues.\n');
