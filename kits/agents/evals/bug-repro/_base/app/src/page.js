// The one server-rendered page. Placeholder only: run the design-director (/design direction) before building the
// real interface, and keep esc() on every value that goes into HTML.
import { esc } from './safe.js';
import { listItems } from './items.js';

export async function page(env, user) {
  const items = await listItems(env, user);
  const rows = items.map(i => `<li${i.done ? ' class="done"' : ''}>${esc(i.title)}</li>`).join('') || '<li>Nothing here yet.</li>';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Demo Climbing Co</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:40rem;margin:2rem auto;padding:0 1rem}.done{text-decoration:line-through;opacity:.6}</style>
</head><body>
<h1>Demo Climbing Co</h1>
<p>Signed in as ${esc(user.name)}.</p>
<ul>${rows}</ul>
</body></html>`;
}
