#!/bin/zsh
# Runs the game improver on this Mac, where Codex is signed in with the
# owner's ChatGPT account. Started by launchd
# (ghost/com.gotnull.game-improver.plist); safe to run by hand.
#
# It works in its own worktree so it never touches the main checkout: each run
# resets that worktree to origin/master, runs ghost/game_improver.py, and the
# improver commits and pushes whatever it keeps. Arguments pass through, for
# example --no-push or --force.
set -eu
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"

REPO="$HOME/development/gotnull.github.io"
WT="$HOME/development/gotnull.github.io-wt/game-improver"

echo "== $(date '+%-d %B %Y %-I:%M%p' | sed 's/AM$/am/;s/PM$/pm/') game improver"

git -C "$REPO" fetch -q origin master
if [ ! -d "$WT" ]; then
  mkdir -p "${WT:h}"
  git -C "$REPO" worktree add -q --detach "$WT" origin/master
fi
cd "$WT"
# The worktree belongs to this job alone; nothing in it is kept between runs.
git fetch -q origin master
git reset -q --hard origin/master
git clean -fdq

if [ ! -x .venv/bin/python ]; then
  python3 -m venv .venv
  .venv/bin/pip install -q pyyaml
fi
lock_hash=$(shasum ghost/package-lock.json | cut -d' ' -f1)
if [ ! -d ghost/node_modules ] || [ "$(cat ghost/node_modules/.lock-hash 2>/dev/null)" != "$lock_hash" ]; then
  npm ci --prefix ghost --no-audit --no-fund --silent
  echo "$lock_hash" > ghost/node_modules/.lock-hash
fi

.venv/bin/python ghost/game_improver.py "$@"
