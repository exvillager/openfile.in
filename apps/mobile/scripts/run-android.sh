#!/usr/bin/env bash
# Run the app on a device/emulator (expo run:android) with JDK 17, without changing your shell.
# Any extra args go to expo, e.g. ./scripts/run-android.sh --device
#
# React Native's Gradle setup needs JDK 17; the default java on this Mac (Android Studio's) is newer
# and fails with "Error resolving plugin [id: 'com.facebook.react.settings'] > 25.x".
set -euo pipefail

cd "$(dirname "$0")/.."  # run from apps/mobile, wherever the script is called from

JDK17="$(brew --prefix openjdk@17 2>/dev/null)/libexec/openjdk.jdk/Contents/Home"
[ -x "$JDK17/bin/java" ] || { echo "✗ JDK 17 not found. Install it: brew install openjdk@17" >&2; exit 1; }
export JAVA_HOME="$JDK17"
export PATH="$JAVA_HOME/bin:$PATH"

# A Gradle daemon started earlier on another Java can't be reused and breaks the build.
# Stop this project's daemons only if one of them runs on a non-JDK-17 java.
if [ -x android/gradlew ] && ps -eo command | grep "[G]radleDaemon" | grep -v "openjdk@17\|openjdk.jdk" | grep -q "gradle-8"; then
  echo "Stopping Gradle daemons running on the wrong Java..."
  (cd android && ./gradlew --stop >/dev/null)
fi

echo "Using $(java -version 2>&1 | head -1)"
exec npx expo run:android "$@"
