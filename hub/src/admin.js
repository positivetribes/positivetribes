// The command center (/api/admin/*): Positive Tribes' own view of every client's past, present and future, and
// Eric's home page in the hub. Salesforce stays the system of record and is read live. ADMIN_DB (D1) holds Eric's own
// notes, next steps, links and the activity a daily Claude routine posts from Gmail, Calendar and Fathom.
// index.js decides who gets here: a signed-in pt user ({ email }) or the sync routine's service token ({ service }).

import { salesforceToken, soql, quote, sf as sfRequest } from './salesforce.js';
import { windowEnd } from './dates.js';
import { TIERS, BOOST, COURTESY_MANY, planFor, ensureGrants, ledgerOf, balanceOf, careRequests, todayUtc, monthOf, addYearsMonths } from './care.js';
// One error class for the whole Worker, so a check that fails inside a shared helper (triage.js) answers 4xx here too.
import { InputError } from './triage.js';
import { CARD_QUIET } from './boards.js';
import { changesSince, stateOf, stateSpan } from './itemstate.js';
import { addBusinessHours, dayMT, formatMT, parseUtc, SUPPORT } from './businesshours.js';
import { patchAdmin, patchInbox, aiCost } from './patch.js';
import { replyAdmin } from './reply.js';
import { estimateAdmin, estimateLists, donatedTotals, donatedRows } from './estimates.js';
import { webAdmin, latestWebDigest } from './web.js';
import { timelineAdmin } from './timeline.js';
import { requirementsAdmin } from './requirements.js';
import { decisionsAdmin, taskKey } from './decisions.js';
import { loadMap } from './map.js';
import { runMapDigest, latestMapDigest } from './mapdigest.js';
import { feedbackOverview } from './feedback.js';
import { emailFilingOverview } from './emailfix.js';
import { automationsOverview } from './automations.js';
import { pocUsage } from './pocusage.js';
import { PLAYBOOK } from './playbook-data.js';
import { pushAdmin } from './push.js';

const OWN_ACCOUNT = 'Positive Tribes';
const TIME_ZONE = 'America/Denver';
const STALE_DAYS = 21, WINDOW_DAYS = 14, LEAD_STALE_DAYS = 7;
const ACTIVITY_KINDS = ['email', 'meeting', 'calendar'];
const STEP_STATUSES = ['open', 'done', 'dismissed'];
// Shared mail providers say nothing about which client a message is from, so only exact addresses match them.
const GENERIC_DOMAINS = ['gmail.com', 'googlemail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com', 'me.com', 'aol.com', 'live.com', 'msn.com', 'comcast.net', 'proton.me', 'protonmail.com'];

const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex' } });


function text(value, max, { required = false, label = 'Text', multiline = false } = {}) {
  if (value != null && typeof value !== 'string') throw new InputError(`${label} must be text.`);
  const result = (value || '').trim();
  if (required && !result) throw new InputError(`${label} is required.`);
  if (result.length > max) throw new InputError(`${label} must be at most ${max} characters.`);
  if ((multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/ : /[\x00-\x1f\x7f]/).test(result)) throw new InputError(`${label} contains characters that are not allowed.`);
  return result;
}

const accountIdOf = value => {
  if (typeof value !== 'string' || !/^001[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/.test(value)) throw new InputError('Choose a client.');
  return value;
};
const dateOf = (value, label = 'Date') => {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || isNaN(Date.parse(value))) throw new InputError(`${label} must look like 2026-11-04.`);
  return value;
};
const timeOf = value => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.test(value) || isNaN(Date.parse(value))) throw new InputError('occurred_at must be an ISO date or time.');
  return value.length === 10 ? value : new Date(value).toISOString();
};
// Only web links, so nothing typed or synced can become a javascript: link on the page.
const urlOf = (value, label = 'Link') => {
  const result = text(value, 1000, { label });
  if (!result) return '';
  let parsed;
  try { parsed = new URL(result); } catch { throw new InputError(`${label} must be a full web address.`); }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new InputError(`${label} must start with https://.`);
  return parsed.href;
};
const list = (value, max, each) => {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > max) throw new InputError(`Send a list of at most ${max}.`);
  return value.map(each);
};

async function body(request) {
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) throw new InputError('Send JSON.', 415);
  let result;
  try { result = await request.json(); } catch { throw new InputError('Invalid JSON.'); }
  if (!result || typeof result !== 'object' || Array.isArray(result)) throw new InputError('Expected an object.');
  return result;
}

// ---- D1 ----

// Once per isolate per database: running these on every request costs CPU the free plan does not have.
// Only a finished setup is remembered. A pending promise shared between requests hangs every later request when the
// request that started it is cancelled (Workers cancels that request's database calls), so each request runs the setup
// until one of them finishes it.
const schemaDone = new WeakSet();
async function ensureSchema(db) {
  if (schemaDone.has(db)) return;
  {
    await db.batch([
      db.prepare("CREATE TABLE IF NOT EXISTS client_meta (account_id TEXT PRIMARY KEY, links_json TEXT NOT NULL DEFAULT '[]', match_json TEXT NOT NULL DEFAULT '{}', pinned INTEGER NOT NULL DEFAULT 0 CHECK(pinned IN (0,1)), hidden INTEGER NOT NULL DEFAULT 0 CHECK(hidden IN (0,1)))"),
      db.prepare("CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY AUTOINCREMENT, account_id TEXT NOT NULL, body TEXT NOT NULL, created_by TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')))"),
      db.prepare("CREATE TABLE IF NOT EXISTS next_steps (id INTEGER PRIMARY KEY AUTOINCREMENT, account_id TEXT NOT NULL, title TEXT NOT NULL, due_date TEXT, status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','done','dismissed')), source TEXT NOT NULL DEFAULT 'you' CHECK(source IN ('you','claude')), external_id TEXT UNIQUE, done_at TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')), sf_task_id TEXT, owner TEXT NOT NULL DEFAULT '')"),
      db.prepare("CREATE TABLE IF NOT EXISTS activity (id INTEGER PRIMARY KEY AUTOINCREMENT, account_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('email','meeting','calendar')), occurred_at TEXT NOT NULL, title TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '', external_id TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')))"),
      db.prepare("CREATE TABLE IF NOT EXISTS backlog_cleared (backlog TEXT NOT NULL, event_id INTEGER NOT NULL, cleared_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')), PRIMARY KEY (backlog, event_id))"),
      db.prepare("CREATE TABLE IF NOT EXISTS sync_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, ran_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')), added INTEGER NOT NULL, updated INTEGER NOT NULL, removed INTEGER NOT NULL, steps INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '')"),
      db.prepare('CREATE INDEX IF NOT EXISTS notes_account ON notes(account_id)'),
      db.prepare('CREATE INDEX IF NOT EXISTS steps_account ON next_steps(account_id)'),
      db.prepare('CREATE INDEX IF NOT EXISTS activity_account ON activity(account_id, occurred_at)')
    ]);
    // Databases made before steps synced with Salesforce Tasks gain the two columns once.
    const columns = (await db.prepare('PRAGMA table_info(next_steps)').all()).results.map(c => c.name);
    const added = [['sf_task_id', 'ALTER TABLE next_steps ADD COLUMN sf_task_id TEXT'], ['owner', "ALTER TABLE next_steps ADD COLUMN owner TEXT NOT NULL DEFAULT ''"]];
    for (const [name, sql] of added) {
      // Two requests can both find the column missing; the second one's "duplicate column" error is harmless.
      if (!columns.includes(name)) await db.prepare(sql).run().catch(error => { if (!/duplicate column/i.test(error.message)) throw error; });
    }
    await db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS steps_sf_task ON next_steps(sf_task_id)').run();
  }
  schemaDone.add(db);
}

const parse = (value, fallback) => { try { return JSON.parse(value); } catch { return fallback; } };
const metaRow = row => ({ links: parse(row?.links_json, []), match: parse(row?.match_json, {}), pinned: !!row?.pinned, hidden: !!row?.hidden });

// ---- Salesforce ----

const salesforceReady = env => !!(env.SF_DOMAIN && env.SF_CLIENT_ID && env.SF_CLIENT_SECRET);
let tokenCache = { at: 0, auth: null };
async function salesforce(env) {
  if (tokenCache.auth && Date.now() - tokenCache.at < 30 * 60e3) return tokenCache.auth;
  tokenCache = { at: Date.now(), auth: await salesforceToken(env) };
  return tokenCache.auth;
}
const sfLink = (env, object, id) => env.SF_DOMAIN.replace(/\/$/, '') + '/lightning/r/' + object + '/' + id + '/view';
const taskLink = (env, step) => env?.SF_DOMAIN && /^00T/.test(step.sf_task_id || '') ? sfLink(env, 'Task', step.sf_task_id) : undefined;
const records = async (auth, q) => (await soql(auth, q)).records;

// Status of the Salesforce Tasks that dependencies point at, so a closed Task clears its blocker (Map step 2).
// Reads only those Ids (checked against the Task Id shape when stored), cached for a minute. null when Salesforce is
// not set up or fails: those blockers then show Check, as before, and nothing else breaks.
let taskStatusCache = { at: 0, key: '', data: null };
export async function taskStatus(env) {
  if (!salesforceReady(env) || !env.DB) return null;
  const ids = (await env.DB.prepare(`SELECT blocker_ref AS id FROM dependencies WHERE blocker_kind = 'sf_task'
    UNION SELECT blocked_ref FROM dependencies WHERE blocked_kind = 'sf_task'`).all()).results.map(r => r.id).filter(id => /^00T[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?$/.test(id));
  if (!ids.length) return new Map();
  const key = ids.join(',');
  if (taskStatusCache.key === key && Date.now() - taskStatusCache.at < 60e3) return taskStatusCache.data;
  try {
    const auth = await salesforce(env), out = new Map();
    for (let i = 0; i < ids.length; i += 100) {
      for (const t of await records(auth, 'SELECT Id, IsClosed, ActivityDate FROM Task WHERE Id IN (' + ids.slice(i, i + 100).map(quote).join(',') + ')')) {
        out.set(taskKey(t.Id), { closed: Boolean(t.IsClosed), due: t.ActivityDate || null });
      }
    }
    taskStatusCache = { at: Date.now(), key, data: out };
    return out;
  } catch (error) {
    console.error('task status: salesforce', error.message);
    return null;
  }
}

let overviewCache = { at: 0, data: null };
// Inviting another Salesforce user to an event adds a child copy owned by them (IsChild), so only originals are read.
async function salesforceOverview(env, refresh) {
  if (!refresh && overviewCache.data && Date.now() - overviewCache.at < 60e3) return overviewCache.data;
  const auth = await salesforce(env);
  const [accounts, tasks, events, cases, leads] = await Promise.all([
    records(auth, 'SELECT Id, Name, Type, Website, (SELECT Id, Name, StageName, CloseDate, NextStep, IsClosed, IsWon FROM Opportunities ORDER BY CloseDate) FROM Account WHERE IsPersonAccount = false AND Name != ' + quote(OWN_ACCOUNT) + ' ORDER BY Name LIMIT 200'),
    records(auth, 'SELECT Id, Subject, ActivityDate, CreatedDate, CompletedDateTime, IsClosed, AccountId, OwnerId, Owner.Name, Who.Name FROM Task WHERE AccountId != null AND (IsClosed = false OR CreatedDate = LAST_N_DAYS:60) ORDER BY IsClosed, CreatedDate DESC LIMIT 400'),
    records(auth, 'SELECT Id, Subject, StartDateTime, IsAllDayEvent, ActivityDate, AccountId FROM Event WHERE AccountId != null AND IsChild = false AND (ActivityDate = LAST_N_DAYS:60 OR ActivityDate = NEXT_N_DAYS:30) ORDER BY ActivityDate LIMIT 300'),
    records(auth, 'SELECT Id, CaseNumber, Subject, Status, Priority, CreatedDate, AccountId FROM Case WHERE IsClosed = false ORDER BY CreatedDate DESC LIMIT 100'),
    records(auth, "SELECT Id, Name, Company, Status, Rating, LeadSource, CreatedDate, LastActivityDate, (SELECT Id FROM Tasks WHERE IsClosed = false LIMIT 1) FROM Lead WHERE IsConverted = false AND (Rating = null OR Rating != 'Cold') ORDER BY CreatedDate DESC LIMIT 50")
  ]);
  overviewCache = { at: Date.now(), data: { accounts, tasks, events, cases, leads } };
  return overviewCache.data;
}

async function salesforceClient(env, accountId) {
  const auth = await salesforce(env);
  const id = quote(accountId);
  const [accounts, tasks, events, cases, contacts, history] = await Promise.all([
    records(auth, 'SELECT Id, Name, Type, Website, Description, (SELECT Id, Name, StageName, CloseDate, NextStep, IsClosed, IsWon FROM Opportunities ORDER BY CloseDate) FROM Account WHERE Id = ' + id),
    records(auth, 'SELECT Id, Subject, ActivityDate, CreatedDate, CompletedDateTime, IsClosed, AccountId, OwnerId, Owner.Name, Who.Name FROM Task WHERE AccountId = ' + id + ' ORDER BY IsClosed, CreatedDate DESC LIMIT 300'),
    records(auth, 'SELECT Id, Subject, StartDateTime, IsAllDayEvent, ActivityDate, AccountId FROM Event WHERE AccountId = ' + id + ' AND IsChild = false ORDER BY ActivityDate DESC LIMIT 200'),
    records(auth, 'SELECT Id, CaseNumber, Subject, Status, Priority, CreatedDate, ClosedDate, IsClosed, AccountId FROM Case WHERE AccountId = ' + id + ' ORDER BY CreatedDate DESC LIMIT 100'),
    records(auth, 'SELECT Id, Name, Title, Email, Phone FROM Contact WHERE AccountId = ' + id + ' ORDER BY Name LIMIT 100'),
    records(auth, "SELECT OpportunityId, Opportunity.Name, OldValue, NewValue, CreatedDate FROM OpportunityFieldHistory WHERE Field = 'StageName' AND Opportunity.AccountId = " + id + ' ORDER BY CreatedDate DESC LIMIT 100')
  ]);
  if (!accounts.length) throw new InputError('That client is not in Salesforce.', 404);
  return { account: accounts[0], tasks, events, cases, contacts, history };
}

// ---- Building the views (pure, so tests can check the rules) ----

export function localDay(value, timeZone = TIME_ZONE) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value));
}
export const addDays = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400e3).toISOString().slice(0, 10);

