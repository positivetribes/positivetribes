#!/usr/bin/env node
// Claude Code hook: Eric's standing rules as gates that run before (PreToolUse) or after (PostToolUse) a tool call,
// so they hold without a session remembering CLAUDE.md. Symlinked into ~/.claude/hooks/ (see ../README.md).
// Reads the hook JSON on stdin and prints only a decision and a fixed reason: never any email, record or SQL text.
// Exit 0 with no output means "no opinion" (the normal permission flow continues).
//
// Gates (each names the rule it enforces):
//   deny  Gmail create_draft / reply without includeSignature: true          (signature rule, ~/.claude/CLAUDE.md)
//   deny  Gmail draft or reply with an http:// link or a google.com/url?q= wrapper  (https-links rule)
//   deny  Salesforce Task created with Subject "Email: ..."                  (Gmail already logs every email)
//   ask   wrangler d1 execute --remote with write SQL against a real database (no "preview" in its name), except
//         clearing Eric's own bells (notification_reads user 1 in hub-db, backlog_cleared in positivetribes-admin-db)
//         and one narrow hub-db write (NARROW below: one row of items/events/donated_time/decisions, by id and client)
//   note  after any remote write to a real database: logged to ~/.claude/logs/prod-writes.log (database, statement
//         kinds, rows changed; never the SQL), and more than MAX_ROWS rows changed alerts Eric (Mac notification)
//   ask   wrangler deploy / npm run deploy, wrangler secret put               (deploy needs Eric's "ship it")
//   deny  git checkout/switch to another branch in a main checkout with uncommitted changes  (worktree rule,
//         ~/Projects/CLAUDE.md: several sessions share a folder, and the switch carries the changes onto that branch)
//   note  Google Docs edit that mentions a proposal or outline: run proposal-checker before the PDF goes out
import { readFileSync, existsSync, statSync, appendFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { basename, dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';

export function decide(input, { exists = existsSync, repo = repoOf, dirty = isDirty, record = recordWrite } = {}) {
  const tool = String(input.tool_name || '');
  const args = input.tool_input || {};
  const event = input.hook_event_name || 'PreToolUse';

  if (event === 'PreToolUse' && /__(create_draft|update_draft|reply)$/.test(tool) && isGmail(tool)) {
    const text = JSON.stringify(args);   // every field, so a renamed body field can't skip the link checks
    if (/\bhttp:\/\//i.test(text.replace(/http:\/\/(localhost|127\.0\.0\.1)\b/gi, ''))) {
      return deny('Rule (email links): use https:// links only. Change every http:// link to https:// and try again.');
    }
    if (/google\.com\/url\?q=/i.test(text)) {
      return deny('Rule (email links): unwrap google.com/url?q=... redirects to the bare https URL before drafting.');
    }
    // A note to ourselves (every recipient @positivetribes.org, such as the morning triage draft) may skip the signature.
    const recipients = [args.to, args.cc, args.bcc].flatMap(x => [].concat(x ?? [])).flatMap(a => String(a).split(',')).map(a => a.trim()).filter(Boolean);
    const internal = recipients.length > 0 && recipients.every(a => /@positivetribes\.org$/i.test(String(a).trim()));
    if (!/update_draft$/.test(tool) && args.includeSignature !== true && !internal) {
      return deny('Rule (signature): set includeSignature: true so Gmail adds Eric\'s signature, and end the body at the sign-off ("Thanks,<br>Eric").');
    }
    return null;
  }

  if (event === 'PreToolUse' && /Salesforce.*__createSobjectRecord$/.test(tool)) {
    const sobject = String(args['sobject-name'] || '').toLowerCase();
    const subject = String(args.body?.Subject || '');
    if (sobject === 'task' && /^\s*email\s*:/i.test(subject)) {
      return deny('Rule (Salesforce email Tasks): Gmail already logs every email as an "Email: <subject>" Task. Find that Task and fix its WhatId if it is on the wrong record; do not create a second one. A dated follow-up Task is fine with a different subject.');
    }
    return null;
  }

  if (event === 'PreToolUse' && tool === 'Bash') {
    let dir = String(input.cwd || process.cwd());
    for (const c of commandsIn(String(args.command || ''))) {
      // Follow cd in the same command line, so "cd hub && npx wrangler ..." is judged in hub/.
      const cd = /^cd\s+("[^"]+"|'[^']+'|\S+)\s*$/.exec(c);
      if (cd) { dir = resolve(dir, cd[1].replace(/^["']|["']$/g, '').replace(/^~(?=\/|$)/, homedir())); continue; }
      const n = c.replace(/^((sudo|env|command|exec|time|nohup)\s+|\w+=\S*\s+|-\S+\s+)*/, '');
      // Worktree rule (2026-12-09): a session switched the shared PositiveTribes folder to its branch while another
      // session's Map changes were uncommitted there, so they were committed onto the wrong branch. A branch switch in
      // a main checkout (not a linked worktree) with tracked changes is refused; restoring files and new branches pass.
      const g = /^git\s+(.*)$/.exec(n);
      if (g) {
        const t = g[1].split(/\s+/).filter(Boolean).map(x => x.replace(/^["']|["']$/g, ''));
        let gdir = dir;
        while (t.length && t[0].startsWith('-') && t[0] !== '-') {
          const o = t.shift();
          if (o === '-C') gdir = resolve(dir, (t.shift() || '').replace(/^~(?=\/|$)/, homedir()));
          else if (o === '-c' || o === '--git-dir' || o === '--work-tree') t.shift();
        }
        const sub = t.shift();
        const target = (sub === 'checkout' || sub === 'switch') && branchSwitch(sub, t, gdir, exists);
        if (target) {
          const r = repo(gdir);
          if (r && r.primary && dirty(r.top)) {
            return deny(`Rule (worktrees): ${r.top} has uncommitted changes, and switching it to ${target} carries them onto that branch, where another session may be working. Do branch work in a worktree instead: EnterWorktree, or git worktree add <path> ${target}. If the changes are yours and belong on ${target}, commit or stash them first.`);
          }
        }
        continue;
      }
      // npm run deploy / migrate in any form (npm --prefix hub run deploy, npm run-script deploy).
      if (/^npm\b.*\brun(-script)?\s+(deploy|migrate)\b/.test(n)) return ask('Deploy or remote migration: confirm Eric said "ship it" for this change.');
      // wrangler run directly, through npx/bunx/pnpm/npm exec (with their flags), or from node_modules/.bin.
      const w = /^(?:(?:npx|bunx|pnpm\s+exec|pnpm\s+dlx|npm\s+exec|yarn)\s+(?:-\S+\s+)*(?:--\s+)?)?(?:\S*\/)?wrangler(?:@\S+)?\b(.*)$/.exec(n);
      if (!w) continue;
      const rest = w[1];
      // Wrong-Worker trap (hit twice on 2026-12-08): wrangler prefers a wrangler.json in a parent folder over this
      // folder's wrangler.jsonc or wrangler.toml, so a bare command in hub/ or status/ acts on the website's Worker.
      if (!/(^|\s)(-c|--config)(\s|=)/.test(rest) && !/^\s*(whoami|login|logout|--version|-v|--help)?\s*$/.test(rest)) {
        const parent = configTrap(dir, exists);
        if (parent) {
          const own = exists(join(dir, 'wrangler.jsonc')) ? 'wrangler.jsonc' : 'wrangler.toml';
          return deny(`Wrong-Worker trap: in ${dir} a bare wrangler command uses ${join(parent, 'wrangler.json')} (another Worker), not this folder's ${own}. Add -c ${own} (e.g. npx wrangler -c ${own} ...) and run it again.`);
        }
      }
      if (/\bd1\s+execute\b/.test(rest) && /--remote\b/.test(rest)) {
        const why = remoteWrites(String(args.command || ''));
        if (why) return ask(why);
      }
      if (/\bd1\s+migrations\s+apply\b/.test(rest) && /--remote\b/.test(rest)) return ask('Remote D1 migration: confirm Eric said "ship it" for this change.');
      if (/\b(deploy|rollback|publish)\b/.test(rest)) return ask('Deploy or rollback: confirm Eric said "ship it" for this change.');
      if (/\bsecret\s+(put|delete|bulk)\b/.test(rest)) return ask('Worker secret change: confirm with Eric; keep a copy in Vaultwarden.');
      if (/\bd1\s+execute\b/.test(rest)) continue;   // SQL is judged above (only remote writes to real databases ask)
      if (/\b(delete|purge)\b/.test(rest) || /\bkv\b.*\b(put|bulk)\b/.test(rest) || /\br2\s+object\s+put\b/.test(rest)) {
        return ask('Wrangler delete or remote data change (Worker, D1, R2, KV): look at the target first and confirm with Eric.');
      }
    }
    return null;
  }

  // After a remote write to a real database: log it, and alert Eric when it changed more rows than a narrow write can.
  if (event === 'PostToolUse' && tool === 'Bash') {
    const dbs = prodWrites(String(args.command || ''));
    if (!dbs.length) return null;
    const rows = rowsChanged(input.tool_response);
    record({ dbs, rows });
    if (rows > MAX_ROWS) return note(`Heads-up: that write to ${dbs.join(', ')} changed ${rows} rows, more than ${MAX_ROWS}. Check it changed only what was meant before going on, and tell Eric what it changed. Eric was sent a Mac notification.`);
    return null;
  }

  if (event === 'PostToolUse' && /Google_?Docs.*__update_doc$|__update_doc$/.test(tool)) {
    if (/proposal|outline|care plan|your own software team/i.test(JSON.stringify(args))) {
      return note('This Google Doc edit looks like a proposal or meeting outline. Before its PDF is exported or attached, run the proposal-checker subagent on it (and /csvo challenge first for a proposal), per ~/.claude/CLAUDE.md.');
    }
    return null;
  }
  return null;
}

// The separate commands in a Bash line: heredoc bodies removed (text, not commands), split on ; && || | & and new
// lines, with the inside of bash -c / sh -c "..." and $(...) checked as commands of their own.
// Remote D1 writes to a real database (no "preview" in its name), judged on the whole SQL text: commandsIn splits at
// every ; | and parenthesis, so the segment alone shows only the SQL up to its first one, and a second statement
// ("SELECT 1; DELETE FROM items") would slip past. Returns the ask reason, or null when every statement is a read or a
// routine bell clear (BELL_CLEARS). A --file, or a command line it can't read, is judged a write.
const WRITE_SQL = /\b(insert|update|delete|drop|alter|create|replace)\b/i;
const BELL_CLEARS = {
  // Eric's own bells, and only them (Eric, 2026-12-10): user 1 is Eric; the values are literal numbers or a backlog slug.
  'hub-db': /^insert\s+(?:or\s+ignore\s+)?into\s+notification_reads\s*\(\s*user_id\s*,\s*event_id\s*,\s*cleared\s*\)\s*values\s*\(\s*1\s*,\s*\d+\s*,\s*1\s*\)(?:\s*,\s*\(\s*1\s*,\s*\d+\s*,\s*1\s*\))*(?:\s+on\s+conflict\s*\(\s*user_id\s*,\s*event_id\s*\)\s*do\s+update\s+set\s+cleared\s*=\s*1)?$/i,
  'positivetribes-admin-db': /^insert\s+or\s+ignore\s+into\s+backlog_cleared\s*\(\s*backlog\s*,\s*event_id\s*\)\s*values\s*\(\s*'[a-z0-9-]+'\s*,\s*\d+\s*\)(?:\s*,\s*\(\s*'[a-z0-9-]+'\s*,\s*\d+\s*\))*$/i
};
// One narrow write to hub-db passes without asking (Eric, 2026-12-10: the prompts were nearly all single-row status
// events, donated-time rows and rewordings). Judged with quoted text blanked out, so words inside a value can't count:
// - INSERT INTO items|events|donated_time|decisions (… client_id …) VALUES (one row), no SELECT;
// - UPDATE items|events SET … WHERE … with a literal id (or item_id) and a literal client_id, and no OR.
// Anything else asks: DELETE, DROP, ALTER, REPLACE, a subquery, several statements, --file, other databases.
const NARROW = { 'hub-db': { insert: ['items', 'events', 'donated_time', 'decisions'], update: ['items', 'events'] } };
export const MAX_ROWS = 3;
export function narrowWrite(db, statement) {
  const allow = NARROW[db];
  if (!allow) return false;
  const s = statement.replace(/'(?:[^']|'')*'/g, "''").replace(/\s+/g, ' ').trim();
  if (/\b(select|delete|drop|alter|create|replace|attach|detach|pragma|vacuum|returning|union)\b/i.test(s) || /--|\/\*/.test(s)) return false;
  const ins = /^insert into (\w+) ?\(([^()]*)\) ?values ?\((?:[^()]|\([^()]*\))*\)$/i.exec(s);
  if (ins) return allow.insert.includes(ins[1].toLowerCase()) && ins[2].split(',').map(c => c.trim().toLowerCase()).includes('client_id');
  const up = /^update (\w+) set (.+?) where (.+)$/i.exec(s);
  if (!up || !allow.update.includes(up[1].toLowerCase())) return false;
  const where = up[3];
  return !/\bor\b/i.test(where)
    && /\b(id|item_id) ?(= ?\d+|in ?\( ?\d+(?: ?, ?\d+)* ?\))(?!\w)/i.test(where)
    && /\bclient_id ?= ?\d+(?!\w)/i.test(where);
}

export function remoteWrites(cmd) {
  const text = cmd.replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2\s*(?=\n|$)/g, '');
  const re = /\bd1\s+execute\s+([\w-]+)/g;
  for (let m; (m = re.exec(text));) {
    const db = m[1];
    const words = shellWords(text, m.index + m[0].length);
    if (!words) {   // unreadable quoting: fall back to the old test on the rest of the line
      if (!/preview/i.test(db) && /--remote\b/.test(text.slice(m.index)) && WRITE_SQL.test(text.slice(m.index))) return writeAsk(db);
      continue;
    }
    if (/preview/i.test(db) || !words.includes('--remote')) continue;
    if (words.some(w => w === '--file' || w.startsWith('--file='))) return writeAsk(db);
    const i = words.findIndex(w => w === '--command' || w.startsWith('--command='));
    const sql = i < 0 ? '' : words[i].startsWith('--command=') ? words[i].slice(10) : words[i + 1] ?? '';
    const allowed = BELL_CLEARS[db];
    const statements = sqlStatements(sql);
    const narrowOne = statements.length === 1 && narrowWrite(db, statements[0]);
    if (statements.some(st => WRITE_SQL.test(st) && !(allowed && allowed.test(st)) && !narrowOne)) return writeAsk(db);
  }
  return null;
}
// The real databases a Bash command writes to remotely (no "preview" in the name), bell clears and narrow writes
// included, for the after-the-write check. A --file, or a line it can't read, counts as a write.
export function prodWrites(cmd) {
  const text = cmd.replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2\s*(?=\n|$)/g, '');
  const out = new Set();
  const re = /\bd1\s+execute\s+([\w-]+)/g;
  for (let m; (m = re.exec(text));) {
    const db = m[1];
    if (/preview/i.test(db)) continue;
    const words = shellWords(text, m.index + m[0].length);
    if (!words) { if (/--remote\b/.test(text.slice(m.index)) && WRITE_SQL.test(text.slice(m.index))) out.add(db); continue; }
    if (!words.includes('--remote')) continue;
    if (words.some(w => w === '--file' || w.startsWith('--file='))) { out.add(db); continue; }
    const i = words.findIndex(w => w === '--command' || w.startsWith('--command='));
    const sql = i < 0 ? '' : words[i].startsWith('--command=') ? words[i].slice(10) : words[i + 1] ?? '';
    if (sqlStatements(sql).some(st => WRITE_SQL.test(st))) out.add(db);
  }
  return [...out];
}

// Rows changed, summed over every result wrangler printed ("changes": N in --json output; the meta table otherwise).
// Unreadable output counts as more than MAX_ROWS, so a write we can't measure still alerts.
export function rowsChanged(response) {
  const text = typeof response === 'string' ? response : [response?.stdout, response?.output, response?.stderr].filter(Boolean).join('\n') || JSON.stringify(response ?? '');
  const counts = [...text.matchAll(/"changes"\s*:\s*(\d+)/g)].map(m => Number(m[1]));
  if (counts.length) return counts.reduce((a, b) => a + b, 0);
  if (/error/i.test(text)) return 0;   // the write failed: nothing changed
  return MAX_ROWS + 1;
}

// Log line (no SQL, no record text) and, over the limit, a Mac notification. Best effort: never blocks the session.
function recordWrite({ dbs, rows }) {
  try {
    const dir = join(homedir(), '.claude', 'logs');
    mkdirSync(dir, { recursive: true });
    appendFileSync(join(dir, 'prod-writes.log'), `${new Date().toISOString()}\t${dbs.join(',')}\t${rows} rows\t${process.cwd()}\n`);
  } catch {}
  if (rows > MAX_ROWS && process.platform === 'darwin') {
    // Name the session's folder: several sessions run at once and the alert must say which one wrote.
    const safe = t => String(t).replace(/[^\w ,.-]/g, '');
    const where = safe(basename(process.cwd()));
    const msg = `${rows} rows changed in ${safe(dbs.join(', '))}. Check the ${where} session.`;
    // terminal-notifier (brew) makes a click bring Terminal forward. osascript is the fallback, but macOS
    // credits its notifications to Script Editor, so clicking one opens an empty Script Editor window.
    try {
      execFileSync('terminal-notifier', ['-title', 'Production write', '-subtitle', where, '-message', msg, '-sound', 'Basso', '-activate', 'com.apple.Terminal', '-group', 'prod-write'], { timeout: 3000, stdio: 'ignore', env: { ...process.env, PATH: `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH ?? ''}` } });
    } catch {
      try { execFileSync('osascript', ['-e', `display notification "${msg}" with title "Production write" subtitle "${where}" sound name "Basso"`], { timeout: 3000, stdio: 'ignore' }); } catch {}
    }
  }
}

const writeAsk = db => `Production database "${db}" (no "preview" in its name holds real data): this command looks like a write. Look at the target first; production hub data is real.`;

// The words of one simple command from position i, unquoted the way the shell does, up to an unquoted ; & | ) or
// newline. Null when a quote never closes.
export function shellWords(text, i) {
  const words = [];
  let word = null;
  for (; i < text.length; i++) {
    const c = text[i];
    if (c === "'") {
      const end = text.indexOf("'", i + 1);
      if (end < 0) return null;
      word = (word ?? '') + text.slice(i + 1, end); i = end;
    } else if (c === '"') {
      let j = i + 1, out = '';
      for (; j < text.length && text[j] !== '"'; j++) {
        if (text[j] === '\\' && '"\\$`\n'.includes(text[j + 1])) out += text[++j];
        else out += text[j];
      }
      if (j >= text.length) return null;
      word = (word ?? '') + out; i = j;
    } else if (c === '\\') {
      word = (word ?? '') + (text[i + 1] ?? ''); i++;
    } else if (/[;&|)\n]/.test(c)) break;
    else if (/\s/.test(c)) { if (word !== null) words.push(word); word = null; }
    else word = (word ?? '') + c;
  }
  if (word !== null) words.push(word);
  return words;
}

// SQL statements split at ; outside single-quoted strings ('' is a quote inside one).
export function sqlStatements(sql) {
  const out = [];
  let cur = '', quoted = false;
  for (const c of sql) {
    if (c === "'") quoted = !quoted;
    if (c === ';' && !quoted) { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out.map(s => s.trim()).filter(Boolean);
}

export function commandsIn(cmd) {
  const noHeredocs = cmd.replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2\s*(?=\n|$)/g, '');
  const inner = [];
  noHeredocs.replace(/\b(?:ba|z)?sh\s+-c\s+(['"])([\s\S]*?)\1/g, (_, q, body) => { inner.push(body); return ''; });
  noHeredocs.replace(/\$\(([^()]*)\)|`([^`]*)`/g, (_, a, b) => { inner.push(a ?? b); return ''; });
  const parts = noHeredocs.split(/&&|\|\||;|\||&|\n|\(|\)/).map(p => p.trim()).filter(Boolean);
  return [...parts, ...inner.flatMap(commandsIn)];
}

// The branch a git checkout/switch moves to, or null when it only restores files or creates a new branch.
export function branchSwitch(sub, args, dir, exists = existsSync) {
  if (args.includes('--')) return null;
  const flags = args.filter(a => a.startsWith('-') && a !== '-');
  const pos = args.filter(a => !a.startsWith('-') || a === '-');
  const creates = sub === 'checkout' ? ['-b', '-B', '--orphan', '-p', '--patch'] : ['-c', '-C', '--create', '--force-create', '--orphan'];
  if (flags.some(f => creates.includes(f) || creates.some(c => c.startsWith('--') && f.startsWith(c + '=')))) return null;
  if (pos.length !== 1) return null;                      // checkout <ref> <paths> restores files; none is a no-op
  if (sub === 'checkout' && pos[0] !== '-' && exists(join(dir, pos[0]))) return null;   // checkout <file> restores it
  return pos[0] === '-' ? 'the previous branch' : pos[0];
}

// The git checkout holding dir: its top folder, and whether it is the main checkout (.git is a folder) rather than a
// linked worktree (.git is a file). Null outside git.
function repoOf(dir) {
  for (let p = dir; ; p = dirname(p)) {
    const g = join(p, '.git');
    if (existsSync(g)) { try { return { top: p, primary: statSync(g).isDirectory() }; } catch { return null; } }
    if (p === dirname(p)) return null;
  }
}

// Tracked files changed (untracked files don't move with a branch switch). Unknown counts as clean: no opinion.
function isDirty(top) {
  try { return execFileSync('git', ['-C', top, 'status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }).trim() !== ''; }
  catch { return false; }
}

// The parent folder whose wrangler.json would win over dir's own wrangler.jsonc/.toml, or null.
export function configTrap(dir, exists = existsSync) {
  if (!exists(join(dir, 'wrangler.jsonc')) && !exists(join(dir, 'wrangler.toml'))) return null;
  if (exists(join(dir, 'wrangler.json'))) return null;
  for (let p = dirname(dir); p !== dirname(p); p = dirname(p)) if (exists(join(p, 'wrangler.json'))) return p;
  return null;
}

function isGmail(tool) { return /gmail/i.test(tool) || /^mcp__26ed443c-194c-4014-8e4a-1316a058ba83__/.test(tool); }
const deny = reason => ({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } });
const ask = reason => ({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: reason } });
const note = text => ({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: text } });

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('rule-gates.mjs')) {
  let input = {};
  // Fail closed: input we can't read blocks the tool (exit 2) instead of letting it through unchecked.
  try { input = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { console.error('rule-gates: could not read the hook input; blocked.'); process.exit(2); }
  const out = decide(input);
  if (out) process.stdout.write(JSON.stringify(out) + '\n');
}
