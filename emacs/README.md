# Emacs config

A shared base for every machine, plus a per-machine file for anything that
differs. This directory lives in the `RedZakuII` repo; `install.sh` symlinks the
shared files into `~/.emacs.d/`, so editing either path edits the same file.

**This repo is public (it is the GitHub profile repo).** Only put things here
that are safe to publish: no tokens, hostnames, work details or personal data.
Anything machine- or employer-specific belongs in the untracked `local.el`.

| File | Tracked? | Purpose |
|---|---|---|
| `init.el` | yes (symlinked) | The shared config. Works on macOS and Linux, with or without any given package installed. |
| `early-init.el` | yes (symlinked) | Runs before `init.el`. Contains a macOS-only native-compilation workaround (guarded, so it does nothing elsewhere). |
| `local.example.el` | yes (symlinked) | Template for `local.el`. |
| `pi-workbench.el` | yes (symlinked) | Helpers for the Pi coding agent on a machine that runs Pilish: Org capture and reminders through the running Emacs, chat styling, and the agenda brief its extension reads. `local.el` loads it (see `local.example.el`). |
| `org-skeleton/` | yes | Starter files seeded into `~/org/` on first start (when `~/org` does not exist), and by `M-x my/org-seed`. |
| `local.el` | **no** | This machine's settings: screen size, work-only tools, OS quirks. Loaded last, so it overrides anything in `init.el`. |
| `custom.el` | **no** | Emacs' Custom state (saved themes, installed-package list). Per-machine, so not shared. |

## Setting up a new machine

1. Install Emacs 31, clone `RedZakuII` to `~/projects/`, and run
   `~/projects/RedZakuII/emacs/install.sh` (creates the symlinks; never touches
   `local.el` or `custom.el`).
2. `cp ~/.emacs.d/local.example.el ~/.emacs.d/local.el`, then edit it (at least
   the font size). Leave the Claude Code and Pilish sections commented out
   unless that machine uses them (a machine runs one or the other; both
   bind `C-c C-'`).
3. Start Emacs. If `~/org` does not exist, Emacs seeds it from `org-skeleton/`
   on this first start (inbox, tasks, ideas, calendar, welcome, Emacs and Pi
   cheatsheets, and the books ledger/reports/cheatsheet). Later,
   `M-x my/org-seed` fills in missing starter files without touching existing
   ones; `C-u M-x my/org-seed` overwrites existing files with the templates.
   Then run `M-x my/install-missing-packages`. It installs everything in
   `my/core-packages` (see `init.el`) plus anything the machine lists in
   `my/extra-packages`.
4. Optional tools the config uses when present: `aspell` (spell-check),
   `pandoc` (Markdown preview), `xmllint` (XML formatting; Linux package
   `libxml2-utils`). Missing ones are simply skipped.
5. Bookkeeping (`~/org/books/`) needs the beancount tools, installed per
   user with `pipx install beancount beanquery fava`. pipx puts `bean-check`,
   `bean-query` and `fava` in `~/.local/bin`, which `init.el` adds to
   `PATH`. Without them the ledger still opens and edits, but nothing is
   checked and no report runs.

If `local.el` has an error, Emacs reports a warning and still starts.

## Reminders and alerts

`init.el` handles these inside a running Emacs: repeaters, `C-c c r` reminder
capture, timed alerts (via `appt`) and a daily due-items summary. Notifications
go through `osascript` on macOS; on Linux/KDE through Emacs' built-in D-Bus
notifications, then `notify-send`, then `kdialog`.

**Optional, per machine:** `reminders/` sends the same alerts while Emacs is
*closed*. It checks every 2 minutes and does nothing if the GUI Emacs server is
running, so there are no duplicates.

| | macOS | Linux (KDE, GNOME, ...) |
|---|---|---|
| Install | `reminders/install-macos.sh` | `reminders/install-linux.sh` |
| Mechanism | launchd agent `local.org-reminders` | systemd user timer `org-reminders.timer` |
| Log | `~/Library/Logs/org-reminders.log` | `journalctl --user -u org-reminders` |
| Remove | add `--uninstall` | add `--uninstall` |

It watches `~/org/inbox.org` and `~/org/tasks.org` (edit `my/rb-files` in
`reminders/org-reminders-batch.el` if that changes) and remembers what it has
sent in `~/.local/state/org-reminders/`. Alerts fire within a couple of minutes
of the 15-minute mark and of the due time, not to the second. Needs `emacs` and
`emacsclient` on `PATH` on Linux. The Linux installer needs systemd.

## What lives where

- **Shared (`init.el`)**: org setup and capture templates, the welcome page,
  completion (vertico/consult/embark), Markdown, Python (eglot if a language server is
  installed), JSON/XML pretty-printing on `C-c p`, bookkeeping in beancount
  (`C-c c b` expense capture, flycheck via `bean-check`), theme and font choice.
- **This work Mac (`local.el`)**: font size, the Claude Code integration
  (claude-code-ide + ghostel, with the pinned commit and the module
  verification steps), and the extra packages those need.

## Work Mac extras outside this directory

- `~/org/`: notes, its own git repo.
- `~/.local/bin/org-capture-clipboard`: quick-capture hotkey script (macOS:
  uses `osascript`).
- `~/.local/bin/emacs`: opens files in the running GUI Emacs, or starts
  Emacs.app. Stands in for the old Homebrew `emacs` command.

Emacs.app is the only Emacs on that machine; it runs the default server
(started from `init.el`), which both scripts use.
