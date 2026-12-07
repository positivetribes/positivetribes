// Proves each rule fires on its pattern, ignores old lines, and accepts a written check-ok. Builds a throwaway git repo
// in the system temp folder; no network. Run: node --test kits/checks/checks.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const CHECKS = join(dirname(fileURLToPath(import.meta.url)), 'checks.mjs');
// Strings built in pieces so this file itself never trips the whole-repo rules.
const KEY = 'sk-' + 'ant-' + 'a'.repeat(30);
const STAR = "'Access-Control-" + "Allow-Origin', '*'";
const PREP = 'db.' + 'prepare(';
const HTTP = 'http' + '://';
const ERR = 'error' + '.message';

function repo(oldFiles, newFiles) {
  const dir = mkdtempSync(join(tmpdir(), 'checks-test-'));
  const g = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'ignore' });
  const write = files => { for (const [f, t] of Object.entries(files)) { mkdirSync(join(dir, dirname(f)), { recursive: true }); writeFileSync(join(dir, f), t); } };
  g('init', '-q', '-b', 'main'); g('config', 'user.email', 'ci@example.org'); g('config', 'user.name', 'ci');
  write({ 'README.md': 'x\n', ...oldFiles }); g('add', '-A'); g('commit', '-qm', 'base'); g('branch', 'base');
  write(newFiles); g('add', '-A'); g('commit', '-qm', 'change');
  const r = spawnSync('node', [CHECKS, '--base', 'base'], { cwd: dir, encoding: 'utf8' });
  rmSync(dir, { recursive: true, force: true });
  return { code: r.status, out: r.stdout + r.stderr };
}
const fails = (r, rule) => { assert.equal(r.code, 1, r.out); assert.match(r.out, new RegExp(`✗ ${rule}:`)); };
const passes = r => assert.equal(r.code, 0, r.out);

test('clean change passes', () => passes(repo({}, { 'src/a.js': "db.prepare('SELECT 1 WHERE id = ?').bind(id);\n" })));

test('secret anywhere fails, even in old code', () => fails(repo({ 'src/k.js': `const k = '${KEY}';\n` }, { 'src/b.js': 'ok\n' }), 'secret'));
test('tracked .dev.vars fails', () => fails(repo({}, { 'w/.dev.vars': 'X=1\n' }), 'secret-file'));
test('open CORS fails', () => fails(repo({}, { 'src/c.js': `h.set(${STAR});\n` }), 'cors'));
test('unpinned action fails, SHA passes', () => {
  fails(repo({}, { '.github/workflows/a.yml': 'steps:\n  - uses: actions/checkout@v4\n' }), 'action-pin');
  passes(repo({}, { '.github/workflows/a.yml': `steps:\n  - uses: actions/checkout@${'a'.repeat(40)} # v4\n` }));
});

test('new SQL with ${} fails; check-ok passes; old SQL is left alone', () => {
  fails(repo({}, { 'src/s.js': PREP + '`SELECT * FROM t WHERE id = ${id}`);\n' }), 'sql');
  passes(repo({}, { 'src/s.js': '// check-ok: sql table name from the TABLES allowlist\n' + PREP + '`SELECT * FROM ${table}`);\n' }));
  passes(repo({ 'src/s.js': PREP + '`SELECT * FROM t WHERE id = ${id}`);\n' }, { 'src/other.js': 'ok\n' }));
});
test('multi-line SQL template is caught', () => fails(repo({}, { 'src/s.js': PREP + '`\n  SELECT *\n  WHERE x = ${x}\n`);\n' }), 'sql'));

test('http link fails; localhost and https pass', () => {
  fails(repo({}, { 'doc.md': 'See ' + HTTP + 'positivetribes.org\n' }), 'http');
  passes(repo({}, { 'doc.md': 'See https://positivetribes.org and ' + HTTP + 'localhost:8787\n' }));
});

test('real-looking email or phone fails; example.org and 555 numbers pass', () => {
  fails(repo({}, { 'notes.md': 'Call jane' + '@' + 'realclient.com\n' }), 'personal-data');
  fails(repo({}, { 'notes.md': 'Phone 303-' + '861-' + '4422\n' }), 'personal-data');
  passes(repo({}, { 'notes.md': 'pat@example.org, 303-555-0100\n' }));
  fails(repo({}, { 'notes.md': 'Write to info' + '@' + 'realclient.com\n' }), 'personal-data');
  passes(repo({}, { 'notes.md': 'From noreply' + '@' + 'realclient.com and info@positivetribes.org\n' }));
});

test('UTC day in hub code fails, elsewhere passes', () => {
  fails(repo({}, { 'hub/src/x.js': PREP + "\"SELECT * FROM t WHERE day = date('now')\");\n" }), 'utc-day');
  fails(repo({}, { 'hub/public/x.js': 'const day = row.created_at.slice(0, 10);\n' }), 'utc-day');
  passes(repo({}, { 'other/x.js': "q(\"date('now')\");\n" }));
});

test('error text logged on a send path fails', () => fails(repo({}, { 'src/mail.js': "console.error('send failed', " + ERR + ");\n" }), 'error-text'));
