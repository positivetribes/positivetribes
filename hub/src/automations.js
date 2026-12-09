// Today's Automations line (kits/automations/README.md): is everything that runs by itself still running?
// Two sources, either optional: the hub's own jobs (job_runs, src/jobs.js) and every Healthchecks.io check, read with
// a read-only API key (HC_READ_KEY: it can see check names and statuses only; it can't pause, change or delete one).
// Only names, states and times are returned. A broken read never hides Today.
import { loadJobStates } from './jobs.js';

const HC_API = 'https://healthchecks.io/api/v3/checks/';
const CACHE_MS = 5 * 60e3;
let cache = null;   // { at, checks, error }: one Healthchecks read per Worker instance every 5 minutes at most

// Pure: Healthchecks' answer reduced to what Today shows. up/grace/new/started count as fine; down is a problem;
// paused is shown but not counted (it was stopped on purpose).
export function readChecks(body) {
  const list = Array.isArray(body?.checks) ? body.checks : [];
  return list.slice(0, 100).map(c => ({
    name: String(c.name || c.slug || 'Unnamed check').slice(0, 80),
    status: ['up', 'down', 'grace', 'paused', 'new', 'started'].includes(c.status) ? c.status : 'unknown',
    lastPing: typeof c.last_ping === 'string' ? c.last_ping.slice(0, 32) : null
  }));
}

export async function healthchecks(env, now = Date.now(), fetcher = fetch) {
  const key = String(env.HC_READ_KEY || '').trim();
  if (!key) return { checks: [], error: 'not set up' };
  if (cache && now - cache.at < CACHE_MS) return cache;
  try {
    const res = await fetcher(HC_API, { headers: { 'X-Api-Key': key }, signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    cache = { at: now, checks: readChecks(await res.json()), error: '' };
  } catch (error) {
    // Keep the last good list, marked stale, rather than blanking the line.
    cache = { at: now, checks: cache?.checks || [], error: error.name === 'TimeoutError' ? 'timed out' : String(error.message).slice(0, 60) };
  }
  return cache;
}
export const resetHealthchecksCache = () => { cache = null; };

export async function automationsOverview(env, now = Date.now(), fetcher = fetch) {
  const [jobs, hc] = await Promise.all([
    env.ADMIN_DB ? loadJobStates(env.ADMIN_DB, now).catch(error => { console.error('automations_jobs_failed', error.message); return null; }) : null,
    healthchecks(env, now, fetcher)
  ]);
  const badJobs = (jobs || []).filter(j => j.state === 'late' || j.state === 'failing');
  const badChecks = hc.checks.filter(c => c.status === 'down');
  return {
    jobs: jobs || [],
    jobsError: jobs ? '' : 'could not be read',
    checks: hc.checks,
    checksError: hc.error,
    problems: badJobs.length + badChecks.length,
    total: (jobs || []).length + hc.checks.filter(c => c.status !== 'paused').length
  };
}
