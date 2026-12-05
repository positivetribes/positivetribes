#!/usr/bin/env bash
# Weekly review run on the home server, as the locked `agents` user (systemd timer from
# HomeServer/scripts/setup-agents-phase2.sh). Read-only by design:
#   - code comes from the read-only Projects copy; Claude gets Read/Grep/Glob only, no Bash, no edits, no web;
#   - everything it writes goes to the output folder; it changes nothing anywhere else.
# Steps: 1. Worker inventory (inventory.mjs)  2. npm audit of production dependencies  3. infra-auditor (Sonnet)
#        4. Kuma push: up when the run worked and found no High; down (Kuma emails Eric) on a High or a failed run.
# Usage: run-weekly.sh [projectsDir] [outDir]. Secrets come from files, never arguments:
#   ~/.config/agents/anthropic-key  and  ~/.config/agents/kuma-push-url  (both mode 600, owned by agents).
set -uo pipefail

PROJECTS=${1:-/srv/agents/projects}
OUT=${2:-/srv/agents/out}
KIT="$PROJECTS/PositiveTribes/kits/agents"
CONF="$HOME/.config/agents"
DAY=$(date +%F)
FIND="$OUT/findings"
LOG="$OUT/runs.log"
CLAUDE=${AGENTS_CLAUDE:-$HOME/.local/bin/claude}
BUDGET=${AGENTS_BUDGET_USD:-2}
mkdir -p "$FIND"
umask 027

log() { echo "$(date +%FT%T%z) $*" >> "$LOG"; }

push() { # push <up|down> <message>
  local url; url=$(cat "$CONF/kuma-push-url" 2>/dev/null) || return 0
  curl -fsS -m 20 -G "${url%%\?*}" --data-urlencode "status=$1" --data-urlencode "msg=$2" >/dev/null \
    || log "kuma push failed"
}

fail() { log "FAILED: $*"; push down "Agents weekly run failed: $*"; exit 1; }

log "start ($PROJECTS)"
[[ -r "$KIT/inventory.mjs" ]] || fail "no kit at $KIT (is the Projects copy mounted?)"
[[ -r "$CONF/anthropic-key" ]] || fail "no API key file"

# 1. Inventory (names only, never values). Keeps its own inventory.json in OUT for week-to-week changes.
node "$KIT/inventory.mjs" "$PROJECTS" "$OUT" > "$OUT/inventory-changes.txt" 2>&1 || fail "inventory.mjs"

# 2. Production dependencies: npm audit reads each lockfile (no install, no scripts run).
deps="$OUT/deps-$DAY.md"
{
  echo "# npm audit, production dependencies ($DAY)"
  echo "| Project | Critical | High | Moderate | Low |"
  echo "|---|---|---|---|---|"
  find "$PROJECTS" -name package-lock.json -not -path '*/node_modules/*' -not -path '*-wt/*' -print0 |
  while IFS= read -r -d '' lock; do
    dir=$(dirname "$lock"); rel=${dir#"$PROJECTS"/}
    json=$(cd "$dir" && npm audit --omit=dev --json --cache "$HOME/.npm" 2>/dev/null)
    node -e 'try{const m=JSON.parse(process.argv[1]).metadata.vulnerabilities;if(m.critical+m.high+m.moderate+m.low)console.log(`| ${process.argv[2]} | ${m.critical} | ${m.high} | ${m.moderate} | ${m.low} |`)}catch{console.log(`| ${process.argv[2]} | audit failed | | | |`)}' "$json" "$rel"
  done
  echo
  echo "Lockfiles checked: $(find "$PROJECTS" -name package-lock.json -not -path '*/node_modules/*' -not -path '*-wt/*' | wc -l). Projects with no vulnerable production dependency are not listed."
} > "$deps"

# 3. infra-auditor. The agent file is the system prompt (frontmatter stripped); --bare skips hooks, plugins and
#    CLAUDE.md discovery, so the run sees only what is passed here.
prompt_file=$(mktemp); trap 'rm -f "$prompt_file"' EXIT
awk 'BEGIN{n=0} /^---$/ && n<2 {n++; next} n>=2' "$KIT/agents/infra-auditor.md" > "$prompt_file"
report="$FIND/$DAY-infra-auditor.md"
ANTHROPIC_API_KEY=$(cat "$CONF/anthropic-key") "$CLAUDE" -p --bare \
  --model sonnet --max-budget-usd "$BUDGET" \
  --tools "Read,Grep,Glob" --allowedTools "Read,Grep,Glob" \
  --add-dir "$OUT" \
  --append-system-prompt "$(cat "$prompt_file")" \
  "Weekly run on the home server, $DAY. The Projects folder is $PROJECTS (a read-only copy of Eric's Mac, at most a day old).
Inputs that live elsewhere here: this week's inventory is $OUT/infra-inventory.md and $OUT/inventory.json (its changes list: $OUT/inventory-changes.txt); production npm audit results: $deps (rate a critical or high in a live Worker that handles client data as High only if the package runs in the Worker, not in a build script); your previous weekly reports: $FIND; the decided baseline and Eric's statuses: $KIT/findings/ (newest *-infra-auditor.md).
Follow your checklist and return only the report." \
  < /dev/null > "$report.tmp" 2>> "$LOG" || fail "claude exited $? (see $LOG)"
[[ -s "$report.tmp" ]] || fail "empty report"
mv "$report.tmp" "$report"

# 4. Alert only on High.
high=$(grep -cE '^\|[[:space:]]*\**High\**[[:space:]]*\|' "$report" || true)
if (( high > 0 )); then
  push down "Agents weekly: $high High finding(s). Report: $report"
else
  push up "ok: no High ($(grep -cE '^\|[[:space:]]*Medium' "$report" || true) Medium)"
fi
log "done: $report ($high High)"
