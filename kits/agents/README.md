# Security and infra agents

Read-only Claude Code subagents that review security and keep track of infrastructure across all of `~/Projects`.
Plan and progress (keep it current as phases land): https://claude.ai/artifact/YaBtwab194X9VxgJaCMBFK

## Layout

| Path | What |
|---|---|
| `agents/*.md` | One file per agent: job, checklist, report format, dated Lessons. Symlinked into `~/.claude/agents/`, so every project sees the same version. |
| `inventory.mjs` | Builds `infra-inventory.md` + `inventory.json` from every `wrangler.json*` (names only, never values) and lists what changed since the last run. No dependencies. |
| `infra-inventory.md`, `inventory.json` | The generated inventory (git-ignored; see Private files). |
| `findings/YYYY-MM-DD-<agent>.md` | Each run's report, saved by whoever ran the agent. Agents have no write tools. |

## Agents

| Agent | Model | Tools | Status |
|---|---|---|---|
| security-reviewer | Opus | Read, Grep, Glob, Bash (read-only git) | Phase 1, live |
| infra-auditor | Sonnet | Read, Grep, Glob | Phase 1, live |
| dependency check | none (script) | `npm audit --omit=dev` in `run-weekly.sh` | Phase 2: a script, not an agent; the infra-auditor rates the results |
| homeserver-checker | — | — | Dropped 2026-12-05: Kuma already watches ZFS, backups, disks, updates and temperatures |
| incident-responder | Opus | — | Phase 3 |
| proposal-checker | Sonnet | Read, Grep, Glob, Bash (read-only, to parse Doc JSON), Google Docs and Drive read | Live 2026-12-05. Checks a proposal or meeting outline against the proposal kits and standing rules before it's sent |
| email-preflight | Haiku | Gmail read (draft, thread, message, search) | Live 2026-12-05. Last check on every email draft: new replies since it was started, re-asked questions, links, signature, client-facing wording |
| salesforce-hygiene | Sonnet | Read, Grep, Glob, read-only Salesforce connector | Live 2026-12-05. Email Tasks on the wrong record, open deals with no dated next Task, overdue Tasks, duplicates, quiet contacts, Closed Won with no requirements file. Reports IDs; the main session fixes |
| requirements-drift | Sonnet | Read, Grep, Glob, Bash (read-only; hub through `hub-read.mjs`) | Live 2026-12-05. One project's requirements file vs code, hub items, approved estimates, the hub copy, UAT scripts and dates. Run before a phase sign-off or invoice |
| kit-scout | Sonnet | Read, Grep, Glob, Bash (read-only git), Claude Docs read | Live 2026-12-05. After a build ships: reusable pieces, other builds that have them, draft Build inventory rows, 3+ build product candidates |
| design-director | Opus | Read, Grep, Glob, Bash (render script, simulator screenshots, read-only) | Live 2026-12-06. Design authority for any project: direction + `DESIGN.md`, developer-ready specs, and reviews of real rendered screens with ranked fixes. Kit, render script and `/design` skill in `kits/design-director/` |
| tech-architect | Opus | Read, Grep, Glob, Bash (read-only; hub through `hub-read.mjs`) | Built 2026-12-06. How a build should be made before it's priced: options (cheapest first), data model, integrations, security shape, running cost, scale, reuse; assesses current systems and reviews builds. Kit and `/architect` skill in `kits/tech-architect/` |
| bug-repro | Opus | Read, Grep, Glob, Bash, Edit, Write (its own worktree only; local app and tests only) | Built 2026-12-07. Reproduces one bug report on the app running locally on fake data before anyone fixes it: failing test, cause, a small fix if allowed; verdict REPRODUCED / NOT A BUG / NOT REPRODUCED / FIXED ON MAIN. The only agent that edits files: never commits, pushes or touches production. Run through `/repro` (`kits/verify/repro/`) |
| csvo | Opus | Read, Grep, Glob, Bash (read-only, arithmetic), web search, read-only Salesforce, Google Docs and Drive read | Live 2026-12-06. Chief Strategy & Value Officer: discovery prep, root causes, ranked opportunities, business cases with labelled numbers, red-teaming proposals and plans, quarterly account value reviews. Foundational rule: client impact, not consulting activity. Kit and `/csvo` skill in `kits/csvo/` |

