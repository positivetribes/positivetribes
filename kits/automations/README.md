# Automations kit

How Positive Tribes runs its automations so they stay trustworthy, secure and worth their cost. Every automation
(Worker cron, scheduled Claude task, cloud routine, Apps Script, server or Mac timer, CI workflow, hook, agent, skill) is
in one registry, has a trust level, is watched by a heartbeat if nobody watches it run, can be switched off, and
carries an estimate of what it saves. Built 2026-12-08 (architecture: Healthchecks alerts, the hub records its own jobs).

## Files

| Path | What |
|---|---|
| `registry.mjs` | Finds automations on disk (Worker crons from `../agents/inventory.json`, `~/.claude/scheduled-tasks`, agents, skills, hooks, GitHub workflows, `org.positivetribes.*` LaunchAgents, Apps Script kits), joins them with `registry.json`, runs the checks below and writes `registry.md`. `--strict` exits 1 on any open check. No dependencies. |
| `registry.json` | The policy for each automation (git-ignored: it names credentials and what each job can touch, and the repo is public). Backed up by the nightly `~/Projects` copy. |
| `registry.md` | The generated report (git-ignored). |
| `hooks/rule-gates.mjs` | Eric's standing rules as Claude Code hooks (below). Installed as a read-only copy by `install-hooks.sh` (from origin/main; `--working` before a merge), never a symlink, so a branch switch or an edit can't silently change or drop it. |
| `hc-ping.sh` | Heartbeat for scripts and scheduled tasks: `hc-ping.sh <check> ok|fail`. Reads the ping URL from `~/.config/positivetribes/hc/<check>.url` (mode 600); exits quietly without one. |

Run it: `node kits/agents/inventory.mjs && node kits/automations/registry.mjs`. The monthly agents digest runs it first
and reports open checks, value and promotion candidates.

## Trust levels

| Level | Means | Who approves what |
|---|---|---|
| L0 | Reports only | Nothing changes; a person reads the report |
| L1 | Suggests, a person approves | Each action needs Eric's tap or "do N" (Patch, Salesforce triage, `/repro`) |
| L2 | Acts, then reports | Acts inside fixed limits and shows what it did (email filing moves, client emails on clients Eric switched on) |
| L3 | Acts silently | Only plumbing with no judgment (backups, status probes, phone alerts to Eric) |

**Moving up a level needs evidence**, as with Patch (bar agreed by Eric 2026-12-08): at least 20 runs over 4 weeks, no serious miss, and Eric's OK, with the
date recorded in `registry.json` (`notes`). A serious miss moves it back down at once. Every entry has a `review_by` date
(quarterly by default); a passed date is an open check.

**Patch keeps its own, stricter ladder.** Patch's triage (care requests) is trusted per kind of decision, as built in the
hub: 0 Shadow, 1 Suggest, 2 Auto with undo, 3. Promotion needs 30 decisions, 95% agreement over the last 30, no serious
miss in 60 days and 2 clients, and is capped at Suggest in code: levels 2 and 3 were shelved on 2026-11-10 at today's
volume. The 20-run bar above never applies to Patch. Design: the Tribe Hub Care Plan page; what's built: `hub/CLAUDE.md`
(Patch triage).

## Rules the registry enforces

