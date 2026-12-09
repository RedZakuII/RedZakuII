#!/bin/sh
# Install (or with --uninstall, remove) a systemd *user* timer that sends org
# alerts while Emacs is closed.  Linux (KDE Plasma, GNOME, ...); macOS uses
# install-macos.sh.  The units are generated here so they contain this
# machine's paths and nothing is committed with them.
set -eu
name=org-reminders
dir="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
here=$(cd "$(dirname "$0")" && pwd)

command -v systemctl >/dev/null 2>&1 || { echo "systemctl not found: this needs systemd" >&2; exit 1; }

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
Description=Send org-mode reminders while Emacs is closed

[Service]
Type=oneshot
ExecStart="$here/org-reminders-check"
UNIT
cat > "$dir/$name.timer" <<UNIT
[Unit]
Description=Check org-mode reminders every 2 minutes

[Timer]
OnBootSec=1min
OnUnitActiveSec=2min
AccuracySec=10s

[Install]
WantedBy=timers.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now "$name.timer"
echo "installed $name.timer (every 2 minutes; log: journalctl --user -u $name)"