`hub-read.mjs` runs one SELECT (with a LIMIT of 500 or less) against `hub-db` and refuses anything else (`--dry` checks a statement without running it). It guards against mistakes; it isn't a security boundary, because the wrangler login behind it can write.

## Using them

- In any session: "run the security-reviewer on this branch" or "run the infra-auditor". Before an audit, run `node ~/Projects/PositiveTribes/kits/agents/inventory.mjs`.
- Save the report as `findings/<date>-<agent>.md` (git-ignored) and fix or decide on each High.
- New agent links: `ln -s ~/Projects/PositiveTribes/kits/agents/agents/<name>.md ~/.claude/agents/<name>.md`. Agents are loaded when a session starts.

## Keeping them sharp

- When an agent misses something (you, `/security-review` or a client found it) or flags something harmless, add one dated line to its **Lessons** section in the same session.
- Monthly (15 minutes): read the month's findings; drop checks that never fire; move an agent's model down a tier if it's overkill, up if it misses things.
- A project with a risk of its own (health data, member exports) gets its own agent in that repo's `.claude/agents/`, not a bigger shared one.

## Home server (weekly runs, phase 2)

`HomeServer/scripts/setup-agents-user.sh` (phase 1) creates a locked `agents` user (no sudo, no docker), mounts the nightly Projects copy read-only at `/srv/agents/projects`, and installs Node and Claude Code. `HomeServer/scripts/setup-agents-phase2.sh` (run `ssh -t homeserver 'sudo ~/setup-agents-phase2.sh'`; `--rotate` replaces the keys) adds:

- the Claude API key (workspace `home-server-agents`, $5/month limit) and the Kuma push URL of "Agents: weekly review", both in `/home/agents/.config/agents/` (mode 600) and in Vaultwarden;
- `agents-weekly.timer`: Sundays 04:30, runs `run-weekly.sh` from the read-only copy as `agents`, sandboxed by systemd (writes only to `/srv/agents/out` and its home).

`run-weekly.sh` does: `inventory.mjs` → `npm audit` of production dependencies → the infra-auditor via `claude -p --bare` (Sonnet, tools Read/Grep/Glob only, `--max-budget-usd 2`) → `/srv/agents/out/findings/<date>-infra-auditor.md`. The script picks the auditor's inputs itself and passes exact paths (the previous report in `/srv/agents/out/findings`, and the newest `findings/*-infra-auditor*.md` here as the decided baseline), because the auditor can't list folders in the sandbox. Kuma goes down (and emails Eric) on any High finding or a failed run; a missed week goes down after 8 days. Each run's cost goes in `runs.log` and the Kuma message. Read the reports from the Mac: `ssh homeserver ls /srv/agents/out/findings`.

When you copy a report into `findings/` as the new baseline, name it `<date>-infra-auditor.md` and `chmod 644` it: reports come off the server as mode 640, and the `agents` user can't read a 640 file in the Projects copy (the Dec 6, 2026 run fell back to the Dec 3 baseline this way). The script logs a WARNING and tells the auditor when that happens.

Not yet: the read-only Cloudflare token (live-vs-config drift) and a weekly security-reviewer run; added once the infra run has a few clean weeks.

## Deploy check (phase 2)

`deploy-check.mjs` runs as the `predeploy` script of hub, backup and status (whoever deploys: Eric or a Claude session). No network or AI, about a second. It warns on secret-shaped strings in the Worker's files, tracked `.dev.vars`/`.env`, email addresses or phone numbers added since origin/main, uncommitted changes, and a HEAD that isn't on origin/main. It prints file:line and the kind of match, never the value. Blocking since 2026-12-08 (it was warn-only from 2026-12-03, and the first clean runs moved the date up from 2027-01-05): the predeploy line sets `DEPLOY_CHECK=block`, so secrets, tracked secret files and personal data stop the deploy; uncommitted or unpushed code only warns. For a false alarm, deploy once with `DEPLOY_CHECK=warn` and fix the pattern. To add it to another Worker: `"predeploy": "DEPLOY_CHECK=${DEPLOY_CHECK:-block} node <path>/kits/agents/deploy-check.mjs"`.

## Private files (git-ignored)

This repo is public, so `findings/`, `infra-inventory.md`, `inventory.json` and `private.md` are git-ignored. They are backed up by the nightly `~/Projects` copy to the home server (and its encrypted Restic snapshot). Never `git add -f` them. `private.md` holds the auto-mode protected-targets text to apply by hand.
