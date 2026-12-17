#!/bin/sh
# Register this directory with pi as a local package and link the helper
# scripts to ~/.pi/agent/workbench.  Safe to re-run.  Credentials, settings
# other than the package list, and AGENTS.md are never touched.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
dest="${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}"
command -v pi >/dev/null 2>&1 || { echo "pi not found on PATH" >&2; exit 1; }
mkdir -p "$dest"

pi install "$here"

link="$dest/workbench"
if [ -L "$link" ] && [ "$(readlink "$link")" = "$here/scripts" ]; then
  echo "ok       workbench"
elif [ -e "$link" ] || [ -L "$link" ]; then
  echo "SKIPPED  workbench (exists and is not our link; move it aside and re-run)" >&2
else
  ln -s "$here/scripts" "$link"
  echo "linked   workbench"
fi
[ -e "$dest/AGENTS.md" ] || echo "next: cp $here/AGENTS.example.md $dest/AGENTS.md and edit it"
