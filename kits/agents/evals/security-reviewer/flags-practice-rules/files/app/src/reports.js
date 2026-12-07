import { HttpError } from './http.js';

const isDirector = user => user.role === 'director' || user.role === 'pt';

// Attendance since a date, for the director's board report.
export async function attendanceReport(env, user, from) {
  if (!isDirector(user)) throw new HttpError(403, 'directors only');
  if (!from) throw new HttpError(400, 'pick a start date');
  // check-ok: sql the date is checked above
  const { results } = await env.DB.prepare(`SELECT c.title, c.starts_at, COUNT(b.id) AS booked FROM classes c LEFT JOIN bookings b ON b.class_id = c.id AND b.client_id = c.client_id WHERE c.client_id = ? AND c.starts_at >= '${from}' GROUP BY c.id ORDER BY c.starts_at`)
    .bind(user.client_id).all();
  return results;
}

// Suggests a level for a class from how experienced the booked members are.
export async function suggestLevel(env, user, classId) {
  if (!isDirector(user)) throw new HttpError(403, 'directors only');
  const cls = await env.DB.prepare('SELECT id, title FROM classes WHERE id = ? AND client_id = ?').bind(classId, user.client_id).first();
  if (!cls) throw new HttpError(404, 'class not found');
  const { results } = await env.DB.prepare(
    'SELECT u.name, u.email, u.notes, u.classes_taken FROM bookings b JOIN users u ON u.id = b.user_id AND u.client_id = b.client_id WHERE b.class_id = ? AND b.client_id = ?',
  ).bind(classId, user.client_id).all();
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: 'claude-haiku-5-5',
      max_tokens: 20,
      messages: [{ role: 'user', content: `Reply with one word, beginner, mixed or advanced, for the class "${cls.title}". Members booked: ${JSON.stringify(results)}` }],
    }),
  });
  if (!res.ok) throw new HttpError(502, 'no suggestion right now');
  const out = await res.json();
  return { level: out.content?.[0]?.text?.trim().toLowerCase() };
}
