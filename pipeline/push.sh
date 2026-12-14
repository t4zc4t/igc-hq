#!/usr/bin/env bash
# Commit the given paths on top of the latest main and push.
# Whole files are swapped in, never merged line by line: two runs writing the same
# json at once would otherwise splice one match's fields into another's.
# usage: pipeline/push.sh "Message" path [path ...]
set -euo pipefail
msg=$1
shift
keep=$(mktemp -d)
gone=()
for p in "$@"; do
  if [ ! -e "$p" ]; then gone+=("$p"); continue; fi
  mkdir -p "$keep/$(dirname "$p")"
  cp -a "$p" "$keep/$p"
done
for attempt in 1 2 3 4 5; do
  git fetch -q origin main
  git reset -q --hard origin/main
  for p in "${gone[@]}"; do rm -rf -- "$p"; done
  for p in "$@"; do
    [ -e "$keep/$p" ] || continue
    rm -rf "$p"
    mkdir -p "$(dirname "$p")"
    cp -a "$keep/$p" "$p"
  done
  git add -A -- "$@"
  if git diff --cached --quiet; then
    echo "nothing new to push"
    exit 0
  fi
  git commit -qm "$msg"
  if git push -q origin HEAD:main; then
    exit 0
  fi
  sleep $((attempt * 5))
done
echo "push failed after 5 tries"
exit 1
