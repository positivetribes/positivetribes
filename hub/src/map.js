// The Map (step 3, #/command/map): one card per hub project across every client, built only from what the hub and
// Salesforce already hold. Positive Tribes only (GET /api/admin/map behind handleAdmin's door); nothing here is stored.
// Per project: where it is (current phase, the bar running now, the next one), requirements progress for the current
// phase, what it waits on (dependencies + unanswered hub questions), answered questions not yet closed, open decisions (proposed requirements, items not decided)
// and the last decisions, plus risk flags worked out by the rules in RISK. Per client: overdue and due-this-week
// Salesforce Tasks (from the command center's cached Salesforce read) and the dependencies that sit on no project.

import { loadRequirements, refsByCard } from './requirements.js';
import { loadDependencies, hubToday } from './decisions.js';
import { windowEnd } from './dates.js';
import { dayMT, parseUtc } from './businesshours.js';

// Risk rules, kept as config so they can be tuned without touching the logic.
export const RISK = { milestoneDays: 14, questionDays: 10, taskWeekDays: 7, answeredDays: 3 };
const DONE_STAGES = ['signed_off', 'live'];

const addDays = (day, n) => { const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const daysBetween = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);

// Item numbers as the client sees them (#133), first five, so a flag says which questions to open.
const refs = qs => qs.slice(0, 5).map(q => `#${q.number}`).join(', ') + (qs.length > 5 ? ` and ${qs.length - 5} more` : '');
const days = n => `${n} day${n === 1 ? '' : 's'}`;
// "Dec 20": the Map never shows an ISO date.
const shortDay = day => new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
// The hub items a flag is about, so the Map links each one straight to its card.
const itemRefs = qs => qs.map(q => ({ id: q.id, number: q.number, title: q.title, owner: q.owner || null, age: q.age, due_date: q.due_date || null }));

