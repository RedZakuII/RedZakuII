#!/bin/sh
# Install (or with --uninstall, remove) the launch agent that sends org alerts
# while Emacs is closed.  macOS only (Linux: install-linux.sh).  The plist is generated here so it
# contains this machine's paths and nothing is committed with them.
set -eu
label=local.org-reminders
plist="$HOME/Library/LaunchAgents/$label.plist"
here=$(cd "$(dirname "$0")" && pwd)
uid=$(id -u)

launchctl bootout "gui/$uid/$label" 2>/dev/null || true
if [ "${1:-}" = "--uninstall" ]; then
  rm -f "$plist"
  echo "removed $label"
  exit 0
fi

mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
cat > "$plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$label</string>
  <key>ProgramArguments</key><array><string>$here/org-reminders-check</string></array>
  <key>StartInterval</key><integer>120</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/org-reminders.log</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/org-reminders.log</string>
</dict>
</plist>
PLIST
plutil -lint "$plist" >/dev/null
launchctl bootstrap "gui/$uid" "$plist"
echo "installed $label (every 2 minutes; log: ~/Library/Logs/org-reminders.log)"
