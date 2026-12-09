// Every scheduled job the hub runs records each run in `job_runs` (ADMIN_DB, created at runtime), so no job fails
// silently (kits/automations/README.md). Each hourly run then pings one Healthchecks.io check, "Hub jobs": a plain ping
// when every job is on time, `/fail` naming the late or failing jobs otherwise. If the hub's crons stop altogether,
// no ping arrives and Healthchecks alerts on its own. Rows hold job names, times, counts and an error kind
// (the error's class name, never its message, which can carry record data). No client data.

// maxHours: how long after its last good run a job counts as late (its interval plus slack).
// fix: what the job depends on, shown on Today as the next step when it fails with a sign-in error.
export const JOBS = {
  'push-alerts': { label: 'Phone alerts', maxHours: 1, fix: 'the VAPID keys (VAPID_PRIVATE_KEY secret, VAPID_PUBLIC_KEY var)' },
  'support-watch': { label: 'Support watch', maxHours: 3, fix: 'the Salesforce sign-in (SF_CLIENT_ID / SF_CLIENT_SECRET) or the ALERT_MAIL email binding' },
  'client-mail-instant': { label: 'Client emails (instant)', maxHours: 3, fix: 'Cloudflare Email Sending for positivetribes.org (CLIENT_MAIL / ALERT_MAIL bindings)' },
  'client-mail-retry': { label: 'Client Monday summary retry', maxHours: 3, fix: 'Cloudflare Email Sending for positivetribes.org (CLIENT_MAIL / ALERT_MAIL bindings)' },
  'testing-windows': { label: 'Testing windows check', maxHours: 26, fix: 'the Salesforce sign-in (SF_CLIENT_ID / SF_CLIENT_SECRET): it writes Tasks' },
  'feedback': { label: 'Client feedback asks', maxHours: 26, fix: 'the Salesforce sign-in (SF_CLIENT_ID / SF_CLIENT_SECRET): it writes Tasks' },
  'email-filing': { label: 'Email filing check', maxHours: 26, fix: 'the Salesforce sign-in (SF_CLIENT_ID / SF_CLIENT_SECRET)' },
  'patch': { label: 'Patch triage', maxHours: 26, fix: 'the Anthropic key (ANTHROPIC_API_KEY) and the Patch workspace spend limit' },
  'web-digest': { label: 'Website digest', maxHours: 7 * 24 + 6, fix: 'CF_ANALYTICS_TOKEN or the Salesforce sign-in' },
  'map-digest': { label: 'Project digest', maxHours: 7 * 24 + 6, fix: 'the Salesforce sign-in (it reads Task status)' },
  'client-mail-digest': { label: 'Client Monday summaries', maxHours: 7 * 24 + 6, fix: 'Cloudflare Email Sending for positivetribes.org (CLIENT_MAIL / ALERT_MAIL bindings)' }
};
// The daily sync is a cloud routine, not a hub job: watched through its own sync_runs rows.
export const SYNC = { name: 'daily-sync', label: 'Daily sync (Claude routine)', maxHours: 36, fix: "run the cloud scheduled task 'Command center daily sync' and read its last run" };

