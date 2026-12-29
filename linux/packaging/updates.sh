#!/usr/bin/env bash
# Tries out how this version becomes the next one, before anybody's computer does. Both are made with a key of their own,
# which is thrown away afterwards: the real one is never needed for this. Then starts.sh has the older one find the newer
# one, fetch it, check it and become it. CPUS, SYSTEMS and PICTURES are as in build.sh and starts.sh.
set -euo pipefail

linux=$(cd "$(dirname "$0")/.." && pwd)
work=$linux/build/updates
src=$work/src
file=$src/linux/build/Mouse-Master-x86_64.AppImage
version=$(cat "$linux/../VERSION")
next=${version%.*}.$((${version##*.} + 1))

rm -rf "$src"
mkdir -p "$src/linux/build/keys"
trap 'rm -rf "$src"' EXIT
tar -c -C "$linux/.." --exclude node_modules --exclude target --exclude ui/dist --exclude linux/build VERSION CHANGELOG.md LICENSE contract ui linux | tar -x -C "$src"
# What has been built for the real one is as good for these.
export CACHE=$work/cache
[[ -d $CACHE || ! -d $linux/build/cache ]] || cp -a --reflink=auto "$linux/build/cache" "$CACHE"

"$src/linux/packaging/build.sh" run cargo run -q --release --manifest-path crates/update/Cargo.toml --example keys -- /out/keys
keys=$src/linux/build/keys
cp "$keys/key.pub" "$src/linux/crates/update/key.pub"
"$src/linux/packaging/build.sh"
mv "$file" "$work/this.AppImage"

echo "$next" >"$src/VERSION"
{ printf '## [%s] - %s\n\nOnly to try out how it comes.\n\n' "$next" "$(date +%F)"; cat "$src/CHANGELOG.md"; } >"$src/CHANGELOG.new"
mv "$src/CHANGELOG.new" "$src/CHANGELOG.md"
MOUSE_MASTER_KEY=$(cat "$keys/update.key") MOUSE_MASTER_KEY_PASSWORD=$(cat "$keys/update.password") "$src/linux/packaging/build.sh"
mv "$file" "$work/next.AppImage"
mv "$file.sig" "$work/next.AppImage.sig"

"$linux/packaging/starts.sh" "$work/this.AppImage" "$work/next.AppImage"
