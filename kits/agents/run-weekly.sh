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
prompt_file=$(mktemp); out_json=$(mktemp); trap 'rm -f "$prompt_file" "$out_json"' EXIT
awk 'BEGIN{n=0} /^---$/ && n<2 {n++; next} n>=2' "$KIT/agents/infra-auditor.md" > "$prompt_file"
report="$FIND/$DAY-infra-auditor.md"

# The auditor can't list folders in this sandbox, so pick its inputs here and pass exact paths.
# Previous weekly report: the newest one in OUT/findings from before today.
prev=$(ls -1 "$FIND"/*-infra-auditor.md 2>/dev/null | grep -v "/$DAY-infra-auditor.md$" | tail -n 1)
# Decided baseline: the newest *-infra-auditor*.md in the kit's findings that `agents` can read. Reports copied
# from OUT keep its 640 mode and are unreadable here; say so instead of silently using an older one.
baseline=""; skipped=""
for f in $(ls -1r "$KIT"/findings/*-infra-auditor*.md 2>/dev/null); do
  if [[ -r "$f" ]]; then baseline=$f; break; fi
  skipped+=" $(basename "$f")"
done
[[ -n "$skipped" ]] && log "WARNING: baseline not readable by $(id -un) (chmod 644 on the Mac):$skipped"
inputs="Your previous weekly report: ${prev:-none yet}.
The decided baseline with Eric's statuses: ${baseline:-none readable}."
[[ -n "$skipped" ]] && inputs+="
Newer baseline files exist but are not readable here:$skipped. Say so at the top of the report."

ANTHROPIC_API_KEY=$(cat "$CONF/anthropic-key") "$CLAUDE" -p --bare \
  --model sonnet --max-budget-usd "$BUDGET" --output-format json \
  --tools "Read,Grep,Glob" --allowedTools "Read,Grep,Glob" \
  --add-dir "$OUT" \
  --append-system-prompt "$(cat "$prompt_file")" \
  "Weekly run on the home server, $DAY. The Projects folder is $PROJECTS (a read-only copy of Eric's Mac, at most a day old).
Inputs that live elsewhere here: this week's inventory is $OUT/infra-inventory.md and $OUT/inventory.json (its changes list: $OUT/inventory-changes.txt); production npm audit results: $deps (rate a critical or high in a live Worker that handles client data as High only if the package runs in the Worker, not in a build script).
$inputs
Read these exact paths; don't try to list the findings folders.
Follow your checklist and return only the report." \
  < /dev/null > "$out_json" 2>> "$LOG" || fail "claude exited $? (see $LOG)"
# The JSON result carries the report text and what the run cost.
cost=$(node -e 'const fs=require("fs");const r=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));
if(r.is_error||!r.result){console.error("claude result: "+(r.subtype||"error"));process.exit(1)}
fs.writeFileSync(process.argv[2],r.result.trim()+"\n");console.log(Number(r.total_cost_usd||0).toFixed(2))' \
  "$out_json" "$report.tmp" 2>> "$LOG") || fail "no report in claude output (see $LOG)"
[[ -s "$report.tmp" ]] || fail "empty report"
mv "$report.tmp" "$report"

# 4. Alert only on High. Severity is the first column, or the second when the report numbers its rows.
sev() { grep -cE "^\|([^|]*\|)?[[:space:]]*\**$1\**[[:space:]]*\|" "$report" || true; }
high=$(sev High); medium=$(sev Medium)
note=""; [[ -n "$skipped" ]] && note=", baseline unreadable"
if (( high > 0 )); then
  push down "Agents weekly: $high High finding(s). Report: $report"
else
  push up "ok: no High ($medium Medium, \$$cost$note)"
fi
log "done: $report ($high High, $medium Medium, cost \$$cost$note)"
