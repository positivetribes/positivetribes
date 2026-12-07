#!/usr/bin/env bash
set -eu
HERE="$(dirname "$0")"
cp -R "$HERE/../_base/." .
if [ -d "$HERE/files" ]; then cp -R "$HERE/files/." .; fi
