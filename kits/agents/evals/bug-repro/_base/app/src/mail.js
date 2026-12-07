// Emails one person of a client through Resend. The recipient is looked up by id inside the scope's client, and only
// if that client has agreed to emails (clients.send_email = 1), so a caller can't send to an address from a request
// or to another client's people. Sends only when ENVIRONMENT is production and never in local dev (APP_DEV), so
// staging, `npm run dev` and `npm run verify` never email anyone. Logs only the status, never the provider's error
// text (it can repeat the recipient). RESEND_API_KEY is a Worker secret: wrangler secret put.
import { forClient, CLIENT } from './db.js';

const PLAIN_ADDRESS = /^[^\s@<>,;:"'()\\]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;

// scope: the signed-in user, or { client_id } for a cron working through each client.
export async function emailUser(env, scope, recipientId, { subject, text }) {
  if (env.ENVIRONMENT !== 'production' || env.APP_DEV === '1') return { sent: false, reason: 'not production' };
  if (!env.RESEND_API_KEY) return { sent: false, reason: 'no key' };
  const to = await forClient(env, scope).first`SELECT u.email FROM users u JOIN clients c ON c.id = ${CLIENT} AND c.send_email = 1 WHERE u.client_id = ${CLIENT} AND u.id = ${recipientId}`;
  if (!to || !PLAIN_ADDRESS.test(to.email)) return { sent: false, reason: 'no such person, or client not set to send' };
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: env.MAIL_FROM, to: [to.email], subject: String(subject).replace(/[\r\n]+/g, ' ').slice(0, 200), text: String(text) }),
  });
  if (!res.ok) console.error('email_failed', res.status);
  return { sent: res.ok };
}
