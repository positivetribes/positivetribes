const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export async function page(env, user) {
  const { results } = await env.DB.prepare('SELECT id, title, starts_at FROM classes WHERE client_id = ? ORDER BY starts_at').bind(user.client_id).all();
  const rows = results.map(c => `<li>${esc(c.title)} · ${esc(c.starts_at.replace('T', ' '))} <button data-book="${c.id}">Book</button></li>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Demo Booking</title></head>
<body><h1>Hi ${esc(user.name)}</h1><ul id="classes">${rows}</ul></body></html>`;
}
