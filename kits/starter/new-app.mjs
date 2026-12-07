#!/usr/bin/env node
// Starts a new client app from the template: copies kits/starter/template to a new folder, fills in the app's name,
// domain and client, copies in the current hard checks, and runs `git init`. Nothing is deployed or created in
// Cloudflare; CLAUDE.md in the new app lists those first-time steps.
//
//   node kits/starter/new-app.mjs ~/Projects/UEP/scheduler --name uep-scheduler --domain scheduler.example.org --client "Up ENDing Parkinson's"
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync, statSync, copyFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const KIT = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : undefined; };
const dest = args[0] && !args[0].startsWith('--') ? resolve(args[0].replace(/^~(?=\/)/, process.env.HOME)) : null;
const name = opt('name'), domain = opt('domain'), client = opt('client');

const fail = msg => { console.error('new-app: ' + msg); process.exit(1); };
if (!dest || !name || !domain || !client) fail('usage: new-app.mjs <folder> --name <worker-name> --domain <host> --client "<Client name>"');
if (!/^[a-z][a-z0-9-]{1,40}[a-z0-9]$/.test(name)) fail('--name: lowercase letters, digits and dashes (it becomes the Worker and database name)');
if (!/^(?=.{4,200}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(domain)) fail('--domain: a hostname such as scheduler.example.org');
if (!/^[^<>"`\\\r\n]{2,80}$/.test(client) || client.includes('__')) fail('--client: 2 to 80 characters, no quotes, angle brackets or new lines');
if (existsSync(dest) && readdirSync(dest).length) fail(`${dest} already exists and is not empty`);
if (/\/Google ?Drive|\/My Drive\//i.test(dest)) fail('code never goes in Google Drive (sync breaks git); use ~/Projects/<Client>');
// Inside another git work tree (this public PositiveTribes repo above all) the app's client code would be committed there.
let probe = dest; while (!existsSync(probe)) probe = dirname(probe);
let top = null; try { top = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: probe, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { /* not in a repo: good */ }
if (top) fail(`${dest} is inside the git repo ${top}; give each app its own folder, such as ~/Projects/<Client>/<app>`);

cpSync(join(KIT, 'template'), dest, { recursive: true });
copyFileSync(join(KIT, '..', 'checks', 'checks.mjs'), join(dest, 'scripts', 'checks.mjs'));

const TEXT = /\.(m?js|jsonc?|md|sql|ya?ml|html|css|txt)$|(^|\/)\.gitignore$/;
const fill = s => s.replaceAll('__APP__', name).replaceAll('__DOMAIN__', domain).replaceAll('__CLIENT__', client);
(function walk(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (TEXT.test(p)) writeFileSync(p, fill(readFileSync(p, 'utf8')));
  }
})(dest);

// The page title and heading are HTML: the client name is checked above to hold no markup.
execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dest });
console.log(`Created ${dest}

Next:
  cd ${dest}
  npm install && npm test && npm run check && npm run verify
  git add -A && git commit -m "Start from the Positive Tribes starter"   (package-lock.json included: CI uses npm ci)
Then the first-time setup at the end of its CLAUDE.md (databases, Access apps, migrations), and
docs/requirements.md from PositiveTribes/kits/requirements.md once the Opportunity is Closed Won.`);
