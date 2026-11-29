#!/usr/bin/env bash
# Local Android build with JDK 17: ./scripts/build-local.sh [release|debug]
# Output: dist/openfile-<version>.apk (plus Gradle's android/app/build/outputs/apk/...).
set -euo pipefail

cd "$(dirname "$0")/.."  # run from apps/mobile, wherever the script is called from

BUILD_TYPE="${1:-release}"

if command -v brew >/dev/null && brew --prefix openjdk@17 >/dev/null 2>&1; then
  export JAVA_HOME="$(brew --prefix openjdk@17)/libexec/openjdk.jdk/Contents/Home"
  export PATH="$JAVA_HOME/bin:$PATH"
fi

# Release builds must be signed with the private key (see plugins/with-release-signing.js);
# a debug-signed release APK wouldn't install as an update over the real app.
if [ "$BUILD_TYPE" = "release" ] && [ ! -f "$HOME/.openfile/signing.properties" ]; then
  echo "✗ ~/.openfile/signing.properties not found: release builds need the OpenFile signing key." >&2
  exit 1
fi

echo "Generating native android/ project..."
npx expo prebuild --platform android

echo "Building APK (${BUILD_TYPE})..."
BUILD_TYPE_CAP="$(printf '%s' "$BUILD_TYPE" | awk '{print toupper(substr($0,1,1)) substr($0,2)}')"
cd android
./gradlew "assemble${BUILD_TYPE_CAP}"

cd ..

# Gradle always writes app-<type>.apk (overwritten each build). Keep a versioned copy in dist/
# (gitignored), e.g. dist/openfile-1.2.1.apk or dist/openfile-1.2.1-debug.apk.
VERSION="$(node -p "require('./package.json').version")"
SUFFIX=""
if [ "$BUILD_TYPE" != "release" ]; then SUFFIX="-${BUILD_TYPE}"; fi
OUT="dist/openfile-${VERSION}${SUFFIX}.apk"
mkdir -p dist
cp "android/app/build/outputs/apk/${BUILD_TYPE}/app-${BUILD_TYPE}.apk" "$OUT"

echo "Done. APK at: apps/mobile/${OUT}"
