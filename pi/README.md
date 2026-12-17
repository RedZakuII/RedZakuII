# Pi config

Prompts, helper scripts and the workbench extension for
[pi](https://pi.dev), shared the way the Emacs config is: this directory is a
local Pi package, registered with `pi install`, so editing the repository edits
what pi loads.

**This repo is public (it is the GitHub profile repo).** Only put things here
that are safe to publish: no tokens, hostnames, work details or personal data.

| Path | Purpose |
|---|---|
| `prompts/` | Slash commands: one Markdown file per command. The file name is the command. |
| `extensions/workbench/` | Guards protected paths, checkpoints before edits, adds the Org briefing. Its settings are at the top of `config.ts`. |
| `scripts/` | What the prompts call: the Emacs bridge (`python3`, `emacsclient`), Git checkpoints, web search, the Org snapshot timer. Linked to `~/.pi/agent/workbench/`. |
| `test/` | `node --test test/` covers the extension's path, checkpoint and briefing logic. |
| `AGENTS.example.md` | Template for `~/.pi/agent/AGENTS.md`. |
| `package.json` | Tells pi what to load (`pi.extensions`, `pi.prompts`) and the version. |

## Setting up a new machine

1. Install pi (`pnpm add -g @earendil-works/pi-coding-agent`) and run
   `~/projects/RedZakuII/pi/install.sh`. It registers this directory as a local
   package in `~/.pi/agent/settings.json` and links `scripts/` to
   `~/.pi/agent/workbench`. Safe to re-run.
2. `cp ~/projects/RedZakuII/pi/AGENTS.example.md ~/.pi/agent/AGENTS.md`, then
   edit it.
3. Log in to a model provider (`pi --login`). Run `/reload` inside pi after
   changing anything here.

## What stays out of the repository

| File | Why |
|---|---|
| `~/.pi/agent/settings.json` | Packages, default provider and model of this machine. |
| `~/.pi/agent/auth.json`, `models.json`, `mcp.json`, `mcp-auth.json`, `web-search.json` | Credentials. The workbench guard refuses to read or change them. |
| `~/.pi/agent/AGENTS.md` | Standing rules and remembered preferences for the agent. |
| `~/.emacs.d/pi-workbench.el` | The Emacs side: Org capture, reminders, and the briefing's source. |

## Changing things

- **Prompts**: edit, then `/reload`.
- **Extension**: edit, run `node --test test/`, then `/reload`.
- **Version**: raise `version` in `package.json` and add an entry to
  `CHANGELOG.md`. Pi lists new entries under "Extension Updates" on its next
  start.
- **Checkpoints**: before the first edit of a run in a Git repository with a
  commit, the extension runs `scripts/checkpoint.sh`, which records the tracked
  files under `refs/pi/checkpoints/`. A failing checkpoint blocks the edit.
  Nothing restores a checkpoint automatically; `git show REF:path` inspects one.
