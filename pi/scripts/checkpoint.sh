#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)" || exit 1
git rev-parse --verify HEAD >/dev/null
if [[ ${1:-} == list ]]; then
  exec git for-each-ref --sort=-refname --format='%(refname) %(objectname:short)' refs/pi/checkpoints/
fi
# stash create snapshots tracked edits and index without changing either.
oid=$(git stash create 'Pi checkpoint')
if [[ -z $oid ]]; then oid=$(git rev-parse HEAD); fi
ref=refs/pi/checkpoints/$(date -u +%Y%m%dT%H%M%SZ)-$$
git update-ref "$ref" "$oid" ''
printf '%s %s (tracked files only)\n' "$ref" "$oid"
