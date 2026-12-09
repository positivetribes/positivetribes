#!/bin/bash
# Heartbeat for scheduled Claude tasks and Mac scripts: tells Healthchecks.io a job ran.
#   hc-ping.sh <check> ok            the job finished
#   hc-ping.sh <check> fail [what]   the job failed; [what] is a short reason: job or step names only, never personal data
# The ping URL lives only in ~/.config/positivetribes/hc/<check>.url (mode 600; copy in Vaultwarden), never in the repo.
# No URL file: exits quietly, so a job never fails because its heartbeat isn't set up.
set -u
check=${1:-}; state=${2:-ok}; what=${3:-}
[[ "$check" =~ ^[a-z0-9-]+$ ]] || { echo "usage: hc-ping.sh <check-name> ok|fail [reason]" >&2; exit 2; }
file="$HOME/.config/positivetribes/hc/$check.url"
[ -r "$file" ] || exit 0
url=$(tr -d '[:space:]' < "$file")
[[ "$url" =~ ^https://hc-ping\.com/[A-Za-z0-9_-]+(/[A-Za-z0-9_-]+)?$ ]] || { echo "hc-ping: $file is not an https://hc-ping.com ping URL" >&2; exit 0; }
mode=$(stat -f %Lp "$file" 2>/dev/null || stat -c %a "$file" 2>/dev/null)
[ "$mode" = "600" ] || [ "$mode" = "400" ] || echo "hc-ping: $file should be mode 600 (chmod 600 it)" >&2
if [ "$state" = "fail" ]; then
  curl -fsS -m 10 --retry 2 -o /dev/null --data-raw "${what:0:200}" "$url/fail" || echo "hc-ping: $check fail ping not sent" >&2
else
  curl -fsS -m 10 --retry 2 -o /dev/null "$url" || echo "hc-ping: $check ping not sent" >&2
fi
exit 0
