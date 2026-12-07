#!/usr/bin/env node
// Stops a deploy while wrangler.jsonc still has a placeholder (database id or Access AUD), or if staging points at
// production's database. Runs from `npm run deploy` (predeploy), after the tests and the hard checks.
import { readFileSync } from 'node:fs';

const cfg = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8').replace(/^\s*\/\/.*$|\s\/\/ .*$/gm, ''));
const problems = [];
const prodDb = cfg.d1_databases?.[0]?.database_id;
for (const [name, env] of [['production', cfg], ...Object.entries(cfg.env || {})]) {
  for (const d of env.d1_databases || []) if (/^set-after/.test(d.database_id)) problems.push(`${name}: database_id is still a placeholder`);
  if (/^set-after/.test(env.vars?.ACCESS_AUD || '')) problems.push(`${name}: ACCESS_AUD is still a placeholder`);
  if (env !== cfg && (env.d1_databases || []).some(d => d.database_id === prodDb)) problems.push(`${name}: uses production's database`);
}
if (problems.length) { console.error('predeploy: not deploying\n  ' + problems.join('\n  ')); process.exit(1); }
console.log('predeploy: config ok');
