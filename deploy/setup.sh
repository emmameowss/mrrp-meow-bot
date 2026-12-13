#!/usr/bin/env bash
# Run once on the server, from a clone of the repo with .env filled in.
# Installs systemd user units for the bot and a timer that runs update.sh.
set -euo pipefail

dir=$(cd "$(dirname "$0")/.." && pwd)
node=$(command -v node)
units="$HOME/.config/systemd/user"

if [ ! -f "$dir/.env" ]; then
  echo "create $dir/.env first (see .env.example)" >&2
  exit 1
fi

cd "$dir"
npm ci --omit=dev

mkdir -p "$units"

cat > "$units/mrrp-meow-bot.service" <<EOF
[Unit]
Description=mrrp meow bot
After=network-online.target

[Service]
WorkingDirectory=$dir
ExecStart=$node index.js
Restart=always
RestartSec=5

[Install]
WantedBy=default.target
EOF

cat > "$units/mrrp-meow-bot-update.service" <<EOF
[Unit]
Description=pull and restart mrrp meow bot if main changed

[Service]
Type=oneshot
WorkingDirectory=$dir
Environment=PATH=$(dirname "$node"):/usr/local/bin:/usr/bin:/bin
ExecStart=$dir/deploy/update.sh
EOF

cat > "$units/mrrp-meow-bot-update.timer" <<EOF
[Unit]
Description=check for mrrp meow bot updates every 5 minutes

[Timer]
OnBootSec=1min
OnUnitActiveSec=5min

[Install]
WantedBy=timers.target
EOF

systemctl --user daemon-reload
systemctl --user enable --now mrrp-meow-bot.service mrrp-meow-bot-update.timer

# Keep user services running after logout.
loginctl enable-linger "$USER" 2>/dev/null \
  || echo "couldn't enable linger; the bot may stop when you log out" >&2

echo "bot running. logs: journalctl --user -u mrrp-meow-bot -f"
