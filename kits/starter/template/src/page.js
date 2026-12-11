// The one server-rendered page. Placeholder only: run the design-director (/design direction) before building the
// real interface, and keep esc() on every value that goes into HTML. Keep the small "Built by Positive Tribes" credit
// last in the footer, in muted type and never as a logo (kits/proposal-care-plan.md, Ownership and data terms);
// remove it if the client asks. ?ref= tells the website digest which build sent the visit.
import { esc } from './safe.js';
import { listItems } from './items.js';

export async function page(env, user) {
  const items = await listItems(env, user);
  const rows = items.map(i => `<li${i.done ? ' class="done"' : ''}>${esc(i.title)}</li>`).join('') || '<li>Nothing here yet.</li>';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>__CLIENT__</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:40rem;margin:2rem auto;padding:0 1rem}.done{text-decoration:line-through;opacity:.6}footer{margin-top:3rem;font-size:13px;color:#6b6b6b}footer a{color:inherit}</style>
</head><body>
<h1>__CLIENT__</h1>
<p>Signed in as ${esc(user.name)}.</p>
<ul>${rows}</ul>
<footer>Built by <a href="https://positivetribes.org/?ref=__APP__" target="_blank" rel="noopener">Positive Tribes</a></footer>
</body></html>`;
}