// Every dated thing about a client becomes one timeline item: { day, at, type, title, detail, accountId, url, source, open, ... }.
function salesforceItems(env, { tasks = [], events = [], cases = [], history = [], accounts = [] }, linked = new Set()) {
  const items = [];
  // Salesforce logs one email as one Task per recipient Contact, so Tasks for the same email (same account, subject and
  // logged time) become one item that names everyone it went to.
  const emails = new Map();
  for (const t of tasks) {
    // A Task that is also a next step shows once, as the step.
    if (linked.has(t.Id)) continue;
    // A finished Task sits on the day it was done, not its due date, so one finished early never looks upcoming.
    const at = t.IsClosed ? (t.CompletedDateTime || t.ActivityDate || t.CreatedDate) : (t.ActivityDate || null);
    if (!at) continue;
    const email = /^email:/i.test(t.Subject || '');
    const who = t.Who?.Name || '';
    const key = email && [t.AccountId, t.Subject, t.CreatedDate].join('|');
    const same = key && emails.get(key);
    if (same) {
      if (who && !same.to.includes(who)) { same.to.push(who); same.item.detail = 'To ' + same.to.join(', '); }
      continue;
    }
    const item = { type: email ? 'email' : 'task', at, title: (t.Subject || 'Task').replace(/^email:\s*/i, ''), accountId: t.AccountId, url: sfLink(env, 'Task', t.Id), source: 'salesforce', open: !t.IsClosed, id: t.Id };
    if (email) {
      if (who) item.detail = 'To ' + who;
      emails.set(key, { item, to: who ? [who] : [] });
    }
    items.push(item);
  }
  for (const e of events) items.push({ type: 'meeting', at: e.IsAllDayEvent ? e.ActivityDate : (e.StartDateTime || e.ActivityDate), title: e.Subject || 'Event', accountId: e.AccountId, url: sfLink(env, 'Event', e.Id), source: 'salesforce', id: e.Id });
  for (const c of cases) items.push({ type: 'case', at: c.CreatedDate, title: `Case ${c.CaseNumber}: ${c.Subject || ''}`.trim(), detail: [c.Status, c.Priority].filter(Boolean).join(' · '), accountId: c.AccountId, url: sfLink(env, 'Case', c.Id), source: 'salesforce', open: c.IsClosed !== true, id: c.Id });
  for (const h of history) items.push({ type: 'stage', at: h.CreatedDate, title: `${h.Opportunity?.Name || 'Opportunity'}: ${h.OldValue || '—'} → ${h.NewValue}`, url: sfLink(env, 'Opportunity', h.OpportunityId), source: 'salesforce' });
  for (const a of accounts) for (const o of a.Opportunities?.records || []) {
    if (!o.IsClosed && o.CloseDate) items.push({ type: 'close', at: o.CloseDate, title: o.Name, detail: 'Target close · ' + o.StageName, accountId: a.Id, url: sfLink(env, 'Opportunity', o.Id), source: 'salesforce', open: true, id: o.Id });
  }
  return items;
}

function localItems(env, { activity = [], notes = [], steps = [] }) {
  const items = [];
  for (const a of activity) items.push({ type: a.kind, at: a.occurred_at, title: a.title, detail: a.summary, accountId: a.account_id, url: a.url, source: 'sync', id: a.id });
  for (const n of notes) items.push({ type: 'note', at: n.created_at, title: n.body, accountId: n.account_id, source: 'you', id: n.id });
  for (const s of steps) {
    if (s.status === 'dismissed') continue;
    const at = s.status === 'done' ? s.done_at : s.due_date;
    if (!at) continue;
    items.push({ type: 'step', at, title: s.title, accountId: s.account_id, source: s.source, open: s.status === 'open', id: s.id, url: taskLink(env, s), detail: s.owner || undefined });
  }
  return items;
}

// The same meeting can arrive twice: as a Salesforce Event and as a synced calendar or meeting record. Same client, same
// title and same start time make it one item: the Salesforce one stays, and takes the synced one's summary.
const meetingKey = i => ['meeting', 'calendar'].includes(i.type) && i.accountId && i.at?.length > 10 && !isNaN(Date.parse(i.at)) ? [i.accountId, (i.title || '').trim().toLowerCase(), Math.floor(Date.parse(i.at) / 60e3)].join('|') : null;
function mergeMeetings(items) {
  const sfMeetings = new Map();
  for (const i of items) if (i.source === 'salesforce' && meetingKey(i)) sfMeetings.set(meetingKey(i), i);
  return items.filter(i => {
    const twin = i.source === 'sync' && sfMeetings.get(meetingKey(i));
    if (!twin) return true;
    if (i.detail && !twin.detail) twin.detail = i.detail;
    return false;
  });
}

const opportunityView = (env, o) => ({ id: o.Id, name: o.Name, stage: o.StageName, closeDate: o.CloseDate, nextStep: o.NextStep || '', open: !o.IsClosed, won: !!o.IsWon, url: sfLink(env, 'Opportunity', o.Id) });
const stepView = (env, s) => ({ id: s.id, accountId: s.account_id, title: s.title, dueDate: s.due_date, status: s.status, source: s.source, owner: s.owner || '', url: taskLink(env, s) || '' });
const linkedTasks = steps => new Set(steps.map(s => s.sf_task_id).filter(Boolean));
// Things that count as being in touch: anything that already happened except a target close date.
const isTouch = item => !['close', 'stage'].includes(item.type) && !(item.type === 'step' && item.open) && !(item.type === 'task' && item.open);

// "Now": Eric's ranking rules, highest first. A rule returns a score and a one-line why, or null when it does not apply.
// Customer satisfaction first (missed commitments, due today, a client waiting), then leads that fit (Salesforce Rating:
// Hot = fits and high priority, Warm = fits; Cold never reaches here), then revenue dates, then quiet clients.
const daysBetween = (from, to) => Math.round((Date.parse(to + 'T12:00:00Z') - Date.parse(from + 'T12:00:00Z')) / 86400e3);
function nowRule(i, today, now) {
  // A meeting that ended (started over an hour ago) no longer needs anything right now.
  if (i.type === 'meeting' && i.at?.length > 10 && Date.parse(i.at) < now - 3600e3) return null;
  const late = daysBetween(i.day, today);
  if (i.reason === 'Overdue step' || i.reason === 'Overdue Salesforce task') return { score: 100 + Math.min(late, 30), why: `Hard deadline missed ${late} day${late === 1 ? '' : 's'} ago` };
  if (i.type === 'meeting' && i.day === today) return { score: 95, why: 'Fixed time today' };
  if ((i.type === 'step' || i.type === 'task') && i.open && i.day === today) return { score: 90, why: 'Due today' };
  if (i.reason === 'Open support case') return { score: 80, why: 'A client is waiting on you' };
  if (i.type === 'lead') {
    if (i.rating === 'Hot') return { score: 78, why: 'Hot lead: fits Positive Tribes and is a high priority' };
    if (i.rating === 'Warm') return { score: 72, why: 'Warm lead: a good fit, follow up' };
    return { score: 66, why: 'Unrated lead: rate it in Salesforce (Hot, Warm or Cold)' };
  }
  if (i.reason === 'Past target close date') return { score: 62, why: 'Revenue: past its target close date' };
  if (i.type === 'close' && i.day >= today && daysBetween(today, i.day) <= 7) return { score: 55, why: `Revenue: closes ${daysBetween(today, i.day) === 0 ? 'today' : 'in ' + daysBetween(today, i.day) + ' days'}` };
  if (i.type === 'stale' && i.reason.includes('No next step')) return { score: 45, why: 'An active client with nothing queued, so it blocks progress' };
  if (i.type === 'stale') return { score: 30, why: 'An active client you have not touched lately' };
  return null;
}
export function rankNow(attention, upcoming, today, now = Date.now(), limit = 5) {
  const seen = new Set();
  return [...attention, ...upcoming]
    .map(i => ({ item: i, rule: nowRule(i, today, now) }))
    .filter(r => r.rule)
    .sort((a, b) => b.rule.score - a.rule.score || (a.item.day || '').localeCompare(b.item.day || '') || (a.item.title || '').localeCompare(b.item.title || ''))
    .filter(({ item }) => { const key = item.id ? item.type + item.id : item.type + item.title + item.accountId; return seen.has(key) ? false : (seen.add(key), true); })
    .slice(0, limit)
    .map(({ item, rule }) => ({ ...item, why: rule.why, score: rule.score }));
}

