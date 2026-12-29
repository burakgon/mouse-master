#!/bin/bash
# The app for a release: universal, signed with Developer ID, notarized and stapled, and zipped
# into build/release/Mouse-Master.zip. It publishes nothing: ../scripts/release.sh does that,
# for the Mac and for Linux together.
#
# Notarization credentials, the first that is set:
#   NOTARY_KEY_PATH + NOTARY_KEY_ID + NOTARY_ISSUER_ID   App Store Connect API key
#   NOTARY_APPLE_ID + NOTARY_PASSWORD                    Apple ID, app-specific password
#   NOTARY_PROFILE (default macos-notary)                notarytool keychain profile
# SKIP_NOTARIZATION=1 leaves it out, for trying the build only.
set -euo pipefail
cd "$(dirname "$0")/.."

TEAM_ID=${TEAM_ID:-QCB78CL77T}
APP="build/Mouse Master.app"
OUT=build/release
# Every copy since 1.1 takes the only .zip of a release, whatever it is called.
ZIP="$OUT/Mouse-Master.zip"

fail() { echo "!! $*" >&2; exit 1; }

# Without the extended attributes that macOS puts on everything it builds: they would become files
# of their own, and break the signature for whoever unpacks with something else than the Finder.
pack() { ditto -c -k --norsrc --noextattr --noqtn --noacl --keepParent "$APP" "$1"; }

# build.sh signs with the newest Developer ID certificate in the keychain (or CODESIGN_IDENTITY).
NOTARIZABLE=1 ARCHS=${ARCHS:-"arm64 x86_64"} scripts/build.sh

SIGNED_TEAM=$(codesign -dv "$APP" 2>&1 | sed -n 's/^TeamIdentifier=//p')
[[ "$SIGNED_TEAM" == "$TEAM_ID" ]] || fail "signed by team '$SIGNED_TEAM', not $TEAM_ID: is the Developer ID certificate in the keychain?"

rm -rf "$OUT"
mkdir -p "$OUT"
if [[ "${SKIP_NOTARIZATION:-}" == 1 ]]; then
    echo "==> Not notarizing (SKIP_NOTARIZATION=1): never publish this one"
else
    if [[ -n "${NOTARY_KEY_PATH:-}" ]]; then
        AUTH=(--key "$NOTARY_KEY_PATH" --key-id "${NOTARY_KEY_ID:?}" --issuer "${NOTARY_ISSUER_ID:?}")
    elif [[ -n "${NOTARY_APPLE_ID:-}" ]]; then
        AUTH=(--apple-id "$NOTARY_APPLE_ID" --password "${NOTARY_PASSWORD:?}" --team-id "$TEAM_ID")
    else
        AUTH=(--keychain-profile "${NOTARY_PROFILE:-macos-notary}")
    fi
    echo "==> Notarizing (a few minutes)"
    pack "$OUT/notarize.zip"
    xcrun notarytool submit "$OUT/notarize.zip" "${AUTH[@]}" --wait --timeout 45m \
        --output-format json > "$OUT/notary.json" || true
    field() { /usr/bin/plutil -extract "$1" raw -o - "$OUT/notary.json" 2>/dev/null || true; }
    if [[ "$(field status)" != Accepted ]]; then
        cat "$OUT/notary.json" >&2 || true
        [[ -n "$(field id)" ]] && xcrun notarytool log "$(field id)" "${AUTH[@]}" >&2 || true
        fail "notarization failed"
    fi
    rm "$OUT/notarize.zip" "$OUT/notary.json"
    xcrun stapler staple "$APP"
    spctl --assess --type execute --verbose=2 "$APP"
fi

pack "$ZIP"
# macOS remembers every copy it has seen, and could open this one instead of the installed one.
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -u "$APP" || true
rm -rf "$APP"
echo "==> $ZIP ($(du -h "$ZIP" | cut -f1))"
