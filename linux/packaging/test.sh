#!/usr/bin/env bash
# Form, lints and tests of everything for Linux: the service and the window, side by side. It runs in the container of
# build.sh, or on any Linux with what packaging/Dockerfile names.
set -uo pipefail
cd "$(dirname "$0")/.." || exit

# The window has the built interface in it. For this it may be an empty one.
mkdir -p ../ui/dist

check() {
  cd "$1" && cargo fmt --all --check && cargo clippy --locked --workspace --all-targets -- -D warnings && cargo test --locked --workspace
}
logs=$(mktemp -d)
trap 'rm -rf "$logs"' EXIT
for part in service window; do
  dir=$part
  [[ $part == service ]] && dir=.
  { check "$dir" >"$logs/$part" 2>&1; echo $? >"$logs/$part.code"; echo $SECONDS >"$logs/$part.time"; } &
done
wait
wrong=0
for part in service window; do
  if [[ $(cat "$logs/$part.code") == 0 ]]; then
    echo "✓ $part, $(awk '/^test result/ { n += $4 } END { print n + 0 }' "$logs/$part") tests, $(cat "$logs/$part.time") s"
  else
    wrong=1
    echo "✗ $part"
    tail -80 "$logs/$part"
  fi
done
exit $wrong