export function buildOverview(env, sf, local, today) {
  const meta = new Map(local.meta.map(m => [m.account_id, metaRow(m)]));
  const accounts = sf.accounts.filter(a => !meta.get(a.Id)?.hidden);
  const names = new Map(accounts.map(a => [a.Id, a.Name]));
  const items = mergeMeetings([...salesforceItems(env, { ...sf, accounts }, linkedTasks(local.steps)), ...localItems(env, local)])
    .filter(i => !i.accountId || names.has(i.accountId))
    .map(i => ({ ...i, day: localDay(i.at), client: names.get(i.accountId) || '' }));
  const soon = addDays(today, WINDOW_DAYS), since = addDays(today, -WINDOW_DAYS), staleBefore = addDays(today, -STALE_DAYS);

  const lastTouch = new Map();
  for (const i of items) if (isTouch(i) && i.day <= today && i.accountId && (lastTouch.get(i.accountId) || '') < i.day) lastTouch.set(i.accountId, i.day);
  const openSteps = local.steps.filter(s => s.status === 'open');

  const clients = accounts.map(a => {
    const opportunities = (a.Opportunities?.records || []).map(o => opportunityView(env, o));
    const steps = openSteps.filter(s => s.account_id === a.Id).sort((x, y) => (x.due_date || '9999').localeCompare(y.due_date || '9999'));
    const m = meta.get(a.Id) || metaRow(null);
    return {
      id: a.Id, name: a.Name, type: a.Type || '', website: a.Website || '', url: sfLink(env, 'Account', a.Id),
      opportunities, active: opportunities.some(o => o.open), lastTouch: lastTouch.get(a.Id) || null,
      nextStep: steps[0] ? stepView(env, steps[0]) : null, openSteps: steps.length, links: m.links, pinned: m.pinned
    };
  }).sort((x, y) => (y.pinned - x.pinned) || (y.active - x.active) || x.name.localeCompare(y.name));

  const attention = [];
  for (const i of items) {
    if (i.type === 'step' && i.open && i.day < today) attention.push({ reason: 'Overdue step', ...i });
    else if (i.type === 'task' && i.open && i.day < today) attention.push({ reason: 'Overdue Salesforce task', ...i });
    else if (i.type === 'close' && i.day < today) attention.push({ reason: 'Past target close date', ...i });
    else if (i.type === 'case' && i.open) attention.push({ reason: 'Open support case', ...i });
  }
  for (const c of clients) {
    if (!c.active) continue;
    // One entry per client, naming everything that is missing.
    const reasons = [];
    if (!c.lastTouch || c.lastTouch < staleBefore) reasons.push(c.lastTouch ? `No activity in ${STALE_DAYS}+ days` : 'No activity logged');
    if (!c.nextStep && !c.opportunities.some(o => o.open && o.nextStep)) reasons.push('No next step');
    if (reasons.length) attention.push({ reason: reasons.join(' · '), type: 'stale', title: c.name, accountId: c.id, day: c.lastTouch || '', url: c.url });
  }
  // A lead only needs attention when nobody has been in touch for a week (last logged activity, else the day it was created).
  for (const l of sf.leads) {
    const touched = l.LastActivityDate || localDay(l.CreatedDate), quiet = daysBetween(touched, today);
    // A lead with an open follow-up Task is planned, not forgotten: it leaves this list until the Task is closed.
    if (quiet < LEAD_STALE_DAYS || l.Tasks?.records?.length) continue;
    const age = `${quiet} days with no contact logged${l.LastActivityDate ? '' : ' since it came in'}`;
    attention.push({ reason: l.Rating ? `${l.Rating} lead` : 'Unrated lead', type: 'lead', rating: l.Rating || '', title: l.Company && l.Company !== '[not provided]' ? `${l.Name} (${l.Company})` : l.Name, detail: [age, l.LeadSource, l.Status, ].filter(Boolean).join(' · '), day: touched, url: sfLink(env, 'Lead', l.Id), leadId: l.Id, leadName: l.Name, source: 'salesforce' });
  }

  // Today's items sit under "Coming up" with the rest of the next two weeks; "Recent" ends yesterday.
  const upcoming = items.filter(i => i.day >= today && i.day <= soon && i.open !== false && !['note', 'stage', 'email'].includes(i.type)).sort((x, y) => x.day.localeCompare(y.day) || x.at.localeCompare(y.at));
  // Sorted by Eric's local day first: an evening item in Denver is already the next day in UTC.
  const recent = items.filter(i => isTouch(i) && i.day >= since && (i.day < today || ['note', 'email'].includes(i.type))).sort((x, y) => y.day.localeCompare(x.day) || y.at.localeCompare(x.at));
  return { today, clients, attention, upcoming, recent, now: rankNow(attention, upcoming, today) };
}

export function buildClient(env, sf, local, today) {
  const m = metaRow(local.meta);
  const account = sf.account;
  const items = mergeMeetings([...salesforceItems(env, { tasks: sf.tasks, events: sf.events, cases: sf.cases, history: sf.history, accounts: [account] }, linkedTasks(local.steps)), ...localItems(env, local)])
    .map(i => ({ ...i, day: localDay(i.at) }))
    .map(i => ({ ...i, future: i.open !== false && (i.day > today || (i.day === today && !['note', 'email', 'stage', 'case'].includes(i.type))) }))
    .sort((x, y) => y.at.localeCompare(x.at));
  return {
    today,
    client: {
      id: account.Id, name: account.Name, type: account.Type || '', website: account.Website || '', description: account.Description || '', url: sfLink(env, 'Account', account.Id),
      opportunities: (account.Opportunities?.records || []).map(o => opportunityView(env, o)),
      contacts: sf.contacts.map(c => ({ name: c.Name, title: c.Title || '', email: c.Email || '', phone: c.Phone || '', url: sfLink(env, 'Contact', c.Id) })),
      links: m.links, match: m.match, pinned: m.pinned, hidden: m.hidden
    },
    steps: local.steps.filter(s => s.status === 'open').map(s => stepView(env, s)).sort((x, y) => (x.dueDate || '9999').localeCompare(y.dueDate || '9999')),
    future: items.filter(i => i.future).reverse(),
    past: items.filter(i => !i.future)
  };
}

// What the sync routine needs to put each email, meeting or event with the right client.
export function buildMatch(accounts, contacts, meta) {
  const metaMap = new Map(meta.map(m => [m.account_id, metaRow(m)]));
  return accounts.filter(a => !metaMap.get(a.Id)?.hidden).map(a => {
    const extra = metaMap.get(a.Id)?.match || {};
    const emails = new Set((extra.emails || []).map(e => e.toLowerCase()));
    const domains = new Set((extra.domains || []).map(d => d.toLowerCase()));
    const people = [];
    for (const c of contacts.filter(c => c.AccountId === a.Id)) {
      people.push(c.Name);
      if (!c.Email) continue;
      const email = c.Email.toLowerCase(), domain = email.split('@')[1];
      emails.add(email);
      // A contact linked from another account brings their address, not their employer's whole domain.
      if (domain && c.IsDirect !== false && !GENERIC_DOMAINS.includes(domain)) domains.add(domain);
    }
    if (a.Website) {
      try { const host = new URL(/^https?:/i.test(a.Website) ? a.Website : 'https://' + a.Website).hostname.replace(/^www\./, ''); if (host) domains.add(host); } catch {}
    }
    return { accountId: a.Id, name: a.Name, people, emails: [...emails], domains: [...domains], keywords: extra.keywords || [] };
  });
}

// ---- Backlog inbox ----

// Every client lives in this hub's own database (env.DB); every add, edit and delete there is logged in events.
// The -hub keys keep hub event ids apart from the old backlogs' cleared ids. Links are in-app hash routes.
// hubBacklogs reads the list from the clients table, so a new hub client reaches the Inbox from day one (until
// 2026-11-24 this fixed list was the whole Inbox, and Wildlife for All, WHES and others never reached it).
// BACKLOGS is only the fallback when the hub database can't be read.
export const BACKLOGS = [
  { key: 'uep-hub', name: "Up ENDing Parkinson's", url: '#/uep/home', hub: 'uep', accountId: '001Pr00000yy8o9IAA' },
  { key: 'coyote-hub', name: 'Project Coyote', url: '#/coyote/home', hub: 'coyote', accountId: '001Pr00000yyAOXIA2' },
  { key: 'safe-hub', name: 'Sober AF', url: '#/safe/home', hub: 'safe', accountId: '001Pr00000yyXUuIAM' }
];
const workspaceOf = (backlogs, accountId) => backlogs.find(b => b.accountId === accountId)?.hub || null;
export async function hubBacklogs(env) {
  if (!env.DB) return BACKLOGS;
  try {
    const { results } = await env.DB.prepare("SELECT slug, name, salesforce_account_id FROM clients WHERE status != 'closed' ORDER BY id").all();
    return results.map(c => ({ key: c.slug + '-hub', name: c.name, url: '#/' + c.slug + '/home', hub: c.slug, accountId: c.salesforce_account_id || BACKLOGS.find(b => b.hub === c.slug)?.accountId || null }));
  } catch (error) {
    console.error('admin_backlogs_failed', error.message);
    return BACKLOGS;
  }
}
const INBOX_DAYS = 60;
// Eric's own edits are not news. Names are typed on the backlog page, so this matches the first word only.
export const ownNamesOf = env => (env.BACKLOG_OWN_NAMES || 'eric').toLowerCase().split(/[\s,]+/).filter(Boolean);
export const isOwn = (actor, own) => own.includes(String(actor || '').trim().split(/\s+/)[0].toLowerCase());

// A client whose events cannot be read just now never hides the others.
export async function backlogEvents(env, backlog, since) {
  const db = env.DB;
  if (!db) return { status: 'off', events: [] };
  try {
    const { results } = await db.prepare(
      `SELECT e.id, e.item_id, e.action, e.item_title, e.item_kind, e.detail, COALESCE(NULLIF(e.actor_name, ''), e.actor_email) AS actor, e.at, c.id AS cid,
              it.id AS it_id, it.legacy_id AS it_legacy, it.kind AS it_kind, it.status AS it_status, it.done AS it_done, (it.answer <> '') AS it_answered,
              it.tier AS it_tier, EXISTS (SELECT 1 FROM users pu2 WHERE pu2.role = 'pt' AND pu2.name = it.added_by) AS it_pt
       FROM events e JOIN clients c ON c.id = e.client_id
       LEFT JOIN items it ON it.id = e.item_id AND it.client_id = e.client_id AND e.item_kind IN ('question', 'change', 'problem', 'request')
       WHERE c.slug = ? AND e.at >= ?
         -- Positive Tribes' own changes, and what the database logs by itself (no email), are not news to Eric.
         AND e.actor_email != '' AND e.actor_email NOT IN (SELECT email FROM users WHERE role = 'pt')
       ORDER BY e.id`
    ).bind(backlog.hub, since).all();
    // What each item was and went to since then (src/itemstate.js), for the "Reported → Fixed, ready to retest" line.
    const states = results.length ? await changesSince(db, results[0].cid, since) : new Map();
    return { status: 'ok', events: results, states };
  } catch (error) {
    if (/no such table/i.test(error.message)) return { status: 'not_ready', events: [] };
    console.error('admin_backlog_failed', backlog.key, error.message);
    return { status: 'error', events: [] };
  }
}

