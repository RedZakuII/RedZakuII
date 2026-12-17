#!/bin/sh
# Install (or with --uninstall, remove) a systemd *user* timer that snapshots
# ~/org with git once a day. Mirrors emacs/reminders/install-linux.sh.
set -eu
name=org-autocommit
dir="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
script="$(cd "$(dirname "$0")" && pwd)/org-autocommit.sh"

command -v systemctl >/dev/null 2>&1 || { echo "systemctl not found" >&2; exit 1; }

if [ "${1:-}" = "--uninstall" ]; then
  systemctl --user disable --now "$name.timer" 2>/dev/null || true
  rm -f "$dir/$name.service" "$dir/$name.timer"
  systemctl --user daemon-reload
  echo "removed $name"
  exit 0
fi

mkdir -p "$dir"
cat > "$dir/$name.service" <<UNIT
[Unit]
Description=Daily git snapshot of ~/org

[Service]
Type=oneshot
ExecStart="$script"
UNIT
cat > "$dir/$name.timer" <<UNIT
[Unit]
Description=Snapshot ~/org once a day

[Timer]
OnCalendar=21:00
Persistent=true

[Install]
WantedBy=timers.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now "$name.timer"
echo "installed $name.timer (daily 21:00, catches up after downtime; log: journalctl --user -u $name)"
