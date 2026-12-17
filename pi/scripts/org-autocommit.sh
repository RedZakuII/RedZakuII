#!/usr/bin/env bash
# Daily snapshot of org notes. Commits only when tracked/untracked content changed.
set -euo pipefail
dir=${ORG_DIR:-$HOME/org}
cd "$dir"
[[ -d .git ]] || exit 0
git add -A
if git diff --cached --quiet; then
  echo 'no changes'
  exit 0
fi
git commit -qm "Auto-snapshot: $(date -u +%Y-%m-%d\ %H:%M\ UTC)"
git log --format='committed %h %cI' -1