// One row per backlog item: its latest unread event, carrying every unread event id so clearing the row clears them all.
export function buildInbox(backlogs, results, cleared, ownNames) {
  const done = new Set(cleared.map(c => c.backlog + ':' + c.event_id));
  const items = [];
  const summary = backlogs.map((b, n) => {
    const { status, events } = results[n];
    const rows = new Map();
    for (const e of events) {
      if (done.has(b.key + ':' + e.id) || isOwn(e.actor, ownNames)) continue;
      // Plan board ticks and moves fold into one row per client per Denver day; other card changes are a row per card.
      if (e.item_kind === 'card' && CARD_QUIET.includes(e.action)) {
        const key = 'cardday:' + dayMT(parseUtc(e.at)), was = rows.get(key);
        const count = { ...(was?.count || { card_done: 0, card_reopened: 0, card_moved: 0 }) };
        count[e.action]++;
        const titles = [...new Set([...(was?.titles || []), e.item_title])];
        const actors = [...new Set([...(was?.actors || []), e.actor])];
        rows.set(key, {
          backlog: b.key, client: b.name, accountId: b.accountId, itemId: 0, action: 'card_day', kind: 'card', count, titles, actors,
          title: 'Plan board', detail: titles.slice(0, 5).join(', ') + (titles.length > 5 ? ` and ${titles.length - 5} more` : ''),
          actor: actors.join(', '), at: e.at.replace(' ', 'T') + (e.at.endsWith('Z') ? '' : 'Z'), url: `#/${b.hub}/plan`,
          eventIds: [...was?.eventIds || [], e.id], added: false, answered: null
        });
        continue;
      }
      // Ideas, phases and plan cards have their own ids, so they never share a row with a backlog item of the same number.
      const key = (['idea', 'release', 'card'].includes(e.item_kind) ? e.item_kind : 'item') + ':' + e.item_id;
      const earlier = rows.get(key);
      rows.set(key, {
        backlog: b.key, client: b.name, accountId: b.accountId, itemId: e.item_id,
        action: e.action, kind: e.item_kind, title: e.item_title, detail: e.detail, actor: e.actor,
        at: e.at.replace(' ', 'T') + (e.at.endsWith('Z') ? '' : 'Z'),
        url: e.item_kind === 'idea' ? '#/command/ideas' : e.item_kind === 'card' ? `#/${b.hub}/plan` : e.action === 'deleted' || !e.item_id || e.item_kind === 'release' ? b.url : `#/${b.hub}/backlog/${e.item_id}`,
        eventIds: [...earlier?.eventIds || [], e.id],
        // The item's number, and what it was before the first event Eric hasn't seen and what it is now.
        // The item's number, and what this row's events changed it from and to (not Positive Tribes' own moves; those
        // show as "now ..." when the item has moved since).
        ...e.it_id ? { number: e.it_legacy || e.it_id, itemKind: e.it_kind, wish: e.it_kind === 'change' && e.it_tier !== 'must', ptRetests: Boolean(e.it_pt),
          state: stateSpan(results[n].states?.get(e.it_id), stateOf({ kind: e.it_kind, status: e.it_status, done: e.it_done, answered: e.it_answered }), [...earlier?.evs || [], { at: e.at, action: e.action }]) } : {},
        evs: [...earlier?.evs || [], { at: e.at, action: e.action }],
        // An item added and then changed before Eric looked still reads as new.
        added: earlier?.added || e.action === 'added',
        // A question answered (or marked answered) before Eric looked, with the answer's first words.
        answered: e.item_kind === 'question' && ['answered', 'done'].includes(e.action) ? { by: e.actor, text: e.action === 'answered' ? e.detail : earlier?.answered?.text || '' } : earlier?.answered || null
      });
    }
    items.push(...[...rows.values()].map(({ evs, ...row }) => row));
    return { key: b.key, name: b.name, url: b.url, hub: b.hub, accountId: b.accountId, status, unread: rows.size };
  });
  return { backlogs: summary, items: items.sort((x, y) => y.at.localeCompare(x.at)) };
}

// Suggested changes and test problems nobody at Positive Tribes has replied to yet, one row per item, for Today.
// Ranked: problems from a client in testing first (their sign-off clock is running), then other problems, then
// changes, each by tier (must, nice, idea) and then oldest first. `late` marks an item waiting 3+ business days.
const REPLY_TIER = { must: 0, nice: 1, idea: 2 };
function businessDaysSince(iso, now = Date.now()) {
  const start = Date.parse(String(iso).replace(' ', 'T') + 'Z');
  if (Number.isNaN(start)) return 0;
  let n = 0;
  for (let t = start + 864e5; t <= now; t += 864e5) { const d = new Date(t).getUTCDay(); if (d !== 0 && d !== 6) n++; }
  return n;
}
// Everything a client is waiting on a first reply for: changes and problems with no answer, and support requests not
// yet sized. Shared with the hourly support watch (src/supportwatch.js), which emails Eric before a reply is late.
export async function waitingForReply(db) {
  const { results } = await db.prepare(
    `SELECT i.id, i.kind, i.title, i.tier, i.created_at, i.added_by, c.slug, c.name,
            EXISTS (SELECT 1 FROM releases r WHERE r.client_id = i.client_id AND r.stage = 'uat') AS testing
     FROM items i JOIN clients c ON c.id = i.client_id
     WHERE i.done = 0 AND i.answer = '' AND c.status != 'closed' AND (
       (i.kind IN ('change', 'problem') AND i.status = 'new'
        -- An estimate is a reply, and a card Positive Tribes added itself isn't the client waiting (2026-11-28, #224).
        AND NOT EXISTS (SELECT 1 FROM change_estimates e WHERE e.item_id = i.id AND e.status <> 'withdrawn')
        AND NOT EXISTS (SELECT 1 FROM events ev JOIN users u ON lower(u.email) = lower(ev.actor_email)
                        WHERE ev.item_id = i.id AND ev.item_kind = i.kind AND ev.action = 'added' AND u.role = 'pt'))
       OR (i.kind = 'request' AND NOT EXISTS (SELECT 1 FROM care_requests q WHERE q.item_id = i.id AND q.triaged_at IS NOT NULL)))`
  ).all();
  return results;
}
// Support target: a reply within 1 business day (src/businesshours.js). `due` is when, `late` once it has passed.
export function replyClock(createdAt, now = Date.now()) {
  const due = addBusinessHours(parseUtc(createdAt), SUPPORT.replyHours);
  return { due, late: now >= due, soon: now >= addBusinessHours(parseUtc(createdAt), SUPPORT.replyHours - SUPPORT.soonHours) };
}
async function loadNeedsReply(env, now = Date.now()) {
  if (!env.DB) return [];
  try {
    const results = await waitingForReply(env.DB);
    return results.map(r => {
      const days = businessDaysSince(r.created_at, now);
      const clock = replyClock(r.created_at, now);
      return { id: r.id, workspace: r.slug, client: r.name, kind: r.kind, title: r.title, tier: r.tier, days, due: formatMT(clock.due), late: clock.late, soon: clock.soon, testing: !!(r.testing && r.kind === 'problem'), created: r.created_at };
    }).sort((x, y) => (y.testing - x.testing) || ((x.kind === 'problem' ? 0 : 1) - (y.kind === 'problem' ? 0 : 1))
      || (REPLY_TIER[x.tier] - REPLY_TIER[y.tier]) || String(x.created).localeCompare(String(y.created)) || x.id - y.id)
      .map(({ created, ...row }) => row);
  } catch (error) {
    console.error('admin_needs_reply_failed', error.message);
    return [];
  }
}

// Every client phase being tested right now, from the hub's own releases, for the countdown on Today.
async function loadTesting(env) {
  if (!env.DB) return [];
  try {
    const { results } = await env.DB.prepare(
      `SELECT r.number, r.name, r.uat_started, r.uat_days, r.uat_day_type, r.auto_accept, p.name AS project, c.slug, c.name AS client
       FROM releases r JOIN projects p ON p.id = r.project_id JOIN clients c ON c.id = r.client_id
       WHERE r.stage = 'uat' AND r.uat_started IS NOT NULL ORDER BY r.uat_started, c.name`
    ).all();
    return results.map(r => ({
      client: r.client, workspace: r.slug, project: r.project, phase: r.name || 'Phase ' + r.number,
      started: r.uat_started, days: r.uat_days, dayType: r.uat_day_type, autoAccept: Boolean(r.auto_accept),
      due: windowEnd(r.uat_started, r.uat_days, r.uat_day_type)
    }));
  } catch (error) {
    console.error('admin_testing_failed', error.message);
    return [];
  }
}

// Who at each client has the hub, and when they last had it open. Never in the way if it cannot be read.
async function hubPeople(env, slug = null) {
  if (!env.DB) return [];
  try {
    const { results } = await env.DB.prepare(
      `SELECT c.slug, u.name, u.email, u.role, u.last_seen_at FROM users u JOIN clients c ON c.id = u.client_id
       WHERE (? IS NULL OR c.slug = ?) ORDER BY CASE u.role WHEN 'ed' THEN 0 ELSE 1 END, u.name`
    ).bind(slug, slug).all();
    return results.map(p => ({ ...p, last_seen_at: p.last_seen_at ? p.last_seen_at.replace(' ', 'T') + 'Z' : null }));
  } catch (error) {
    console.error('admin_people_failed', error.message);
    return [];
  }
}
export const lastSeenBy = people => people.reduce((map, p) => {
  if (p.last_seen_at && !(map[p.slug] > p.last_seen_at)) map[p.slug] = p.last_seen_at;
  return map;
}, {});

// Exported for scripts/bell.mjs, which shows the same Inbox from the command line.
export async function loadInbox(env, db, today, backlogs) {
  const since = addDays(today, -INBOX_DAYS);
  const [cleared, ...results] = await Promise.all([
    db.prepare('SELECT backlog, event_id FROM backlog_cleared WHERE cleared_at >= ?').bind(since).all(),
    ...backlogs.map(b => backlogEvents(env, b, since))
  ]);
  return buildInbox(backlogs, results, cleared.results, ownNamesOf(env));
}

function clearInput(input, backlogs) {
  const keys = backlogs.map(b => b.key);
  const rows = list(input.items, 200, row => {
    if (!row || !keys.includes(row.backlog)) throw new InputError('Choose a backlog.');
    return { backlog: row.backlog, eventIds: list(row.eventIds, 500, id => {
      if (!Number.isSafeInteger(id) || id < 1) throw new InputError('Event ids must be whole numbers.');
      return id;
    }) };
  });
  const pairs = rows.flatMap(r => r.eventIds.map(id => [r.backlog, id]));
  if (pairs.length > 1000) throw new InputError('Clear at most 1000 events at a time.');
  return pairs;
}

// ---- Next steps and Salesforce Tasks ----
// Salesforce is the system of record, so a step Eric keeps is also an open Task there, and every open Task on a client
// (his, or a teammate's) is a step here. The sync routine's suggestions stay in the hub until Eric keeps or finishes one.
// Done and removed are final in the hub: a Task still open in Salesforce after either is closed or deleted again.
const isEmailTask = t => /^email:/i.test(t.Subject || '');
// Pull request previews share the Salesforce secrets but not the database, so only the configured host writes Tasks.
const taskSyncOn = (env, url) => salesforceReady(env) && (!env.SF_TASK_SYNC_HOST || url.hostname === env.SF_TASK_SYNC_HOST);
const realTaskId = id => /^00T/.test(id || '');
const ownerOf = (env, t) => t.OwnerId && t.OwnerId !== env.SF_TASK_OWNER_ID ? t.Owner?.Name || '' : '';
const ignoreGone = error => { if (!/^sf_404/.test(error.message)) throw error; };

// Creates the step's Task once. Claiming the row first stops two requests from creating it twice.
async function pushStep(env, db, auth, step, status = 'Not Started') {
  const claim = await db.prepare('UPDATE next_steps SET sf_task_id = ? WHERE id = ? AND sf_task_id IS NULL').bind('pending:' + step.id, step.id).run();
  if (!claim.meta.changes) return;
  try {
    // A Task belongs on the client's open opportunity when there is one, like the Tasks Eric adds in Salesforce.
    const [opp] = await records(auth, 'SELECT Id FROM Opportunity WHERE AccountId = ' + quote(step.account_id) + ' AND IsClosed = false ORDER BY CloseDate LIMIT 1');
    const task = { Subject: step.title.slice(0, 255), ActivityDate: step.due_date || null, WhatId: opp?.Id || step.account_id, Status: status, Description: 'Added from the Positive Tribes command center.' };
    if (env.SF_TASK_OWNER_ID) task.OwnerId = env.SF_TASK_OWNER_ID;
    const { id } = await sfRequest(auth, 'POST', '/sobjects/Task', task);
    await db.prepare('UPDATE next_steps SET sf_task_id = ? WHERE id = ?').bind(id, step.id).run();
  } catch (error) {
    await db.prepare('UPDATE next_steps SET sf_task_id = NULL WHERE id = ?').bind(step.id).run();
    throw error;
  }
}

