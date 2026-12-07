#!/usr/bin/env bash
# Venture OS P2 — macOS `launchd` Unattended Daily Time-Series Patrol Installer
#
# Generates `ops/com.shipfast.radar.patrol.plist` and optionally installs + loads it
# into `~/Library/LaunchAgents/com.shipfast.radar.patrol.plist` so macOS automatically
# captures daily App Store time-series snapshots, detects competitor price/crash/breakout
# anomalies, and delta-syncs Cloudflare D1 every morning at 08:30 local time.
#
# Usage:
#   bash scripts/install_launchd_patrol.sh --generate-only
#   bash scripts/install_launchd_patrol.sh --install

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OPS_DIR="$REPO_ROOT/ops"
LOG_DIR="$REPO_ROOT/data/logs"
mkdir -p "$OPS_DIR" "$LOG_DIR"

PLIST_NAME="com.shipfast.radar.patrol.plist"
GENERATED_PLIST="$OPS_DIR/$PLIST_NAME"
PYTHON_BIN="$(command -v python3 || echo "/usr/bin/python3")"

cat > "$GENERATED_PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.shipfast.radar.patrol</string>

  <key>WorkingDirectory</key>
  <string>${REPO_ROOT}</string>

  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
  </dict>

  <key>ProgramArguments</key>
  <array>
    <string>${PYTHON_BIN}</string>
    <string>${REPO_ROOT}/scripts/daily_patrol.py</string>
    <string>--limit</string>
    <string>1200</string>
    <string>--l5-budget</string>
    <string>30</string>
    <string>--sync-remote</string>
  </array>

  <key>StartCalendarInterval</key>
  <dict>
    <key>Hour</key>
    <integer>8</integer>
    <key>Minute</key>
    <integer>30</integer>
  </dict>

  <key>StandardOutPath</key>
  <string>${LOG_DIR}/daily_patrol.out.log</string>

  <key>StandardErrorPath</key>
  <string>${LOG_DIR}/daily_patrol.err.log</string>

  <key>RunAtLoad</key>
  <false/>
</dict>
</plist>
EOF

echo "✓ Generated launchd plist -> $GENERATED_PLIST"

if [[ "${1:-}" == "--install" ]]; then
  TARGET_DIR="$HOME/Library/LaunchAgents"
  mkdir -p "$TARGET_DIR"
  cp "$GENERATED_PLIST" "$TARGET_DIR/$PLIST_NAME"
  launchctl unload "$TARGET_DIR/$PLIST_NAME" 2>/dev/null || true
  launchctl load "$TARGET_DIR/$PLIST_NAME"
  echo "✓ Installed & loaded daily 08:30 patrol agent -> $TARGET_DIR/$PLIST_NAME"
else
  echo "ℹ To activate in your macOS user session, run: bash scripts/install_launchd_patrol.sh --install"
fi
