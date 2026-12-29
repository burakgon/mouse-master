#!/bin/bash
# Publishes the version in VERSION, for the Mac and for Linux at once.
#
#   scripts/release.sh          publishes what is committed on main
#   scripts/release.sh --dry    does everything but publishing
#
# Nothing is built twice, and nothing waits for what it doesn't need. GitHub tests every commit on main and makes the
# file for Linux from it, and that very file is published. Meanwhile this Mac builds its own app, signs it and has it
# notarized. When both are there they appear together, and every installed copy finds them by itself.
#
# This runs on the Mac that has the two keys: the Developer ID certificate (see mac/scripts/release.sh) and the key for
# Linux, ~/.config/mouse-master/update.key with its password beside it. Both stay there.
set -euo pipefail
cd "$(dirname "$0")/.."

version=$(cat VERSION)
tag=v$version
commit=$(git rev-parse HEAD)
keys=${MOUSE_MASTER_KEYS:-$HOME/.config/mouse-master}
out=$PWD/build/release
file=Mouse-Master-x86_64.AppImage
site=https://github.com/burakgon/mouse-master
pictures=https://raw.githubusercontent.com/burakgon/mouse-master
dry=0
[[ "${1:-}" == --dry ]] && dry=1

say() { echo "==> $*"; }
fail() { echo "!! $*" >&2; exit 1; }

# Whatever could stop it is looked at first.
command -v gh >/dev/null || fail "It needs the GitHub CLI (gh)"
[[ -z "$(git status --porcelain)" ]] || fail "Commit or put away your changes first"
[[ -r "$keys/update.key" && -r "$keys/update.password" ]] || fail "The key for Linux is not in $keys"
notes=$(scripts/notes.sh)
if gh release view "$tag" >/dev/null 2>&1; then fail "$tag is published already"; fi
git fetch -q origin main
git merge-base --is-ancestor origin/main HEAD || fail "main on GitHub has something that is not here"
if [[ "$(git rev-parse origin/main)" != "$commit" ]]; then
    [[ $dry == 0 ]] || fail "Push first: GitHub makes the file for Linux"
    say "Pushing $(git log -1 --format=%h) to main"
    git push -q origin HEAD:main
fi

rm -rf "$out"
mkdir -p "$out"
# Mouse Master 1.1 shows the first lines of this before it updates itself, so the picture comes last.
cat > "$out/notes.md" <<EOF
$notes

### Download

- **[For the Mac]($site/releases/download/$tag/Mouse-Master.zip)**: Apple silicon and Intel, macOS 14 or later. Signed and notarized.
- **[For Linux]($site/releases/download/$tag/$file)**: one file for every distribution, on Wayland and X11.

[![Mouse Master]($pictures/$tag/docs/pictures/mouse-master.webp)]($site)
EOF

say "Building Mouse Master $version for the Mac, and waiting for GitHub"
mac/scripts/release.sh > "$out/mac.log" 2>&1 &
mac=$!
trap 'kill $mac 2>/dev/null || true' EXIT

# The run for this commit takes a moment to appear after a push.
run=
for _ in $(seq 40); do
    run=$(gh run list --workflow ci.yml --commit "$commit" --limit 1 --json databaseId --jq '.[0].databaseId // empty')
    [[ -z "$run" ]] || break
    sleep 3
done
[[ -n "$run" ]] || fail "GitHub doesn't test $commit"
gh run watch "$run" --exit-status --interval 10 > "$out/ci.log" 2>&1 || fail "The tests failed: $(gh run view "$run" --json url --jq .url)"
gh run download "$run" --name linux --dir "$out"
say "GitHub is done: $(du -h "$out/$file" | cut -f1) for Linux"

chmod +x "$out/$file"
MOUSE_MASTER_KEY=$(cat "$keys/update.key") MOUSE_MASTER_KEY_PASSWORD=$(cat "$keys/update.password") \
    cargo run -q --manifest-path linux/crates/update/Cargo.toml --example sign -- "$out/$file" "$version"

if ! wait "$mac"; then
    tail -40 "$out/mac.log" >&2
    fail "The app for the Mac could not be made"
fi
trap - EXIT
cp mac/build/release/Mouse-Master.zip "$out/"
say "This Mac is done: $(du -h "$out/Mouse-Master.zip" | cut -f1) for the Mac"

# Installed copies of 1.1 take the only .zip there is, so there must never be a second one.
files=("$out/Mouse-Master.zip" "$out/$file" "$out/$file.sig")
if [[ $dry == 1 ]]; then
    ls -l "${files[@]}"
    say "Not published"
    exit
fi
gh release create "$tag" "${files[@]}" --title "Mouse Master $version" --notes-file "$out/notes.md" --target "$commit"
git fetch -q --tags origin
say "Published: $(gh release view "$tag" --json url --jq .url)"