// After a step is added or changed in the hub.
async function syncStep(env, db, before, after) {
  if (!salesforceReady(env)) return;
  const auth = await salesforce(env);
  const id = after.sf_task_id;
  if (!realTaskId(id)) {
    if (id) return; // another request is creating its Task right now
    if (after.status === 'done') await pushStep(env, db, auth, after, 'Completed');
    else if (after.status === 'open' && after.source === 'you') await pushStep(env, db, auth, after);
    return;
  }
  if (after.status === 'dismissed') return sfRequest(auth, 'DELETE', '/sobjects/Task/' + id).catch(ignoreGone);
  const patch = {};
  if (before && after.title !== before.title) patch.Subject = after.title.slice(0, 255);
  if (before && after.due_date !== before.due_date) patch.ActivityDate = after.due_date || null;
  if (after.status === 'done') patch.Status = 'Completed';
  if (Object.keys(patch).length) await sfRequest(auth, 'PATCH', '/sobjects/Task/' + id, patch).catch(ignoreGone);
}

// An open step shows its Task's Subject, due date and owner: Salesforce wins.
function followTask(env, db, row, t, writes) {
  const owner = ownerOf(env, t), due = t.ActivityDate || null, title = t.Subject || 'Task';
  if (row.title !== title || row.due_date !== due || row.owner !== owner) writes.push(db.prepare('UPDATE next_steps SET title = ?, due_date = ?, owner = ? WHERE id = ?').bind(title, due, owner, row.id));
}

// On each page load: bring in open Tasks, follow what changed in Salesforce, and retry anything that did not reach it.
// openTasks are the open Tasks Salesforce returned for the accounts in view; accountIds limits the steps looked at.
async function reconcileSteps(env, db, openTasks, accountIds) {
  const auth = await salesforce(env);
  const inView = new Set(accountIds);
  // The ids go in as one JSON value, not a ? each: D1 allows at most 100 bound values in a query.
  const rows = (await db.prepare("SELECT * FROM next_steps WHERE account_id IN (SELECT value FROM json_each(?)) AND (sf_task_id IS NOT NULL OR (status = 'open' AND source = 'you'))").bind(JSON.stringify(accountIds)).all()).results;
  const byTask = new Map(rows.filter(r => realTaskId(r.sf_task_id)).map(r => [r.sf_task_id, r]));
  const open = new Set();
  const writes = [], fixes = [];
  for (const t of openTasks) {
    if (t.IsClosed || isEmailTask(t) || !inView.has(t.AccountId)) continue;
    open.add(t.Id);
    const row = byTask.get(t.Id);
    if (!row) writes.push(db.prepare("INSERT OR IGNORE INTO next_steps (account_id, title, due_date, source, sf_task_id, owner) VALUES (?, ?, ?, 'you', ?, ?)").bind(t.AccountId, t.Subject || 'Task', t.ActivityDate || null, t.Id, ownerOf(env, t)));
    else if (row.status === 'open') followTask(env, db, row, t, writes);
    else fixes.push(syncStep(env, db, null, row));
  }
  // Linked open steps whose Task was not in that list: closed there means done here; gone means removed; still open
  // (an older Task past the list's limit) still takes its Subject and date, so a re-dated Task moves its step too.
  const missing = rows.filter(r => r.status === 'open' && realTaskId(r.sf_task_id) && !open.has(r.sf_task_id));
  for (let i = 0; i < missing.length; i += 100) {
    const chunk = missing.slice(i, i + 100);
    const found = new Map((await records(auth, 'SELECT Id, Subject, ActivityDate, IsClosed, OwnerId, Owner.Name FROM Task WHERE Id IN (' + chunk.map(r => quote(r.sf_task_id)).join(',') + ')')).map(t => [t.Id, t]));
    for (const r of chunk) {
      const t = found.get(r.sf_task_id);
      if (!t) writes.push(db.prepare("UPDATE next_steps SET status = 'dismissed' WHERE id = ?").bind(r.id));
      else if (t.IsClosed) writes.push(db.prepare("UPDATE next_steps SET status = 'done', done_at = ? WHERE id = ?").bind(new Date().toISOString(), r.id));
      else followTask(env, db, r, t, writes);
    }
  }
  if (writes.length) await db.batch(writes);
  // Steps Eric added while Salesforce could not be reached.
  for (const r of rows.filter(r => r.status === 'open' && r.source === 'you' && !r.sf_task_id).slice(0, 10)) fixes.push(pushStep(env, db, auth, r));
  const failed = (await Promise.allSettled(fixes)).filter(f => f.status === 'rejected');
  for (const f of failed) console.error('admin_step_sync_failed', f.reason?.message);
}

// The step is saved either way; the page says when Salesforce did not take the change.
async function stepToSalesforce(env, url, db, before, after) {
  if (!taskSyncOn(env, url)) return 'off';
  overviewCache.at = 0;
  try { await syncStep(env, db, before, after); return 'ok'; }
  catch (error) { console.error('admin_step_sync_failed', error.message); return 'error'; }
}

// The routine's own steps from the last 30 days, whatever became of them, so a later run reuses an existing
// external_id instead of adding the same promise again under a new slug (it did, 2026-11-22 and 23).
export async function syncSteps(db) {
  const since = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 19) + 'Z';
  return (await db.prepare("SELECT external_id, title, status FROM next_steps WHERE source = 'claude' AND external_id IS NOT NULL AND created_at >= ? ORDER BY external_id").bind(since).all()).results;
}

// Every open step, Eric's own and the routine's, so the routine does not suggest a promise Eric already tracks
// under other words (it did: "Send UEP the fixed price" beside Eric's "Send Step 3 data move fixed price", 2026-12-11).
// Titles, client and due date only; Salesforce Task ids stay here.
export async function openStepsForSync(db) {
  return (await db.prepare("SELECT account_id, title, due_date, source, external_id FROM next_steps WHERE status = 'open' ORDER BY COALESCE(due_date, '9999'), id LIMIT 400").all()).results;
}

// ---- Writes ----

