#!/bin/bash
# Installs the rule-gate hook as a copy in ~/.claude/hooks (not a symlink into this working tree, so switching branches
# or editing the repo file can't silently change or remove the guardrail). Re-run after rule-gates.mjs changes on main.
#   install-hooks.sh            copy from origin/main (the reviewed version)
#   install-hooks.sh --working  copy from this working tree (before the change is merged; say so in the PR)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(git -C "$here" rev-parse --show-toplevel)
dest="$HOME/.claude/hooks/rule-gates.mjs"
mkdir -p "$HOME/.claude/hooks"
tmpdir=$(mktemp -d); tmp="$tmpdir/rule-gates.mjs"; trap 'rm -rf "$tmpdir"' EXIT
if [ "${1:-}" = "--working" ]; then
  cp "$here/hooks/rule-gates.mjs" "$tmp"
else
  git -C "$repo" fetch -q origin main
  git -C "$repo" show origin/main:kits/automations/hooks/rule-gates.mjs > "$tmp"
fi
node --check "$tmp"
# Self-test before replacing the live copy: a deploy must ask, and bad input must block.
printf '%s' '{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"npx wrangler deploy"}}' | node "$tmp" | grep -q '"ask"'
if printf 'x' | node "$tmp" 2>/dev/null; then echo "self-test failed: bad input did not block" >&2; exit 1; fi
[ -L "$dest" ] && { echo "$dest is a symlink; remove it first" >&2; exit 1; }
chmod 444 "$tmp"; mv -f "$tmp" "$dest"
echo "Installed $dest ($(shasum -a 256 "$dest" | cut -c1-12))"
