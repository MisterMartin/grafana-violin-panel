#!/bin/sh
# Makes a fresh production build in a temporary folder and compares it with dist/, which is
# committed so that servers can run the plugin without building it. Fails if they differ:
# the source changed without a rebuild, or dist/ holds a development build.
set -eu
cd "$(dirname "$0")/.."

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
if ! npx webpack --mode production --output-path "$tmp/dist" > "$tmp/log" 2>&1; then
  cat "$tmp/log" >&2
  exit 1
fi

if ! diff -rq -x .DS_Store "$tmp/dist" dist; then
  echo "dist/ doesn't match the source. Run: npm run build" >&2
  exit 1
fi
echo "dist/ matches the source."
if [ -n "$(git status --porcelain -- dist)" ]; then
  echo "It has changes that are not committed yet."
fi
