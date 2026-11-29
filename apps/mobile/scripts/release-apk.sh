#!/usr/bin/env bash
# Build the Android APK and publish it as a GitHub Release (tag mobile-v<version>).
#
#   ./scripts/release-apk.sh             build + publish
#   ./scripts/release-apk.sh --no-build  publish the existing dist/openfile-<version>.apk
#   ./scripts/release-apk.sh --dry-run   check everything, print what would happen, publish nothing
#
# The version comes from apps/mobile/package.json, so bump it (and merge) first.
# Uses the gh account in $GH_USER (default: exvillager) without switching the active account.
set -euo pipefail

cd "$(dirname "$0")/.."  # run from apps/mobile, wherever the script is called from

REPO="exvillager/openfile.in"
GH_USER="${GH_USER:-exvillager}"
BUILD=1
DRY_RUN=0
for arg in "$@"; do
  case "$arg" in
    --no-build) BUILD=0 ;;
    --dry-run) DRY_RUN=1 ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

fail() { echo "✗ $*" >&2; exit 1; }

VERSION="$(node -p "require('./package.json').version")"
TAG="mobile-v${VERSION}"
APK="dist/openfile-${VERSION}.apk"

export GH_TOKEN
GH_TOKEN="$(gh auth token -u "$GH_USER" 2>/dev/null)" || fail "gh account '$GH_USER' not logged in (gh auth login)"

# Only release what's on origin/main, so the tag points at the exact code in the APK.
git fetch -q origin main
[ "$(git rev-parse --abbrev-ref HEAD)" = "main" ] || fail "not on main"
[ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] || fail "local main differs from origin/main (pull/push first)"
git diff --quiet HEAD -- . || fail "uncommitted changes in apps/mobile"
SHA="$(git rev-parse HEAD)"

if gh release view "$TAG" --repo "$REPO" >/dev/null 2>&1; then
  fail "release $TAG already exists; bump apps/mobile/package.json first"
fi

if [ "$BUILD" = 1 ]; then
  ./scripts/build-local.sh release
fi
[ -f "$APK" ] || fail "$APK not found (run without --no-build)"

# Make sure the APK really is this version before publishing it.
AAPT="$(ls "$HOME"/Library/Android/sdk/build-tools/*/aapt2 2>/dev/null | tail -1 || true)"
if [ -n "$AAPT" ]; then
  APK_VERSION="$("$AAPT" dump badging "$APK" | sed -n "s/.*versionName='\([^']*\)'.*/\1/p" | head -1)"
  [ "$APK_VERSION" = "$VERSION" ] || fail "$APK is version '$APK_VERSION', expected '$VERSION'"
fi

# Make sure the APK is signed with the private OpenFile key (not the debug key), so it installs
# as an update over the real app.
SIGNING="$HOME/.openfile/signing.properties"
[ -f "$SIGNING" ] || fail "$SIGNING not found"
APKSIGNER="$(ls "$HOME"/Library/Android/sdk/build-tools/*/apksigner 2>/dev/null | tail -1 || true)"
if [ -n "$APKSIGNER" ]; then
  JDK17="$(brew --prefix openjdk@17 2>/dev/null)/libexec/openjdk.jdk/Contents/Home"
  KEY_SHA="$("$JDK17/bin/keytool" -list -v \
    -keystore "$(sed -n 's/^storeFile=//p' "$SIGNING")" \
    -alias "$(sed -n 's/^keyAlias=//p' "$SIGNING")" \
    -storepass:file <(sed -n 's/^storePassword=//p' "$SIGNING") 2>/dev/null |
    sed -n 's/.*SHA256: *//p' | head -1 | tr -d ':' | tr 'A-F' 'a-f')"
  APK_SHA="$(JAVA_HOME="$JDK17" "$APKSIGNER" verify --print-certs "$APK" 2>/dev/null |
    sed -n 's/.*certificate SHA-256 digest: *//p' | head -1)"
  [ -n "$KEY_SHA" ] && [ "$KEY_SHA" = "$APK_SHA" ] || fail "$APK is not signed with the OpenFile release key"
fi

# Release notes: commits since the previous mobile release.
PREV_TAG="$(git tag --list 'mobile-v*' --sort=-v:refname | grep -vx "$TAG" | head -1 || true)"
NOTES_ARGS=(--generate-notes)
[ -n "$PREV_TAG" ] && NOTES_ARGS+=(--notes-start-tag "$PREV_TAG")

echo "Release $TAG"
echo "  commit: $SHA"
echo "  apk:    $APK ($(du -h "$APK" | cut -f1)), sha256 $(shasum -a 256 "$APK" | cut -d' ' -f1)"
echo "  notes:  since ${PREV_TAG:-the beginning}"

if [ "$DRY_RUN" = 1 ]; then
  echo "Dry run: nothing published."
  exit 0
fi

gh release create "$TAG" "$APK" \
  --repo "$REPO" \
  --target "$SHA" \
  --title "OpenFile Android ${VERSION}" \
  "${NOTES_ARGS[@]}"

echo "✓ Published: https://github.com/${REPO}/releases/tag/${TAG}"
