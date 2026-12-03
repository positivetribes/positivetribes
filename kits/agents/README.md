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
| dependency-watcher | Haiku | — | Phase 2 |
| homeserver-checker | Haiku | — | Phase 2 |
| incident-responder | Opus | — | Phase 3 |

## Using them

- In any session: "run the security-reviewer on this branch" or "run the infra-auditor". Before an audit, run `node ~/Projects/PositiveTribes/kits/agents/inventory.mjs`.
- Save the report as `findings/<date>-<agent>.md` (git-ignored) and fix or decide on each High.
- New agent links: `ln -s ~/Projects/PositiveTribes/kits/agents/agents/<name>.md ~/.claude/agents/<name>.md`. Agents are loaded when a session starts.

## Keeping them sharp

- When an agent misses something (you, `/security-review` or a client found it) or flags something harmless, add one dated line to its **Lessons** section in the same session.
- Monthly (15 minutes): read the month's findings; drop checks that never fire; move an agent's model down a tier if it's overkill, up if it misses things.
- A project with a risk of its own (health data, member exports) gets its own agent in that repo's `.claude/agents/`, not a bigger shared one.

## Home server (weekly runs, phase 2)

`HomeServer/scripts/setup-agents-user.sh` (run `ssh -t homeserver 'sudo ~/setup-agents-user.sh'`) creates a locked `agents` user (no sudo, no docker), mounts the nightly Projects copy read-only at `/srv/agents/projects`, and installs Node and Claude Code. It adds no credentials. Phase 2 adds:

- a Claude Console API key in its own workspace ("Agents") with a low monthly limit, kept in `/home/agents/.config` (mode 600) and in Vaultwarden;
- a read-only Cloudflare API token (Workers Scripts: Read, Account Settings: Read) for live-vs-config drift;
- a systemd timer that runs `inventory.mjs`, then `claude -p` with the agents and `--allowedTools` limited to read-only, writing to `/srv/agents/out`;
- High findings emailed to Eric; reports copied back into `findings/`.

## Private files (git-ignored)

This repo is public, so `findings/`, `infra-inventory.md`, `inventory.json` and `private.md` are git-ignored. They are backed up by the nightly `~/Projects` copy to the home server (and its encrypted Restic snapshot). Never `git add -f` them. `private.md` holds the auto-mode protected-targets text to apply by hand.