// The flags for one project card. Pure, so the rules are tested on their own.
export function risksFor(p, today) {
  const out = [];
  const late = p.waiting.filter(d => d.late);
  // Each blocker says when it was needed and how late it is (design review 2026-12-09).
  const lateText = d => d.blocker.name + (d.needed_by && d.needed_by < today ? `, needed ${shortDay(d.needed_by)} (${days(daysBetween(d.needed_by, today))} late)` : '');
  if (late.length) out.push({ kind: 'late_blocker', level: 'high', text: late.length === 1 ? `Late blocker: ${lateText(late[0])}` : `${late.length} late blockers: ${late.slice(0, 2).map(lateText).join('; ')}` });
  const ph = p.requirements?.current;
  const end = p.phase?.window_end || p.now?.end_date || null;
  if (ph && end && end >= today && daysBetween(today, end) <= RISK.milestoneDays && ph.total - ph.built > 0) {
    const left = daysBetween(today, end);
    out.push({ kind: 'milestone_open', level: 'medium', text: `Phase ${p.phase.number} ${p.phase.stage === 'uat' ? 'testing ends' : 'ends'} ${shortDay(end)} (${left ? days(left) + ' left' : 'today'}): ${ph.total - ph.built} of ${ph.total} requirements not built` });
  }
  // One flag per question, at its worst reason: past due beats waiting 10+ days (design review 2026-12-09).
  const overdue = p.questions.filter(q => q.due_date && q.due_date < today);
  if (overdue.length) out.push({ kind: 'question_overdue', level: 'medium', text: `${overdue.length} question${overdue.length > 1 ? 's' : ''} past due: ${refs(overdue)}`, questions: itemRefs(overdue) });
  const stale = p.questions.filter(q => q.age >= RISK.questionDays && !overdue.includes(q));
  if (stale.length) out.push({ kind: 'question_waiting', level: 'medium', text: `${stale.length} question${stale.length > 1 ? 's' : ''} waiting ${RISK.questionDays}+ days: ${refs(stale)} (oldest ${days(Math.max(...stale.map(q => q.age)))})`, questions: itemRefs(stale) });
  // Answered but still open: the client is done, so it waits on us to act on the answer and close it. Housekeeping, so it
  // reaches Needs a look (medium) only once the oldest answer is RISK.answeredDays old; before that it is low and shows
  // only in the card's "Answered, ready to close" list (Eric, 2026-12-09, design review).
  const toClose = p.to_close || [];
  if (toClose.length) out.push({ kind: 'answered_open', level: Math.max(...toClose.map(q => q.age)) >= RISK.answeredDays ? 'medium' : 'low', text: `${toClose.length} question${toClose.length > 1 ? 's' : ''} answered, ready to close: ${refs(toClose)} (oldest answer ${days(Math.max(...toClose.map(q => q.age)))})`, questions: itemRefs(toClose) });
  // In the build, but no signed requirement, agreement mark or approved estimate says so: add its #number to the row
  // in the requirements file that covers it (or estimate it). Only on projects whose requirements file syncs.
  const unlinked = p.unlinked || [];
  if (unlinked.length) out.push({ kind: 'unlinked_build', level: 'medium', text: `${unlinked.length} change${unlinked.length > 1 ? 's' : ''} In the build with no requirement: ${refs(unlinked)}`, questions: itemRefs(unlinked) });
  const missing = p.missing_cards || [];
  if (missing.length) out.push({ kind: 'missing_card', level: 'low', text: `Requirement${missing.length > 1 ? 's' : ''} citing a card that doesn't exist: ${missing.slice(0, 5).map(m => `${m.ref} (#${m.number})`).join(', ')}${missing.length > 5 ? ` and ${missing.length - 5} more` : ''}` });
  if (!p.scheduled) out.push({ kind: 'no_timeline', level: 'low', text: 'No timeline entries' });
  return out;
}

export async function loadMap(db, { today = hubToday(), tasks = null, taskStatus = null, sfDomain = '' } = {}) {
  // Link each Task to its Salesforce record when the org's https domain is known.
  const sfBase = /^https:\/\/[^/]+$/.test(String(sfDomain).replace(/\/$/, '')) ? String(sfDomain).replace(/\/$/, '') : '';
  const [clients, projects, releases, entries, items, decisions, requirements, deps, allItems] = await Promise.all([
    db.prepare('SELECT id, slug, name, salesforce_account_id FROM clients ORDER BY id').all(),
    db.prepare('SELECT id, client_id, slug, name, phase, position FROM projects ORDER BY client_id, position, id').all(),
    db.prepare('SELECT id, client_id, project_id, number, name, summary, stage, uat_started, uat_days, uat_day_type FROM releases ORDER BY project_id, number').all(),
    db.prepare('SELECT id, client_id, project_id, release_id, label, start_date, end_date, kind FROM timeline_entries ORDER BY start_date, id').all(),
    db.prepare(`SELECT id, client_id, project_id, COALESCE(legacy_id, id) AS number, kind, title, owner, due_date, phase, created_at, updated_at,
      answer <> '' AND asks_back = 0 AS answered FROM items WHERE done = 0 AND (kind = 'question' OR phase = 'review')`).all(),
    db.prepare('SELECT id, client_id, project_id, decided_on, decided_by, summary, affects, price_change FROM decisions ORDER BY decided_on DESC, id DESC').all(),
    loadRequirements(db, null),
    loadDependencies(db, null, today, taskStatus),
    db.prepare(`SELECT i.id, i.client_id, i.project_id, COALESCE(i.legacy_id, i.id) AS number, i.kind, i.phase, i.done, i.title, i.owner, i.created_at, i.agreement_ref,
      EXISTS (SELECT 1 FROM change_estimates e WHERE e.item_id = i.id AND e.client_id = i.client_id AND e.status IN ('approved_now', 'approved_later')) AS approved
      FROM items i`).all()
  ]);
  const entryProject = new Map(entries.results.map(e => [String(e.id), e.project_id]));
  const releaseProject = new Map(releases.results.map(r => [String(r.id), r.project_id]));
  const itemProject = new Map(items.results.map(i => [String(i.id), i.project_id]));
  const projectOf = end => end.kind === 'timeline' ? entryProject.get(end.ref) ?? null
    : end.kind === 'release' ? releaseProject.get(end.ref) ?? null
    : end.kind === 'item' ? itemProject.get(end.ref) ?? null : null;
  const slim = d => ({ id: d.id, kind: d.kind, label: d.label, late: d.late, waiting: d.waiting, needed_by: d.needed_by || d.blocker.due || null, blocker: { kind: d.blocker.kind, ref: String(d.blocker.ref), name: d.blocker.name, done: d.blocker.done }, blocked: { kind: d.blocked.kind, ref: String(d.blocked.ref), name: d.blocked.name } });

  const tasksBy = new Map();
  for (const t of tasks || []) {
    if (t.IsClosed || !t.ActivityDate) continue;
    if (!tasksBy.has(t.AccountId)) tasksBy.set(t.AccountId, []);
    tasksBy.get(t.AccountId).push(t);
  }
  const week = addDays(today, RISK.taskWeekDays);

  return clients.results.map(c => {
    const own = arr => arr.filter(x => x.client_id === c.id);
    const cDeps = own(deps);
    // Card numbers every agreed requirement of this client names (any project: a row may cite a card on another list).
    const cReqs = requirements.filter(r => r.client_id === c.id);
    const linkedCards = refsByCard(cReqs.flatMap(r => r.rows));
    const cItems = own(allItems.results);
    const numbers = new Set(cItems.map(i => i.number));
    const cards = own(projects.results).map(p => {
      const phases = releases.results.filter(r => r.project_id === p.id);
      const cur = phases.find(r => !DONE_STAGES.includes(r.stage));
      const phaseOf = (r, window_end) => ({ id: r.id, number: r.number, name: r.name, summary: r.summary || '', stage: r.stage, window_end });
      const phase = cur ? phaseOf(cur, cur.uat_started ? windowEnd(cur.uat_started, cur.uat_days, cur.uat_day_type) : null)
        : phases.length ? phaseOf(phases.at(-1), null) : null;
      const bars = entries.results.filter(e => e.project_id === p.id && ['work', 'ongoing', 'proposed'].includes(e.kind));
      // Now: the running bar for the current phase, else the running bar that ends soonest (long umbrella bars lose).
      const running = bars.filter(e => e.start_date <= today && (e.end_date || e.start_date) >= today && e.kind !== 'ongoing')
        .sort((a, b) => (a.end_date || a.start_date).localeCompare(b.end_date || b.start_date));
      const now = (cur && running.find(e => e.release_id === cur.id)) || running[0] || null;
      const next = bars.find(e => e.start_date > today) || null;
      const req = requirements.find(r => r.project_id === p.id);
      const n = phase ? String(phase.number) : null;
      const requirements_ = req ? {
        counts: req.counts, current: n && req.phases[n] ? { phase: phase.number, ...req.phases[n] } : null,
        proposed: req.rows.filter(r => r.state === 'proposed').map(r => ({ ref: r.ref, text: r.text })),
        last_sync: req.last_sync?.synced_at || null
      } : null;
      // Open questions split in two: no answer yet, or our answer asks something back (waiting on the client), and answered
      // but not closed (waiting on us).
      const asked = own(items.results).filter(i => i.project_id === p.id && i.kind === 'question');
      const to_close = asked.filter(i => i.answered)
        .map(i => ({ id: i.id, number: i.number, title: i.title, owner: i.owner, age: daysBetween(dayMT(parseUtc(i.updated_at || i.created_at)), today) }))
        .sort((a, b) => b.age - a.age);
      const questions = asked.filter(i => !i.answered)
        .map(i => ({ id: i.id, number: i.number, title: i.title, owner: i.owner, due_date: i.due_date || null, age: daysBetween(dayMT(parseUtc(i.created_at)), today) }))
        .sort((a, b) => (a.due_date || '9').localeCompare(b.due_date || '9') || b.age - a.age);
      // Step 3 of the requirement links plan: open changes In the build that nothing signed covers, and requirement rows
      // that cite a card number this client doesn't have. Only for a project whose requirements file syncs.
      const unlinked = req ? cItems.filter(i => i.project_id === p.id && i.kind === 'change' && i.phase === 'full' && !i.done
        && !linkedCards.has(i.number) && !i.agreement_ref && !i.approved)
        .map(i => ({ id: i.id, number: i.number, title: i.title, owner: i.owner, age: daysBetween(dayMT(parseUtc(i.created_at)), today) })) : [];
      const missing_cards = req ? req.rows.filter(r => r.state === 'agreed' && r.hub_refs)
        .flatMap(r => String(r.hub_refs).split(',').map(Number).filter(n => n && !numbers.has(n)).map(number => ({ ref: r.ref, number }))) : [];
      const undecided = own(items.results).filter(i => i.project_id === p.id && i.kind !== 'question' && i.phase === 'review').length;
      const card = {
        id: p.id, slug: p.slug, name: p.name, stage: p.phase, phase, now, next,
        scheduled: entries.results.some(e => e.project_id === p.id),
        requirements: requirements_,
        waiting: cDeps.filter(d => d.waiting && projectOf(d.blocked) === p.id).map(slim),
        questions, to_close, undecided, unlinked, missing_cards,
        decisions: own(decisions.results).filter(d => d.project_id === p.id).slice(0, 3).map(d => ({ ...d, price_change: Boolean(d.price_change) }))
      };
      card.risks = risksFor(card, today);
      return card;
    });
    const open = tasksBy.get(c.salesforce_account_id) || [];
    const task = t => ({ id: t.Id, subject: t.Subject, due: t.ActivityDate, url: sfBase && /^00T/.test(t.Id || '') ? `${sfBase}/lightning/r/Task/${t.Id}/view` : null });
    const clientRisks = [];
    const overdue = open.filter(t => t.ActivityDate < today).sort((a, b) => a.ActivityDate.localeCompare(b.ActivityDate));
    if (overdue.length) {
      // Name each overdue Task (subject, due date, days late) so the flag says what to do, not just how many.
      const items = overdue.map(t => ({ ...task(t), late: daysBetween(t.ActivityDate, today) }));
      const named = items.slice(0, 3).map(t => `"${t.subject || 'Task'}" (${t.late} day${t.late === 1 ? '' : 's'} late)`).join(', ');
      clientRisks.push({ kind: 'task_overdue', level: 'medium', items,
        text: `${overdue.length} Salesforce Task${overdue.length > 1 ? 's' : ''} overdue: ${named}${overdue.length > 3 ? ` and ${overdue.length - 3} more` : ''}` });
    }
    const across = cDeps.filter(d => d.waiting && projectOf(d.blocked) == null);
    if (across.some(d => d.late)) clientRisks.push({ kind: 'late_blocker', level: 'high', text: `${across.filter(d => d.late).length} late blocker${across.filter(d => d.late).length > 1 ? 's' : ''} on a key date` });
    return {
      id: c.id, slug: c.slug, name: c.name,
      tasks: tasks ? { overdue: overdue.map(task), week: open.filter(t => t.ActivityDate >= today && t.ActivityDate <= week).sort((a, b) => a.ActivityDate.localeCompare(b.ActivityDate)).map(task), open: open.length } : null,
      across: across.map(slim),
      decisions: own(decisions.results).filter(d => d.project_id == null).slice(0, 3).map(d => ({ ...d, price_change: Boolean(d.price_change) })),
      dates: own(entries.results).filter(e => ['milestone', 'deadline'].includes(e.kind) && e.start_date >= today).slice(0, 3).map(e => ({ label: e.label, date: e.start_date, kind: e.kind })),
      risks: clientRisks,
      projects: cards
    };
  }).filter(c => c.projects.length);
}
