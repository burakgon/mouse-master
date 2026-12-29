#!/bin/bash
# Builds "Mouse Master.app" into ./build: the app and its agent, mmctl and the window's
# interface from ../ui. The version is ../VERSION.
#
#   scripts/build.sh                         for this Mac's architecture
#   ARCHS="arm64 x86_64" scripts/build.sh    universal
#   CODESIGN_IDENTITY=- scripts/build.sh     ad-hoc signature
#   TRY=1 scripts/build.sh                   "Mouse Master Try.app": another app for macOS, with settings
#                                            of its own, that leaves the installed one alone
#
# Releases are built by scripts/release.sh, which also notarizes them.
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION=$(cat ../VERSION)
# Fixed per version: a changing Info.plist changes the ad-hoc signature, and macOS ties
# the Accessibility and Input Monitoring permissions to it.
BUILD_NUMBER=${BUILD_NUMBER:-$VERSION}
ARCHS=${ARCHS:-$(uname -m)}
ID=com.burakgon.MouseMaster
NAME="Mouse Master"
[[ -z "${TRY:-}" ]] || { ID=$ID.Try; NAME="$NAME Try"; }

# The signature decides whether macOS treats a new build as the same app. With a Developer
# ID certificate (a team ID) it keeps the Accessibility and Input Monitoring permissions
# and launchd starts the new agent straight away. Without one, every build is a stranger:
# launchd kills its first start ("Launch Constraint Violation") until it is registered again.
#
# Signed with the first of: CODESIGN_IDENTITY (a certificate name or SHA-1, or - for ad
# hoc), a "Developer ID Application" certificate in the keychain, the local identity that
# scripts/make-signing-identity.sh creates, ad hoc. A certificate must not be expired or
# revoked, or macOS treats the app as malware.
KEYCHAIN_ARGS=()
if [[ -z "${CODESIGN_IDENTITY:-}" ]]; then
    CODESIGN_IDENTITY=$(scripts/developer-id.sh)
    if [[ -n "$CODESIGN_IDENTITY" ]]; then
        :
    elif KEYCHAIN=$(scripts/make-signing-identity.sh 2>/dev/null | tail -1) && [[ -f "$KEYCHAIN" ]]; then
        security unlock-keychain -p "$(cat "$HOME/Library/Application Support/Mouse Master/Signing/keychain-password")" "$KEYCHAIN"
        CODESIGN_IDENTITY="Mouse Master Local Signing"
        KEYCHAIN_ARGS=(--keychain "$KEYCHAIN")
    else
        CODESIGN_IDENTITY=-
    fi
fi

fail() { echo "!! $*" >&2; exit 1; }

echo "==> Building $NAME $VERSION for $ARCHS"
mkdir -p build

# The interface, if anything that it is made of has changed.
interface() {
    local ui=../ui out="$PWD/build/ui"
    if [[ -f "$out/index.html" && -z "$(find "$ui" ../contract ../CHANGELOG.md ../VERSION -path "$ui/node_modules" -prune -o \
        -path "$ui/dist" -prune -o -type f -newer "$out/index.html" -print -quit)" ]]; then return; fi
    cd "$ui"
    [[ node_modules/.package-lock.json -nt package-lock.json ]] || npm ci --no-audit --no-fund --loglevel=error
    npx vite build --outDir "$out" --emptyOutDir --logLevel warn
    [[ -f "$out/index.html" ]] || fail "vite is done, but there is no index.html in mac/build/ui"
}

# Both architectures at the same time: each has a build folder of its own.
program() {
    local arch=$1 folder=.build
    [[ $arch == "$(uname -m)" ]] || folder=.build/$arch
    swift build -c release --arch "$arch" --scratch-path "$folder" --quiet
    # SwiftPM puts this link there, wherever the version of it at hand keeps what it has made.
    for name in MouseMaster mmctl; do
        [[ "$(lipo -archs "$folder/release/$name" 2>/dev/null)" == "$arch" ]] \
            || fail "swift build is done, but there is no $name for $arch in mac/$folder/release"
    done
    ln -sfn "../$folder/release" "build/$arch"
}

JOBS=()
interface & JOBS+=($!)
for a in $ARCHS; do program "$a" & JOBS+=($!); done
FAILED=0
for job in "${JOBS[@]}"; do wait "$job" || FAILED=1; done
[[ $FAILED == 0 ]] || fail "Not built"

APP="build/$NAME.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Helpers"

# One file for all architectures.
join() {
    local parts=()
    for a in $ARCHS; do parts+=("build/$a/$1"); done
    if [[ ${#parts[@]} == 1 ]]; then cp "${parts[0]}" "$2"; else lipo -create "${parts[@]}" -output "$2"; fi
}
join MouseMaster "$APP/Contents/MacOS/Mouse Master"
join mmctl "$APP/Contents/Helpers/mmctl"

sed -e "s/__VERSION__/$VERSION/" -e "s/__BUILD__/$BUILD_NUMBER/" -e "s/__ID__/$ID/" -e "s/__NAME__/$NAME/" \
    Resources/Bundle/App-Info.plist > "$APP/Contents/Info.plist"
printf 'APPL????' > "$APP/Contents/PkgInfo"
mkdir "$APP/Contents/Resources"
cp Resources/AppIcon.icns "$APP/Contents/Resources/"
cp -R build/ui "$APP/Contents/Resources/ui"
# What `--demo` shows.
cp ../contract/examples/mac.json "$APP/Contents/Resources/demo.json"
if [[ -z "${TRY:-}" ]]; then
    mkdir -p "$APP/Contents/Library/LaunchAgents"
    cp Resources/Bundle/com.burakgon.MouseMaster.Agent.plist "$APP/Contents/Library/LaunchAgents/"
fi

# Notarization needs a secure timestamp. It comes over the network, so nothing else gets one.
TIMESTAMP=--timestamp=none
[[ -z "${NOTARIZABLE:-}" ]] || TIMESTAMP=--timestamp
sign() {
    local said
    said=$(codesign --force --options runtime "$TIMESTAMP" ${KEYCHAIN_ARGS[@]+"${KEYCHAIN_ARGS[@]}"} --sign "$CODESIGN_IDENTITY" "$@" 2>&1) \
        || fail "codesign: $said"
}
sign --identifier "$ID.mmctl" "$APP/Contents/Helpers/mmctl"
sign "$APP"
codesign --verify --deep --strict "$APP"
SIGNER=$(codesign -dvv "$APP" 2>&1 | sed -n 's/^Authority=//p' | head -1)
echo "==> $APP ($(du -sh "$APP" | cut -f1)), signed by ${SIGNER:-nobody (ad hoc)}"
