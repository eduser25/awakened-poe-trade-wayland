#!/bin/sh
# Builds <uuid>.shell-extension.zip in the given directory (default: dist/), the same
# layout `gnome-extensions pack` produces, so it can run without GNOME Shell (e.g. in CI).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
uuid=poe-overlay-bridge@eduser25.github.io
out=$(mkdir -p "${1:-$here/dist}" && cd "${1:-$here/dist}" && pwd)
zip="$out/$uuid.shell-extension.zip"
rm -f "$zip"
cd "$here/$uuid"
zip -q -r "$zip" metadata.json extension.js prefs.js schemas/*.gschema.xml
echo "$zip"
