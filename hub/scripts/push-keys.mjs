// Makes the VAPID key pair for phone alerts (src/push.js). The private key goes to stdout for piping straight into
// `wrangler secret put VAPID_PRIVATE_KEY`, never to the screen; the public key goes to stderr for wrangler.jsonc.
//   node scripts/push-keys.mjs | npx wrangler -c wrangler.jsonc secret put VAPID_PRIVATE_KEY
// Making new keys turns off every device's alerts: each has to tap "Turn on for this device" again.
if (process.stdout.isTTY) { console.error('Pipe this into wrangler secret put VAPID_PRIVATE_KEY; it will not print the private key.'); process.exit(1); }
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
const pub = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('base64url');
process.stderr.write(`\nVAPID_PUBLIC_KEY (put this in wrangler.jsonc vars): ${pub}\n\n`);
process.stdout.write((await crypto.subtle.exportKey('jwk', pair.privateKey)).d);
