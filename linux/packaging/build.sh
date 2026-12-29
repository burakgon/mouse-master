#!/usr/bin/env bash
# Makes build/Mouse-Master-x86_64.AppImage, the one file for Linux, from the sources. Needs nothing but docker.
#
#   packaging/build.sh          makes it
#   packaging/build.sh test     looks at form, lints and tests instead (packaging/test.sh)
#   packaging/build.sh run …    does something else there, in linux/ of the copy
#
# It works in the system of packaging/Dockerfile, on a copy of the sources, so nothing changes in their folders. What
# takes long the first time is kept in CACHE (build/cache); without it everything is made anew. CPUS=8 leaves the rest
# of the computer alone. If MOUSE_MASTER_KEY and MOUSE_MASTER_KEY_PASSWORD are set, the file is signed as well.
set -euo pipefail

linux=$(cd "$(dirname "$0")/.." && pwd)
name=Mouse-Master-x86_64.AppImage

# In the container -----------------------------------------------------------------------------------------------------------

# Runs one part and says how long it took. What it says itself is only shown if it fails.
part() {
  local part=$1 begun=$SECONDS log
  log=$(mktemp)
  shift
  if "$@" >"$log" 2>&1; then
    echo "✓ $part, $((SECONDS - begun)) s"
  else
    echo "✗ $part"
    tail -80 "$log"
    return 1
  fi
}
interface() {
  cd /cache/src/ui
  if ! cmp -s package-lock.json node_modules/.lock; then
    npm ci --no-audit --no-fund && cp package-lock.json node_modules/.lock || return
  fi
  # A new one means a new window, so there is only one if something of it has changed.
  local newer
  newer=$(find . ../contract ../CHANGELOG.md \( -path ./node_modules -o -path ./dist \) -prune -o -newer dist/index.html -print -quit 2>&1)
  [[ -z $newer ]] || npm run build
}
window() {
  cd /cache/src/linux/window && cargo build --release --locked --workspace
}
service() {
  cd /cache/src/linux && cargo build --release --locked --bins
}
file() {
  local programs=/tmp/programs version program
  version=$(cat /cache/src/VERSION)
  mkdir -p "$programs"
  cp /cache/src/linux/window/target/release/{mouse-master,AppRun} /cache/src/linux/target/release/mouse-master{d,ctl} "$programs/"
  for program in AppRun mouse-masterd mouse-masterctl; do
    [[ "$("$programs/$program" --version)" == *" $version" ]] || { echo "$program isn't $version, as the file VERSION says"; return 1; }
  done
  CACHE=/cache /cache/src/linux/packaging/appimage.sh "$programs" "/out/$name"
}
sign() {
  cd /cache/src/linux/crates/update && cargo run --release --example sign -- "/out/$name" "$(cat /cache/src/VERSION)"
}

if [[ ${1:-} == inside ]]; then
  # Only what has changed is copied, and everything else keeps its date: by that cargo knows what it has made already.
  mkdir -p /cache/src
  rsync -rlpc --delete --exclude target --exclude node_modules --exclude /ui/dist --exclude /linux/build --exclude /linux/window/gen \
    /src/{VERSION,CHANGELOG.md,LICENSE,contract,ui,linux} /cache/src/
  cd /cache/src/linux
  case $2 in
    test) exec packaging/test.sh ;;
    run) exec "${@:3}" ;;
  esac
  { part interface interface && part window window; } &
  first=$!
  part service service &
  second=$!
  wait $first
  wait $second
  part file file
  [[ -z ${MOUSE_MASTER_KEY:-} ]] || part signature sign
  exit
fi

# Outside of it ---------------------------------------------------------------------------------------------------------------

what=${1:-file}
[[ $what =~ ^(file|test|run)$ ]] || { sed -n '2,/^set/s/^# \{0,1\}//p' "$0"; exit 1; }
cache=${CACHE:-$linux/build/cache}
mkdir -p "$cache/home" "$linux/build"
# The file is for the computers most people have. Tests are as good on any other, and much quicker on its own kind.
kind=linux/amd64
[[ $what == test && $(uname -m) =~ ^(arm64|aarch64)$ ]] && kind=linux/arm64
# GitHub opens the file on four systems afterwards. They come from the net, and are made meanwhile.
[[ -z ${CI:-} || $what != file ]] || "$linux/packaging/starts.sh" systems >/dev/null 2>&1 &
image=mouse-master-build:$(cksum <"$linux/packaging/Dockerfile" | cut -d ' ' -f 1)-${kind#linux/}

if ! docker image inspect "$image" >/dev/null 2>&1; then
  # On GitHub every run begins on a new computer, so the image is kept with the rest.
  kept=$cache/${image#*:}.tar.zst
  if [[ -e $kept ]] && zstd -dc "$kept" | docker load -q; then
    echo "✓ system, $SECONDS s"
  else
    echo "Making the system to build in. That is only done once."
    docker build -q --platform "$kind" -t "$image" - <"$linux/packaging/Dockerfile"
    echo "✓ system, $SECONDS s"
    if [[ -n ${CI:-} ]]; then
      rm -f "$cache"/*.tar.zst
      docker save "$image" | zstd -q -T0 -3 -o "$kept"
    fi
  fi
fi
# Whoever builds here has no name in there, and the session bus that some tests start wants one.
echo "ada:x:$(id -u):$(id -g)::/cache/home:/bin/sh" >"$cache/passwd"
docker run --rm --init --platform "$kind" --name "mouse-master-build-$$" ${CPUS:+--cpus "$CPUS"} -v "$cache/passwd:/etc/passwd:ro" \
  -u "$(id -u):$(id -g)" -e HOME=/cache/home -e CARGO_HOME=/cache/cargo -e MOUSE_MASTER_KEY -e MOUSE_MASTER_KEY_PASSWORD \
  -v "$linux/..:/src:ro" -v "$cache:/cache" -v "$linux/build:/out" \
  "$image" /src/linux/packaging/build.sh inside "$what" "${@:2}"
if [[ $what == file ]]; then
  echo "$linux/build/$name: $(($(wc -c <"$linux/build/$name") / 1000000)) MB after $SECONDS s"
fi
