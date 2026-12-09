import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide } from './rule-gates.mjs';

const G = 'mcp__claude_ai_Gmail__create_draft';
const kind = out => out?.hookSpecificOutput?.permissionDecision || (out?.hookSpecificOutput?.additionalContext ? 'note' : null);
const pre = (tool_name, tool_input) => decide({ hook_event_name: 'PreToolUse', tool_name, tool_input });
const bash = command => kind(pre('Bash', { command }));

test('gmail: signature required on create and reply, not on update', () => {
  assert.equal(kind(pre(G, { body: 'Hi', includeSignature: true })), null);
  assert.equal(kind(pre(G, { body: 'Hi' })), 'deny');
  assert.equal(kind(pre('mcp__claude_ai_Gmail__reply', { body: 'Hi' })), 'deny');
  assert.equal(kind(pre('mcp__claude_ai_Gmail__update_draft', { draftId: 'x', body: 'Hi' })), null);
  assert.equal(kind(pre('mcp__26ed443c-194c-4014-8e4a-1316a058ba83__create_draft', { body: 'Hi' })), 'deny');
});
test('gmail: http and google redirect links refused, localhost fine', () => {
  // check-ok: http the gate must refuse an http:// link, so the test has to contain one
  assert.equal(kind(pre(G, { htmlBody: '<a href="http://x.org">x</a>', includeSignature: true })), 'deny');
  assert.equal(kind(pre(G, { body: 'https://www.google.com/url?q=https://x.org', includeSignature: true })), 'deny');
  assert.equal(kind(pre(G, { body: 'run http://localhost:8787', includeSignature: true })), null);
});
test('gmail: other servers with create_draft untouched', () => {
  assert.equal(kind(pre('mcp__claude_ai_Claude_Docs__create_draft', {})), null);
});
test('salesforce: no second Email: Task', () => {
  const T = 'mcp__claude_ai_Salesforce_Prod_Edit__createSobjectRecord';
  assert.equal(kind(pre(T, { 'sobject-name': 'Task', body: { Subject: 'Email: Proposal' } })), 'deny');
  assert.equal(kind(pre(T, { 'sobject-name': 'Task', body: { Subject: 'Follow up: proposal' } })), null);
  assert.equal(kind(pre(T, { 'sobject-name': 'Note', body: { Title: 'Email: x' } })), null);
});
test('bash: production writes, deploys and secrets ask; reads and previews pass', () => {
  assert.equal(bash('npx wrangler d1 execute hub-db --remote --command "UPDATE clients SET x=1"'), 'ask');
  assert.equal(bash('npx wrangler d1 execute hub-db --remote --file m.sql'), 'ask');
  assert.equal(bash('npx wrangler d1 execute hub-db --remote --command "SELECT id FROM clients LIMIT 5"'), null);
  assert.equal(bash('npx wrangler d1 execute hub-db-preview --remote --command "DELETE FROM x"'), null);
  assert.equal(bash('npx wrangler d1 execute hub-db --local --command "DELETE FROM x"'), null);
  assert.equal(bash('cd hub && npm run deploy'), 'ask');
  assert.equal(bash('npx wrangler deploy'), 'ask');
  assert.equal(bash('npx wrangler deployments list'), null);
  assert.equal(bash('npx wrangler secret put HC_PING_URL'), 'ask');
  assert.equal(bash('npx wrangler d1 migrations apply hub-db --remote'), 'ask');
  assert.equal(bash('git status && npm test'), null);
});
test('docs: proposal edits get a proposal-checker note', () => {
  const D = 'mcp__claude_ai_Google_Docs__update_doc';
  assert.equal(kind(decide({ hook_event_name: 'PostToolUse', tool_name: D, tool_input: { requests: [{ insertText: { text: 'Proposal for X' } }] } })), 'note');
  assert.equal(kind(decide({ hook_event_name: 'PostToolUse', tool_name: D, tool_input: { requests: [{ insertText: { text: 'Notes' } }] } })), null);
});
test('bash: text that only mentions wrangler passes', () => {
  assert.equal(bash('grep -n "wrangler deploy" README.md'), null);
  assert.equal(bash('echo npx wrangler secret put X'), null);
  assert.equal(bash('CLOUDFLARE_ACCOUNT_ID=1 npx wrangler deploy'), 'ask');
  assert.equal(bash('cd hub && npm run migrate'), 'ask');
});
test('gmail: notes to ourselves may skip the signature; a client in cc may not', () => {
  assert.equal(kind(pre(G, { to: ['eric@positivetribes.org'], body: 'Triage', includeSignature: false })), null);
  assert.equal(kind(pre(G, { to: ['eric@positivetribes.org'], cc: ['someone@example.org'], body: 'x' })), 'deny');
  assert.equal(kind(pre('mcp__claude_ai_Gmail__reply', { messageId: 'm', body: 'x' })), 'deny');
});
test('bash: common ways around the gate are caught (security review 2026-12-08)', () => {
  for (const c of ['npm --prefix hub run deploy', 'npm run-script deploy', 'npx -y wrangler deploy', 'npx --yes wrangler@4 deploy',
    'npm exec wrangler deploy', 'node_modules/.bin/wrangler deploy', 'env X=1 npx wrangler deploy', 'yes | npx wrangler deploy',
    'cd hub & npx wrangler deploy', 'bash -c "npx wrangler deploy"', 'echo $(npx wrangler deploy)', 'npx wrangler delete',
    'npx wrangler r2 object delete tribe-backups/x', 'npx wrangler kv key put --binding X k v', 'npx wrangler d1 delete hub-db',
    'npx wrangler rollback', 'sudo npx wrangler secret put X']) assert.equal(bash(c), 'ask', c);
});
test('bash: heredoc text and read-only wrangler pass', () => {
  assert.equal(bash("git commit -F - <<'EOF'\nnpm run deploy\nwrangler deploy\nEOF"), null);
  assert.equal(bash('npx wrangler tail tribe-hub'), null);
  assert.equal(bash('npx wrangler d1 execute hub-db --remote --command "SELECT 1"'), null);
  assert.equal(bash('cat <<EOF > x.md\nRun npx wrangler deploy later\nEOF\nnpm test'), null);
});
test('gmail: string recipients and links in any field', () => {
  assert.equal(kind(pre(G, { to: 'eric@positivetribes.org', body: 'x' })), null);
  assert.equal(kind(pre(G, { includeSignature: true, html: '<a href="http://x.org">x</a>' })), 'deny'); // check-ok: http the gate must refuse it
});
test('bash: lowercase SQL deletes on previews or local databases still pass', () => {
  assert.equal(bash('npx wrangler d1 execute hub-db-preview --remote --command "delete from x"'), null);
  assert.equal(bash('npx wrangler d1 execute hub-db --local --command "delete from x"'), null);
  assert.equal(bash('npx wrangler d1 execute hub-db --remote --command "delete from x"'), 'ask');
});
