#!/bin/bash
# Compare a signed document with the PDF that was sent, word for word.
# Usage: kits/signed-check/compare.sh <sent.pdf> <signed.pdf>
# Exit 0: text matches (only differences are in signature fields, if any, shown below).
# Exit 1: the text differs: read every line of the diff before countersigning.
# Exit 2: a file has no text layer (scanned or flattened): compare it page by page by eye.
# Uses macOS PDFKit through pdftext.js; nothing to install.
set -u
here="$(cd "$(dirname "$0")" && pwd)"
[ $# -eq 2 ] || { echo "usage: compare.sh <sent.pdf> <signed.pdf>"; exit 64; }
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
for f in "$1" "$2"; do [ -f "$f" ] || { echo "missing: $f"; exit 64; }; done
osascript -l JavaScript "$here/pdftext.js" "$1" > "$tmp/sent.txt" || exit 64
osascript -l JavaScript "$here/pdftext.js" "$2" > "$tmp/signed.txt" || exit 64
pages() { grep -c '^=== page ' "$1"; }
words() { grep -v '^=== page ' "$1" | tr -s '[:space:]' '\n' | grep -c .; }
echo "Pages: sent $(pages "$tmp/sent.txt"), signed $(pages "$tmp/signed.txt")"
echo "Words: sent $(words "$tmp/sent.txt"), signed $(words "$tmp/signed.txt")"
if [ "$(words "$tmp/signed.txt")" -lt 20 ]; then
  echo "NO TEXT LAYER in the signed copy: compare every page with the sent PDF by eye (strike-throughs, handwritten edits, initials, missing or extra pages)."
  exit 2
fi
# One word per line, so a re-flowed line break is not a difference.
norm() { grep -v '^=== page ' "$1" | tr -s '[:space:]' '\n' | grep . ; }
norm "$tmp/sent.txt" > "$tmp/a"; norm "$tmp/signed.txt" > "$tmp/b"
if diff -q "$tmp/a" "$tmp/b" >/dev/null; then
  echo "MATCH: the signed copy's text is identical to what was sent."
  echo "Still look at the signature page by eye: a signature, name or date added there is expected; anything else is not."
  exit 0
fi
echo "DIFFERENT: words added (+) or removed (-) in the signed copy, with context:"
diff -U3 "$tmp/a" "$tmp/b" | tail -n +3
echo
echo "Expected differences: only what a signer fills in (signature, printed name, title, date) in the signature block."
echo "Anything else (a changed number, word, deleted clause, added text) must go to Eric before countersigning."
exit 1
