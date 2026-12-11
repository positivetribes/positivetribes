// The command center: Positive Tribes' home page in the hub (#/command). Today, Clients and each client's (the full Inbox list is
// the bell's "See all" page, #/command/inbox, with no tab of its own)
// page, read from /api/admin (Salesforce live, plus Eric's notes, steps and the daily synced activity).
// index.html draws the hub header and the tab row, then calls show(container, sub) on every #/command/... route.
window.CommandCenter = function createCommandCenter({ api: hubApi }) {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const safeUrl = u => /^https?:\/\//i.test(u || '') ? u : '';
  // A link inside the hub, such as #/uep/backlog/12 (opens in this tab).
  const appUrl = u => /^#\/[a-z0-9-]+\/[a-z]+(\/\d+)?$/.test(u || '') ? u : '';
  const TYPE = { meeting: 'Meeting', calendar: 'Calendar', email: 'Email', task: 'Task', case: 'Case', step: 'Next step', note: 'Note', close: 'Close date', stage: 'Stage', lead: 'Lead', stale: 'Quiet' };
  const to = { today: '#/command', inbox: '#/command/inbox', clients: '#/command/clients', client: id => '#/command/client/' + esc(id) };
  let overview = null, inbox = null, current = { box: null, sub: '' };

  const api = (path, options = {}) => hubApi('/admin' + path, options);
  // Step changes also go to Salesforce Tasks; the hub keeps the change when Salesforce cannot be reached and retries.
  const send = async (path, method, data) => {
    const result = await api(path, { method, body: JSON.stringify(data) });
    if (result?.salesforce === 'error') alert('Saved here, but Salesforce could not be updated just now. It will catch up the next time this page loads.');
    return result;
  };
  const $ = id => document.getElementById(id);

  const dayName = day => {
    if (!day) return '';
    const today = overview?.today || new Date().toISOString().slice(0, 10);
    const diff = Math.round((Date.parse(day) - Date.parse(today)) / 86400e3);
    if (diff === 0) return 'Today';
    if (diff === 1) return 'Tomorrow';
    if (diff === -1) return 'Yesterday';
    return new Date(day + 'T12:00:00Z').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  };
  const timeOf = at => at && at.length > 10 ? new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZone: 'America/Denver' }) : '';
  const ago = day => {
    if (!day) return 'never';
    const days = Math.round((Date.parse(overview?.today || day) - Date.parse(day)) / 86400e3);
    return days <= 0 ? 'today' : days === 1 ? 'yesterday' : days + ' days ago';
  };
  // "12 min ago", "3 h ago", "yesterday", "5 days ago" for a full timestamp.
  const seenAgo = at => {
    if (!at) return 'never';
    const mins = Math.round((Date.now() - Date.parse(at)) / 60000);
    if (mins < 15) return 'just now';
    if (mins < 60) return mins + ' min ago';
    if (mins < 24 * 60) return Math.round(mins / 60) + ' h ago';
    const days = Math.round(mins / 1440);
    return days === 1 ? 'yesterday' : days + ' days ago';
  };
  const ROLE = { ed: 'Director', staff: 'Staff' };
  // Visits are recorded from Nov 2, 2026; before that the hub did not keep them.
  const NOT_SEEN = 'No hub visit since Nov 2';
  const longDate = day => new Date(day + 'T12:00:00Z').toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

  function item(i, { showClient = true, showDay = false, controls = null, tick = null } = {}) {
    const url = safeUrl(i.url);
    const title = i.type === 'stale' ? `<a href="${to.client(i.accountId)}">${esc(i.title)}</a>` : url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(i.title)}</a>` : esc(i.title);
    const client = showClient && i.accountId && i.client ? `<a class="client-link" href="${to.client(i.accountId)}">${esc(i.client)}</a>` : '';
    const when = i.type === 'stale' ? (i.day ? 'Last contact ' + ago(i.day) : '') : [showDay ? dayName(i.day) : '', timeOf(i.at)].filter(Boolean).join(', ');
    const chip = i.reason ? `<span class="chip warn">${esc(i.reason)}</span>` : `<span class="chip${i.source === 'claude' ? ' claude' : ''}">${esc(TYPE[i.type] || i.type)}${i.source === 'claude' ? ' · suggested' : ''}</span>`;
    return `<li><div class="row"><div class="grow"><div class="title">${title}</div>
      <div class="meta">${[client, when ? esc(when) : '', i.detail ? esc(i.detail) : ''].filter(Boolean).join(' · ')}</div></div>${chip}${tick ? tick(i) : ''}</div>${controls ? controls(i) : ''}</li>`;
  }
  // Steps are Eric's own, so they can be completed from any list. Salesforce tasks stay read-only.
  // A small check at the end of the row, so each step stays one compact row.
  const doneControl = i => i.type === 'step' && i.id ? `<button type="button" class="tick" data-today-done="${esc(i.id)}" title="Mark done" aria-label="Mark done: ${esc(i.title)}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>` : '';
  // A quiet lead on Needs attention: add a dated follow-up Task, rate it Cold, or open it, all in Salesforce.
  const plusDays = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const leadControls = today => i => i.type !== 'lead' || !i.leadId ? '' : `<div class="row lead-actions" style="gap:8px;flex-wrap:wrap;margin-top:8px">
      <label class="small">Follow up on <input type="date" data-lead-date value="${esc(plusDays(today, 2))}" min="${esc(today)}"></label>
      <button type="button" class="btn small" data-lead-followup="${esc(i.leadId)}" data-lead-name="${esc(i.leadName || '')}">Add follow-up</button>
      <button type="button" class="btn small ghost" data-lead-cold="${esc(i.leadId)}">Rate Cold</button>
      ${safeUrl(i.url) ? `<a class="btn small ghost" href="${esc(safeUrl(i.url))}" target="_blank" rel="noopener">Open in Salesforce</a>` : ''}</div>`;
  // Long lists show the newest few, with the rest one click away.
  const RECENT_SHOWN = 10;
  function shortList(items, opts, shown = RECENT_SHOWN) {
    if (items.length <= shown + 2) return byDay(items, opts);
    const rest = items.slice(shown);
    return byDay(items.slice(0, shown), opts) + `<details class="more"><summary>Show ${rest.length} more</summary>${byDay(rest, opts)}</details>`;
  }
  // Today's Coming up and Recent panels fold to their heading; the choice is kept per browser.
  const foldKey = name => 'cc-fold-' + name;
  const foldOpen = name => { try { return localStorage.getItem(foldKey(name)) !== 'closed'; } catch { return true; } };
  const foldPanel = (name, title, span, items, body) =>
    `<details class="panel fold" data-fold="${esc(name)}"${foldOpen(name) ? ' open' : ''}><summary><h2>${esc(title)}<span class="count">${esc(span)} · ${items.length}</span></h2></summary>${body}</details>`;
  const wireFolds = box => box.querySelectorAll('details.fold[data-fold]').forEach(d => d.addEventListener('toggle', () => {
    try { localStorage.setItem(foldKey(d.dataset.fold), d.open ? 'open' : 'closed'); } catch {}
  }));
  function byDay(items, opts) {
    if (!items.length) return '<p class="empty">Nothing here.</p>';
    let html = '', last = null;
    for (const i of items) {
      if (i.day !== last) { if (last !== null) html += '</ul>'; html += `<div class="day">${esc(dayName(i.day))}</div><ul class="items">`; last = i.day; }
      html += item(i, opts);
    }
    return html + '</ul>';
  }

  function syncStatus(lastSync) {
    const el = $('cc-sync');
    if (!el) return;
    if (!lastSync) { el.textContent = 'Activity sync has not run yet'; return; }
    const hours = (Date.now() - Date.parse(lastSync.ran_at)) / 3600e3;
    el.textContent = 'Email and meetings synced ' + (hours < 1 ? 'within the hour' : hours < 36 ? Math.round(hours) + ' h ago' : Math.round(hours / 24) + ' days ago');
    el.classList.toggle('late', hours > 36);
  }
  const inboxBadge = n => { const el = $('cc-inbox-count'); if (el) el.textContent = n || ''; };
  // Care plans has two parts: the plans overview and Triage (Patch's suggestions). The tab's count is suggestions waiting.
  const careBadge = n => { const el = $('cc-care-count'); if (el) el.textContent = n || ''; if (overview) overview.carePending = n; };
  const careNav = active => `<nav class="seg small subnav" aria-label="Care plans">${[['care', '#/command/care', 'Overview'], ['triage', '#/command/care/triage', 'Triage']]
    .map(([key, href, label]) => `<a href="${href}"${key === active ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>`;
  // The bell in the header shows the same Inbox; tell it after a clear here.
  const inboxChanged = () => window.dispatchEvent(new Event('hub-inbox-changed'));
  function banners(data) {
    let html = '';
    if (data.salesforce === 'error') html += '<div class="banner">Salesforce could not be reached, so only your notes, steps and synced activity are shown. Reload the page in a minute.</div>';
    if (data.salesforce === 'off') html += '<div class="banner">Salesforce is not connected on this deployment, so no clients are listed.</div>';
    if (data.lastSync && Date.now() - Date.parse(data.lastSync.ran_at) > 36 * 3600e3) html += '<div class="banner">The daily activity sync has not run in over 36 hours. Check the Claude routine.</div>';
    const ef = data.emailFiling?.latest;
    if (ef && ef.error) html += '<div class="banner">The nightly email filing check failed: ' + esc(ef.error) + '. Emails Gmail filed on the wrong client are not being moved.</div>';
    else if (ef && Date.now() - Date.parse(ef.ran_at) > 36 * 3600e3) html += '<div class="banner">The nightly email filing check has not run in over 36 hours. Check the hub Worker\'s cron logs.</div>';
    return html;
  }

  async function loadOverview(refresh) {
    overview = await api('/overview' + (refresh ? '?refresh=1' : ''));
    syncStatus(overview.lastSync);
    inboxBadge(overview.inboxCount);
    return overview;
  }

  // Days from today to due: calendar days, or for business-day windows the weekdays still to come.
  function daysLeft(today, due, business) {
    const t = Date.parse(today + 'T00:00:00Z'), end = Date.parse(due + 'T00:00:00Z');
    const calendar = Math.round((end - t) / 864e5);
    if (!business || calendar <= 0) return calendar;
    let left = 0;
    for (let d = t + 864e5; d <= end; d += 864e5) if (new Date(d).getUTCDay() % 6 !== 0) left++;
    return left;
  }
  // Suggestions and problems waiting for our reply: one row per item, most urgent first, top 3 with "show all".
  // Each row opens that item on the client's list, where the reply box is.
  const REPLY_SHOWN = 3;
  let replyAll = false;
  // Answers to our questions that came in since Eric last cleared them (the same rows as the Inbox). Got it clears them.
  const answersLine = data => {
    const rows = data.answers || [];
    if (!rows.length) return '';
    const row = (r, n) => `<li><a href="${esc(appUrl(r.url) || '#/command')}"><span class="who">${esc(r.client)}</span><span class="what">${esc(r.title)}</span>${r.text ? `<span class="said">${esc(r.text)}</span>` : ''}</a>
      <span class="meta">${esc(r.by || 'Someone')} · ${esc(dayName(dayOf(r.at)))}</span><button type="button" class="btn small ghost" data-answer-seen="${n}">Got it</button></li>`;
    return `<section class="panel needs-reply" aria-label="New answers"><p class="label"><strong>New answers</strong> <span class="muted small">${rows.length} to read</span></p><ul class="reply-list answers">${rows.map(row).join('')}</ul></section>`;
  };
  // `inNow` is the reply already shown as the Now card, so it is not listed twice.
  const needsReplyLine = (data, inNow = '') => {
    const rows = (data.needsReply || []).filter(r => r.workspace + '/' + r.id !== inNow);
    if (!rows.length) return '';
    const shown = replyAll ? rows : rows.slice(0, REPLY_SHOWN);
    const row = r => `<li class="${r.late ? 'late' : ''}"><a href="#/${esc(r.workspace)}/backlog/${esc(r.id)}"><span class="who">${esc(r.client)}</span>
      <span class="what">${esc(r.title)}</span></a>
      <span class="meta">${r.testing ? '<span class="pill testing">Test problem</span> ' : '<span class="pill">' + esc(r.kind === 'problem' ? 'Problem' : r.kind === 'request' ? 'Support request' : 'Change') + '</span> '}${r.due ? (r.late ? 'Late: reply was due ' : 'Reply by ') + esc(r.due) : (r.days === 0 ? 'today' : esc(r.days) + (r.days === 1 ? ' business day' : ' business days'))}</span>
      <a class="btn small" href="#/${esc(r.workspace)}/backlog/${esc(r.id)}">Reply</a></li>`;
    return `<section class="panel needs-reply" aria-label="Needs a reply"><p class="label"><strong>Needs a reply</strong> <span class="muted small">${rows.length} waiting on a first reply · target: 1 business day</span></p>
      <ul class="reply-list">${shown.map(row).join('')}</ul>
      ${rows.length > REPLY_SHOWN ? `<button type="button" class="link" id="reply-toggle">${replyAll ? 'Show fewer' : 'Show all ' + rows.length}</button>` : ''}</section>`;
  };
  // Estimates waiting on a client's director, and approved changes still to bill and schedule.
  const estimatesLine = data => {
    const e = data.estimates || { waiting: [], toHandle: [], taskFailed: [] };
    if (!e.waiting.length && !e.toHandle.length) return { toHandle: '', waiting: '', late: false };
    const wait = r => `<li><a href="${esc(r.url)}"><span class="who">${esc(r.client)}</span> <span class="what">${esc(r.title)}</span></a>
      <span class="meta">${r.parts_label ? esc(r.parts_label) + ' · ' : ''}${r.pick ? 'up to ' : ''}${esc(r.hours_label)} · ${esc(r.price_label)}${r.donated ? ' donated' : ''} · ${r.days_waiting > 0 ? esc(r.days_waiting) + (r.days_waiting === 1 ? ' day' : ' days') + ' waiting' : 'sent today'}</span></li>`;
    // The client decides these, so each client folds to one line (count, hours, value, oldest); open it for the items.
    const money = c => '$' + (c / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
    const waitGroups = rows => Object.values(rows.reduce((g, r) => { (g[r.client_id] ||= []).push(r); return g; }, {}));
    const waitGroup = rows => {
      const first = rows[0], mins = rows.reduce((n, r) => n + r.minutes, 0), hrs = mins / 60;
      const cents = rows.reduce((n, r) => n + r.price_cents, 0), gift = rows.filter(r => r.donated).reduce((n, r) => n + r.price_cents, 0);
      const oldest = Math.max(...rows.map(r => r.days_waiting || 0));
      return `<details class="est-group${oldest >= 7 ? ' late' : ''}"><summary><span class="who">${esc(first.client)}</span>
        <span class="meta">${rows.length} estimate${rows.length === 1 ? '' : 's'} · ${esc(Number.isInteger(hrs) ? hrs : hrs.toFixed(1))} h · ${esc(money(cents))}${gift ? ' (' + esc(money(gift)) + ' donated)' : ''} · ${oldest > 0 ? 'oldest ' + esc(oldest) + (oldest === 1 ? ' day' : ' days') : 'sent today'}</span></summary>
        <ul class="reply-list">${rows.map(wait).join('')}</ul></details>`;
    };
    const handle = r => `<li><a href="${esc(r.url)}"><span class="who">${esc(r.client)}</span> <span class="what">${esc(r.title)}</span></a>
      <span class="meta">${r.parts_label ? esc(r.parts_label) + ' · ' : ''}${r.status === 'approved_now' ? 'Add now · ' + esc(r.price_label) + (r.donated ? ' donated, schedule only' : '') : 'After launch · ' + esc(r.credits_label)}${r.sf_error ? ' · <strong>Salesforce Task failed</strong>' : ''}</span></li>`;
    return {
      // Approved changes are ours to bill and schedule: Your move.
      toHandle: e.toHandle.length ? `<section class="panel needs-reply" aria-label="Approved changes"><p class="label"><strong>Approved changes to bill and schedule</strong> <span class="muted small">${e.toHandle.length}${e.taskFailed.length ? ' · ' + e.taskFailed.length + ' without a Salesforce Task' : ''}</span></p><ul class="reply-list">${e.toHandle.map(handle).join('')}</ul></section>` : '',
      // Estimates the client still has to decide: Waiting on clients. Late once one has waited a week.
      waiting: e.waiting.length ? `<p class="label"><strong>Estimates waiting for the client</strong> <span class="muted small">${e.waiting.length}</span></p>${waitGroups(e.waiting).map(waitGroup).join('')}` : '',
      late: e.waiting.some(r => (r.days_waiting || 0) >= 7)
    };
  };
  // Donated by Positive Tribes this year, across clients: one quiet line for funder reports.
  const donatedTile = data => {
    const d = data.donated || [];
    if (!d.length) return '';
    const minutes = d.reduce((n, r) => n + r.minutes, 0), cents = d.reduce((n, r) => n + r.value_cents, 0), hrs = minutes / 60;
    return tile(esc(Number.isInteger(hrs) ? hrs : hrs.toFixed(1)) + ' h', 'donated this year · $' + esc((cents / 100).toLocaleString('en-US', { maximumFractionDigits: 0 })) + ' · see all',
      d.map(r => r.client + ' ' + r.value_label).join(', '), '#/command/donated');
  };
  const tile = (num, unit, title, href) => `<${href ? `a href="${esc(href)}"` : 'div'} class="tile"${title ? ` title="${esc(title)}"` : ''}><span class="num">${num}</span><span class="unit">${unit}</span></${href ? 'a' : 'div'}>`;
  // Last week's website numbers (the Monday digest: leads and gifts from Salesforce, visits from Cloudflare Web Analytics).
  // One line; open it for sources, pages, a leads trend and Run now.
  const webPart = data => {
    const w = data.web;
    const run = '<button type="button" class="link" id="web-run">Run now</button>';
    // Nothing saved yet (before the first Monday run): still offer Run now.
    if (!w) return { tiles: '', body: `<p class="muted small"><strong>Website:</strong> no weekly digest yet; the first runs Monday morning. ${run}</p>`, late: false };
    const day = d => new Date(d + 'T12:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
    const end = new Date(Date.parse(w.week + 'T12:00:00Z') + 6 * 864e5).toISOString().slice(0, 10);
    if (!w.digest) return { tiles: '', body: `<p class="small"><strong>Website:</strong> last week's numbers could not be fetched (${esc(w.error)}). ${run}</p>`, late: true };
    const d = w.digest, n = (v, one, many) => esc(v) + ' ' + (v === 1 ? one : many);
        const usd = v => '$' + esc(Number(v).toLocaleString('en-US', { maximumFractionDigits: 0 }));
    const pct = p => p && p.before ? ' · ' + (p.now >= p.before ? '+' : '−') + esc(Math.abs(Math.round((p.now - p.before) / p.before * 100))) + '%' : '';
    const tiles = [
      d.visits ? tile(esc(d.visits.now), (d.visits.now === 1 ? 'visit' : 'visits') + pct(d.visits)) : '',
      d.leads ? tile(esc(d.leads.now), (d.leads.now === 1 ? 'new lead' : 'new leads') + ' from the site') : '',
      d.gifts ? tile(esc(d.gifts.now), (d.gifts.now === 1 ? 'gift' : 'gifts') + (d.given?.now ? ' · ' + usd(d.given.now) : '')) : ''
    ].join('');
    const parts = [d.sources?.[0] ? 'most from ' + esc(d.sources[0].source) : '', (d.notes || []).length ? (d.notes.length === 1 ? '1 source missing' : d.notes.length + ' sources missing') : ''].filter(Boolean);
    const vsRow = (label, p, money) => `<li><span class="what">${esc(label)}</span><span class="meta">${money ? usd(p.now) : esc(p.now)}</span><span class="meta muted">${money ? usd(p.before) : esc(p.before)} the week before</span></li>`;
    const rows = [d.visits && vsRow('Visits', d.visits), d.views && vsRow('Page views', d.views), d.leads && vsRow('New leads from the site (Salesforce)', d.leads),
      d.gifts && vsRow('Gifts', d.gifts), d.given && vsRow('Given', d.given, true)].filter(Boolean).join('');
    const trend = (w.trend || []).length > 1 ? `<p class="muted small">New leads by week: ${w.trend.map(t => esc(day(t.week)) + ' ' + esc(t.leads)).join(' · ')}</p>` : '';
    const late = w.error || (d.notes || []).length;
    return { tiles, late: Boolean(late), week: `${esc(day(w.week))} to ${esc(day(end))}`, body: `<details class="est-group${late ? ' late' : ''}"><summary><span class="who">Website details</span>
      <span class="meta">${parts.join(' · ') || 'sources, pages and trend'}</span></summary>
      ${w.error ? `<p class="small"><strong>The latest run failed:</strong> ${esc(w.error)}</p>` : ''}
      ${(d.notes || []).map(t => `<p class="small"><strong>Missing:</strong> ${esc(t)}</p>`).join('')}
      <ul class="reply-list">${rows}</ul>
      ${d.sources ? `<p class="label"><strong>Where visits came from</strong></p><ul class="reply-list">${d.sources.map(s => `<li><span class="what">${esc(s.source)}</span><span class="meta">${n(s.visits, 'visit', 'visits')}</span><span></span></li>`).join('') || '<li class="muted small">No visits.</li>'}</ul>` : ''}
      ${d.pages ? `<p class="label"><strong>Pages that show interest</strong></p><ul class="reply-list">${d.pages.map(p => vsRow(p.path, p)).join('')}</ul>` : ''}
      ${trend}<p class="muted small">Leads and gifts from Salesforce; visits from Cloudflare Web Analytics (sampled, so round numbers are estimates; our own visits are included). Saved ${esc(new Date(w.ranAt).toLocaleString())}. ${run}</p></details>` };
  };
  // The Monday project digest (src/mapdigest.js): what changed on the Map since last week, plus drift. Rust when drift or a failed run.
  const mapPart = data => {
    const m = data.mapDigest;
    const run = '<button type="button" class="link" id="map-run">Run now</button>';
    if (!m) return { body: `<p class="muted small"><strong>Projects:</strong> no weekly snapshot yet; the first is saved Monday morning. ${run}</p>`, late: false };
    const changes = m.changes || [], drift = m.drift || [];
    const parts = [m.changes === null ? 'first snapshot, changes from next week' : changes.length ? changes.length + (changes.length === 1 ? ' change' : ' changes') + ' since last week' : 'no changes since last week',
      drift.length ? drift.length + ' to tidy' : '', m.salesforceOk === false ? 'Salesforce did not answer' : ''].filter(Boolean);
    const late = Boolean(m.error || drift.length);
    const row = r => `<li><span class="who">${esc(r.client)}</span> <span class="what">${r.project ? esc(r.project) + ': ' : ''}${esc(r.text)}</span></li>`;
    return { late, body: `<details class="est-group${late ? ' late' : ''}"><summary><span class="who">Projects</span>
      <span class="meta">${esc(parts.join(' · '))}</span></summary>
      ${m.error ? `<p class="small"><strong>The latest run failed:</strong> ${esc(m.error)}</p>` : ''}
      ${drift.length ? `<p class="label"><strong>To tidy</strong></p><ul class="reply-list">${drift.map(row).join('')}</ul>` : ''}
      ${changes.length ? `<p class="label"><strong>Since last week</strong></p><ul class="reply-list">${changes.map(row).join('')}</ul>` : ''}
      <p class="muted small">A snapshot of the <a href="#/command/map">Map</a> (${esc(m.projects)} projects), saved Mondays. Saved ${esc(new Date(m.ranAt).toLocaleString())}. ${run}</p></details>` };
  };
  // Client feedback (src/feedback.js): one folded line, opening to the latest answers. Rust while a low score is in the last 30 days.
  const feedbackPart = data => {
    const f = data.feedback;
    if (!f || (!f.recent.length && !f.waiting)) return { body: '', late: false };
    const parts = [f.answered30 + (f.answered30 === 1 ? ' answer' : ' answers') + ' in 30 days', f.avgFive30 != null ? 'phases avg ' + f.avgFive30 + '/5' : '',
      f.low30 ? f.low30 + ' low' : '', f.waiting ? f.waiting + ' waiting for an answer' : ''].filter(Boolean);
    const when = d => new Date(String(d).replace(' ', 'T') + 'Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const row = r => `<li class="${r.low ? 'late' : ''}"><a href="#/${esc(r.workspace)}/home"><span class="who">${esc(r.client)}</span> <span class="what">${esc(r.label)}</span></a>
      <span class="meta">${r.low ? '<strong>' + esc(r.words) + '</strong>' : esc(r.words)} · ${esc(r.person || '')} · ${esc(when(r.answered_at))}${r.sf_error ? ' · <strong>Salesforce Task failed</strong>' : ''}</span>
      <span class="meta muted">${r.comment ? '“' + esc(r.comment) + '”' : ''}</span></li>`;
    return { late: f.low30 > 0, body: `<details class="est-group${f.low30 ? ' late' : ''}"><summary><span class="who">Client feedback</span>
      <span class="meta">${esc(parts.join(' · '))}</span></summary>
      ${f.recent.length ? `<ul class="reply-list">${f.recent.slice(0, 20).map(row).join('')}</ul>` : '<p class="muted small">No answers yet.</p>'}
      <p class="muted small">Asked in the hub after a sign-off, a shipped care request, 30 days after launch, and quarterly on a care plan. Each answer is a Salesforce Task; a low one adds a follow-up.</p></details>` };
  };
  // Email filing check (src/emailfix.js): one folded line listing the emails moved off another client's record this week.
  // Rust when a move failed. Quiet (hidden) when nothing moved.
  const emailFilingPart = data => {
    const f = data.emailFiling;
    if (!f || !f.moves.length) return { body: '', late: false };
    const failed = f.moves.filter(m => !m.ok).length, moved = f.moves.length - failed;
    const when = d => new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const row = m => `<li class="${m.ok ? '' : 'late'}"><span class="what">${esc(m.subject || 'Email')}</span>
      <span class="meta">${esc(m.contact)} · ${esc(m.from)} → ${m.ok ? '' : '<strong>failed:</strong> '}${esc(m.to)} · ${esc(when(m.at))}</span><span class="meta muted">${m.ok ? '' : esc(m.error || '')}</span></li>`;
    const parts = [moved ? moved + (moved === 1 ? ' email' : ' emails') + ' moved to the right client' : '', failed ? failed + ' could not be moved' : ''].filter(Boolean);
    return { late: failed > 0, body: `<details class="est-group${failed ? ' late' : ''}"><summary><span class="who">Email filing</span>
      <span class="meta">${esc(parts.join(' · '))}</span></summary><ul class="reply-list">${f.moves.slice(0, 30).map(row).join('')}</ul>
      <p class="muted small">Each night the hub moves Gmail-logged emails filed on another client's record to the contact's own Opportunity (or Account). Last 7 days.</p></details>` };
  };
  // Automations (src/automations.js, kits/automations): one folded line. "All N hub jobs running" (plus whether
  // Healthchecks is connected) when nothing is wrong; rust, naming what is late, failing or down, otherwise. Opened, it
  // lists Needs you (each with its next step) above Running (time of the last good run only).
  const automationsPart = data => {
    const a = data.automations;
    if (!a || (!a.jobs.length && !a.checks.length)) return { body: '', late: false };
    const hours = d => d ? (Date.now() - Date.parse(/Z$|[+-]\d\d:\d\d$/.test(d) ? d : String(d).replace(' ', 'T') + 'Z')) / 3600e3 : null;
    const ago = d => {
      const h = hours(d);
      if (h === null) return 'never';
      return h < 1 ? 'under an hour ago' : h < 48 ? Math.round(h) + ' h ago' : Math.round(h / 24) + ' days ago';
    };
    // The error kind in words (jobs.js stores only a class name or an HTTP status, never a message).
    const why = k => !k ? '' : /^HTTP 40[13]$/.test(k) ? 'sign-in refused (' + k.slice(5) + ')' : k === 'HTTP 429' ? 'rate limited (429)'
      : /^HTTP 5/.test(k) ? 'the service it calls failed (' + k.slice(5) + ')' : k === 'TimeoutError' ? 'timed out'
      : k === 'ReportedError' ? 'the run reported a problem' : k;
    const WORDS = { late: 'late', failing: 'failing', down: 'down' };
    const problems = [], running = [];
    for (const j of a.jobs) {
      if (j.state === 'failing') {
        const signIn = /^HTTP 40[13]$/.test(j.error);
        problems.push({ name: j.label, state: 'failing', meta: [why(j.error), 'last good run ' + ago(j.lastOk)].filter(Boolean).join(' · '),
          next: signIn && j.fix ? 'Check ' + j.fix + '.' : 'Read the error in Cloudflare > tribe-hub > Logs (or npx wrangler tail tribe-hub).' });
      } else if (j.state === 'late') {
        const h = hours(j.lastOk);
        problems.push({ name: j.label, state: 'late', meta: 'last good run ' + ago(j.lastOk),
          next: j.name === 'daily-sync' ? j.fix.charAt(0).toUpperCase() + j.fix.slice(1) + '.' : (h === null ? 'No run yet' : 'No good run for ' + Math.round(h) + ' h') + "; check tribe-hub's cron triggers and Logs." });
      } else running.push({ name: j.label, meta: j.state === 'waiting' ? 'waiting for its first run' : ago(j.lastOk) });
    }
    for (const c of a.checks) {
      if (c.status === 'down') problems.push({ name: c.name, state: 'down', meta: 'Healthchecks · last ping ' + ago(c.lastPing), next: 'Open healthchecks.io for its last ping and the job\'s own logs.' });
      else running.push({ name: c.name, meta: c.status === 'paused' ? 'paused' : c.status === 'new' ? 'no ping yet' : c.status === 'grace' ? 'running late, still in its grace time' : ago(c.lastPing) });
    }
    const hc = a.checksError === 'not set up' ? 'Healthchecks not connected' : a.checksError ? 'Healthchecks unread' : '';
    const hcLine = !hc ? '' : `<p class="small"><strong>Healthchecks:</strong> ${esc(a.checksError === 'not set up' ? 'not connected · add the read-only HC_READ_KEY Worker secret' : 'could not be read (' + why(a.checksError) + '); showing the last list')}</p>`;
    const late = problems.length > 0;
    const hubJobs = a.jobs.length, checks = a.checks.filter(c => c.status !== 'paused').length;
    const summary = late
      ? problems.slice(0, 3).map(r => r.name + ' ' + WORDS[r.state]).join(' · ') + (problems.length > 3 ? ' · ' + (problems.length - 3) + ' more' : '')
      : ['All ' + hubJobs + ' hub jobs' + (checks ? ' and ' + checks + ' checks' : '') + ' running', hc].filter(Boolean).join(' · ');
    const label = (t, n) => `<p class="label"><strong>${esc(t)}</strong> <span class="muted small">${n}</span></p>`;
    const bad = r => `<li class="late"><span class="what">${esc(r.name)}</span><span class="meta"><strong>${esc(r.state)}</strong> · ${esc(r.meta)}</span>
      <span class="fix small">Next: ${esc(r.next)}</span></li>`;
    const ok = r => `<li><span class="what">${esc(r.name)}</span><span class="meta">${esc(r.meta)}</span></li>`;
    return { late, body: `<details class="est-group${late ? ' late' : ''}"><summary><span class="who">Automations</span>
      <span class="meta">${esc(summary)}</span></summary>
      ${problems.length ? label('Needs you', problems.length) + `<ul class="reply-list">${problems.map(bad).join('')}</ul>` : ''}
      ${label('Running', running.length)}<ul class="reply-list">${running.map(ok).join('')}</ul>${hcLine}
      <p class="muted small">Healthchecks emails you when a check stops. Registry and rules: kits/automations.</p></details>` };
  };
  // PoC use (src/pocusage.js): one folded line per prospect PoC, last 7 days, opening to each person. Quiet edge; never rust.
  const pocPart = data => {
    const list = data.pocs || [];
    if (!list.length) return { body: '' };
    const when = d => d ? new Date(String(d).replace(' ', 'T') + 'Z').toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
    const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
    const one = p => {
      if (!p.ok) return `<details class="est-group"><summary><span class="who">${esc(p.client)} PoC</span><span class="meta">could not be read just now</span></summary></details>`;
      const screens = p.people.reduce((n, x) => n + x.screens, 0);
      const line = p.people.length ? [plural(p.people.length, 'person'), plural(screens, 'screen')].join(' · ')
        : 'no visits in 7 days' + (p.lastEver ? ' · last ' + when(p.lastEver) : ' · none logged yet');
      const row = x => `<li><span class="who">${esc(x.email)}</span> <span class="what">${esc(plural(x.days, 'day'))}, ${esc(plural(x.screens, 'screen'))}</span>
        <span class="meta">${esc(Object.entries(x.sites).map(([k, v]) => k + ' ' + v).join(' · '))} · last ${esc(when(x.last))}</span></li>`;
      return `<details class="est-group"><summary><span class="who">${esc(p.client)} PoC</span><span class="meta">${esc(line)}</span></summary>
        ${p.people.length ? `<ul class="reply-list">${p.people.map(row).join('')}</ul>` : ''}
        <p class="muted small"><a href="#/${esc(p.workspace)}/home">${esc(p.name)}</a>. Screens opened on the PoC sites while signed in, last 7 days; our own visits are left out.</p></details>`;
    };
    return { body: list.map(one).join('') };
  };
  // Client phases in testing, one row each. Late only once the window has passed.
  const countdownRows = data => {
    const rows = (data.testing || []).map(r => {
      const business = r.dayType === 'business', left = daysLeft(data.today, r.due, business), unit = business ? 'business day' : 'day';
      const when = left === 0 ? 'due today' : Math.abs(left) + ' ' + unit + (Math.abs(left) === 1 ? '' : 's') + (left < 0 ? ' over' : ' left');
      return `<li class="${left < 0 ? 'late' : ''}"><a href="#/${esc(r.workspace)}/home"><span class="who">${esc(r.client)}</span><span class="what">${esc(r.project)} ${esc(r.phase)} testing and sign-off</span></a>
        <span class="meta">${esc(when)} · ${esc(dayName(r.due))}</span><span class="meta muted">${r.autoAccept ? 'accepted unless problems are listed' : ''}</span></li>`;
    });
    return { html: rows.length ? `<p class="label"><strong>Testing and sign-off</strong> <span class="muted small">${rows.length}</span></p><ul class="reply-list">${rows.join('')}</ul>` : '',
      late: (data.testing || []).some(r => daysLeft(data.today, r.due, r.dayType === 'business') < 0) };
  };

  // "Not now" only hides an item for the rest of today, in this browser.
  const skipKey = () => 'now-skipped-' + (overview?.today || '');
  const skipped = () => { try { return JSON.parse(localStorage.getItem(skipKey()) || '[]'); } catch { return []; } };
  // "Done" hides an item for 7 days (until a date), in this browser. It comes back after that if it still applies.
  const DONE_DAYS = 7, doneKey = 'now-done';
  const doneMap = () => { try { return JSON.parse(localStorage.getItem(doneKey) || '{}') || {}; } catch { return {}; } };
  const doneUntil = today => new Date(Date.parse(today + 'T12:00:00Z') + DONE_DAYS * 864e5).toISOString().slice(0, 10);
  const nowId = i => [i.type, i.id || i.title, i.accountId || ''].join('|');
  const replyNow = data => (data.needsReply || []).map(r => ({
    type: 'reply', id: r.workspace + '/' + r.id, title: r.title, client: r.client, url: `#/${r.workspace}/backlog/${r.id}`, score: r.late ? 100 : r.soon ? 92 : 80, // late = a missed support target, ranked with missed deadlines
    why: r.late ? `Late: the reply was due ${r.due || r.days + ' business days ago'}` : r.soon ? `Reply due soon: by ${r.due}` : 'A client is waiting on your reply',
    detail: r.testing ? 'Test problem' : r.kind === 'problem' ? 'Problem' : r.kind === 'request' ? 'Support request' : 'Suggested change'
  }));
  const nowList = data => {
    const skip = skipped(), dones = doneMap(), isDone = i => (dones[nowId(i)] || '') > data.today;
    return [...(data.now || []), ...replyNow(data)].sort((a, b) => (b.score || 0) - (a.score || 0)).filter(i => !skip.includes(nowId(i)) && !isDone(i));
  };
  function nowCard(data, list = nowList(data)) {
    const skip = skipped(), dones = doneMap(), isDone = i => (dones[nowId(i)] || '') > data.today;
    // Nothing to do is one quiet line; with nothing needing attention either, it says so here instead of in its own panel.
    if (!list.length) return `<section class="panel nowcard quiet" aria-label="Now"><p class="why"><strong>Nothing needs you right now.</strong> <span class="muted">${skip.length || (data.now || []).some(isDone) ? 'You have skipped or finished everything for now. <button type="button" class="link" id="now-reset">Bring them back</button>' : (data.attention.length ? 'Nothing urgent.' : 'Nothing overdue or waiting.') + ' Pick something from Coming up.'}</span></p></section>`;
    const [top, ...rest] = list, inApp = top.type === 'stale' || top.type === 'reply';
    const url = top.type === 'stale' ? to.client(top.accountId) : top.type === 'reply' ? esc(top.url) : esc(safeUrl(top.url));
    const title = url ? `<a href="${url}"${inApp ? '' : ' target="_blank" rel="noopener"'}>${esc(top.title)}</a>` : esc(top.title);
    const client = top.client && top.type !== 'stale' ? (top.accountId ? `<a class="client-link" href="${to.client(top.accountId)}">${esc(top.client)}</a> · ` : esc(top.client) + ' · ') : '';
    return `<section class="panel nowcard" aria-label="Now"><p class="label">Now</p><h2>${title}</h2>
      <p class="why">${client}<strong>${esc(top.why)}</strong>${top.detail ? ' · <span class="muted">' + esc(top.detail) + '</span>' : ''}</p>
      ${top.type === 'reply' ? `<a class="btn primary" href="${url}">Reply</a> ` : top.type === 'step' && top.id ? `<button type="button" class="primary" data-today-done="${esc(top.id)}">Mark done</button> ` : `<button type="button" class="primary" id="now-done" data-id="${esc(nowId(top))}" data-account="${top.type === 'lead' ? '' : esc(top.accountId || '')}" data-title="${esc(top.title)}">Done</button> `}<button type="button" id="now-skip" data-id="${esc(nowId(top))}">Not now</button>
      ${rest.length ? `<p class="meta later">Then: ${rest.slice(0, 3).map(i => esc(i.title)).join(' · ')}</p>` : ''}</section>`;
  }
  function wireNow(box) {
    const save = ids => { try { localStorage.setItem(skipKey(), JSON.stringify(ids)); } catch {} renderToday(box, overview); };
    box.querySelector('#now-skip')?.addEventListener('click', e => save([...skipped(), e.currentTarget.dataset.id]));
    box.querySelector('#now-done')?.addEventListener('click', async e => {
      const btn = e.currentTarget, until = doneUntil(overview.today), m = doneMap();
      m[btn.dataset.id] = until;
      try { localStorage.setItem(doneKey, JSON.stringify(m)); } catch {}
      btn.disabled = true;
      try {
        // A client item also gets a tracked follow-up step due when it comes back. Leads have no client record to hold a step.
        if (btn.dataset.account) await send('/steps', 'POST', { accountId: btn.dataset.account, title: 'Follow up: ' + btn.dataset.title, dueDate: until });
        await loadOverview(true); // re-read Salesforce so the next card is ranked on fresh data
      } catch (error) { alert(error.message); }
      renderToday(box, overview);
    });
    box.querySelector('#web-run')?.addEventListener('click', async e => {
      const btn = e.currentTarget; btn.disabled = true; btn.textContent = 'Running…';
      try { const r = await send('/web/run', 'POST', {}); if (r.web) overview.web = r.web; if (!r.ran) alert(r.reason || 'The website digest did not run.'); } catch (error) { alert(error.message); }
      renderToday(box, overview);
    });
    box.querySelector('#map-run')?.addEventListener('click', async e => {
      const btn = e.currentTarget; btn.disabled = true; btn.textContent = 'Running…';
      try { const r = await send('/map/run', 'POST', {}); if (r.mapDigest) overview.mapDigest = r.mapDigest; if (!r.ran) alert(r.reason || 'The project digest did not run.'); } catch (error) { alert(error.message); }
      renderToday(box, overview);
    });
    box.querySelectorAll('[data-answer-seen]').forEach(b => b.addEventListener('click', async e => {
      const btn = e.currentTarget, r = (overview.answers || [])[Number(btn.dataset.answerSeen)];
      if (!r) return;
      btn.disabled = true;
      try {
        await send('/inbox/clear', 'POST', { items: [{ backlog: r.backlog, eventIds: r.eventIds }] });
        overview.answers = overview.answers.filter(a => a !== r);
        overview.inboxCount = Math.max(0, (overview.inboxCount || 1) - 1); inboxBadge(overview.inboxCount); inboxChanged();
      } catch (error) { btn.disabled = false; alert(error.message); }
      renderToday(box, overview);
    }));
    box.querySelector('#reply-toggle')?.addEventListener('click', () => { replyAll = !replyAll; renderToday(box, overview); });
    box.querySelector('#now-reset')?.addEventListener('click', () => { try { localStorage.removeItem(doneKey); } catch {} save([]); });
  }

  function renderToday(box, data) {
    const attention = data.attention.slice().sort((a, b) => (a.day || '').localeCompare(b.day || ''));
    const est = estimatesLine(data), cd = countdownRows(data), web = webPart(data), donated = donatedTile(data), fb = feedbackPart(data), ef = emailFilingPart(data), au = automationsPart(data), poc = pocPart(data), mp = mapPart(data);
    const now = nowList(data), inNow = now[0]?.type === 'reply' ? now[0].id : '';
    const group = label => `<h3 class="group-label">${esc(label)}</h3>`;
    const hour = new Date().getHours();
    box.innerHTML = `${banners(data)}<div class="head"><div><p class="muted small">${esc(new Date(data.today + 'T12:00:00Z').toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' }))}</p><h2 class="greet">Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}</h2></div></div>
    ${group('Your move')}${nowCard(data, now)}${answersLine(data)}${needsReplyLine(data, inNow)}${est.toHandle}
    ${attention.length ? `<section class="panel needs-reply attention" aria-label="Needs attention"><p class="label"><strong>Needs attention</strong> <span class="muted small">${attention.length}</span></p><ul class="items">${attention.map(i => item(i, { showDay: !!i.day && i.type !== 'stale' && i.type !== 'lead', showClient: i.type !== 'stale', tick: doneControl, controls: leadControls(data.today) })).join('')}</ul></section>` : ''}
    ${cd.html || est.waiting ? `${group('Waiting on clients')}<section class="panel calm${cd.late || est.late ? ' late' : ''}" aria-label="Waiting on clients">${cd.html}${est.waiting}</section>` : ''}
    <div class="cols two">
      ${foldPanel('upcoming', 'Coming up', 'next 14 days', data.upcoming, shortList(data.upcoming, { tick: doneControl }, 5))}
      ${foldPanel('recent', 'Recent', 'last 14 days', data.recent, shortList(data.recent, undefined, 5))}
    </div>
    ${group('This week' + (web.week ? ' · ' + web.week : ''))}<section class="panel calm week${web.late || fb.late || ef.late || mp.late || au.late ? ' late' : ''}" aria-label="This week">
      ${web.tiles || donated ? `<div class="tiles">${web.tiles}${donated}</div>` : ''}${web.body}${au.body}${mp.body}${poc.body}${fb.body}${ef.body}</section>`;
    wireNow(box); wireFolds(box);
    box.onclick = async e => {
      const lead = e.target.closest('[data-lead-followup], [data-lead-cold]');
      if (lead) {
        const followup = 'leadFollowup' in lead.dataset;
        const body = followup ? { action: 'followup', dueDate: lead.closest('.lead-actions').querySelector('[data-lead-date]').value, name: lead.dataset.leadName } : { action: 'cold' };
        lead.disabled = true;
        try { await send('/leads/' + (lead.dataset.leadFollowup || lead.dataset.leadCold), 'POST', body); overview = null; again(); }
        catch (error) { lead.disabled = false; alert(error.message); }
        return;
      }
      const t = e.target.closest('[data-today-done]');
      if (!t) return;
      t.disabled = true;
      try { await send('/steps/' + t.dataset.todayDone, 'PATCH', { status: 'done' }); overview = null; again(); } catch (error) { t.disabled = false; alert(error.message); }
    };
  }

  function renderClients(box, data) {
    const cards = data.clients.map(c => {
      const stages = c.opportunities.filter(o => o.open).map(o => `<span class="chip" title="${esc(o.name)}">${esc(o.stage)}</span>`).join('') || '<span class="muted small">No open opportunities</span>';
      const oppStep = c.opportunities.find(o => o.open && o.nextStep);
      const next = c.nextStep ? `${esc(c.nextStep.title)}${c.nextStep.dueDate ? ` <span class="muted">· ${esc(dayName(c.nextStep.dueDate))}</span>` : ''}` : oppStep ? esc(oppStep.nextStep) : '<span class="muted">No next step</span>';
      return `<a class="card${c.active ? '' : ' inactive'}" href="${to.client(c.id)}"><div class="row"><h2 class="grow">${esc(c.name)}</h2>${c.workspace ? '<span class="chip">In the hub</span>' : ''}${c.pinned ? '<span class="chip">Pinned</span>' : ''}</div>
        <div class="stages">${stages}</div>
        <div class="small"><strong>Next:</strong> ${next}</div>
        <div class="meta">${c.hubNew ? `<strong class="hub-new">${esc(c.hubNew)} new in the hub</strong> · ` : ''}Last contact ${esc(ago(c.lastTouch))}${c.workspace ? (c.hubSeen ? ' · In the hub ' + esc(seenAgo(c.hubSeen)) : ' · ' + NOT_SEEN) : ''}${c.type ? ' · ' + esc(c.type) : ''}${c.openSteps > 1 ? ` · ${c.openSteps} open steps` : ''}</div></a>`;
    }).join('');
    box.innerHTML = `${banners(data)}<div class="head"><h2 class="greet">Clients</h2><p class="muted small">${data.clients.filter(c => c.active).length} active of ${data.clients.length}</p></div><div class="grid">${cards || '<p class="empty">No clients yet.</p>'}</div>`;
  }

  // ---- Inbox: what clients changed in their hub workspaces ----
  const dayOf = at => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));
  const KIND = { card: 'plan card', question: 'question', change: 'suggestion', problem: 'problem', request: 'support request', release: 'phase', idea: 'hub idea' };
  function actionName(i) {
    if (i.action === 'added') return 'New ' + (KIND[i.kind] || 'item');
    if (i.action === 'done') return i.kind === 'question' ? 'Marked answered' : i.kind === 'problem' ? 'Marked fixed' : 'Marked done';
    return { answered: 'Answered', reopened: 'Reopened', tier: 'Priority changed', phase: 'Phase changed', edited: 'Edited', deleted: 'Deleted', signed_off: 'Signed off', file_added: 'File added',
      card_added: 'New plan card', card_edited: 'Plan card edited', card_deleted: 'Plan card deleted', card_day: 'Plan board ticks and moves' }[i.action] || i.action;
  }
  const BACKLOG_STATUS = { off: 'The hub database is not connected.', not_ready: 'No change log yet.', error: 'Could not be read just now. Reload the page.' };

  function inboxRow(i, n, withStep = true) {
    const inApp = appUrl(i.url), url = inApp || safeUrl(i.url);
    const title = url && i.action !== 'deleted' ? `<a href="${esc(url)}"${inApp ? '' : ' target="_blank" rel="noopener"'}>${esc(i.title)}</a>` : esc(i.title);
    const meta = [i.actor ? esc(i.actor) : 'Someone', esc([dayName(dayOf(i.at)), timeOf(i.at)].filter(Boolean).join(', ')), i.eventIds.length > 1 ? i.eventIds.length + ' changes' : ''].filter(Boolean).join(' · ');
    const label = actionName(i) + (i.added && i.action !== 'added' ? ' · new' : '');
    return `<li data-row="${n}"><div class="row"><div class="grow"><div class="title">${title}</div><div class="meta">${meta}</div></div><span class="chip${i.action === 'added' || i.added ? ' warn' : ''}">${esc(label)}</span></div>
      ${i.detail ? `<p class="said">${esc(i.detail)}</p>` : ''}
      <div class="small">${withStep ? `<button class="link" data-step-for="${n}">Add next step</button>` : ''}<button class="link" data-clear="${n}">Clear</button></div></li>`;
  }

  function renderInbox(box, data) {
    inbox = data;
    inboxBadge(data.items.length);
    if (overview) overview.inboxCount = data.items.length;
    // Only workspaces with something new (or a read error) get a panel; an all-quiet page is one line.
    const panels = data.backlogs.filter(b => data.items.some(i => i.backlog === b.key) || BACKLOG_STATUS[b.status]).map(b => {
      const rows = data.items.map((i, n) => [i, n]).filter(([i]) => i.backlog === b.key);
      return `<section class="panel"><div class="row"><h2 class="grow">${esc(b.name)}<span class="count">${rows.length ? rows.length + ' new' : ''}</span></h2>${rows.length > 1 ? `<button type="button" data-clear-all="${esc(b.key)}">Clear all</button>` : ''}</div>
        <p class="small links"><a class="client-link" href="${to.client(b.accountId)}">Client page</a> · <a class="client-link" href="${esc(appUrl(b.url))}">Open workspace</a></p>
        ${BACKLOG_STATUS[b.status] ? `<div class="banner">${esc(BACKLOG_STATUS[b.status])}</div>` : ''}
        ${rows.length ? `<ul class="items">${rows.map(([i, n]) => inboxRow(i, n)).join('')}</ul>` : b.status === 'ok' ? '<p class="empty">Nothing new.</p>' : ''}</section>`;
    }).join('');
    const pt = data.patch || {};
    const patchPanel = pt.pending || (pt.demotions || []).length || (pt.answered || []).length || (pt.failedRuns || []).length ? `<section class="panel"><h2>Patch</h2><ul class="items">
      ${pt.pending ? `<li><a href="#/command/care/triage">${pt.pending} suggestion${pt.pending === 1 ? '' : 's'} waiting for you</a></li>` : ''}
      ${(pt.answered || []).map(a => `<li><a href="#/${esc(a.slug)}/backlog/${a.item_id}">${esc(a.client_name)} answered a question: ${esc(a.title)}</a></li>`).join('')}
      ${(pt.demotions || []).map(c => `<li><a href="#/command/care/triage">${esc(TRUST_NAME[c.trust_kind] || c.trust_kind)} went down to level ${c.to_level}: ${esc(c.reason)}</a></li>`).join('')}
      ${(pt.failedRuns || []).map(r => `<li class="muted">Patch run ${esc(r.started_at)}: ${esc(r.note)}</li>`).join('')}</ul></section>` : '';
    box.innerHTML = `<div class="head"><div><h2 class="greet">New from clients</h2><p class="muted small">${data.items.length ? 'What clients changed in their workspaces. Your own edits are left out.' : 'Nothing new in the client workspaces.'}</p></div></div>${patchPanel}<div class="cols">${panels}</div>`;
    wireInbox(box);
  }

  function wireInbox(box) {
    const clear = rows => send('/inbox/clear', 'POST', { items: rows.map(i => ({ backlog: i.backlog, eventIds: i.eventIds })) });
    const reload = async () => { renderInbox(box, await api('/inbox')); inboxChanged(); };
    box.onclick = async e => {
      const t = e.target.closest('[data-clear],[data-clear-all],[data-step-for]');
      if (!t) return;
      try {
        if (t.dataset.clear) { await clear([inbox.items[t.dataset.clear]]); await reload(); }
        else if (t.dataset.clearAll) { await clear(inbox.items.filter(i => i.backlog === t.dataset.clearAll)); await reload(); }
        else if (t.dataset.stepFor) {
          const i = inbox.items[t.dataset.stepFor];
          const form = document.createElement('form');
          form.className = 'inline';
          form.innerHTML = `<input type="text" name="title" maxlength="300" required aria-label="Next step"><input type="date" name="dueDate" aria-label="Due date"><button class="primary">Add and clear</button><p class="err"></p>`;
          form.title.value = ('Follow up: ' + i.title).slice(0, 300);
          form.onsubmit = async ev => {
            ev.preventDefault();
            try {
              await send('/steps', 'POST', { accountId: i.accountId, title: form.title.value, dueDate: form.dueDate.value || null });
              await clear([i]); overview = null; await reload();
            } catch (error) { form.querySelector('.err').textContent = error.message; }
          };
          t.parentElement.replaceWith(form);
          form.title.focus();
        }
      } catch (error) { alert(error.message); }
    };
  }

  // ---- One client: Salesforce record, steps, notes and timeline ----
  const lines = v => v.split('\n').map(s => s.trim()).filter(Boolean);
  function renderClient(box, data) {
    const c = data.client;
    const stepRow = s => `<li><div class="row"><label class="check grow"><input type="checkbox" data-step-done="${s.id}"><span><span class="title">${esc(s.title)}</span>${s.dueDate ? `<span class="meta"> · ${esc(dayName(s.dueDate))}</span>` : ''}${s.owner ? `<span class="meta"> · ${esc(s.owner)}</span>` : ''}</span></label>
      ${s.source === 'claude' ? `<span class="chip claude">Suggested</span>` : ''}</div>
      <div class="small">${s.source === 'claude' ? `<button class="link" data-step-keep="${s.id}">Keep</button>` : ''}<button class="link" data-step-dismiss="${s.id}"${s.url ? ' data-in-salesforce="1"' : ''}>${s.source === 'claude' ? 'Dismiss' : 'Remove'}</button>${s.url ? `<a class="link" href="${esc(safeUrl(s.url))}" target="_blank" rel="noopener">Salesforce ↗</a>` : ''}</div></li>`;
    const opps = c.opportunities.map(o => `<li><div class="row"><div class="grow"><div class="title"><a href="${esc(safeUrl(o.url))}" target="_blank" rel="noopener">${esc(o.name)}</a></div><div class="meta">${o.open ? 'Target ' + esc(dayName(o.closeDate)) : o.won ? 'Won' : 'Closed'}${o.nextStep ? ' · Next: ' + esc(o.nextStep) : ''}</div></div><span class="chip">${esc(o.stage)}</span></div></li>`).join('');
    const contacts = c.contacts.map(p => `<li><div class="title"><a href="${esc(safeUrl(p.url))}" target="_blank" rel="noopener">${esc(p.name)}</a>${p.title ? ` <span class="muted small">${esc(p.title)}</span>` : ''}</div><div class="meta">${p.email ? `<a href="mailto:${esc(p.email)}">${esc(p.email)}</a>` : ''}${p.phone ? ' · ' + esc(p.phone) : ''}</div></li>`).join('');
    const hubPeople = (c.hubPeople || []).map(p => `<li><div class="row"><div class="grow"><div class="title">${esc(p.name || p.email)} <span class="muted small">${esc(ROLE[p.role] || p.role)}</span></div><div class="meta">${p.last_seen_at ? 'Last in the hub ' + esc(seenAgo(p.last_seen_at)) : NOT_SEEN}</div></div></div></li>`).join('');
    const links = c.links.map(l => `<li><a href="${esc(safeUrl(l.url))}" target="_blank" rel="noopener">${esc(l.label)}</a></li>`).join('');
    const noteControls = i => i.type === 'note' ? `<div class="small"><button class="link" data-note-delete="${i.id}">Delete</button></div>` : '';
    const timeline = (list, empty) => list.length ? byDay(list, { showClient: false, controls: noteControls }) : `<p class="empty">${empty}</p>`;
    const site = c.website ? `<a href="${esc(safeUrl(/^https?:/i.test(c.website) ? c.website : 'https://' + c.website))}" target="_blank" rel="noopener">${esc(c.website)}</a>` : '';
    box.innerHTML = `<div class="head"><div><p class="small"><a href="${to.clients}" class="client-link">← All clients</a></p><h2 class="greet">${esc(c.name)}</h2><p class="muted small">${[esc(c.type), site].filter(Boolean).join(' · ')}</p></div>
      <div class="actions">${c.workspace ? `<a class="button primary" href="#/${esc(c.workspace)}/home">Open workspace</a>` : ''}<button type="button" id="pin">${c.pinned ? 'Unpin' : 'Pin to top'}</button><a class="button" href="${esc(safeUrl(c.url))}" target="_blank" rel="noopener">Open in Salesforce ↗</a></div></div>
    <div class="detail"><aside>
      ${(data.hubNew || []).length ? `<section class="panel" id="hub-new"><div class="row"><h2 class="grow">New in the hub<span class="count">${data.hubNew.length}</span></h2>${data.hubNew.length > 1 ? '<button type="button" data-clear-all="1">Clear all</button>' : ''}</div>
        <ul class="items">${data.hubNew.map(([i, n]) => inboxRow(i, n, false)).join('')}</ul></section>` : ''}
      <section class="panel"><h2>Next steps<span class="count">${data.steps.length}</span></h2>${data.steps.length ? `<ul class="items">${data.steps.map(stepRow).join('')}</ul>` : '<p class="empty">No open steps.</p>'}
        <form class="inline" id="add-step"><input type="text" name="title" placeholder="Add a next step" maxlength="300" required aria-label="Next step"><input type="date" name="dueDate" aria-label="Due date"><button class="primary">Add</button></form><p class="err" id="step-err"></p></section>
      <section class="panel"><h2>Opportunities</h2>${opps ? `<ul class="items">${opps}</ul>` : '<p class="empty">None in Salesforce.</p>'}</section>
      ${c.workspace ? `<section class="panel"><h2>In the hub</h2>${hubPeople ? `<ul class="items">${hubPeople}</ul>` : '<p class="empty">No one invited yet.</p>'}</section>` : ''}
      <section class="panel"><h2>People</h2>${contacts ? `<ul class="items">${contacts}</ul>` : '<p class="empty">No contacts in Salesforce.</p>'}</section>
      <section class="panel"><h2>Links</h2>${links ? `<ul class="items">${links}</ul>` : '<p class="empty">Add the prototype, Drive folder or docs.</p>'}
        <details><summary class="small">Edit links and sync matching</summary>
        <form id="meta"><p class="small muted">Links, one per line as <em>Name | https://…</em></p><textarea name="links" aria-label="Links">${esc(c.links.map(l => l.label + ' | ' + l.url).join('\n'))}</textarea>
        <p class="small muted">Extra email domains for the daily sync (Contacts' domains are used automatically)</p><textarea name="domains" aria-label="Extra email domains">${esc((c.match.domains || []).join('\n'))}</textarea>
        <p class="small muted">Extra email addresses</p><textarea name="emails" aria-label="Extra email addresses">${esc((c.match.emails || []).join('\n'))}</textarea>
        <p class="small muted">Keywords that mean this client (e.g. project names)</p><textarea name="keywords" aria-label="Keywords">${esc((c.match.keywords || []).join('\n'))}</textarea>
        <label class="check small"><input type="checkbox" name="hidden" ${c.hidden ? 'checked' : ''}> Hide this account from the command center</label>
        <p><button class="primary">Save</button></p><p class="err" id="meta-err"></p></form></details></section>
    </aside>
    <section class="panel"><h2>Timeline</h2>
      <form id="add-note"><textarea name="body" placeholder="Add a note: what happened, what was decided…" maxlength="4000" required aria-label="Note"></textarea><p class="note-save"><button class="primary">Save note</button></p><p class="err" id="note-err"></p></form>
      <h3>Coming up</h3>${timeline(data.future, 'Nothing scheduled.')}
      <div class="now">Now</div>
      ${timeline(data.past, 'No history yet.')}
    </section></div>`;
    wireClient(box, c);
    // Clearing here clears the bell too (same list); the card count in Clients follows on the next load.
    const hubPanel = box.querySelector('#hub-new');
    if (hubPanel) hubPanel.onclick = async e => {
      const t = e.target.closest('[data-clear],[data-clear-all]');
      if (!t) return;
      const rows = t.dataset.clearAll ? data.hubNew.map(([i]) => i) : [inbox.items[t.dataset.clear]];
      try { await send('/inbox/clear', 'POST', { items: rows.map(i => ({ backlog: i.backlog, eventIds: i.eventIds })) }); overview = null; inboxChanged(); again(); }
      catch (error) { alert(error.message); }
    };
  }

  function wireClient(box, c) {
    const fail = (id, error) => { box.querySelector('#' + id).textContent = error.message; };
    box.querySelector('#add-step').onsubmit = async e => {
      e.preventDefault(); const f = e.target;
      try { await send('/steps', 'POST', { accountId: c.id, title: f.title.value, dueDate: f.dueDate.value || null }); overview = null; again(); } catch (error) { fail('step-err', error); }
    };
    box.querySelector('#add-note').onsubmit = async e => {
      e.preventDefault();
      try { await send('/notes', 'POST', { accountId: c.id, body: e.target.body.value }); again(); } catch (error) { fail('note-err', error); }
    };
    const metaPayload = (overrides = {}) => {
      const f = box.querySelector('#meta');
      const links = lines(f.links.value).map(l => { const [label, ...rest] = l.split('|'); return { label: label.trim(), url: rest.join('|').trim() }; });
      return { links, match: { domains: lines(f.domains.value), emails: lines(f.emails.value), keywords: lines(f.keywords.value) }, pinned: c.pinned, hidden: f.hidden.checked, ...overrides };
    };
    box.querySelector('#meta').onsubmit = async e => {
      e.preventDefault();
      try { await send(`/clients/${c.id}/meta`, 'PUT', metaPayload()); overview = null; again(); } catch (error) { fail('meta-err', error); }
    };
    box.querySelector('#pin').onclick = async () => {
      try { await send(`/clients/${c.id}/meta`, 'PUT', metaPayload({ pinned: !c.pinned })); overview = null; again(); } catch (error) { fail('meta-err', error); }
    };
    box.onclick = async e => {
      const t = e.target.closest('[data-step-done],[data-step-keep],[data-step-dismiss],[data-note-delete]');
      if (!t) return;
      try {
        if (t.dataset.stepDone) await send('/steps/' + t.dataset.stepDone, 'PATCH', { status: 'done' });
        else if (t.dataset.stepKeep) await send('/steps/' + t.dataset.stepKeep, 'PATCH', { keep: true });
        else if (t.dataset.stepDismiss) {
          if (t.dataset.inSalesforce && !confirm('Remove this step? Its Salesforce Task is deleted too (it stays in the Salesforce Recycle Bin for 15 days).')) return;
          await send('/steps/' + t.dataset.stepDismiss, 'PATCH', { status: 'dismissed' });
        }
        else if (t.dataset.noteDelete) { if (!confirm('Delete this note?')) return; await api('/notes/' + t.dataset.noteDelete, { method: 'DELETE' }); }
        overview = null; again();
      } catch (error) { alert(error.message); }
    };
  }

  // ---- Documents: Positive Tribes' own and every client's, as links ----
  const DOC_KIND = { plan: 'Plan', process: 'Process', proposal: 'Proposal', agreement: 'Agreement', test_script: 'Test script', design: 'Design', link: 'Link', other: 'Document' };
  const DOC_STATUS = { '': 'No status', draft: 'Draft', sent: 'Sent', signed: 'Signed' };
  let docs = null, docEditing = null;
  const options = (map, value) => Object.entries(map).map(([k, l]) => `<option value="${esc(k)}"${k === value ? ' selected' : ''}>${esc(l)}</option>`).join('');

  function docForm(data, d) {
    const forOptions = '<option value="">Positive Tribes (only you)</option>' + data.clients.map(c => `<option value="${esc(c.slug)}"${c.slug === d.client ? ' selected' : ''}>${esc(c.name)}</option>`).join('');
    return `<details class="panel docform"${d.id ? ' open' : ''}><summary>${d.id ? 'Edit document' : '+ Add a document or link'}</summary><form id="doc-form">
      <div class="fields">
        <label class="wide">Link<input type="url" name="url" value="${esc(d.url)}" maxlength="1000" placeholder="https://docs.google.com/… or https://claude.ai/artifact/…"></label>
        <label class="wide">Title<input type="text" name="title" value="${esc(d.title)}" maxlength="200" required></label>
        <label>For<select name="client">${forOptions}</select></label>
        <label>Project<select name="project_id"></select></label>
        <label>Type<select name="kind">${options(DOC_KIND, d.kind)}</select></label>
        <label>Status<select name="status">${options(DOC_STATUS, d.status)}</select></label>
        <label>Date<input type="date" name="doc_date" value="${esc(d.doc_date || '')}"></label>
        <label class="wide">Note (optional)<input type="text" name="note" value="${esc(d.note)}" maxlength="500" placeholder="Coming after the Nov 4 budget call"></label>
        <label class="check wide"><input type="checkbox" name="visible"${d.visible ? ' checked' : ''}><span>Show it in the client's workspace</span></label>
      </div>
      <p class="actions"><button class="primary">${d.id ? 'Save' : 'Add document'}</button>${d.id ? ' <button type="button" id="doc-cancel">Cancel</button>' : ''}</p><p class="err" id="doc-err"></p></form></details>`;
  }

  // Signed papers first inside a group; otherwise the saved order.
  const bySigned = (a, b) => (b.status === 'signed') - (a.status === 'signed');
  let docOpenFolders = new Set(), docOpenGroups = new Set();
  const docDate = iso => iso ? new Date(iso + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '';

  function docRow(d, client) {
    const url = safeUrl(d.url);
    const meta = [DOC_KIND[d.kind], docDate(d.doc_date), d.note].filter(Boolean).map(esc).join(' · ');
    const seen = !d.client ? '' : d.visible ? '<span class="chip">Client sees it</span>' : '<span class="chip warn">Hidden from client</span>';
    return `<li${d.id === docEditing ? ' class="editing"' : ''}${client ? ` draggable="true" data-doc-drag="${d.id}"` : ''}><div class="row"><div class="grow"><div class="title">${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(d.title)}</a>` : esc(d.title)}</div><div class="meta">${meta}</div>${d.status || seen ? `<div class="chips">${d.status ? `<span class="chip">${esc(DOC_STATUS[d.status])}</span>` : ''}${seen}</div>` : ''}</div></div>
      <div class="small"><button class="link" data-doc-edit="${d.id}">Edit</button><button class="link" data-doc-delete="${d.id}">Delete</button></div></li>`;
  }

  // A client's documents are filed under its projects. Drag a document onto another folder to move it.
  function docFolders(client, mine) {
    const folders = [...client.projects.map(p => ({ id: p.id, name: p.name })), { id: null, name: 'General' }];
    return folders.map(f => {
      const here = mine.filter(d => (d.project_id || null) === f.id).sort(bySigned);
      if (f.id === null && !here.length && client.projects.length) return '';
      const key = client.slug + ':' + (f.id || 0);
      return `<details class="folder" data-folder="${esc(key)}" data-client="${esc(client.slug)}" data-project="${f.id || ''}"${docOpenFolders.has(key) ? ' open' : ''}><summary>${esc(f.name)}<span class="count">${here.length || ''}</span></summary>
        ${here.length ? `<ul class="items">${here.map(d => docRow(d, client)).join('')}</ul>` : '<p class="empty small">Nothing here yet. Drag a document onto this folder.</p>'}</details>`;
    }).join('');
  }

  function renderDocuments(box, data) {
    docs = data;
    const editing = data.documents.find(d => d.id === docEditing);
    if (!editing) docEditing = null;
    const blank = { client: '', project_id: null, kind: 'other', title: '', url: '', note: '', status: '', visible: false, doc_date: new Date().toLocaleDateString('en-CA') };
    const groups = [{ slug: '', name: 'Positive Tribes', projects: [] }, ...data.clients].map(g => {
      const mine = data.documents.filter(d => d.client === g.slug);
      return `<section class="panel"><details class="group" data-group="${esc(g.slug)}"${docOpenGroups.has(g.slug) ? ' open' : ''}><summary><h2>${esc(g.name)}<span class="count">${mine.length || ''}</span></h2></summary>
        <p class="small muted links">${g.slug ? `Shown documents also appear in the client's workspace. <a class="client-link" href="#/${esc(g.slug)}/home">Open workspace</a>` : 'Only you see these.'}</p>
        ${!mine.length && !g.slug ? '<p class="empty">No documents yet.</p>' : g.slug ? docFolders(g, mine) : `<ul class="items">${mine.map(d => docRow(d, null)).join('')}</ul>`}</details></section>`;
    }).join('');
    box.innerHTML = `<div class="head"><div><h2 class="greet">Documents</h2><p class="muted small">Your own documents and every client's, in one place. Links open in a new tab.</p></div></div>
      ${docForm(data, editing || blank)}<div class="doc-groups">${groups}</div>`;
    wireDocuments(box, editing);
  }

  function wireDocuments(box, editing) {
    const form = box.querySelector('#doc-form');
    const projects = keep => {
      const client = docs.clients.find(c => c.slug === form.client.value);
      form.project_id.innerHTML = `<option value="">${client ? 'Whole client' : 'None'}</option>` + (client ? client.projects.map(p => `<option value="${p.id}"${p.id === keep ? ' selected' : ''}>${esc(p.name)}</option>`).join('') : '');
      form.project_id.disabled = !client;
      form.visible.disabled = !client;
      if (!client) form.visible.checked = false;
    };
    projects(editing && editing.project_id);
    form.client.onchange = () => projects(null);
    form.onsubmit = async e => {
      e.preventDefault();
      const payload = { client: form.client.value, project_id: form.project_id.value ? Number(form.project_id.value) : null, kind: form.kind.value, title: form.title.value, url: form.url.value, note: form.note.value, status: form.status.value, visible: form.visible.checked, doc_date: form.doc_date.value };
      const button = form.querySelector('button.primary');
      button.disabled = true;
      try {
        if (docEditing) await send('/documents/' + docEditing, 'PUT', payload); else await send('/documents', 'POST', payload);
        docEditing = null; again();
      } catch (error) { button.disabled = false; box.querySelector('#doc-err').textContent = error.message; }
    };
    box.querySelectorAll('details.group').forEach(el => el.addEventListener('toggle', () => { if (el.open) docOpenGroups.add(el.dataset.group); else docOpenGroups.delete(el.dataset.group); }));
    box.querySelectorAll('details.folder').forEach(el => el.addEventListener('toggle', () => { if (el.open) docOpenFolders.add(el.dataset.folder); else docOpenFolders.delete(el.dataset.folder); }));
    let dragging = null;
    box.ondragstart = e => { const li = e.target.closest('[data-doc-drag]'); if (!li) return; dragging = docs.documents.find(x => x.id === Number(li.dataset.docDrag)); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(dragging && dragging.id)); li.classList.add('dragging'); };
    box.ondragend = () => { dragging = null; box.querySelectorAll('.dragging,.drop').forEach(el => el.classList.remove('dragging', 'drop')); };
    box.ondragover = e => { const f = e.target.closest('details.folder'); if (!f || !dragging || f.dataset.client !== dragging.client) return; e.preventDefault(); f.classList.add('drop'); };
    box.ondragleave = e => { const f = e.target.closest('details.folder'); if (f && !f.contains(e.relatedTarget)) f.classList.remove('drop'); };
    box.ondrop = async e => {
      const f = e.target.closest('details.folder');
      if (!f || !dragging || f.dataset.client !== dragging.client) return;
      e.preventDefault(); f.classList.remove('drop');
      const project = f.dataset.project ? Number(f.dataset.project) : null;
      if ((dragging.project_id || null) === project) return;
      const d = dragging;
      try { await send('/documents/' + d.id, 'PUT', { client: d.client, project_id: project, kind: d.kind, title: d.title, url: d.url, note: d.note, status: d.status, visible: d.visible, doc_date: d.doc_date }); again(); } catch (error) { alert(error.message); }
    };
    box.querySelector('#doc-cancel')?.addEventListener('click', () => { docEditing = null; renderDocuments(box, docs); });
    box.onclick = async e => {
      const t = e.target.closest('[data-doc-edit],[data-doc-delete]');
      if (!t) return;
      if (t.dataset.docEdit) { docEditing = Number(t.dataset.docEdit); renderDocuments(box, docs); box.querySelector('.docform').scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
      const d = docs.documents.find(x => x.id === Number(t.dataset.docDelete));
      if (!d || !confirm(`Delete "${d.title}" from the hub? The document itself is not touched.`)) return;
      try { await api('/documents/' + d.id, { method: 'DELETE' }); if (docEditing === d.id) docEditing = null; again(); } catch (error) { alert(error.message); }
    };
  }

  // ---- Care plans: every client's credits, rollover, boost and checklist (screen 6) ----
  const TIER_OPTIONS = { essentials: 'Essentials ($300, 2 credits; retention fallback, not on proposals)', care: 'Care ($500, 6 credits)', growth: 'Growth ($750, 12 credits)' };
  const PLAN_STATUS = { setup: 'Setting up', active: 'Active', paused: 'Paused', ended: 'Ended' };
  const REQUEST_STATUS = { new: 'to sort', awaiting_confirm: 'waiting for the client', waiting_credits: 'waiting for credits', queued: 'in the queue', shipped: 'shipped', declined: 'declined' };
  const selectOptions = (map, chosen) => Object.entries(map).map(([k, v]) => `<option value="${esc(k)}"${k === chosen ? ' selected' : ''}>${esc(v)}</option>`).join('');

  function careRow(c) {
    const p = c.plan, b = c.balance;
    const numbers = b ? `<div class="small"><b>${b.available}</b> available · ${b.monthly} monthly · ${b.boost} boost · ${b.grantedThisMonth} granted and ${b.usedThisMonth} used this month · ${b.courtesyThisMonth} courtesy edit${b.courtesyThisMonth === 1 ? '' : 's'} · ${c.shippedThisMonth} shipped</div>` : '';
    const waiting = Object.entries(c.requests).map(([k, n]) => `${n} ${REQUEST_STATUS[k] || k}`).join(' · ');
    const flags = c.flags.map(f => `<span class="chip warn">${esc(f)}</span>`).join(' ');
    const checks = c.checklist.map(x => `<li>${x.done ? '✓' : '○'} ${esc(x.label)}</li>`).join('');
    const projects = c.projects.map(pr => `<li><div class="row"><div class="grow"><b>${esc(pr.name)}</b> <span class="meta">${esc(pr.phase)}${pr.opportunity_won ? ' · Opportunity closed-won' : pr.salesforce_opportunity_id ? ' · Opportunity not won yet' : ''}</span></div>
      <form class="row" data-opp="${pr.id}"><input type="text" name="opp" value="${esc(pr.salesforce_opportunity_id)}" maxlength="18" placeholder="Opportunity id (006…)" aria-label="Opportunity for ${esc(pr.name)}"><button>Link</button></form></div></li>`).join('');
    const contacts = '<option value="">Choose a person</option>' + c.people.map(x => `<option value="${esc(x.email)}"${p && x.email === (c.people.find(y => y.id === p.balance_contact_user_id) || {}).email ? ' selected' : ''}>${esc(x.name || x.email)}</option>`).join('');
    const form = `<form class="fields" data-plan="${c.client.id}">
      <label>Plan<select name="tier">${selectOptions(TIER_OPTIONS, p && p.tier)}</select></label>
      <label>Status<select name="status">${selectOptions(PLAN_STATUS, p ? p.status : 'setup')}</select></label>
      <label>Starts on<input type="date" name="startsOn" value="${esc(p ? p.starts_on : '')}"></label>
      <label>Rules version<input type="text" name="rulesVersion" value="${esc(p ? p.rules_version : '')}" maxlength="40" placeholder="v1"></label>
      <label class="wide">Repository<input type="url" name="repoUrl" value="${esc(p ? p.repo_url : '')}" maxlength="1000" placeholder="https://github.com/…"></label>
      <label>Test database<input type="text" name="testDb" value="${esc(p ? p.test_db : '')}" maxlength="120"></label>
      <label>Who sees balances (besides the director)<select name="balanceContactEmail">${contacts}</select></label>
      <label class="check wide"><input type="checkbox" name="testSigninsOk"${p && p.test_signins_ok ? ' checked' : ''}><span>Test sign-ins work</span></label>
      <p class="actions wide"><button class="primary">${p ? 'Save plan' : 'Create plan'}</button>${p && p.status === 'active' ? ' <button type="button" data-boost="' + c.client.id + '">Add boost pack (6 credits)</button>' : ''}</p></form>`;
    return `<section class="panel"><div class="row"><h2 class="grow">${esc(c.client.name)}</h2>${p ? `<span class="chip">${esc(p.tierName || p.tier)} · ${esc(PLAN_STATUS[p.status])}</span>` : '<span class="chip">No plan yet</span>'} <a class="client-link" href="#/${esc(c.client.slug)}/home">Open workspace</a></div>
      ${numbers}${waiting ? `<div class="small muted">Requests: ${esc(waiting)}</div>` : ''}${flags ? `<div class="small">${flags}</div>` : ''}
      <details${p && p.status === 'active' ? '' : ' open'}><summary>Setup checklist and plan</summary><ul class="small">${checks}</ul>${form}</details>
      <details><summary>Tools and Salesforce Opportunities</summary><ul class="items">${projects || '<li class="muted small">No tools yet.</li>'}</ul></details>
      <p class="err" data-err="${c.client.id}"></p></section>`;
  }

  // Playbook: what to type in Claude Code, and the kits behind it. Data is generated from the commands and kits at deploy.
  // Donated: everything Positive Tribes has given, per client, for funder reports and each client's in-kind letter.
  // A year filter, totals, a list per client (each line opens the card in the client's hub) and a CSV per client.
  let donYear = String(new Date().getFullYear());
  // Gift times are stored in UTC ("2026-12-06 01:30:00"); show and count them on Denver's calendar, or evening gifts land on tomorrow.
  const mtDay = at => {
    const s = String(at || '');
    if (!s || /^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const t = Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(s) ? s : s.replace(' ', 'T') + 'Z');
    return Number.isNaN(t) ? s.slice(0, 10) : new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit' }).format(t);
  };
  function renderDonated(box, data) {
    const all = (data.rows || []).map(r => ({ ...r, day: mtDay(r.at) }));
    const years = [...new Set(all.map(r => r.day.slice(0, 4)).filter(Boolean))].sort().reverse();
    if (donYear !== 'all' && !years.includes(donYear)) donYear = years[0] || 'all';
    const rows = donYear === 'all' ? all : all.filter(r => r.day.startsWith(donYear));
    const sum = list => ({ minutes: list.reduce((n, r) => n + r.minutes, 0), cents: list.reduce((n, r) => n + r.value_cents, 0) });
    const hrs = m => { const x = m / 60; return (Number.isInteger(x) ? x : x.toFixed(1)) + ' h'; };
    const usd = c => '$' + (c / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
    const day = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('en-US', donYear === 'all' ? { month: 'short', day: 'numeric', year: 'numeric' } : { month: 'short', day: 'numeric' }) : '';
    const what = r => r.source === 'change' ? 'Donated change' : (r.note || 'Donated time');
    const groups = [...rows.reduce((m, r) => m.set(r.slug, [...m.get(r.slug) || [], r]), new Map())]
      .map(([slug, list]) => ({ slug, client: list[0].client, list, ...sum(list) })).sort((a, b) => b.cents - a.cents);
    const t = sum(rows);
    const label = donYear === 'all' ? 'all time' : donYear;
    const chip = (key, text) => `<button type="button" data-year="${esc(key)}" aria-pressed="${key === donYear}">${esc(text)}</button>`;
    const line = r => `<li><span class="given-date">${esc(day(r.day))}</span>
      <span class="given-what"><a href="#/${esc(r.slug)}/backlog/${esc(r.item_id)}">#${esc(r.item_id)} ${esc(r.title)}</a><span class="meta">${esc(r.project || 'General')} · ${esc(what(r))}</span></span>
      <span class="given-value">${esc(hrs(r.minutes))} · ${esc(usd(r.value_cents))}</span></li>`;
    const group = g => `<section class="panel" style="margin-top:16px"><div class="given-head">
        <h2>${esc(g.client)}<span class="count">${g.list.length}</span></h2>
        <span><strong>${esc(hrs(g.minutes))} · ${esc(usd(g.cents))} value</strong> <button type="button" class="btn ghost small" data-csv="${esc(g.slug)}">Download CSV</button></span></div>
        <ul class="given-list">${g.list.map(line).join('')}</ul></section>`;
    box.innerHTML = `<div class="head"><div><h2 class="greet">Donated</h2><p class="muted small">Everything Positive Tribes has given clients: donated changes they approved, and donated time logged on their cards. For funder reports and each client's in-kind letter. Clients see their own list under "Donated by Positive Tribes so far" in Questions &amp; changes.</p></div></div>
      <div class="seg small subnav" role="group" aria-label="Which year">${years.map(y => chip(y, y)).join('')}${chip('all', 'All time')}</div>
      <div class="tiles"><div class="tile"><span class="num">${esc(hrs(t.minutes))}</span><span class="unit">donated, ${esc(label)}</span></div>
        <div class="tile"><span class="num">${esc(usd(t.cents).replace(/\.00$/, ''))}</span><span class="unit">value at each client's rate</span></div>
        <div class="tile"><span class="num">${groups.length}</span><span class="unit">${groups.length === 1 ? 'client' : 'clients'} helped</span></div>
        <div class="tile"><span class="num">${rows.length}</span><span class="unit">${rows.length === 1 ? 'gift' : 'gifts'}</span></div></div>
      ${groups.map(group).join('') || '<p class="empty">Nothing donated in this period yet.</p>'}
      <p class="muted small" style="margin-top:14px">Not listed: discounts written into a signed proposal (a "$X value donated" line on its invoice). Log those as donated time on one of the project's cards to count them here.</p>`;
    box.onclick = e => {
      const y = e.target.closest('[data-year]');
      if (y) { donYear = y.dataset.year; renderDonated(box, data); return; }
      const c = e.target.closest('[data-csv]');
      if (!c) return;
      const g = groups.find(x => x.slug === c.dataset.csv);
      const cell = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
      const csv = [['Date', 'Project', 'Item', 'Title', 'Kind', 'Note', 'Hours', 'Value (USD)'],
        ...g.list.map(r => [r.day,r.project || 'General', '#' + r.item_id, r.title, r.source === 'change' ? 'Donated change' : 'Donated time', r.note || '', (r.minutes / 60).toFixed(2), (r.value_cents / 100).toFixed(2)])]
        .map(row => row.map(cell).join(',')).join('\r\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      a.download = `donated-${g.slug}-${donYear}.csv`;
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
  }

  function renderPlaybook(box, data) {
    const commands = data.commands || [], kits = data.kits || [];
    const cmd = c => {
      const line = '/' + c.name + (c.args ? ' ' + c.args : '');
      return `<li><div class="play-cmd"><code>${esc(line)}</code><button type="button" data-copy="${esc('/' + c.name + ' ')}" aria-label="Copy /${esc(c.name)}">Copy</button></div><p class="small muted">${esc(c.description)}</p></li>`;
    };
    const kit = k => `<li><strong>${esc(k.title)}</strong><p class="small muted">${esc(k.summary)}</p><p class="small"><span class="play-path">${esc(k.path)}</span></p></li>`;
    box.innerHTML = `<div class="head"><div><h2 class="greet">Playbook</h2><p class="muted small">Commands to type in Claude Code from any project folder, and the kits they use. This list updates itself from the commands and kits at each hub deploy.</p></div></div>
      <div class="cols two">
        <section class="panel"><h2>Commands<span class="count">${commands.length}</span></h2>${commands.length ? `<ul class="items">${commands.map(cmd).join('')}</ul>` : '<p class="empty">No commands yet.</p>'}</section>
        <section class="panel"><h2>Kits<span class="count">${kits.length}</span></h2>${kits.length ? `<ul class="items">${kits.map(kit).join('')}</ul>` : '<p class="empty">No kits yet.</p>'}<p class="small muted">Kits live in ~/Projects/PositiveTribes.</p></section>
      </div>`;
    box.onclick = async e => {
      const b = e.target.closest('[data-copy]');
      if (!b) return;
      try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied'; }
      catch { b.textContent = 'Copy failed'; }
      setTimeout(() => { b.textContent = 'Copy'; }, 1500);
    };
  }

  function renderCare(box, data) {
    const active = data.clients.filter(c => c.plan && c.plan.status === 'active');
    const credits = active.reduce((n, c) => n + (c.balance ? c.balance.available : 0), 0);
    box.innerHTML = careNav('care') + `<div class="head"><div><h2 class="greet">Care plans</h2><p class="muted small">${active.length} active · ${credits} credits available across clients · $${active.reduce((n, c) => n + (c.plan.price || 0), 0)} a month${data.ai ? ` · AI cost this month ${dollars(data.ai.microUsd)}` : ''}</p></div></div>
      ${data.clients.map(careRow).join('') || '<p class="empty">No clients yet.</p>'}`;
    const fail = (id, error) => { const el = box.querySelector(`[data-err="${id}"]`); if (el) el.textContent = error.message; };
    box.onsubmit = async e => {
      e.preventDefault();
      const f = e.target;
      const id = f.dataset.plan || f.closest('section').querySelector('[data-plan]').dataset.plan;
      try {
        if (f.dataset.opp) {
          const result = await api('/projects/' + f.dataset.opp + '/opportunity', { method: 'PUT', body: JSON.stringify({ opportunityId: f.opp.value.trim() }) });
          renderCare(box, result);
        } else {
          const result = await api('/care/' + f.dataset.plan, { method: 'PUT', body: JSON.stringify({
            tier: f.tier.value, status: f.status.value, startsOn: f.startsOn.value, repoUrl: f.repoUrl.value, testDb: f.testDb.value,
            testSigninsOk: f.testSigninsOk.checked, rulesVersion: f.rulesVersion.value, balanceContactEmail: f.balanceContactEmail.value }) });
          renderCare(box, result);
        }
      } catch (error) { fail(id, error); }
    };
    box.onclick = async e => {
      const t = e.target.closest('[data-boost]');
      if (!t || !confirm('Add a boost pack of 6 credits (valid 12 months)? Record the $300 payment separately.')) return;
      try { renderCare(box, await api('/care/' + t.dataset.boost + '/boost', { method: 'POST', body: JSON.stringify({}) })); } catch (error) { fail(t.dataset.boost, error); }
    };
  }


  // ---- Triage: Patch's suggestions, trust, rules and models (screen 2) ----
  const KIND_NAME = { fix: 'Fix · free', courtesy: 'Courtesy edit', improvement: 'Improvement', project: 'New project', needs_info: 'Needs more info' };
  const TRUST_NAME = { fix: 'Fix', courtesy: 'Courtesy edit', improvement_S: 'Improvement S', improvement_M: 'Improvement M', improvement_L: 'Improvement L', needs_info: 'Needs more info' };
  const REASONS = { wrong_kind: 'Wrong kind', wrong_size: 'Wrong size', missed_rule1: 'Missed rule 1', unclear: 'Request was unclear', other: 'Other' };
  const JOB_NAME = { triage: 'Sorting requests', build: 'Building', tweak: 'Small tweaks', writing: 'Writing' };
  const dollars = micro => '$' + (micro / 1e6).toFixed(micro < 1e5 ? 3 : 2);
  const callText = d => `${KIND_NAME[d.kind]}${d.kind === 'improvement' ? ' · ' + d.size : ''}`;
  let triageData = null;
  const loadTriage = () => api('/triage');

  function decisionCard(d) {
    const blind = d.blind && d.status === 'pending';
    const flags = [d.screen_hits ? `<span class="chip warn">Rule 1 words: ${esc(d.screen_hits)}</span>` : '', d.rule1 ? '<span class="chip warn">Patch flags rule 1</span>' : '',
      d.confidence === 'low' ? '<span class="chip warn">Low confidence</span>' : ''].join(' ');
    const call = blind
      ? '<p class="small"><b>Blind check:</b> decide first. Patch\'s call shows after you do.</p>'
      : `<p><b>Patch suggests: ${esc(callText(d))}</b> <span class="chip">${esc(d.confidence)} confidence</span> ${flags}</p>
         <p class="small">${esc(d.client_reason)}${d.question ? '<br><i>Question: ' + esc(d.question) + '</i>' : ''}${d.note ? '<br><span class="muted">Note: ' + esc(d.note) + '</span>' : ''}</p>`;
    const kinds = Object.entries(KIND_NAME).map(([k, v]) => `<option value="${k}"${!blind && d.kind === k ? ' selected' : ''}>${esc(v)}</option>`).join('');
    const sizes = ['S', 'M', 'L'].map(k => `<option value="${k}"${!blind && d.size === k ? ' selected' : ''}>${k}</option>`).join('');
    const reasons = Object.entries(REASONS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
    return `<li data-decision="${d.id}"><div class="row"><div class="grow"><div class="title">${esc(d.title)}</div>
        <div class="meta">${esc(d.client_name)} · ${esc(d.project)} · rules ${esc(d.rules_version)}</div></div></div>
      ${d.details ? `<p class="small">${esc(d.details)}</p>` : ''}${call}
      <form class="row" data-decide="${d.id}">
        <select name="kind" aria-label="Kind">${kinds}</select><select name="size" aria-label="Size">${sizes}</select>
        <input type="text" name="question" maxlength="300" placeholder="Question for the client" aria-label="Question" hidden>
        <input type="text" name="note" maxlength="500" placeholder="Note for the client (optional)" aria-label="Note">
        <select name="reason" aria-label="Why you changed it"${blind ? '' : ' hidden'}><option value="">Why changed?</option>${reasons}</select>
        <button class="primary">${blind ? 'Decide' : 'Agree or change'}</button></form>
      <p class="err" data-derr="${d.id}"></p></li>`;
  }

  function trustRow(t) {
    const c = t.checks;
    const need = [!c.decisions && `${t.decisions}/30 decisions`, !c.agreement && `agreement ${t.agreement === null ? '–' : t.agreement + '%'} (needs 95% over 30)`, !c.noSeriousMiss && 'serious miss in the last 60 days', !c.clients && `${t.clients}/2 clients`].filter(Boolean).join(' · ');
    return `<li><div class="row"><div class="grow"><b>${esc(TRUST_NAME[t.kind])}</b> <span class="chip">Level ${t.level} · ${esc(t.levelName)}</span>
      <div class="meta">${t.decisions} decisions · ${t.agreement === null ? 'no agreement yet' : t.agreement + '% agreement'} · ${t.clients} client${t.clients === 1 ? '' : 's'}${t.lastSeriousMiss ? ' · last serious miss ' + esc(t.lastSeriousMiss.slice(0, 10)) : ''}${need && t.level < 1 ? ' · ' + esc(need) : ''}</div></div>
      ${t.canPromote ? `<button data-trust="${t.kind}" data-level="${t.level + 1}">Promote to Suggest</button>` : ''}${t.level > 0 ? `<button class="link" data-trust="${t.kind}" data-level="${t.level - 1}">Demote</button>` : ''}</div></li>`;
  }

  function renderTriage(box, data) {
    triageData = data;
    const last = data.runs[0];
    const failed = data.failed.length ? `<section class="panel"><h2>Sort by hand (${data.failed.length})</h2><p class="small muted">Patch could not read these. Sort them on the client page.</p>
      <ul class="items">${data.failed.map(d => `<li><div class="title">${esc(d.title)}</div><div class="meta">${esc(d.client_name)} · ${esc(d.error)}</div></li>`).join('')}</ul></section>` : '';
    const models = data.models.map(m => `<li><form class="row" data-model="${esc(m.job)}"><span class="grow"><b>${esc(JOB_NAME[m.job] || m.job)}</b> <span class="meta">${esc(m.changed_by ? 'changed by ' + m.changed_by : 'standard')}${m.previous_model ? ' · before: ' + esc(m.previous_model) : ''}${m.priced ? '' : ' · price unknown, costed high'}</span></span>
      <input type="text" name="model" value="${esc(m.model)}" maxlength="64" aria-label="Model for ${esc(m.job)}"><button>Save</button>${m.previous_model ? `<button type="button" data-rollback="${esc(m.job)}">Go back</button>` : ''}</form></li>`).join('');
    const recent = data.decided.map(d => `<li><span class="title">${esc(d.title)}</span> <span class="meta">${esc(d.client_name)} · Patch: ${esc(callText(d))} · you: ${esc(KIND_NAME[d.guide_kind])}${d.guide_size ? ' ' + d.guide_size : ''} · ${d.miss === 'none' ? 'agreed' : d.miss + ' miss'}</span></li>`).join('');
    const changes = data.trustChanges.map(c => `<li class="small">${esc(c.at.slice(0, 10))} · ${esc(TRUST_NAME[c.trust_kind] || c.trust_kind)}: level ${c.from_level} → ${c.to_level} · ${esc(c.reason)} <span class="muted">(${esc(c.actor)})</span></li>`).join('');
    const byClient = data.cost.byClient.map(c => `${esc(c.name)} ${dollars(c.cost)}`).join(' · ');
    careBadge(data.pending.length);
    box.innerHTML = careNav('triage') + `<div class="head"><div><h2 class="greet">Triage</h2>
        <p class="muted small">${data.enabled ? 'Patch checks new requests each morning.' : 'Patch is off: it needs the Anthropic API key on hub.positivetribes.org.'} AI cost this month ${dollars(data.cost.microUsd)}${byClient ? ' (' + byClient + ')' : ''}. ${last ? 'Last run ' + esc(seenAgo(last.started_at.replace(' ', 'T') + 'Z')) + ': ' + last.checked + ' checked, ' + last.failed + ' failed' + (last.note ? ', ' + esc(last.note) : '') + '.' : 'Not run yet.'}</p></div>
        <button id="run-patch"${data.enabled ? '' : ' disabled'}>Run Patch now</button></div>
      <p class="err" id="triage-err"></p>
      <section class="panel"><h2>Waiting for you${data.pending.length ? ` (${data.pending.length})` : ''}</h2>
        ${data.pending.length ? `<ul class="items">${data.pending.map(decisionCard).join('')}</ul>` : '<p class="empty">Nothing waiting.</p>'}</section>
      ${failed}
      <section class="panel"><h2>Trust, one kind of decision at a time</h2><p class="small muted">Patch only suggests for now (highest level 1). Promotion needs 30 decisions, 95% agreement over the last 30, no serious miss in 60 days and 2 clients. A serious miss, or agreement under 90%, demotes automatically. New projects and anything under rule 1 are never automated.</p>
        <ul class="items">${data.trust.map(trustRow).join('')}</ul>${changes ? `<details><summary>Level changes</summary><ul>${changes}</ul></details>` : ''}</section>
      <section class="panel"><h2>Client rules</h2><p class="small muted">Each client's own rules add to the standard five questions. Saving makes a new version.</p>
        <form class="row" id="rules-pick"><select name="client" aria-label="Client"><option value="">Choose a client</option>${(data.hubClients || []).map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></form>
        <div id="rules-box"></div></section>
      <section class="panel"><h2>What Patch may say</h2><p class="small muted">Plain lines about this client's agreed scope, what is not included, and how to word replies. Patch uses them when drafting a reply to a suggested change or test problem, and never says yes to anything they do not cover. No prices, dates or personal details. Pick the client above. Saving makes a new version.</p>
        <div id="facts-box"><p class="small muted">Choose a client above.</p></div></section>
      <section class="panel"><h2>Models</h2><p class="small muted">Exact model ids, set here and never in code. "Go back" restores the one before.</p><ul class="items">${models}</ul></section>
      ${recent ? `<details class="panel"><summary>Recently decided</summary><ul class="items">${recent}</ul></details>` : ''}`;
    wireTriage(box);
  }

  function wireTriage(box) {
    const err = (id, e) => { const el = id ? box.querySelector(`[data-derr="${id}"]`) : $('triage-err'); if (el) el.textContent = e ? e.message : ''; };
    const reload = async () => renderTriage(box, await loadTriage());
    const syncForm = f => { f.size.hidden = f.kind.value !== 'improvement'; f.question.hidden = f.kind.value !== 'needs_info'; };
    box.querySelectorAll('[data-decide]').forEach(f => { syncForm(f); f.kind.onchange = () => syncForm(f); });
    $('run-patch').onclick = async () => {
      err(null);
      try { await api('/triage/run', { method: 'POST', body: JSON.stringify({}) }); await reload(); } catch (e) { err(null, e); }
    };
    box.onsubmit = async e => {
      e.preventDefault();
      const f = e.target;
      try {
        if (f.dataset.decide) {
          const id = f.dataset.decide, d = triageData.pending.find(x => x.id === Number(id));
          err(id);
          const kind = f.kind.value, changed = d && !d.blind && (kind !== d.kind || (kind === 'improvement' && f.size.value !== d.size));
          if (changed && !f.reason.value) { f.reason.hidden = false; return err(id, new Error('Choose why you changed it.')); }
          const result = await api(`/triage/${id}/decide`, { method: 'POST', body: JSON.stringify({
            kind, size: kind === 'improvement' ? f.size.value : undefined, question: f.question.value, note: f.note.value, change_reason: f.reason.value || undefined }) });
          // A blind check shows Patch's call now; the reason is asked for if the answers differ.
          if (result.needsReason) {
            const reason = prompt('Patch said ' + callText(result.decision) + '. Why did you choose differently?\n' + Object.entries(REASONS).map(([k, v]) => k + ' = ' + v).join('\n'), 'wrong_kind');
            if (reason && REASONS[reason]) await api(`/triage/${id}/reason`, { method: 'POST', body: JSON.stringify({ change_reason: reason }) });
          }
          if (result.demoted) alert(`${TRUST_NAME[result.demoted.kind]} went down to level ${result.demoted.to}: ${result.demoted.reason}.`);
          await reload();
        } else if (f.dataset.model) {
          await api('/models/' + f.dataset.model, { method: 'PUT', body: JSON.stringify({ model: f.model.value.trim() }) });
          await reload();
        } else if (f.id === 'rules-pick') {
          return;
        } else if (f.dataset.rules) {
          await api('/rules/' + f.dataset.rules, { method: 'PUT', body: JSON.stringify({ extra: f.extra.value }) });
          await loadRules(box, f.dataset.rules);
        } else if (f.dataset.facts) {
          await api('/facts/' + f.dataset.facts, { method: 'PUT', body: JSON.stringify({ body: f.body.value }) });
          await loadRules(box, f.dataset.facts);
        }
      } catch (error) { err(f.dataset.decide, error); }
    };
    box.onchange = e => { if (e.target.closest('#rules-pick')) loadRules(box, e.target.value); };
    box.onclick = async e => {
      const t = e.target.closest('[data-trust],[data-rollback]');
      if (!t) return;
      try {
        if (t.dataset.rollback) {
          if (!confirm('Go back to the earlier model for ' + t.dataset.rollback + '?')) return;
          await api('/models/' + t.dataset.rollback + '/rollback', { method: 'POST', body: JSON.stringify({}) });
        } else {
          const reason = prompt(Number(t.dataset.level) > triageData.trust.find(x => x.kind === t.dataset.trust).level ? 'Why promote?' : 'Why demote?');
          if (!reason) return;
          await api('/trust/' + t.dataset.trust, { method: 'PUT', body: JSON.stringify({ level: Number(t.dataset.level), reason }) });
        }
        await reload();
      } catch (error) { err(null, error); }
    };
  }

  // The rules box works by client id; the overview lists clients by Salesforce account, so find the hub id through the care list.
  async function loadRules(box, clientId) {
    const out = $('rules-box');
    if (!clientId) { out.innerHTML = ''; $('facts-box').innerHTML = '<p class="small muted">Choose a client above.</p>'; return; }
    try {
      const f = await api('/facts/' + clientId);
      $('facts-box').innerHTML = `<form data-facts="${esc(clientId)}" class="fields"><p class="small muted wide">${f.current ? 'Active: ' + esc(f.current.version) + ' · ' + f.versions.length + ' version' + (f.versions.length === 1 ? '' : 's') : 'None yet. Patch will not draft replies for this client until there are facts.'}</p>
        <label class="wide">Facts<textarea name="body" rows="14" maxlength="4000">${esc(f.current ? f.current.body : '')}</textarea></label>
        <p class="actions wide"><button class="primary">Save as a new version</button></p></form>`;
    } catch (error) { $('facts-box').innerHTML = `<p class="err">${esc(error.message)}</p>`; }
    try {
      const r = await api('/rules/' + clientId);
      const current = r.versions.find(v => v.version === r.active);
      out.innerHTML = `<form data-rules="${esc(clientId)}" class="fields"><p class="small muted wide">Active: ${esc(r.active || 'standard')}${r.versions.length ? ' · ' + r.versions.length + ' version' + (r.versions.length === 1 ? '' : 's') : ''}</p>
        <label class="wide">Extra rules<textarea name="extra" rows="6" maxlength="4000">${esc(current ? current.extra : '')}</textarea></label>
        <p class="actions wide"><button class="primary">Save as a new version</button></p></form>
        <details><summary>The standard rules</summary><pre class="small" style="white-space:pre-wrap">${esc(r.standard.text)}</pre></details>`;
    } catch (error) { out.innerHTML = `<p class="err">${esc(error.message)}</p>`; }
  }

  // ---- Map: every client's projects on one page (#/command/map). Only Positive Tribes sees it. ----
  // One card per hub project: where it is, requirements progress for the current phase, what it waits on, open and recent
  // decisions, and risk flags (rules in src/map.js). "Needs a look" on top gathers every high and medium flag.
  const MAP_STAGE = { planned: 'Planned', building: 'Building', waiting: 'Waiting to test', uat: 'Testing', signed_off: 'Signed off', live: 'Live' };
  const mapDay = day => day ? new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '';
  // A Salesforce link only when the server built one on the org's https domain.
  const mapTask = x => /^https:\/\//.test(x.url || '') ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.subject || 'Task')}</a>` : esc(x.subject || 'Task');
  // Ages and dates say what they count (design review 2026-12-09): "asked 16 days ago", "answered today", "4 days past
  // due", "due Dec 14"; never "0 days" or an ISO date.
  const mapAgo = n => `${n} day${n === 1 ? '' : 's'}`;
  const mapDays = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);
  const mapSince = (n, verb) => n <= 0 ? `${verb} today` : n === 1 ? `${verb} yesterday` : `${verb} ${n} days ago`;
  const mapPast = q => q.due_date && q.due_date < tlToday();
  const mapWhen = (q, verb) => mapPast(q) ? `${mapAgo(mapDays(q.due_date, tlToday()))} past due` : q.due_date ? `due ${mapDay(q.due_date)}` : mapSince(q.age, verb);
  const mapMeta = (q, verb) => [q.owner, mapWhen(q, verb)].filter(Boolean).map(esc).join(' · ');
  // Every item number links to its card in the client's workspace, where it is answered, nudged or closed.
  const mapItem = (slug, q) => `<a href="#/${esc(slug)}/backlog/${esc(q.id)}">#${esc(q.number)} ${esc(q.title)}</a>`;
  // Each flag links to where it's acted on: overdue Tasks open in Salesforce, questions open their card in the client's
  // workspace (answer, close or nudge there), a late blocker or missing timeline opens the Timeline, an unbuilt phase the
  // workspace.
  const MAP_VERB = { answered_open: 'answered', unlinked_build: 'added' };
  const mapAction = (r, slug) => ({
    late_blocker: ['Open the Timeline', '#/command/timeline'],
    milestone_open: ['Open the workspace', `#/${slug}/home`],
    no_timeline: ['Add to the Timeline', '#/command/timeline']
  })[r.kind];
  // A flag about one item reads as one row ("Past due: #990 Which fields… · Robin · 4 days past due"); two or more keep the
  // count line and the list (Map design review 2026-12-09, hub idea 9).
  const MAP_ONE = { question_overdue: 'Past due', question_waiting: 'Waiting', answered_open: 'Answered, ready to close', unlinked_build: 'In the build, no requirement' };
  const riskBody = (r, slug) => {
    if (r.items && r.items.length) return `${r.items.length} Salesforce Task${r.items.length > 1 ? 's' : ''} overdue<ul class="map-risk-items">${r.items.map(x => `<li>${mapTask(x)} · due ${esc(mapDay(x.due))} · ${mapAgo(x.late)} late</li>`).join('')}</ul>`;
    if (r.questions && r.questions.length && slug) {
      if (r.questions.length === 1 && MAP_ONE[r.kind]) return `${esc(MAP_ONE[r.kind])}: ${mapItem(slug, r.questions[0])} · ${mapMeta(r.questions[0], MAP_VERB[r.kind] || 'asked')}`;
      return `${esc(r.text.replace(/:.*$/, ''))}<ul class="map-risk-items">${r.questions.map(q => `<li>${mapItem(slug, q)} · ${mapMeta(q, MAP_VERB[r.kind] || 'asked')}</li>`).join('')}</ul>`;
    }
    const act = slug && mapAction(r, slug);
    return esc(r.text) + (act ? ` · <a href="${esc(act[1])}">${esc(act[0])}</a>` : '');
  };
  const mapRisk = (r, slug) => `<li class="map-risk r-${esc(r.level)}">${riskBody(r, slug)}</li>`;
  // In a card, flags only for things that have no row of their own; the rest are marked in place (Late, Past due tags,
  // the phase line), so each thing to act on shows once in Needs a look and once in its card.
  const MAP_CARD_FLAGS = ['unlinked_build', 'missing_card', 'no_timeline'];
  // Needs a look order within a level: late for the client first, then chores on us.
  const MAP_KIND_ORDER = ['late_blocker', 'question_overdue', 'milestone_open', 'task_overdue', 'question_waiting', 'answered_open', 'unlinked_build'];
  function mapCard(c, p) {
    const today = tlToday();
    const slug = c.slug;
    let ph = '<p class="small muted">No phase yet</p>';
    if (p.phase) {
      const named = p.phase.summary || (p.phase.name && p.phase.name !== 'Phase ' + p.phase.number ? p.phase.name : '');
      const ownBar = p.now && p.now.release_id === p.phase.id;
      const end = p.phase.window_end || (ownBar ? p.now.end_date : null);
      const left = end && end >= today ? mapDays(today, end) : null;
      const cur = p.requirements && p.requirements.current;
      const open = p.risks.some(r => r.kind === 'milestone_open') && cur ? ` · <span class="map-late">${cur.total - cur.built} of ${cur.total} requirements not built</span>` : '';
      ph = `<p class="map-phase"><strong>Phase ${esc(p.phase.number)}</strong>${named ? ' · ' + esc(named) : ''}</p>
        <p class="small">${esc(MAP_STAGE[p.phase.stage] || p.phase.stage)}${end ? ` · ends ${esc(mapDay(end))}${left !== null ? ` (${left ? mapAgo(left) + ' left' : 'today'})` : ''}` : ''}${open}</p>`;
    }
    const showNow = p.now && !(p.phase && p.now.release_id === p.phase.id);
    const when = [showNow ? `<li><span class="muted">Now</span> ${esc(p.now.label)}${p.now.end_date ? ' · to ' + esc(mapDay(p.now.end_date)) : ''}</li>` : '',
      p.next ? `<li><span class="muted">Next</span> ${esc(p.next.label)} · ${esc(mapDay(p.next.start_date))}</li>` : ''].join('');
    const r = p.requirements;
    let req = '';
    if (r) {
      const cur = r.current;
      const pct = cur && cur.total ? Math.round(100 * cur.built / cur.total) : 0;
      const counts = ['accepted', 'built', 'planned'].filter(k => r.counts[k]).map(k => `${r.counts[k]} ${k}`).join(', ');
      req = `<div class="map-req">${cur ? `<p class="small">Phase ${esc(cur.phase)} requirements: <strong>${cur.built} of ${cur.total} built</strong>${cur.in_uat ? ` · ${cur.in_uat} in a test script` : ''}</p><div class="map-bar" role="img" aria-label="${pct}% built"><i style="width:${pct}%"></i></div>` : ''}
        <p class="small muted">All phases: ${esc(counts)}${r.proposed.length ? ` · ${r.proposed.length} proposed, not decided (${esc(r.proposed.map(x => x.ref).join(', '))})` : ''}</p></div>`;
    }
    // A question that is itself a blocker shows once, as the dependency, with its owner and due date.
    const asBlocker = new Set(p.waiting.filter(d => d.blocker.kind === 'item').map(d => d.blocker.ref));
    const holds = d => d.blocked.name.startsWith(p.name + ' ') ? 'holds up ' + d.blocked.name.slice(p.name.length + 1) : '→ ' + d.blocked.name;
    const waits = [...p.waiting.map(d => {
      const q = d.blocker.kind === 'item' && p.questions.find(x => String(x.id) === d.blocker.ref);
      const what = q ? `${mapItem(slug, q)} · ${mapMeta(q, 'asked')}` : `${esc(d.blocker.name)}${d.needed_by ? ' · needed ' + esc(mapDay(d.needed_by)) : ''}`;
      return `<li class="${d.late ? 'past' : ''}"><span class="tag">${d.late ? 'Late' : d.blocker.done === null ? 'Check' : 'Waiting'}</span> <span>${what} <span class="muted">· ${esc(holds(d))}</span></span></li>`;
    })];
    const asked = p.questions.filter(q => !asBlocker.has(String(q.id)));
    waits.push(...asked.slice(0, 4).map(q => `<li class="${mapPast(q) ? 'past' : q.age >= 10 ? 'late' : ''}"><span class="tag">${mapPast(q) ? 'Past due' : 'Question'}</span> <span>${mapItem(slug, q)} · ${mapMeta(q, 'asked')}</span></li>`));
    const more = asked.length > 4 ? `<li class="muted small">and ${asked.length - 4} more questions</li>` : '';
    const toClose = p.to_close || [];
    const closing = toClose.length ? `<h4>Answered, ready to close</h4><ul class="tl-deps map-waits">${toClose.slice(0, 4).map(q => `<li><span class="tag">Answered</span> <span>${mapItem(slug, q)} · ${mapMeta({ ...q, due_date: null }, 'answered')}</span></li>`).join('')}${toClose.length > 4 ? `<li class="muted small">and ${toClose.length - 4} more</li>` : ''}</ul>` : '';
    const decided = p.decisions.map(d => `<li><span class="muted">${esc(mapDay(d.decided_on))}</span> ${esc(d.summary)}${d.decided_by ? ` <span class="muted">(${esc(d.decided_by)})</span>` : ''}</li>`).join('');
    const flags = p.risks.filter(x => MAP_CARD_FLAGS.includes(x.kind));
    return `<article class="card map-card"><h3>${esc(p.name)}</h3>
      ${flags.length ? `<ul class="map-risks">${flags.map(x => mapRisk(x, slug)).join('')}</ul>` : ''}
      <div class="map-col">${ph}${when ? `<ul class="map-when small">${when}</ul>` : ''}${req}</div>
      <div class="map-col">${waits.length ? `<h4>Waiting on</h4><ul class="tl-deps map-waits">${waits.join('')}${more}</ul>` : ''}
      ${closing}
      ${p.undecided ? `<p class="small"><a href="#/${esc(slug)}/backlog">${p.undecided} change${p.undecided > 1 ? 's' : ''} not decided yet</a></p>` : ''}</div>
      <div class="map-col">${decided ? `<h4>Last decisions</h4><ul class="map-decided small">${decided}</ul>` : ''}</div></article>`;
  }
  function renderMap(box, data) {
    // Needs a look: one group per "Client · Project", groups with a high flag first, then client order.
    const groups = [];
    for (const c of data.clients) {
      for (const [where, risks] of [[c.name, c.risks], ...c.projects.map(p => [`${c.name} · ${p.name}`, p.risks])]) {
        const rows = risks.filter(r => r.level !== 'low')
          .sort((a, b) => (a.level === 'high' ? 0 : 1) - (b.level === 'high' ? 0 : 1) || MAP_KIND_ORDER.indexOf(a.kind) - MAP_KIND_ORDER.indexOf(b.kind));
        if (rows.length) groups.push({ where, slug: c.slug, rows, high: rows.some(r => r.level === 'high') });
      }
    }
    groups.sort((a, b) => (a.high ? 0 : 1) - (b.high ? 0 : 1));
    const top = groups.length ? `<section class="panel"><h2>Needs a look</h2><ul class="map-groups">${groups.map(g => `<li><p><strong>${esc(g.where)}</strong></p><ul class="map-risks">${g.rows.map(r => mapRisk(r, g.slug)).join('')}</ul></li>`).join('')}</ul></section>`
      : '<section class="panel"><p class="muted">Nothing late or waiting too long.</p></section>';
    const client = c => {
      const t = c.tasks;
      const tasks = t ? `<p class="small">Salesforce: ${t.open} open Tasks${t.overdue.length ? `, <strong class="map-late">${t.overdue.length} overdue</strong>` : ''}${t.week.length ? `, ${t.week.length} due this week` : ''}</p>
        ${t.overdue.length || t.week.length ? `<details class="small"><summary>Overdue and this week</summary><ul class="map-tasks">${[...t.overdue.map(x => `<li class="late">${esc(mapDay(x.due))} · ${mapTask(x)}</li>`), ...t.week.map(x => `<li>${esc(mapDay(x.due))} · ${mapTask(x)}</li>`)].join('')}</ul></details>` : ''}` : '';
      const dates = c.dates.length ? `<p class="small">Key dates: ${c.dates.map(d => `${esc(mapDay(d.date))} ${esc(d.label)}`).join(' · ')}</p>` : '';
      const across = c.across.length ? `<p class="small">Key dates wait on: ${c.across.map(d => `<span class="${d.late ? 'map-late' : ''}">${esc(d.blocker.name)}${d.needed_by ? ' (' + esc(mapDay(d.needed_by)) + ')' : ''} → ${esc(d.blocked.name)}</span>`).join('; ')}</p>` : '';
      const decided = c.decisions.length ? `<p class="small muted">Decided: ${c.decisions.map(d => `${esc(mapDay(d.decided_on))} ${esc(d.summary)}`).join(' · ')}</p>` : '';
      // Client-wide high and medium flags are already in Needs a look and marked in place (overdue Tasks, key-date waits).
      const lows = c.risks.filter(r => r.level === 'low');
      return `<section class="map-client"><div class="row"><h2 class="grow">${esc(c.name)}</h2><span class="map-links"><a class="client-link small" href="#/command/timeline">Timeline</a> <a class="client-link small" href="#/${esc(c.slug)}/home">Open workspace</a></span></div>
        ${lows.length ? `<ul class="map-risks">${lows.map(r => mapRisk(r, c.slug)).join('')}</ul>` : ''}${tasks}${dates}${across}${decided}
        <div class="grid map-grid">${c.projects.map(p => mapCard(c, p)).join('')}</div></section>`;
    };
    box.innerHTML = `<div class="head"><div><h2 class="greet">Map</h2><p class="muted small map-intro">Every project: where it is, what's left and what it waits on. Clients don't see this page.</p></div></div>
      ${data.salesforceError ? `<div class="banner">${esc(data.salesforceError)}</div>` : ''}${top}${data.clients.map(client).join('') || '<p class="empty">No hub projects yet.</p>'}`;
  }

  // ---- Timeline: every client's schedule on one month axis (#/command/timeline). Only Positive Tribes sees it. ----
  // Bars sit in their project's row, or in a named row for work with no hub project yet (a proposed build). A bar linked
  // to a client phase follows that phase live: a tick once signed off, the testing window's end while in UAT.
  // Key dates and deadlines are lines across the whole chart, listed under it. The page reloads its data every minute.
  const TL_KIND = { work: 'Work', ongoing: 'Ongoing (a plan or support)', proposed: 'Proposed, not signed', milestone: 'Key date (an event)', deadline: 'Deadline' };
  const { MARK: TL_MARK, NAME: TL_NAME } = window.HubTimeline;
  let tl = null, tlEditing = null, tlNew = false, tlTimer = null, tlSeen = '';
  const tlToday = () => overview?.today || new Date().toLocaleDateString('en-CA');
  // The command center's chart: every bar opens the edit form, and bars the client also sees say so.
  // Dependencies (Positive Tribes only): a bar that waits on an unfinished blocker says so in its tooltip, and turns amber
  // (dashed outline) once that blocker is late. A wait on a phase marks every bar that follows the phase.
  const tlWaits = c => {
    const waits = {};
    for (const d of c.dependencies || []) {
      if (!d.waiting) continue;
      const ids = d.blocked.kind === 'timeline' ? [Number(d.blocked.ref)]
        : d.blocked.kind === 'release' ? c.entries.filter(e => e.release_id === Number(d.blocked.ref)).map(e => e.id) : [];
      for (const id of ids) {
        const w = waits[id] ||= { late: false, on: [] };
        w.late ||= d.late; w.on.push(d.blocker.name + (d.late ? ' (late)' : ''));
      }
    }
    return waits;
  };
  const tlDue = d => d.needed_by || d.blocker.due;
  const tlDeps = c => {
    const deps = (c.dependencies || []).slice().sort((a, b) => (b.late - a.late) || (b.waiting - a.waiting) || String(tlDue(a) || '9').localeCompare(String(tlDue(b) || '9')));
    if (!deps.length) return '';
    const row = d => {
      const state = d.late ? 'late' : d.waiting ? 'waiting' : 'done';
      const tag = d.late ? 'Late' : d.waiting ? (d.blocker.done === null ? 'Check' : 'Waiting') : 'Done';
      const due = tlDue(d) ? ` · ${esc(tlLongDay(tlDue(d)))}` : '';
      return `<li class="${state}"><span class="tag">${tag}</span><span><strong>${esc(d.blocker.name)}</strong>${due} → ${esc(d.blocked.name)}${d.label && d.blocker.kind !== 'sf_task' ? ` <span class="muted">(${esc(d.label)})</span>` : ''}</span></li>`;
    };
    return `<details class="tl-depbox"${deps.some(d => d.late) ? ' open' : ''}><summary class="small">Depends on: ${deps.filter(d => d.waiting).length} waiting${deps.some(d => d.late) ? `, ${deps.filter(d => d.late).length} late` : ''}</summary><ul class="tl-deps">${deps.map(row).join('')}</ul></details>`;
  };
  const tlLongDay = day => new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const tlChart = (c, today, room) => window.HubTimeline.chart(c, today, room, { editing: tlEditing, flagShown: true, waits: tlWaits(c) }) + tlDeps(c);

  function tlForm(e) {
    const clients = tl.map(c => `<option value="${c.id}"${c.id === e.client_id ? ' selected' : ''}>${esc(c.name)}</option>`).join('');
    return `<details class="panel docform" id="tl-panel"${tlEditing || tlNew ? ' open' : ''}><summary>${tlEditing ? 'Edit timeline entry' : '+ Add to the timeline'}</summary><form id="tl-form">
      <div class="fields">
        <label>Client<select name="client_id"${tlEditing ? ' disabled' : ''}>${clients}</select></label>
        <label>Kind<select name="kind">${options(TL_KIND, e.kind)}</select></label>
        <label>Project<select name="project_id"></select></label>
        <label>Follows phase<select name="release_id"></select></label>
        <label class="wide">Label<input type="text" name="label" value="${esc(e.label)}" maxlength="120" required placeholder="Build Apr 6 – May 31"></label>
        <label class="wide">Row name, if no project<input type="text" name="lane" value="${esc(e.lane)}" maxlength="60" placeholder="Volunteer scheduling"></label>
        <label>Start<input type="date" name="start_date" value="${esc(e.start_date)}" required></label>
        <label>End<input type="date" name="end_date" value="${esc(e.end_date)}"></label>
        <label class="wide check"><input type="checkbox" name="client_visible"${e.client_visible ? ' checked' : ''}> Show to the client on their Timeline tab</label>
      </div>
      <p class="actions"><button class="primary">${tlEditing ? 'Save' : 'Add'}</button> <button type="button" id="tl-cancel">Cancel</button>${tlEditing ? ' <button type="button" class="link" id="tl-delete">Delete</button>' : ''}</p><p class="err" id="tl-err"></p></form></details>`;
  }

  function renderTimeline(box, data) {
    tl = data.clients;
    const today = tlToday();
    const all = tl.flatMap(c => c.entries);
    if (tlEditing && !all.some(e => e.id === tlEditing)) tlEditing = null;
    const blank = { client_id: tl.find(c => c.entries.length)?.id || tl[0]?.id, kind: 'work', project_id: null, release_id: null, lane: '', label: '', start_date: today, end_date: '', client_visible: false };
    const room = Math.floor((box.clientWidth || 1000) - 52 - TL_NAME);
    const panels = tl.filter(c => c.entries.length).map(c => `<section class="panel tl-panel"><div class="row"><h2 class="grow">${esc(c.name)}</h2><a class="client-link small" href="#/${esc(c.slug)}/home">Open workspace</a></div>${tlChart(c, today, room)}</section>`).join('');
    box.innerHTML = `<div class="head"><div><h2 class="greet">Timeline</h2><p class="muted small">Every client's schedule. Bars that follow a client phase update themselves: a tick once signed off, the testing window while in UAT. Dashed bars are proposed, not signed. Bars with an eye are also on the client's own Timeline tab; the rest only you see. Click any bar or date to change it.</p></div></div>
      ${tl.length ? tlForm(all.find(e => e.id === tlEditing) || blank) : ''}${panels || '<p class="empty">Nothing scheduled yet. Add the first entry above.</p>'}`;
    tlSeen = JSON.stringify(data);
    if (tl.length) wireTimeline(box);
  }

  function wireTimeline(box) {
    const form = box.querySelector('#tl-form'), err = box.querySelector('#tl-err');
    const editing = tl.flatMap(c => c.entries).find(e => e.id === tlEditing);
    const fill = (keep = {}) => {
      const c = tl.find(x => String(x.id) === form.client_id.value);
      const mark = TL_MARK.includes(form.kind.value), work = form.kind.value === 'work';
      form.project_id.innerHTML = '<option value="">None (its own row)</option>' + (c ? c.projects.map(p => `<option value="${p.id}"${p.id === keep.project_id ? ' selected' : ''}>${esc(p.name)}</option>`).join('') : '');
      const project = c?.projects.find(p => String(p.id) === form.project_id.value);
      form.release_id.innerHTML = '<option value="">None</option>' + (c ? c.releases.filter(r => !project || r.project_id === project.id).map(r => `<option value="${r.id}"${r.id === keep.release_id ? ' selected' : ''}>${esc((c.projects.find(p => p.id === r.project_id)?.name || '') + ' · Phase ' + r.number)}</option>`).join('') : '');
      form.project_id.disabled = mark;
      form.release_id.disabled = !work;
      form.lane.disabled = mark || Boolean(form.project_id.value);
      form.end_date.disabled = mark;
    };
    fill(editing || {});
    form.client_id.onchange = () => fill();
    form.kind.onchange = () => fill({ project_id: Number(form.project_id.value) || null, release_id: Number(form.release_id.value) || null });
    form.project_id.onchange = () => fill({ project_id: Number(form.project_id.value) || null });
    form.release_id.onchange = () => {
      const c = tl.find(x => String(x.id) === form.client_id.value), r = c?.releases.find(x => String(x.id) === form.release_id.value);
      if (r) fill({ project_id: r.project_id, release_id: r.id });
    };
    box.querySelector('#tl-panel').addEventListener('toggle', e => { if (!e.target.open) { tlNew = false; if (tlEditing) { tlEditing = null; renderTimeline(box, { clients: tl }); } } else tlNew = true; });
    box.querySelector('#tl-cancel').onclick = () => { tlEditing = null; tlNew = false; renderTimeline(box, { clients: tl }); };
    box.querySelector('#tl-delete')?.addEventListener('click', async () => {
      if (!editing || !confirm(`Delete "${editing.label}" from the timeline?`)) return;
      try { await api('/timeline/' + editing.id, { method: 'DELETE' }); tlEditing = null; again(); } catch (error) { err.textContent = error.message; }
    });
    form.onsubmit = async e => {
      e.preventDefault();
      const id = v => v ? Number(v) : null;
      const payload = { client_id: Number(form.client_id.value), kind: form.kind.value, label: form.label.value, start_date: form.start_date.value,
        end_date: form.end_date.disabled ? '' : form.end_date.value, project_id: form.project_id.disabled ? null : id(form.project_id.value),
        release_id: form.release_id.disabled ? null : id(form.release_id.value), lane: form.lane.disabled ? '' : form.lane.value,
        client_visible: form.client_visible.checked };
      const button = form.querySelector('button.primary');
      button.disabled = true;
      try {
        if (tlEditing) await api('/timeline/' + tlEditing, { method: 'PUT', body: JSON.stringify(payload) });
        else await api('/timeline', { method: 'POST', body: JSON.stringify(payload) });
        tlEditing = null; tlNew = false; again();
      } catch (error) { button.disabled = false; err.textContent = error.message; }
    };
    box.onclick = e => {
      const t = e.target.closest('[data-tl-edit]');
      if (!t) return;
      tlEditing = Number(t.dataset.tlEdit);
      renderTimeline(box, { clients: tl });
      box.querySelector('#tl-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
  }

  let tlResize = null;
  addEventListener('resize', () => {
    clearTimeout(tlResize);
    tlResize = setTimeout(() => { if (tl && current.box?.isConnected && viewOf(current.sub).view === 'timeline') renderTimeline(current.box, { clients: tl }); }, 200);
  });
  // Reload the timeline every minute while it is on screen, unless the form is open, so sign-offs and other changes show.
  function tlWatch(box) {
    clearInterval(tlTimer);
    tlTimer = setInterval(async () => {
      if (current.box !== box || viewOf(current.sub).view !== 'timeline' || !box.isConnected) { clearInterval(tlTimer); return; }
      if (document.hidden || tlEditing || tlNew) return;
      try {
        const data = await api('/timeline');
        if (current.box === box && viewOf(current.sub).view === 'timeline' && !tlEditing && !tlNew && JSON.stringify(data) !== tlSeen) renderTimeline(box, data);
      } catch { /* the next minute tries again */ }
    }, 60000);
  }

  // sub is what follows #/command: '', 'inbox', 'clients', 'care', 'care/triage', 'documents', 'playbook', 'timeline', 'map', 'ideas' or
  // 'client/<Salesforce account id>'. The old 'triage' address still opens Triage.
  const viewOf = sub => {
    const client = (sub || '').match(/^client\/([A-Za-z0-9]{15,18})$/);
    if (client) return { view: 'client', id: client[1] };
    if (sub === 'care/triage' || sub === 'triage') return { view: 'triage' };
    return { view: ['inbox', 'clients', 'care', 'documents', 'ideas', 'playbook', 'timeline', 'map', 'donated'].includes(sub) ? sub : 'today' };
  };
  async function show(box, sub = '', refresh = false) {
    if (current.box !== box || current.sub !== sub) scrollTo(0, 0);
    current = { box, sub };
    const { view, id } = viewOf(sub);
    box.onclick = null;
    clearInterval(tlTimer);
    try {
      if (!overview || refresh) await loadOverview(refresh);
      else { syncStatus(overview.lastSync); inboxBadge(overview.inboxCount); }
      careBadge(overview.carePending);
      if (view === 'client') {
        const data = await api('/clients/' + id);
        if (current.box !== box) return;
        // A hub client's uncleared changes, from the same list as the bell.
        if (data.client.workspace) {
          inbox = await api('/inbox').catch(() => null);
          data.hubNew = inbox ? inbox.items.map((i, n) => [i, n]).filter(([i]) => i.accountId === id) : [];
        }
        document.title = data.client.name + ' | Command center';
        renderClient(box, data);
      } else if (view === 'documents') {
        const data = await api('/documents');
        if (current.box !== box) return;
        document.title = 'Documents | Command center';
        renderDocuments(box, data);
      } else if (view === 'timeline') {
        const data = await api('/timeline');
        if (current.box !== box) return;
        document.title = 'Timeline | Command center';
        renderTimeline(box, data);
        tlWatch(box);
      } else if (view === 'map') {
        const data = await api('/map');
        if (current.box !== box) return;
        document.title = 'Map | Command center';
        renderMap(box, data);
      } else if (view === 'donated') {
        const data = await api('/donated');
        if (current.box !== box) return;
        document.title = 'Donated | Command center';
        renderDonated(box, data);
      } else if (view === 'playbook') {
        const data = await api('/playbook');
        if (current.box !== box) return;
        document.title = 'Playbook | Command center';
        renderPlaybook(box, data);
      } else if (view === 'care') {
        const data = await api('/care');
        if (current.box !== box) return;
        document.title = 'Care plans | Command center';
        renderCare(box, data);
      } else if (view === 'triage') {
        const data = await loadTriage();
        if (current.box !== box) return;
        document.title = 'Triage | Command center';
        renderTriage(box, data);
      } else if (view === 'inbox') {
        const data = await api('/inbox');
        if (current.box !== box) return;
        document.title = 'New from clients | Command center';
        renderInbox(box, data);
      } else {
        document.title = (view === 'clients' ? 'Clients' : 'Today') + ' | Command center';
        (view === 'clients' ? renderClients : renderToday)(box, overview);
      }
    } catch (error) {
      if (current.box === box) box.innerHTML = `<div class="banner">${esc(error.message)}</div>`;
    }
  }
  const again = () => current.box && show(current.box, current.sub);

  // ---- Search across every client: hub items and documents, notes, next steps, emails and meetings ----
  // The index comes from /api/admin/search once and is kept for a minute; matching runs here as you type.
  let index = null, indexAt = 0, searchSeq = 0;
  const KIND_ONE = { question: 'Question', change: 'Change', problem: 'Test problem', request: 'Support request' };
  const PER_SECTION = 8;
  const lower = t => String(t ?? '').toLowerCase();
  const hit = (words, ...fields) => { const hay = lower(fields.join(' ')); return words.every(w => hay.includes(w)); };
  // Wraps matched words in <mark> after escaping, so no client text is ever read as HTML.
  const mark = (text, words) => {
    if (!words.length) return esc(text);
    const re = new RegExp('(' + words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi');
    return String(text ?? '').split(re).map((part, k) => k % 2 ? '<mark>' + esc(part) + '</mark>' : esc(part)).join('');
  };
  const around = (text, words) => {
    const t = String(text || '').replace(/\s+/g, ' ');
    const at = Math.min(...words.map(w => lower(t).indexOf(w)).filter(n => n >= 0));
    if (!isFinite(at)) return '';
    const start = Math.max(0, at - 60);
    return (start ? '…' : '') + t.slice(start, start + 170) + (start + 170 < t.length ? '…' : '');
  };
  // Filters narrow a search and stay set while the page is open: clients (keys as grouped below; none = every client),
  // types (none = all), status (open or done; questions, changes and next steps only) and when (days back).
  const filters = { clients: new Set(), types: new Set(), status: 'any', since: 'any' };
  const TYPES = [['items', 'Questions and changes'], ['docs', 'Documents'], ['steps', 'Next steps'], ['notes', 'Notes'], ['activity', 'Emails and meetings']];
  const STATUSES = { any: 'Open or done', open: 'Open', done: 'Done' };
  const SINCE = { any: 'Any time', 30: 'Past 30 days', 90: 'Past 90 days', 365: 'Past year' };
  const narrowed = () => filters.types.size || filters.status !== 'any' || filters.since !== 'any';
  let lastQuery = '';
  async function search(box, query) {
    const seq = ++searchSeq;
    const q = String(query || '').trim();
    lastQuery = q;
    box.onclick = e => {
      const t = e.target.closest('button[data-sf]'); if (!t) return;
      const [kind, value] = [t.dataset.sf, t.dataset.v];
      if (kind === 'reset') { filters.clients.clear(); filters.types.clear(); filters.status = 'any'; filters.since = 'any'; }
      else if (kind === 'client' || kind === 'type') {
        const set = kind === 'client' ? filters.clients : filters.types;
        if (!value) set.clear(); else if (set.has(value)) set.delete(value); else set.add(value);
      }
      search(box, lastQuery);
    };
    box.onchange = e => {
      const t = e.target.closest('select[data-sf]'); if (!t) return;
      filters[t.dataset.sf] = t.value; search(box, lastQuery);
    };
    if (!index || Date.now() - indexAt > 60e3) {
      if (!index) box.innerHTML = '<p class="muted">Loading everything for search…</p>';
      try { index = await api('/search'); indexAt = Date.now(); } catch (error) { box.innerHTML = `<div class="banner">${esc(error.message)}</div>`; return; }
      if (seq !== searchSeq) return;
    }
    const num = q.match(/^#?(\d+)$/);
    const words = num ? [] : lower(q).split(/\s+/).filter(Boolean);
    // Group everything under its client: hub clients by id, command center records by Salesforce account.
    const sfName = Object.fromEntries((overview?.clients || []).map(c => [c.id, c.name]));
    const groups = new Map();
    const group = (key, name, home) => { if (!groups.has(key)) groups.set(key, { name, home, nameHit: false, items: [], docs: [], notes: [], steps: [], activity: [] }); return groups.get(key); };
    const hubClient = Object.fromEntries(index.clients.map(c => [c.id, c]));
    const byAccount = Object.fromEntries(index.clients.filter(c => c.accountId).map(c => [c.accountId, c]));
    const ofHub = id => { const c = hubClient[id]; if (!c) return group('pt', 'Positive Tribes', to.today); return group(c.accountId || 'hub:' + c.id, c.name, c.accountId ? to.client(c.accountId) : '#/' + esc(c.slug) + '/home'); };
    const ofAccount = id => { const c = byAccount[id]; return group(id, c ? c.name : sfName[id] || 'Unknown client', to.client(id)); };
    const project = id => index.projects.find(p => p.id === id)?.name || '';
    // Type, status and date filters apply before grouping, so each client's count below is what the filters leave.
    const want = type => !filters.types.size || filters.types.has(type);
    const cutoff = filters.since === 'any' ? '' : new Date(Date.now() - Number(filters.since) * 864e5).toISOString().slice(0, 10);
    const recent = date => !cutoff || String(date || '').slice(0, 10) >= cutoff;
    const status = done => filters.status === 'any' || (filters.status === 'done') === Boolean(done);
    if (want('items')) for (const i of index.items) {
      const no = i.legacy_id || i.id;
      if (!status(i.done) || !recent(i.updated_at)) continue;
      if (num ? String(no) === num[1] : hit(words, i.title, i.details, i.answer, '#' + no)) ofHub(i.client_id).items.push(i);
    }
    if (!num) {
      if (want('docs')) for (const d of index.documents) if (recent(d.doc_date) && hit(words, d.title, d.note, DOC_KIND[d.kind], project(d.project_id))) ofHub(d.client_id).docs.push(d);
      if (want('notes')) for (const n of index.notes) if (recent(n.created_at) && hit(words, n.body)) ofAccount(n.account_id).notes.push(n);
      if (want('steps')) for (const st of index.steps) if (status(st.status === 'done') && hit(words, st.title)) ofAccount(st.account_id).steps.push(st);
      if (want('activity')) for (const a of index.activity) if (recent(a.occurred_at) && hit(words, a.title, a.summary)) ofAccount(a.account_id).activity.push(a);
      // A client whose name matches is listed even with nothing else, so its page is one click away (not while narrowed).
      if (!narrowed()) {
        for (const c of index.clients) if (hit(words, c.name)) ofHub(c.id).nameHit = true;
        for (const c of overview?.clients || []) if (hit(words, c.name)) ofAccount(c.id).nameHit = true;
      }
    }
    const size = g => g.items.length + g.docs.length + g.notes.length + g.steps.length + g.activity.length;
    const keyOf = new Map([...groups].map(([k, g]) => [g, k]));
    const all = [...groups.values()].filter(g => g.nameHit || size(g)).sort((a, b) => b.nameHit - a.nameHit || size(b) - size(a) || a.name.localeCompare(b.name));
    const list = filters.clients.size ? all.filter(g => filters.clients.has(keyOf.get(g))) : all;
    const total = list.reduce((n, g) => n + size(g), 0);
    // Client chips: every client with a match, plus any chosen client that has none right now (so it can be unchosen).
    const chosenNames = Object.fromEntries([...index.clients.map(c => [c.accountId || 'hub:' + c.id, c.name]), ...(overview?.clients || []).map(c => [c.id, c.name]), ['pt', 'Positive Tribes']]);
    const chips = [...all.map(g => [keyOf.get(g), g.name, size(g)]), ...[...filters.clients].filter(k => !all.some(g => keyOf.get(g) === k)).map(k => [k, chosenNames[k] || 'Unknown client', 0])]
      .sort((a, b) => a[1].localeCompare(b[1]));
    const btn = (kind, value, label, on, n) => `<button type="button" data-sf="${kind}" data-v="${esc(value)}" aria-pressed="${on}"${n === 0 ? ' class="zero"' : ''}>${esc(label)}${n != null ? `<span class="n">${n}</span>` : ''}</button>`;
    const select = (name, options, label, title) => `<select data-sf="${name}" aria-label="${label}"${title ? ` title="${title}"` : ''}>${Object.entries(options).map(([v, l]) => `<option value="${v}"${filters[name] === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
    const active = filters.clients.size || narrowed();
    const bar = `<div class="search-filters">
      <div class="seg small" role="group" aria-label="Clients">${btn('client', '', 'All clients', !filters.clients.size)}${chips.map(([k, name, n]) => btn('client', k, name, filters.clients.has(k), n)).join('')}</div>
      <div class="row"><div class="seg small" role="group" aria-label="Type">${btn('type', '', 'Everything', !filters.types.size)}${TYPES.map(([k, l]) => btn('type', k, l, filters.types.has(k))).join('')}</div>
      ${select('status', STATUSES, 'Status', 'Questions, changes and next steps')}${select('since', SINCE, 'When')}
      ${active ? '<button type="button" class="link" data-sf="reset">Clear filters</button>' : ''}</div></div>`;
    const section = (label, rows, row) => !rows.length ? '' : `<h3>${label} <span class="count">${rows.length}</span></h3><ul class="items">${rows.slice(0, PER_SECTION).map(row).join('')}</ul>${rows.length > PER_SECTION ? `<p class="small muted">${rows.length - PER_SECTION} more. Add a word to narrow it.</p>` : ''}`;
    const itemRow = i => {
      const c = hubClient[i.client_id], link = appUrl(i.legacy_id ? `#/${c.slug}/old/${i.legacy_id}` : `#/${c.slug}/backlog/${i.id}`);
      const snip = words.length && !hit(words, i.title) ? around(i.details + ' ' + i.answer, words) : '';
      return `<li><div class="title"><span class="meta">#${i.legacy_id || i.id}</span> <a href="${esc(link)}">${mark(i.title, words)}</a></div><div class="meta">${[project(i.project_id), KIND_ONE[i.kind], i.done ? 'Done' : 'Open'].filter(Boolean).map(esc).join(' · ')}</div>${snip ? `<div class="meta">${mark(snip, words)}</div>` : ''}</li>`;
    };
    const docRowS = d => { const url = safeUrl(d.url); return `<li><div class="title">${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${mark(d.title, words)}</a>` : mark(d.title, words)}</div><div class="meta">${[project(d.project_id), DOC_KIND[d.kind], d.status && DOC_STATUS[d.status], docDate(d.doc_date), d.client_id && !d.visible ? 'Hidden from client' : ''].filter(Boolean).map(esc).join(' · ')}</div>${d.note && hit(words, d.note) ? `<div class="meta">${mark(d.note, words)}</div>` : ''}</li>`; };
    const noteRow = n => `<li><div class="meta">${esc(dayName(String(n.created_at).slice(0, 10)))}</div><div>${mark(around(n.body, words) || String(n.body).slice(0, 170), words)}</div></li>`;
    const stepRow = st => `<li><div class="title">${mark(st.title, words)}</div><div class="meta">${[st.status === 'done' ? 'Done' : 'Open', st.due_date && 'Due ' + dayName(st.due_date)].filter(Boolean).map(esc).join(' · ')}</div></li>`;
    const actRow = a => { const url = safeUrl(a.url); return `<li><div class="title">${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${mark(a.title, words)}</a>` : mark(a.title, words)}</div><div class="meta">${esc([TYPE[a.kind] || a.kind, dayName(String(a.occurred_at).slice(0, 10))].join(' · '))}</div>${a.summary && hit(words, a.summary) && !hit(words, a.title) ? `<div class="meta">${mark(around(a.summary, words), words)}</div>` : ''}</li>`; };
    const panels = list.map(g => `<section class="panel search-group"><h2><a class="client-link" href="${esc(g.home)}">${mark(g.name, words)}</a><span class="count">${size(g) || ''}</span></h2>
      ${section('Questions and changes', g.items, itemRow)}${section('Documents', g.docs, docRowS)}${section('Next steps', g.steps, stepRow)}${section('Notes', g.notes, noteRow)}${section('Emails and meetings', g.activity, actRow)}</section>`).join('');
    const none = active ? `Nothing matches “${esc(q)}” with these filters. Try Clear filters.` : `Nothing matches “${esc(q)}”. Try fewer words, or an item number like 133.`;
    box.innerHTML = `<div class="head"><div><h2 class="greet">Search</h2><p class="muted small">${list.length ? `${total} match${total === 1 ? '' : 'es'} for “${esc(q)}” across ${list.length} client${list.length === 1 ? '' : 's'}. Esc clears.` : none}</p></div></div>${bar}<div class="search-results">${panels}</div>`;
  }

  return { show, search, viewOf, refresh: () => current.box && show(current.box, current.sub, true) };
};