async function saveActivity(db, input) {
  const items = list(input.items, 200, item => {
    if (!item || typeof item !== 'object') throw new InputError('Each item must be an object.');
    const externalId = text(item.external_id, 300, { required: true, label: 'external_id' });
    if (item.cancelled === true) return { externalId, cancelled: true };
    if (!ACTIVITY_KINDS.includes(item.kind)) throw new InputError('kind must be email, meeting or calendar.');
    return {
      externalId, accountId: accountIdOf(item.account_id), kind: item.kind, at: timeOf(item.occurred_at),
      title: text(item.title, 300, { required: true, label: 'title' }), summary: text(item.summary, 2000, { label: 'summary', multiline: true }), url: urlOf(item.url, 'url'),
      // eric_last: the routine saw that Eric sent the thread's most recent message, so its reply step is answered.
      ericLast: item.eric_last === true
    };
  });
  const steps = list(input.steps, 50, step => {
    if (!step || typeof step !== 'object') throw new InputError('Each step must be an object.');
    return { accountId: accountIdOf(step.account_id), title: text(step.title, 300, { required: true, label: 'Step' }), due: dateOf(step.due_date, 'due_date'), externalId: text(step.external_id, 300, { required: true, label: 'external_id' }) };
  });
  // done_steps: external_ids of the routine's own commitment steps that a later message shows were kept.
  const doneSteps = list(input.done_steps, 50, id => text(id, 300, { required: true, label: 'done_steps' }));
  const note = text(input.note, 1000, { label: 'note', multiline: true });
  const ids = [...items.map(i => i.externalId), ...steps.map(s => s.externalId)];
  const known = new Set();
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    // One JSON value used twice (?1): a ? per id, twice over, passed D1's limit of 100 bound values.
    const found = await db.prepare('SELECT external_id FROM activity WHERE external_id IN (SELECT value FROM json_each(?1)) UNION SELECT external_id FROM next_steps WHERE external_id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(chunk)).all();
    for (const row of found.results) known.add(row.external_id);
  }
  const counts = { added: 0, updated: 0, removed: 0, steps: 0, closed: 0 };
  const statements = [];
  for (const i of items) {
    if (i.cancelled) { if (known.has(i.externalId)) { counts.removed++; statements.push(db.prepare('DELETE FROM activity WHERE external_id = ?').bind(i.externalId)); } continue; }
    counts[known.has(i.externalId) ? 'updated' : 'added']++;
    statements.push(db.prepare('INSERT INTO activity (account_id, kind, occurred_at, title, summary, url, external_id) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(external_id) DO UPDATE SET account_id = excluded.account_id, kind = excluded.kind, occurred_at = excluded.occurred_at, title = excluded.title, summary = excluded.summary, url = excluded.url')
      .bind(i.accountId, i.kind, i.at, i.title, i.summary, i.url, i.externalId));
  }
  // Suggested steps are added once. Dismissing one keeps its row, so the next run does not bring it back.
  for (const s of steps) {
    if (known.has(s.externalId)) continue;
    counts.steps++;
    statements.push(db.prepare("INSERT OR IGNORE INTO next_steps (account_id, title, due_date, source, external_id) VALUES (?, ?, ?, 'claude', ?)").bind(s.accountId, s.title, s.due, s.externalId));
  }
  // A "Reply to ..." step closes itself once Eric has replied: the thread's latest message is his and came after the
  // step was made. Only the routine's own reply steps (step:<item id>, or step:slack:<dm>:<ts> for a Slack DM) close;
  // commitment steps carry an extra :slug and stay open. Steps linked to a Salesforce Task are left to Eric, and no
  // Task is written here: Gmail already logs the reply itself.
  const replied = items.filter(i => !i.cancelled && i.ericLast && i.kind === 'email');
  if (replied.length) {
    const doneAt = new Date().toISOString();
    for (const i of replied) {
      const exact = 'step:' + i.externalId;
      const dm = /^slack:[^:]+$/.test(i.externalId) ? exact.replace(/[\\%_]/g, c => '\\' + c) + ':%' : null;
      const rows = (await db.prepare("SELECT id, external_id FROM next_steps WHERE status = 'open' AND source = 'claude' AND sf_task_id IS NULL AND created_at < ? AND (external_id = ? OR (? IS NOT NULL AND external_id LIKE ? ESCAPE '\\'))")
        .bind(i.at, exact, dm, dm).all()).results
        .filter(r => r.external_id === exact || !r.external_id.slice(exact.length + 1).includes(':'));
      for (const r of rows) {
        counts.closed++;
        statements.push(db.prepare("UPDATE next_steps SET status = 'done', done_at = ? WHERE id = ? AND status = 'open'").bind(doneAt, r.id));
      }
    }
  }
  // Only the routine's own open suggestions close this way: never Eric's steps or one linked to a Salesforce Task.
  if (doneSteps.length) {
    const doneAt = new Date().toISOString();
    const rows = (await db.prepare("SELECT id FROM next_steps WHERE status = 'open' AND source = 'claude' AND sf_task_id IS NULL AND external_id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(doneSteps)).all()).results;
    for (const r of rows) {
      counts.closed++;
      statements.push(db.prepare("UPDATE next_steps SET status = 'done', done_at = ? WHERE id = ? AND status = 'open'").bind(doneAt, r.id));
    }
  }
  statements.push(db.prepare('INSERT INTO sync_runs (added, updated, removed, steps, note) VALUES (?, ?, ?, ?, ?)').bind(counts.added, counts.updated, counts.removed, counts.steps, note));
  await db.batch(statements);
  return counts;
}

function metaInput(input) {
  const links = list(input.links, 20, link => ({ label: text(link?.label, 60, { required: true, label: 'Link name' }), url: urlOf(link?.url) }));
  const words = (value, label, pattern) => list(value, 50, v => {
    const result = text(v, 120, { required: true, label }).toLowerCase();
    if (pattern && !pattern.test(result)) throw new InputError(`${label} "${result}" does not look right.`);
    return result;
  });
  const match = input.match || {};
  return {
    links,
    match: { domains: words(match.domains, 'Domain', /^[a-z0-9.-]+\.[a-z]{2,}$/), emails: words(match.emails, 'Email', /^[^\s@]+@[^\s@]+\.[^\s@]+$/), keywords: words(match.keywords, 'Keyword') },
    pinned: input.pinned ? 1 : 0, hidden: input.hidden ? 1 : 0
  };
}

// ---- Documents: Positive Tribes' own (client_id NULL, never shown to a client) and every client's ----

const DOC_KINDS = ['proposal', 'agreement', 'test_script', 'design', 'plan', 'process', 'link', 'other'];
const DOC_STATUSES = ['', 'draft', 'sent', 'signed'];

// ---- Search: one index of everything Positive Tribes may look up, searched in the browser (command center only) ----
// Hub items and documents for every client, plus the command center's own notes, next steps and the last 1,000 synced
// emails and meetings. Read-only; the route sits behind the same Positive Tribes-only door as the rest of /api/admin.
const SEARCH_KINDS = ['question', 'change', 'problem', 'request'];
const ACTIVITY_LIMIT = 1000;
export async function loadSearchIndex(hub, db) {
  const [clients, projects, items, docs] = hub ? await Promise.all([
    hub.prepare('SELECT id, slug, name, salesforce_account_id FROM clients ORDER BY name').all(),
    hub.prepare('SELECT id, client_id, name FROM projects ORDER BY position, id').all(),
    // A question's whole reply thread is searchable, not only its newest reply (items.answer).
    hub.prepare(`SELECT id, legacy_id, client_id, project_id, kind, title, details, done, updated_at,
                   CASE WHEN kind = 'question' THEN COALESCE((SELECT group_concat(body, char(10)) FROM (SELECT body FROM item_replies r
                     WHERE r.client_id = items.client_id AND r.item_id = items.id ORDER BY r.id)), answer) ELSE answer END AS answer FROM items
                 WHERE kind IN (?, ?, ?, ?) ORDER BY id DESC`).bind(...SEARCH_KINDS).all(),
    hub.prepare('SELECT id, client_id, project_id, kind, title, url, note, status, visible, doc_date FROM documents ORDER BY doc_date DESC, id DESC').all()
  ]) : [{ results: [] }, { results: [] }, { results: [] }, { results: [] }];
  const [notes, steps, activity] = await Promise.all([
    db.prepare('SELECT id, account_id, body, created_at FROM notes ORDER BY created_at DESC').all(),
    db.prepare("SELECT id, account_id, title, due_date, status FROM next_steps WHERE status != 'dismissed' ORDER BY COALESCE(due_date, '9999') , id").all(),
    db.prepare('SELECT id, account_id, kind, occurred_at, title, summary, url FROM activity ORDER BY occurred_at DESC LIMIT ?').bind(ACTIVITY_LIMIT).all()
  ]);
  return {
    clients: clients.results.map(c => ({ id: c.id, slug: c.slug, name: c.name, accountId: c.salesforce_account_id || '' })),
    projects: projects.results,
    items: items.results.map(i => ({ ...i, done: Boolean(i.done) })),
    documents: docs.results.map(d => ({ ...d, visible: Boolean(d.visible) })),
    notes: notes.results, steps: steps.results, activity: activity.results
  };
}

async function loadDocuments(hub) {
  const [docs, clients, projects] = await Promise.all([
    hub.prepare(`SELECT d.id, c.slug AS client, d.project_id, d.kind, d.title, d.url, d.note, d.status, d.visible, d.created_at, d.doc_date
                 FROM documents d LEFT JOIN clients c ON c.id = d.client_id ORDER BY d.doc_date DESC, d.id DESC`).all(),
    hub.prepare('SELECT id, slug, name FROM clients ORDER BY name').all(),
    hub.prepare('SELECT id, client_id, name FROM projects ORDER BY position, id').all()
  ]);
  return {
    documents: docs.results.map(d => ({ ...d, client: d.client || '', visible: Boolean(d.visible) })),
    clients: clients.results.map(c => ({ slug: c.slug, name: c.name, projects: projects.results.filter(p => p.client_id === c.id).map(p => ({ id: p.id, name: p.name })) }))
  };
}

// The whole document every time (the form always sends every field). An empty client means Positive Tribes.
async function documentInput(hub, input) {
  let clientId = null, projectId = null;
  if (input.client) {
    const client = typeof input.client === 'string' && await hub.prepare('SELECT id FROM clients WHERE slug = ?').bind(input.client).first();
    if (!client) throw new InputError('Choose Positive Tribes or a client.');
    clientId = client.id;
  }
  if (input.project_id != null && input.project_id !== '') {
    const project = Number.isInteger(input.project_id) && await hub.prepare('SELECT client_id FROM projects WHERE id = ?').bind(input.project_id).first();
    if (!project || project.client_id !== clientId) throw new InputError('Choose one of that client\'s projects.');
    projectId = input.project_id;
  }
  const kind = input.kind || 'other';
  if (!DOC_KINDS.includes(kind)) throw new InputError('Choose a type.');
  const status = input.status || '';
  if (!DOC_STATUSES.includes(status)) throw new InputError('Choose draft, sent, signed or no status.');
  const title = text(input.title, 200, { required: true, label: 'Title' });
  const url = urlOf(input.url);
  const note = text(input.note, 500, { label: 'Note' });
  if (!url && !note) throw new InputError('Add a link, or a note saying when it is coming.');
  // Only a client's document can be shown, and only to that client.
  const visible = clientId !== null && input.visible === true ? 1 : 0;
  // Empty keeps the saved date (or today for a new document).
  const docDate = dateOf(input.doc_date, 'Date');
  return [clientId, projectId, kind, title, url, note, status, visible, docDate];
}

// ---- Routes ----

const SERVICE_ROUTES = ['GET /api/admin/match', 'POST /api/admin/activity'];

export async function handleAdmin(request, env, url, who) {
  const method = request.method, path = url.pathname.replace(/\/+$/, '');
  const route = `${method} ${path}`;
  // The sync routine's service token can only read match rules and post activity.
  if (who.service && !SERVICE_ROUTES.includes(route)) return json({ error: 'Not allowed.' }, 403);
  // Browser writes must come from this site (a JSON body is also required, which plain forms cannot send).
  if (!who.service && method !== 'GET' && request.headers.get('Origin') !== url.origin) return json({ error: 'Not allowed.' }, 403);
  if (!env.ADMIN_DB) return json({ error: 'The admin database is not connected.' }, 503);
  const db = env.ADMIN_DB;
  try {
    await ensureSchema(db);
    const today = localDay(Date.now());

    if (route === 'GET /api/admin/overview') {
      let sf = { accounts: [], tasks: [], events: [], cases: [], leads: [] }, salesforceStatus = 'off';
      if (salesforceReady(env)) {
        try { sf = await salesforceOverview(env, url.searchParams.get('refresh') === '1'); salesforceStatus = 'ok'; }
        catch (error) { console.error('admin_salesforce_failed', error.message); salesforceStatus = 'error'; }
      }
      if (salesforceStatus === 'ok' && taskSyncOn(env, url)) {
        const hidden = new Set((await db.prepare('SELECT account_id FROM client_meta WHERE hidden = 1').all()).results.map(r => r.account_id));
        const ids = sf.accounts.map(a => a.Id).filter(id => !hidden.has(id));
        if (ids.length) await reconcileSteps(env, db, sf.tasks, ids).catch(error => console.error('admin_step_sync_failed', error.message));
      }
      const backlogs = await hubBacklogs(env);
      const [meta, steps, notes, activity, lastSync, inbox, testing, people, needsReply] = await Promise.all([
        db.prepare('SELECT * FROM client_meta').all(),
        db.prepare("SELECT * FROM next_steps WHERE status = 'open' OR done_at >= ?").bind(addDays(today, -60)).all(),
        db.prepare('SELECT * FROM notes WHERE created_at >= ?').bind(addDays(today, -60)).all(),
        db.prepare('SELECT * FROM activity WHERE occurred_at >= ? ORDER BY occurred_at').bind(addDays(today, -60)).all(),
        db.prepare('SELECT * FROM sync_runs ORDER BY id DESC LIMIT 1').first(),
        loadInbox(env, db, today, backlogs),
        loadTesting(env),
        hubPeople(env),
        loadNeedsReply(env)
      ]);
      const seen = lastSeenBy(people);
      const view = buildOverview(env, sf, { meta: meta.results, steps: steps.results, notes: notes.results, activity: activity.results }, today);
      // hubNew: the client's changes in the hub not yet cleared (the bell's list), shown on their card in Clients.
      const hubNew = inbox.items.reduce((n, i) => { if (i.accountId) n[i.accountId] = (n[i.accountId] || 0) + 1; return n; }, {});
      view.clients = view.clients.map(c => ({ ...c, workspace: workspaceOf(backlogs, c.id), hubSeen: seen[workspaceOf(backlogs, c.id)] || null, hubNew: hubNew[c.id] || 0 }));
      // Patch's suggestions waiting for a decision: the count on the Care plans tab.
      const carePending = env.DB ? (await env.DB.prepare("SELECT COUNT(*) AS n FROM patch_decisions WHERE status = 'pending'").first()).n : 0;
      // A broken estimate query never hides Today.
      const estimates = env.DB ? await estimateLists(env.DB).catch(error => { console.error('admin_estimates_failed', error.message); return { waiting: [], toHandle: [], taskFailed: [] }; }) : { waiting: [], toHandle: [], taskFailed: [] };
      // Donated by Positive Tribes this calendar year, per client, for funder reports. Dates are stored in UTC, so the
      // year starts at Denver's midnight on Jan 1, which is 07:00 UTC (January is always MST).
      const donated = env.DB ? await donatedTotals(env.DB, today.slice(0, 4) + '-01-01 07:00:00').catch(error => { console.error('admin_donated_failed', error.message); return []; }) : [];
      // Last week's website numbers (the Monday GA digest); a broken read never hides Today.
      const web = await latestWebDigest(db).catch(error => { console.error('admin_web_failed', error.message); return null; });
      // The Monday project digest (src/mapdigest.js): what changed on the Map since last week, plus drift. Never hides Today.
      const mapDigest = env.DB ? await latestMapDigest(env.DB).catch(error => { console.error('admin_map_digest_failed', error.message); return null; }) : null;
      // Answers to our questions that Eric has not cleared yet: Today lists them under Your move.
      const answers = inbox.items.filter(i => i.answered).map(i => ({ backlog: i.backlog, client: i.client, title: i.title, url: i.url, at: i.at, by: i.answered.by, text: i.answered.text, eventIds: i.eventIds }));
      // Client feedback (src/feedback.js): the last 90 days of answers and the 30-day summary. A broken read never hides Today.
      const feedback = env.DB ? await feedbackOverview(env.DB).catch(error => { console.error('admin_feedback_failed', error.message); return null; }) : null;
      // Email filing check (src/emailfix.js): the latest nightly run and what it moved this week. A broken read never hides Today.
      const emailFiling = await emailFilingOverview(db).catch(error => { console.error('admin_email_filing_failed', error.message); return null; });
      // PoC use (src/pocusage.js): live from each PoC Worker over a service binding. A broken read never hides Today.
      const pocs = await pocUsage(env).catch(error => { console.error('admin_poc_usage_failed', error.message); return []; });
      // Automations (src/automations.js): the hub's own jobs and every Healthchecks check. A broken read never hides Today.
      const automations = await automationsOverview(env).catch(error => { console.error('admin_automations_failed', error.message); return null; });
      return json({ ...view, testing, needsReply, estimates, donated, web, mapDigest, answers, feedback, emailFiling, automations, pocs, salesforce: salesforceStatus, lastSync: lastSync || null, inboxCount: inbox.items.length, carePending, user: who.email });
    }

    if (route === 'GET /api/admin/inbox') return json({ ...await loadInbox(env, db, today, await hubBacklogs(env)), patch: env.DB ? await patchInbox(env.DB) : null });
    if (route === 'POST /api/admin/inbox/clear') {
      const pairs = clearInput(await body(request), await hubBacklogs(env));
      if (pairs.length) await db.batch(pairs.map(([backlog, id]) => db.prepare('INSERT OR IGNORE INTO backlog_cleared (backlog, event_id) VALUES (?, ?)').bind(backlog, id)));
      return json({ ok: true, cleared: pairs.length });
    }

    const client = path.match(/^\/api\/admin\/clients\/([^/]+)(\/meta)?$/);
    if (client && method === 'GET' && !client[2]) {
      const accountId = accountIdOf(client[1]);
      if (!salesforceReady(env)) return json({ error: 'Salesforce is not connected.' }, 503);
      const sf = await salesforceClient(env, accountId);
      if (taskSyncOn(env, url)) await reconcileSteps(env, db, sf.tasks, [accountId]).catch(error => console.error('admin_step_sync_failed', error.message));
      const [meta, steps, notes, activity] = await Promise.all([
        db.prepare('SELECT * FROM client_meta WHERE account_id = ?').bind(accountId).first(),
        db.prepare('SELECT * FROM next_steps WHERE account_id = ?').bind(accountId).all(),
        db.prepare('SELECT * FROM notes WHERE account_id = ?').bind(accountId).all(),
        db.prepare('SELECT * FROM activity WHERE account_id = ?').bind(accountId).all()
      ]);
      const view = buildClient(env, sf, { meta, steps: steps.results, notes: notes.results, activity: activity.results }, today);
      view.client.workspace = workspaceOf(await hubBacklogs(env), accountId);
      view.client.hubPeople = view.client.workspace ? (await hubPeople(env, view.client.workspace)).map(({ slug, ...p }) => p) : [];
      return json(view);
    }
    if (client && method === 'PUT' && client[2]) {
      const accountId = accountIdOf(client[1]);
      const m = metaInput(await body(request));
      await db.prepare('INSERT INTO client_meta (account_id, links_json, match_json, pinned, hidden) VALUES (?, ?, ?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET links_json = excluded.links_json, match_json = excluded.match_json, pinned = excluded.pinned, hidden = excluded.hidden')
        .bind(accountId, JSON.stringify(m.links), JSON.stringify(m.match), m.pinned, m.hidden).run();
      overviewCache.at = 0;
      return json({ ok: true });
    }

    if (route === 'POST /api/admin/notes') {
      const input = await body(request);
      const accountId = accountIdOf(input.accountId);
      const note = text(input.body, 4000, { required: true, label: 'Note', multiline: true });
      const { meta } = await db.prepare('INSERT INTO notes (account_id, body, created_by) VALUES (?, ?, ?)').bind(accountId, note, who.email || '').run();
      return json({ ok: true, id: meta.last_row_id }, 201);
    }
    const noteId = path.match(/^\/api\/admin\/notes\/(\d+)$/);
    if (noteId && method === 'DELETE') {
      await db.prepare('DELETE FROM notes WHERE id = ?').bind(Number(noteId[1])).run();
      return json({ ok: true });
    }

    if (route === 'POST /api/admin/steps') {
      const input = await body(request);
      const accountId = accountIdOf(input.accountId);
      const title = text(input.title, 300, { required: true, label: 'Step' });
      const due = dateOf(input.dueDate, 'Due date');
      // The same open step for the same client is reused, not added again (Done on the Now card can repeat for a quiet
      // client). A new due date moves it, and a matching suggestion becomes Eric's own.
      const same = await db.prepare("SELECT * FROM next_steps WHERE account_id = ? AND status = 'open' AND lower(title) = lower(?) ORDER BY id LIMIT 1").bind(accountId, title).first();
      if (same) {
        await db.prepare("UPDATE next_steps SET due_date = ?, source = 'you' WHERE id = ?").bind(due || same.due_date, same.id).run();
        const after = await db.prepare('SELECT * FROM next_steps WHERE id = ?').bind(same.id).first();
        return json({ ok: true, id: same.id, existing: true, salesforce: await stepToSalesforce(env, url, db, same, after) });
      }
      const { meta } = await db.prepare('INSERT INTO next_steps (account_id, title, due_date) VALUES (?, ?, ?)').bind(accountId, title, due).run();
      const step = await db.prepare('SELECT * FROM next_steps WHERE id = ?').bind(meta.last_row_id).first();
      return json({ ok: true, id: meta.last_row_id, salesforce: await stepToSalesforce(env, url, db, null, step) }, 201);
    }
    // From a lead on Needs attention: rate it Cold, or add a dated follow-up Task on it (both in Salesforce).
    const leadId = path.match(/^\/api\/admin\/leads\/(00Q[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?)$/);
    if (leadId && method === 'POST') {
      const input = await body(request);
      const auth = await salesforceToken(env);
      if (input.action === 'cold') {
        await sfRequest(auth, 'PATCH', '/sobjects/Lead/' + leadId[1], { Rating: 'Cold' });
        return json({ ok: true });
      }
      if (input.action === 'followup') {
        const due = dateOf(input.dueDate, 'Due date');
        if (!due) throw new InputError('Choose a date for the follow-up.');
        const name = text(input.name, 120, { label: 'Name' });
        const { id } = await sfRequest(auth, 'POST', '/sobjects/Task', { WhoId: leadId[1], Subject: name ? `Follow up with ${name}` : 'Follow up', ActivityDate: due, Status: 'Not Started', Priority: 'Normal' });
        return json({ ok: true, id }, 201);
      }
      throw new InputError('Unknown lead action.');
    }
    const stepId = path.match(/^\/api\/admin\/steps\/(\d+)$/);
    if (stepId && method === 'PATCH') {
      const id = Number(stepId[1]);
      const step = await db.prepare('SELECT * FROM next_steps WHERE id = ?').bind(id).first();
      if (!step) throw new InputError('That step no longer exists.', 404);
      const input = await body(request);
      const title = 'title' in input ? text(input.title, 300, { required: true, label: 'Step' }) : step.title;
      const due = 'dueDate' in input ? dateOf(input.dueDate, 'Due date') : step.due_date;
      let status = step.status;
      if ('status' in input) {
        if (!STEP_STATUSES.includes(input.status)) throw new InputError('Choose open, done or dismissed.');
        status = input.status;
      }
      const doneAt = status === 'done' ? (step.status === 'done' ? step.done_at : new Date().toISOString()) : null;
      // Editing or keeping a suggestion makes it Eric's own step.
      const source = 'title' in input || 'dueDate' in input || input.keep === true ? 'you' : step.source;
      await db.prepare('UPDATE next_steps SET title = ?, due_date = ?, status = ?, done_at = ?, source = ? WHERE id = ?').bind(title, due, status, doneAt, source, id).run();
      const after = await db.prepare('SELECT * FROM next_steps WHERE id = ?').bind(id).first();
      return json({ ok: true, salesforce: await stepToSalesforce(env, url, db, step, after) });
    }

    if (route === 'GET /api/admin/search') return json(await loadSearchIndex(env.DB, db));
    if (route === 'GET /api/admin/feedback') return env.DB ? json(await feedbackOverview(env.DB)) : json({ error: 'The hub database is not connected.' }, 503);
    // The Playbook tab: Claude Code commands and kits, generated at deploy by scripts/playbook.mjs (names and one-liners only).
    if (route === 'GET /api/admin/playbook') return json(PLAYBOOK);
    // The Donated page: every donated change and logged donated time, across clients.
    if (route === 'GET /api/admin/donated') return env.DB ? json({ rows: await donatedRows(env.DB) }) : json({ error: 'The hub database is not connected.' }, 503);

    const docId = path.match(/^\/api\/admin\/documents(?:\/(\d+))?$/);
    if (docId) {
      if (!env.DB) return json({ error: 'The hub database is not connected.' }, 503);
      const hub = env.DB, id = docId[1] && Number(docId[1]);
      if (!id && method === 'GET') return json(await loadDocuments(hub));
      if (!id && method === 'POST') {
        const values = await documentInput(hub, await body(request));
        const { meta } = await hub.prepare(`INSERT INTO documents (client_id, project_id, kind, title, url, note, status, visible, doc_date, position)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, ?), (SELECT COALESCE(MAX(position), 0) + 1 FROM documents))`).bind(...values, localDay(Date.now())).run();
        return json({ ok: true, id: meta.last_row_id }, 201);
      }
      if (id && (method === 'PUT' || method === 'DELETE')) {
        if (!await hub.prepare('SELECT id FROM documents WHERE id = ?').bind(id).first()) throw new InputError('That document no longer exists.', 404);
        if (method === 'DELETE') await hub.prepare('DELETE FROM documents WHERE id = ?').bind(id).run();
        else await hub.prepare('UPDATE documents SET client_id = ?, project_id = ?, kind = ?, title = ?, url = ?, note = ?, status = ?, visible = ?, doc_date = COALESCE(?, doc_date) WHERE id = ?')
          .bind(...await documentInput(hub, await body(request)), id).run();
        return json({ ok: true });
      }
      return json({ error: 'Not found.' }, 404);
    }

    const care = await careAdmin(request, env, url, route, path, method, who);
    if (care) return care;
    const patch = await patchAdmin({ request, env, url, route, path, method, who, json, body, text });
    if (patch) return patch;
    const reply = await replyAdmin({ request, env, url, route, path, method, who, json, body, text });
    if (reply) return reply;
    const estimate = await estimateAdmin({ request, env, url, route, path, method, who, json, body, text });
    if (estimate) return estimate;
    const push = await pushAdmin({ request, env, route, who, json, body });
    if (push) return push;
    const web = await webAdmin({ env, url, route, json }, today);
    if (web) return web;
    const timeline = await timelineAdmin({ request, env, route, path, method, json, body, text, taskStatus: () => taskStatus(env) });
    if (timeline) return timeline;
    const requirements = await requirementsAdmin({ env, url, route, json });
    if (requirements) return requirements;
    const decided = await decisionsAdmin({ request, env, url, route, path, method, json, body, text, taskStatus: () => taskStatus(env) });
    if (decided) return decided;

    // Run the Monday project digest now (Today's Run now). Production host only, like the cron, so a preview never writes hub-db.
    if (route === 'POST /api/admin/map/run') {
      if (url.host !== 'hub.positivetribes.org' && !(env.HUB_DEV === '1' && url.hostname === 'localhost')) return json({ ran: false, reason: 'The project digest runs only on hub.positivetribes.org.' }, 409);
      const result = await runMapDigest(env, today, { taskStatus: () => taskStatus(env) });
      return json({ ...result, mapDigest: env.DB ? await latestMapDigest(env.DB) : null });
    }

    if (route === 'GET /api/admin/map') {
      // Salesforce Tasks come from the command center's 60-second cache; if Salesforce is down the Map still loads without them.
      let tasks = null, salesforceError = null;
      if (salesforceReady(env)) {
        try { tasks = (await salesforceOverview(env, false)).tasks; } catch (error) { salesforceError = 'Salesforce did not answer, so Tasks are left out.'; console.error('map: salesforce', error.message); }
      }
      if (!env.DB) return json({ error: 'The hub database is not connected.' }, 503);
      return json({ clients: await loadMap(env.DB, { tasks, taskStatus: await taskStatus(env), sfDomain: env.SF_DOMAIN || '' }), salesforceError });
    }

    if (route === 'GET /api/admin/match') {
      if (!salesforceReady(env)) return json({ error: 'Salesforce is not connected.' }, 503);
      const auth = await salesforce(env);
      // AccountContactRelation covers each contact's own account plus any other accounts they are linked to.
      const [accounts, relations, meta, lastSync, steps, openSteps] = await Promise.all([
        records(auth, 'SELECT Id, Name, Website FROM Account WHERE IsPersonAccount = false AND Name != ' + quote(OWN_ACCOUNT) + ' ORDER BY Name LIMIT 200'),
        records(auth, 'SELECT AccountId, IsDirect, Contact.Name, Contact.Email FROM AccountContactRelation WHERE IsActive = true AND Account.IsPersonAccount = false LIMIT 2000'),
        db.prepare('SELECT * FROM client_meta').all(),
        db.prepare('SELECT ran_at FROM sync_runs ORDER BY id DESC LIMIT 1').first(),
        syncSteps(db),
        openStepsForSync(db)
      ]);
      const contacts = relations.map(r => ({ AccountId: r.AccountId, IsDirect: r.IsDirect, Name: r.Contact?.Name, Email: r.Contact?.Email }));
      return json({ today, timeZone: TIME_ZONE, lastSync: lastSync?.ran_at || null, clients: buildMatch(accounts, contacts, meta.results), steps, open_steps: openSteps });
    }
    if (route === 'POST /api/admin/activity') {
      return json({ ok: true, ...await saveActivity(db, await body(request)) });
    }
    return json({ error: 'Not found.' }, 404);
  } catch (error) {
    if (error instanceof InputError) return json({ error: error.message }, error.status);
    console.error('admin_failed', route, error.message);
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
}

// ---- Care plans (hub database) ----

const opportunityIdOf = value => {
  if (value === '' || value == null) return '';
  if (typeof value !== 'string' || !/^006[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/.test(value)) throw new InputError('That does not look like a Salesforce Opportunity id (it starts with 006).');
  return value;
};
// Salesforce ids are 15 characters, case-sensitive, with 3 more for the 18-character form; the first 15 decide.
const sameSfId = (a, b) => Boolean(a && b) && a.slice(0, 15) === b.slice(0, 15);

// What still stands between a plan and going live in the client's hub.
export function careChecklist(plan, projects) {
  return [
    { key: 'plan', label: 'Plan chosen and start date set', done: Boolean(plan?.tier && plan?.starts_on) },
    { key: 'live', label: 'A tool sold (Opportunity closed-won) and released (phase support)', done: projects.some(p => p.phase === 'support' && p.opportunity_won) },
    { key: 'repo', label: 'Repository', done: Boolean(plan?.repo_url) },
    { key: 'test_db', label: 'Test database', done: Boolean(plan?.test_db) },
    { key: 'signins', label: 'Test sign-ins work', done: Boolean(plan?.test_signins_ok) },
    { key: 'rules', label: 'Rules version', done: Boolean(plan?.rules_version) },
    { key: 'contact', label: 'Who sees balances (the director, plus one named contact)', done: Boolean(plan?.balance_contact_user_id) }
  ];
}

async function careClient(hub, clientId) {
  const id = Number(clientId);
  const client = Number.isSafeInteger(id) && id > 0 && await hub.prepare('SELECT * FROM clients WHERE id = ?').bind(id).first();
  if (!client) throw new InputError('That client is not in the hub.', 404);
  return client;
}

async function careOverview(hub, today) {
  const month = monthOf(today);
  const [{ results: clients }, { results: projects }, { results: people }] = await Promise.all([
    hub.prepare("SELECT id, slug, name, salesforce_account_id, status FROM clients ORDER BY name").all(),
    hub.prepare('SELECT id, client_id, name, phase, salesforce_opportunity_id, opportunity_won, opportunity_checked_at FROM projects ORDER BY position, id').all(),
    hub.prepare("SELECT id, client_id, name, email, role FROM users WHERE client_id IS NOT NULL ORDER BY CASE role WHEN 'ed' THEN 0 ELSE 1 END, name").all()
  ]);
  const rows = await Promise.all(clients.map(async c => {
    const plan = await planFor(hub, c.id);
    const own = projects.filter(p => p.client_id === c.id).map(({ client_id, ...p }) => ({ ...p, opportunity_won: Boolean(p.opportunity_won) }));
    const row = {
      client: { id: c.id, slug: c.slug, name: c.name, accountId: c.salesforce_account_id }, projects: own,
      people: people.filter(p => p.client_id === c.id).map(({ client_id, ...p }) => p),
      plan: plan ? { ...plan, test_signins_ok: Boolean(plan.test_signins_ok), tierName: TIERS[plan.tier]?.name, price: TIERS[plan.tier]?.price } : null,
      checklist: careChecklist(plan, own), balance: null, requests: {}, shippedThisMonth: 0, flags: []
    };
    if (plan) {
      await ensureGrants(hub, plan, today);
      const [ledger, requests] = await Promise.all([ledgerOf(hub, plan), careRequests(hub, c.id)]);
      const { drawn, ...balance } = balanceOf(ledger, today);
      row.balance = balance;
      for (const r of requests) row.requests[r.status] = (row.requests[r.status] || 0) + 1;
      row.shippedThisMonth = requests.filter(r => r.status === 'shipped' && (r.shipped_at || '').slice(0, 7) === month).length;
      if (plan.status === 'active') {
        if (row.requests.waiting_credits || row.balance.available === 0) row.flags.push('Out of credits');
        if (row.balance.expiringSoon) row.flags.push(`${row.balance.expiringSoon} rolled-over credit${row.balance.expiringSoon === 1 ? '' : 's'} end this month`);
        if (Number(today.slice(8)) >= 20 && !row.balance.usedThisMonth) row.flags.push('No credits used this month');
        if (row.balance.courtesyThisMonth >= COURTESY_MANY) row.flags.push('Many courtesy edits: suggest a settings screen');
        if (row.requests.new) row.flags.push(`${row.requests.new} to sort`);
      }
    }
    return row;
  }));
  return { today, tiers: TIERS, boost: BOOST, clients: rows, ai: await aiCost(hub, month) };
}

async function careAdmin(request, env, url, route, path, method, who) {
  const isCare = route === 'GET /api/admin/care' || /^\/api\/admin\/care\/\d+(\/boost)?$/.test(path) || /^\/api\/admin\/projects\/\d+\/opportunity$/.test(path);
  if (!isCare) return null;
  if (!env.DB) return json({ error: 'The hub database is not connected.' }, 503);
  const hub = env.DB, today = todayUtc();

  if (route === 'GET /api/admin/care') return json(await careOverview(hub, today));

  const opp = path.match(/^\/api\/admin\/projects\/(\d+)\/opportunity$/);
  if (opp && method === 'PUT') {
    const id = Number(opp[1]);
    const project = await hub.prepare('SELECT p.*, c.salesforce_account_id FROM projects p JOIN clients c ON c.id = p.client_id WHERE p.id = ?').bind(id).first();
    if (!project) throw new InputError('That project is not in the hub.', 404);
    const oppId = opportunityIdOf((await body(request)).opportunityId);
    if (!oppId) {
      await hub.prepare("UPDATE projects SET salesforce_opportunity_id = '', opportunity_won = 0, opportunity_checked_at = CURRENT_TIMESTAMP WHERE id = ?").bind(id).run();
      return json({ ok: true, ...await careOverview(hub, today) });
    }
    if (!salesforceReady(env)) return json({ error: 'Salesforce is not connected.' }, 503);
    const [found] = await records(await salesforce(env), 'SELECT Id, AccountId, IsWon, StageName FROM Opportunity WHERE Id = ' + quote(oppId) + ' LIMIT 1');
    if (!found) throw new InputError('No Opportunity with that id in Salesforce.', 404);
    // A tool may only be linked to a deal on its own client's Account.
    if (!sameSfId(found.AccountId, project.salesforce_account_id)) throw new InputError('That Opportunity belongs to a different Salesforce Account than this client.', 409);
    await hub.prepare('UPDATE projects SET salesforce_opportunity_id = ?, opportunity_won = ?, opportunity_checked_at = CURRENT_TIMESTAMP WHERE id = ?')
      .bind(found.Id, found.IsWon ? 1 : 0, id).run();
    return json({ ok: true, stage: found.StageName, won: Boolean(found.IsWon), ...await careOverview(hub, today) });
  }

  const planPath = path.match(/^\/api\/admin\/care\/(\d+)(\/boost)?$/);
  if (planPath && method === 'PUT' && !planPath[2]) {
    const client = await careClient(hub, planPath[1]);
    const input = await body(request);
    const current = await planFor(hub, client.id);
    if (!Object.hasOwn(TIERS, input.tier)) throw new InputError('Choose Essentials, Care or Growth.');
    const status = input.status ?? current?.status ?? 'setup';
    if (!['setup', 'active', 'paused', 'ended'].includes(status)) throw new InputError('Choose setup, active, paused or ended.');
    let startsOn = dateOf(input.startsOn, 'Start date') || '';
    // Credits are granted from starts_on, so a plan never earns for months before it went active: turning a plan on
    // (from setup, paused or ended) starts it today at the earliest, and an active plan keeps its start date.
    if (status === 'active' && current?.status !== 'active') startsOn = today > startsOn ? today : startsOn;
    else if (status === 'active') startsOn = current.starts_on;
    const repoUrl = urlOf(input.repoUrl, 'Repository');
    const testDb = text(input.testDb, 120, { label: 'Test database' });
    if (input.testSigninsOk != null && typeof input.testSigninsOk !== 'boolean') throw new InputError('Test sign-ins must be yes or no.');
    const rulesVersion = text(input.rulesVersion, 40, { label: 'Rules version' });
    let contactId = null;
    const contactEmail = text(input.balanceContactEmail, 254, { label: 'Balance contact' }).toLowerCase();
    if (contactEmail) {
      const person = await hub.prepare('SELECT id FROM users WHERE email = ? AND client_id = ?').bind(contactEmail, client.id).first();
      if (!person) throw new InputError('The balance contact must be one of this client\'s hub people.');
      contactId = person.id;
    }
    const values = { tier: input.tier, starts_on: startsOn, repo_url: repoUrl, test_db: testDb, test_signins_ok: input.testSigninsOk ? 1 : 0, rules_version: rulesVersion, balance_contact_user_id: contactId };
    if (status === 'active') {
      const { results: projects } = await hub.prepare('SELECT phase, opportunity_won FROM projects WHERE client_id = ?').bind(client.id).all();
      const missing = careChecklist(values, projects).filter(c => !c.done).map(c => c.label);
      if (missing.length) throw new InputError('Finish the checklist first: ' + missing.join('; ') + '.', 409);
    }
    await hub.prepare(
      `INSERT INTO care_plans (client_id, tier, monthly_credits, starts_on, status, repo_url, test_db, test_signins_ok, rules_version, balance_contact_user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(client_id) DO UPDATE SET tier = excluded.tier, monthly_credits = excluded.monthly_credits, starts_on = excluded.starts_on,
         status = excluded.status, repo_url = excluded.repo_url, test_db = excluded.test_db, test_signins_ok = excluded.test_signins_ok,
         rules_version = excluded.rules_version, balance_contact_user_id = excluded.balance_contact_user_id, updated_at = CURRENT_TIMESTAMP`
    ).bind(client.id, values.tier, TIERS[values.tier].credits, startsOn, status, repoUrl, testDb, values.test_signins_ok, rulesVersion, contactId).run();
    return json({ ok: true, ...await careOverview(hub, today) });
  }

  if (planPath && method === 'POST' && planPath[2]) {
    const client = await careClient(hub, planPath[1]);
    const plan = await planFor(hub, client.id);
    if (!plan || plan.status !== 'active') throw new InputError('Boost packs are for an active care plan.', 409);
    const note = text((await body(request)).note, 200, { label: 'Note' }) || `Boost pack (${BOOST.credits} credits, $${BOOST.price})`;
    await hub.prepare(
      `INSERT INTO credit_ledger (client_id, care_plan_id, kind, credits, month, expires_on, note, actor_email) VALUES (?, ?, 'boost', ?, ?, ?, ?, ?)`
    ).bind(client.id, plan.id, BOOST.credits, monthOf(today), addYearsMonths(today, BOOST.months), note, who.email || '').run();
    return json({ ok: true, ...await careOverview(hub, today) }, 201);
  }
  return json({ error: 'Not found.' }, 404);
}