- **Undeclared / missing:** anything found on disk with no policy, or a policy with nothing on disk (retire it with `"retired": true`).
- **Heartbeat:** anything unattended needs one, and it must be live (`heartbeat_live`), or a failure is silent.
- **Off switch:** anything unattended has a written way to stop it (`kill_switch`).
- **The risky three:** an AI step that reads untrusted input (client email, hub text, Tasks), can write records, and can send outside must stay at L1 or below, or cut one of the three. Nothing that reads untrusted input may be L3.
- **Client sends:** anything at L2+ that reaches clients needs a recorded OK (`client_send_approved`, such as the hub's per-client `email_mode`).
- **Budget:** an unattended AI job needs its own spend cap (its own Anthropic workspace or `--max-budget-usd`).

Fields per entry: `id` (matches discovery), `name`, `kind`, `trust`, `uses_ai`, `untrusted_input`, `writes[]`, `sends_out`
(`false`, `eric`, `client`, `external`), `client_send_approved`, `credentials[]` (names only), `budget`, `heartbeat`,
`heartbeat_live`, `kill_switch`, `minutes_saved_per_run`, `runs_per_month`, `cost_per_month`, `value_basis`
(Fact / Estimate, with how), `review_by`, `notes`, `declared_only` (can't be found from this Mac), `retired`.

## Heartbeats

- **Healthchecks.io** (free account, 20 checks) is the one place alerts come from. Ping URLs are secrets: Worker secrets
  (`HC_PING_URL`, `HC_PING_HUB`), `~/.config/positivetribes/hc/<check>.url` on the Mac, Script properties in Apps Script,
  and a copy of each in one Vaultwarden item. `/fail` messages carry job names and error kinds only, never personal data.
- **The hub's own jobs** record each run in `job_runs` (ADMIN_DB, `hub/src/jobs.js`) and send one combined "Hub jobs"
  ping each hour (`/fail` names the late or failing jobs), so a stopped hub cron is caught by Healthchecks.
- **Kuma** keeps watching the home server and Mac jobs; Healthchecks watches Kuma ("Home Kuma").
- The hub's Today page shows one **Automations** line (all running, or what is late), read from `job_runs` and the
  Healthchecks read-only API key (`HC_READ_KEY`).

## Rule gates (hooks)

Soft rules (CLAUDE.md) are forgotten; a gate isn't. When the same rule is broken twice, move it up:
**written rule → skill (one command) → hook or CI check → scheduled job.** `hooks/rule-gates.mjs` runs before tools (and after Bash):

| Gate | Does |
|---|---|
| Gmail `create_draft` / `reply` | Refuses one without `includeSignature: true` (notes to @positivetribes.org only are exempt) |
| Gmail draft or reply | Refuses `http://` links and `google.com/url?q=` wrappers |
| Salesforce `createSobjectRecord` | Refuses a Task with Subject "Email: ..." (Gmail already logged it) |
| Bash | Asks first for `wrangler d1 execute --remote` writes to a real database (no "preview" in the name), judged on the whole SQL (every statement, not just the text before its first `;` or parenthesis), except clearing Eric's own bells (`notification_reads` rows for user 1 in `hub-db`, `backlog_cleared` in `positivetribes-admin-db`, literal ids only; Eric, 2026-12-10) and one narrow `hub-db` write (a single statement: an `INSERT` of one row into `items`, `events`, `donated_time` or `decisions` that sets `client_id`, or an `UPDATE` of `items` or `events` whose `WHERE` names a literal `id`/`item_id` and `client_id`, with no `OR`, subquery, comment, `DELETE`, `DROP`, `ALTER` or `REPLACE`; Eric, 2026-12-10). Every other database, including `uep-scheduler-db`, still asks for every write. Remote migrations, deploys and rollbacks, secret changes, and wrangler deletes or remote KV/R2 writes, however wrangler or npm is run (npx -y, npm --prefix, npm exec, node_modules/.bin, pipes, `bash -c`, `$(...)`); heredoc text is ignored. Refuses a bare `wrangler` (no `-c`) in a folder with its own `wrangler.jsonc`/`.toml` under a parent `wrangler.json`, where it would act on the parent's Worker (hit twice on 2026-12-08) |
| Bash `git checkout` / `git switch` | Refuses a switch to another branch in a main checkout (not a linked worktree) with uncommitted changes to tracked files, since the switch carries them onto that branch where another session may be working (2026-12-09: a session's Map commit landed on another session's branch). Restoring files (`checkout -- f`, `checkout f`, `checkout <ref> <paths>`), new branches (`-b`, `-c`) and clean folders pass. Fix: `EnterWorktree` or `git worktree add` |
| Google Docs `update_doc` | After an edit that mentions a proposal or outline: reminds to run proposal-checker |
| Bash, after it runs | After any remote write to a real database (narrow ones included): appends a line to `~/.claude/logs/prod-writes.log` (time, database, rows changed, folder; never the SQL). If it changed more than 3 rows, or its output can't be read, Eric gets a Mac notification and the session is told to check and report what it changed (Eric, 2026-12-10). Needs a `PostToolUse` entry for `Bash` in `~/.claude/settings.json` |

Test: `node --test kits/automations/hooks/rule-gates.test.mjs kits/automations/registry.test.mjs` (also in CI).
The hook fails closed: if its file is missing or its input can't be read, the tool call is blocked with a message to re-run `install-hooks.sh`. After a change to `rule-gates.mjs` is merged, re-run `install-hooks.sh`. To turn a gate off, remove its entry in `~/.claude/settings.json` (`/hooks`).

## Adding an automation

1. Build it with a heartbeat and an off switch from day one (Worker: `runJob` pattern + Healthchecks; script: `hc-ping.sh`).
2. Add its entry to `registry.json`, starting at L0 or L1, with a value estimate and a `review_by` date.
3. Run `registry.mjs`; it should show no open checks for it.
4. Before a new Worker, database or integration, run `/architect design`.
