---
description: Snapshot tracked files without touching the index, or list snapshots
argument-hint: "[list]"
---
In the current trusted Git repo run `bash ~/.pi/agent/workbench/checkpoint.sh` with no arguments for a snapshot or the literal argument `list` to list. No restore, no edits. Report the result, noting untracked files and unsaved buffers are excluded. If not in a repository, stop. Only accept these two actions.

Action: ${@:-snapshot}
