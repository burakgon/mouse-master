#!/bin/bash
# What the changelog says about a version (the one in VERSION, if none is named): the text of its release.
set -euo pipefail
cd "$(dirname "$0")/.."
version=${1:-$(cat VERSION)}
notes=$(awk -v v="$version" '
    /^## / { on = index($0, "## [" v "]") == 1 || $0 == "## " v; next }
    on { print }' CHANGELOG.md | sed -e '/./,$!d')
[[ -n "$notes" ]] || { echo "CHANGELOG.md says nothing about $version" >&2; exit 1; }
printf '%s\n' "$notes"
