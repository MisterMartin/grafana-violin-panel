#!/bin/sh
# Checks and builds the plugin, then packs dist/ into release/<plugin id>-<version>.zip.
# The zip holds one folder named after the plugin ID, which is the layout Grafana installs.
set -eu
cd "$(dirname "$0")/.."

id=$(node -p "require('./src/plugin.json').id")
version=$(node -p "require('./package.json').version")
zip="release/$id-$version.zip"

if [ -e "$zip" ]; then
  echo "$zip already exists. Update the version in package.json, or delete the zip to rebuild it." >&2
  exit 1
fi

npm run typecheck
npm test
npm run build

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p release
cp -R dist "$work/$id"
out=$PWD/$zip
(cd "$work" && zip -qrX "$out" "$id" -x '*.DS_Store')

echo
unzip -l "$zip"
echo "Created $zip"
shasum -a 256 "$zip"
