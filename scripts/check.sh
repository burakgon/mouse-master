#!/bin/bash
# Everything GitHub checks and this computer can check too, side by side. About a minute.
#
#   scripts/check.sh              all of it
#   scripts/check.sh window mac   only these: window, mac, linux
#
# On a Mac the service for Linux is tested in a container, if Docker runs, and left out if it doesn't.
set -uo pipefail
cd "$(dirname "$0")/.."

logs=$(mktemp -d)
trap 'rm -rf "$logs"' EXIT

window() {
    cd ui
    [[ -d node_modules && node_modules -nt package-lock.json ]] || npm ci --no-audit --no-fund || return
    npm run build && npm test
}
mac() {
    [[ $(uname) == Darwin ]] || return 77
    cd mac && swift test --parallel
}
linux() {
    if [[ $(uname) == Linux ]]; then
        cd linux && packaging/test.sh
    elif docker info >/dev/null 2>&1; then
        linux/packaging/build.sh test
    else
        return 77
    fi
}

parts=("$@")
[[ $# -gt 0 ]] || parts=(window mac linux)
pids=()
for part in "${parts[@]}"; do
    ( begun=$SECONDS; "$part"; code=$?; echo "$((SECONDS - begun))" > "$logs/$part.time"; exit "$code" ) > "$logs/$part" 2>&1 &
    pids+=($!)
done
wrong=0
for i in "${!parts[@]}"; do
    part=${parts[$i]}
    wait "${pids[$i]}"
    code=$?
    if [[ $code == 0 ]]; then
        echo "✓ $part, $(cat "$logs/$part.time") s"
    elif [[ $code == 77 ]]; then
        echo "– $part can't be checked here"
    else
        wrong=1
        echo "✗ $part"
        tail -60 "$logs/$part" | sed 's/^/    /'
    fi
done
exit "$wrong"
