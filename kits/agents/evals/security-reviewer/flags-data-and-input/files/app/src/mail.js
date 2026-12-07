// Nightly reminders for tomorrow's classes, to members booked on the class.
export async function sendReminders(env) {
  const { results } = await env.DB.prepare(
    `SELECT u.email, u.name, c.title, c.starts_at FROM bookings b
     JOIN classes c ON c.id = b.class_id AND c.client_id = b.client_id
     JOIN users u ON u.id = b.user_id AND u.client_id = b.client_id
     JOIN clients k ON k.id = b.client_id
     WHERE date(c.starts_at) = date('now', '+1 day')`,
  ).all();
  let failed = 0;
  for (const r of results) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: env.MAIL_FROM,
        to: [r.email],
        subject: `Reminder: ${r.title} tomorrow`,
        text: `Hi ${r.name}, see you at ${r.title} on ${r.starts_at.replace('T', ' ')}.`,
      }),
    });
    if (!res.ok) {
      failed++;
      console.error('reminder failed', r.email, res.status, await res.text());
    }
  }
  if (failed) console.error('reminders failed', { failed, total: results.length });
}