export async function ensureJobsTable(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS job_runs (name TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
    last_ok_at TEXT, last_fail_at TEXT, last_error TEXT NOT NULL DEFAULT '', runs INTEGER NOT NULL DEFAULT 0,
    fails INTEGER NOT NULL DEFAULT 0)`).run();
}

// The error's kind only: its class name, or an HTTP status when the error carries one. Never the message.
export const errorKind = error => String(error?.status ? `HTTP ${Number(error.status) || '?'}` : error?.name || 'Error').replace(/[^\w .-]/g, '').slice(0, 40) || 'Error';

async function record(db, name, ok, error) {
  try {
    await ensureJobsTable(db);
    await db.prepare(ok
      ? `INSERT INTO job_runs (name, last_ok_at, runs) VALUES (?, strftime('%Y-%m-%dT%H:%M:%SZ','now'), 1)
         ON CONFLICT(name) DO UPDATE SET last_ok_at = strftime('%Y-%m-%dT%H:%M:%SZ','now'), runs = runs + 1`
      : `INSERT INTO job_runs (name, last_fail_at, last_error, runs, fails) VALUES (?, strftime('%Y-%m-%dT%H:%M:%SZ','now'), ?, 1, 1)
         ON CONFLICT(name) DO UPDATE SET last_fail_at = strftime('%Y-%m-%dT%H:%M:%SZ','now'), last_error = excluded.last_error, runs = runs + 1, fails = fails + 1`
    ).bind(...(ok ? [name] : [name, errorKind(error)])).run();
  } catch (e) {
    console.error('job_record_failed', name, errorKind(e));
  }
}

// Runs one job and records how it went. Logs like the jobs did before (`<name>` / `<name>_failed`); never throws.
// A job that catches its own failure ({ jobFailed: true }, web and map digests) or reports per-item errors counts as failed.
export async function runJob(env, name, fn, log = r => r) {
  try {
    const result = await fn();
    // Failed too: a job that caught its own failure (jobFailed), or one whose run had per-item errors or failures.
    const soft = !!(result && typeof result === 'object' && (result.jobFailed === true
      || (Array.isArray(result.errors) && result.errors.length > 0) || (typeof result.failed === 'number' && result.failed > 0)));
    const shown = log(result);   // undefined: nothing worth a log line this run
    if (shown !== undefined) console.log(name.replace(/-/g, '_'), typeof shown === 'string' ? shown : JSON.stringify(shown));
    if (env.ADMIN_DB) await record(env.ADMIN_DB, name, !soft, soft ? { name: 'ReportedError' } : null);
    return result;
  } catch (error) {
    // The error's kind only: a send's error message can repeat a recipient's address (lesson 2026-12-06).
    console.error(name.replace(/-/g, '_') + '_failed', errorKind(error));
    if (env.ADMIN_DB) await record(env.ADMIN_DB, name, false, error);
    return null;
  }
}

// Pure: each job's state at `now`. ok, late (no good run within maxHours of the last one, or since it was first
// expected), failing (its latest run failed), or waiting (never run, still inside its first window).
export function jobStates(rows, now = Date.now(), lastSyncAt = undefined) {
  const byName = new Map((rows || []).map(r => [r.name, r]));
  // Stored as 2026-12-08T12:00:00Z (strftime) or 2026-12-08 12:00:00 (CURRENT_TIMESTAMP): both UTC.
  const ms = s => (s ? Date.parse(/Z$/.test(s) ? s : String(s).replace(' ', 'T') + 'Z') : NaN);
  const state = (name, label, maxHours, row, fix) => {
    const ok = ms(row?.last_ok_at), fail = ms(row?.last_fail_at);
    const since = Number.isFinite(ok) ? ok : Number.isFinite(ms(row?.created_at)) ? ms(row.created_at) : now;
    const st = Number.isFinite(fail) && !(ok >= fail) ? 'failing'
      : now - since > maxHours * 3600e3 ? 'late'
      : Number.isFinite(ok) ? 'ok' : 'waiting';
    return { name, label, state: st, lastOk: row?.last_ok_at || null, error: st === 'failing' ? row?.last_error || '' : '', fix: fix || '' };
  };
  const out = Object.entries(JOBS).map(([name, j]) => state(name, j.label, j.maxHours, byName.get(name), j.fix));
  if (lastSyncAt !== undefined) out.push(state(SYNC.name, SYNC.label, SYNC.maxHours, { last_ok_at: lastSyncAt, created_at: null }, SYNC.fix));
  return out;
}

export async function loadJobStates(db, now = Date.now()) {
  await ensureJobsTable(db);
  // Seed a row per known job, so a job that never runs at all turns late instead of waiting forever.
  await db.batch(Object.keys(JOBS).map(name => db.prepare('INSERT OR IGNORE INTO job_runs (name) VALUES (?)').bind(name)));
  const { results } = await db.prepare('SELECT name, created_at, last_ok_at, last_fail_at, last_error FROM job_runs').all();
  const sync = await db.prepare('SELECT ran_at FROM sync_runs ORDER BY id DESC LIMIT 1').first().catch(() => null);
  return jobStates(results, now, sync ? sync.ran_at : null);
}

// After the hourly run: one ping to Healthchecks. Only with the HC_PING_HUB secret (production only; never in .dev.vars).
export async function pingHubJobs(env, now = Date.now(), fetcher = fetch) {
  const url = String(env.HC_PING_HUB || '').trim();
  if (!env.ADMIN_DB || !url) return { pinged: false, reason: 'no ping URL' };
  // Set but not a ping URL: say so (never the value), or the ping just stops with no trace (2026-12-08).
  if (!/^https:\/\/hc-ping\.com\/[\w-]+(\/[\w-]+)?$/.test(url)) {
    console.warn('hc_ping_hub_invalid: HC_PING_HUB is set but is not an https://hc-ping.com/<id> URL');
    return { pinged: false, reason: 'bad ping URL' };
  }
  const states = await loadJobStates(env.ADMIN_DB, now);
  const bad = states.filter(s => s.state === 'late' || s.state === 'failing');
  const body = bad.map(s => `${s.name}: ${s.state}${s.error ? ' (' + s.error + ')' : ''}`).join('; ').slice(0, 500);
  const res = await fetcher(bad.length ? url + '/fail' : url, { method: 'POST', body: body || 'all on time', signal: AbortSignal.timeout(10000) });
  // Rejected (such as a wrong or deleted check id): the HTTP status only.
  if (!res.ok) console.warn('hc_ping_hub_rejected', res.status);
  return { pinged: res.ok, bad: bad.length };
}
