#!/usr/bin/env bash
# Pulls the current branch and restarts the bot if anything changed.
# Run by mrrp-meow-bot-update.timer; safe to run by hand too.
set -euo pipefail

cd "$(dirname "$0")/.."

branch=$(git rev-parse --abbrev-ref HEAD)
git fetch --quiet origin "$branch"

old=$(git rev-parse HEAD)
new=$(git rev-parse "origin/$branch")
[ "$old" = "$new" ] && exit 0

lock_changed=$(git diff --name-only "$old" "$new" -- package-lock.json)
git merge --ff-only --quiet "origin/$branch"
[ -n "$lock_changed" ] && npm ci --omit=dev

systemctl --user restart mrrp-meow-bot.service
echo "updated ${old:0:7} -> ${new:0:7}"
