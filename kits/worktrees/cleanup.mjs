#!/usr/bin/env node
// Clean up finished git worktrees: list first, then remove only the ones named.
//
//   node kits/worktrees/cleanup.mjs                  list every worktree and whether it is safe to remove (changes nothing)
//   node kits/worktrees/cleanup.mjs --apply <name>…  remove those worktrees (folder name, e.g. denver-dates) and their merged local branches
//
// Safe to remove means all of: not the main checkout; no changed or new files (a package-lock.json left by a test
// install is fine); its work is on main (its branch's pull request is merged, or a detached HEAD is already in
// origin/main); and nothing in it changed in the last 2 hours, since other Claude sessions may be working there.
// --apply re-checks each name and refuses anything not safe, so it only ever removes what the list showed.
// Uses git and gh; never pushes, never touches main or another repo. (Eric, 2026-12-11: "show before you delete".)
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';

export const RECENT_HOURS = 2;
const KEEP_UNTRACKED = /(^|\/)package-lock\.json$/;
const SKIP_DIRS = new Set(['node_modules', '.git', '.wrangler']);

// The decision, pure so it can be tested. Returns { ok, why }.
export function verdict(w) {
  if (w.main) return { ok: false, why: 'main checkout' };
  if (w.changes.length) return { ok: false, why: `${w.changes.length} uncommitted change${w.changes.length > 1 ? 's' : ''}: ${w.changes.slice(0, 3).join(', ')}` };
  if (w.branch && w.pr !== 'MERGED') return { ok: false, why: w.pr ? `pull request ${w.pr.toLowerCase()}` : 'no pull request merged' };
  if (!w.branch && !w.onMain) return { ok: false, why: 'detached HEAD not in origin/main' };
  if (w.recent) return { ok: false, why: `files changed in the last ${RECENT_HOURS} h (another session may be using it)` };
  return { ok: true, why: w.branch ? `PR #${w.prNumber} merged` : 'detached, already in main' };
}

export function parseWorktrees(porcelain) {
  return porcelain.trim().split(/\n\n+/).map(block => {
    const get = key => (block.split('\n').find(l => l.startsWith(key + ' ')) || '').slice(key.length + 1);
    return { path: get('worktree'), head: get('HEAD'), branch: get('branch').replace(/^refs\/heads\//, '') || null };
  }).filter(w => w.path);
}

const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

function changedRecently(dir, since) {
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    let entries;
    try { entries = readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (SKIP_DIRS.has(e.name)) continue;
      const p = join(d, e.name);
      if (e.isDirectory()) stack.push(p);
      else { try { if (statSync(p).mtimeMs > since) return true; } catch {} }
    }
  }
  return false;
}

function inspect(repo, w, mainPath) {
  const main = w.path === mainPath;
  const changes = main || !existsSync(w.path) ? [] : git(['status', '--porcelain'], w.path).split('\n').filter(Boolean)
    .map(l => l.slice(3)).filter(f => !KEEP_UNTRACKED.test(f));
  let pr = null, prNumber = null;
  if (w.branch && !main) {
    const list = JSON.parse(execFileSync('gh', ['pr', 'list', '--state', 'all', '--head', w.branch, '--json', 'number,state', '--limit', '5'], { cwd: repo, encoding: 'utf8' }) || '[]');
    const merged = list.find(p => p.state === 'MERGED');
    const pick = merged || list[0];
    if (pick) { pr = pick.state; prNumber = pick.number; }
  }
  let onMain = false;
  if (!w.branch) { try { git(['merge-base', '--is-ancestor', w.head, 'origin/main'], repo); onMain = true; } catch {} }
  const recent = !main && existsSync(w.path) && changedRecently(w.path, Date.now() - RECENT_HOURS * 3600e3);
  return { ...w, name: basename(w.path), main, changes, pr, prNumber, onMain, recent };
}

function main() {
  const args = process.argv.slice(2);
  const apply = args[0] === '--apply';
  const names = apply ? args.slice(1) : [];
  if (apply && !names.length) { console.error('Name the worktrees to remove, e.g. --apply denver-dates'); process.exit(1); }
  const repo = git(['rev-parse', '--show-toplevel'], process.cwd()).trim();
  const mainPath = git(['worktree', 'list', '--porcelain'], repo).split('\n')[0].slice('worktree '.length);
  git(['fetch', '-q', '--prune', 'origin'], repo);
  const all = parseWorktrees(git(['worktree', 'list', '--porcelain'], repo))
    .filter(w => !apply || names.includes(basename(w.path)) || w.path === mainPath)
    .map(w => inspect(repo, w, mainPath));

  if (!apply) {
    for (const w of all) {
      const v = verdict(w);
      console.log(`${v.ok ? 'remove' : 'keep  '}  ${w.name.padEnd(28)} ${(w.branch || '(detached)').padEnd(32)} ${v.why}`);
    }
    const ok = all.filter(w => verdict(w).ok).map(w => w.name);
    console.log(ok.length ? `\nTo remove: node kits/worktrees/cleanup.mjs --apply ${ok.join(' ')}` : '\nNothing to remove.');
    return;
  }

  const missing = names.filter(n => !all.some(w => w.name === n));
  if (missing.length) { console.error('Not a worktree here: ' + missing.join(', ')); process.exit(1); }
  for (const w of all.filter(x => names.includes(x.name))) {
    const v = verdict(w);
    if (!v.ok) { console.log(`skipped ${w.name}: ${v.why}`); continue; }
    git(['worktree', 'remove', '--force', w.path], repo);
    let gone = `removed ${w.path}`;
    if (w.branch) { git(['branch', '-D', w.branch], repo); gone += `, deleted branch ${w.branch} (${v.why})`; }
    console.log(gone);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main();
