// Small helpers that keep the standing rules easy to follow: escape output, size-check input before reading it,
// log without personal data.
import { HttpError } from './http.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Reads a JSON body of at most `max` bytes. Rejects on content-length before reading, then checks the real size.
export async function readJson(request, max = 16 * 1024) {
  if (!/^application\/json\b/.test(request.headers.get('content-type') || '')) throw new HttpError(415, 'send JSON');
  const length = Number(request.headers.get('content-length'));
  if (!length || length > max) throw new HttpError(413, 'request too large');
  const text = await request.text();
  if (new TextEncoder().encode(text).length > max) throw new HttpError(413, 'request too large');
  try { return JSON.parse(text); } catch { throw new HttpError(400, 'invalid JSON'); }
}

// Reads an upload of an allowed type and size, checking its first bytes too. Returns { bytes, type, ext }.
const SIGNATURES = { 'image/jpeg': [[0xff, 0xd8, 0xff], 'jpg'], 'image/png': [[0x89, 0x50, 0x4e, 0x47], 'png'], 'application/pdf': [[0x25, 0x50, 0x44, 0x46], 'pdf'] };
export async function readUpload(request, { types = ['image/jpeg', 'image/png'], max = 2 * 1024 * 1024 } = {}) {
  const type = (request.headers.get('content-type') || '').split(';')[0].trim();
  if (!types.includes(type) || !SIGNATURES[type]) throw new HttpError(415, 'file type not allowed');
  const length = Number(request.headers.get('content-length'));
  if (!length || length > max) throw new HttpError(413, 'file too large');
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > max) throw new HttpError(413, 'file too large');
  const [magic, ext] = SIGNATURES[type];
  if (!magic.every((b, i) => bytes[i] === b)) throw new HttpError(415, 'file does not match its type');
  return { bytes, type, ext };
}

// Same-origin check for state changes (stops cross-site form posts even if the Access cookie is sent cross-site).
export function sameOrigin(request, url) {
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) throw new HttpError(403, 'cross-site request refused');
  const site = request.headers.get('Sec-Fetch-Site');
  if (site && !['same-origin', 'none'].includes(site)) throw new HttpError(403, 'cross-site request refused');
}

// Logs where and what kind of error, never its message (it can carry an address or a phone number).
export const logError = (where, error) => console.error(where, error?.name || 'Error', error?.status || error?.code || '');
