#!/usr/bin/env bash
# Cloud build on Expo EAS (needs `npm i -g eas-cli` + `eas login`). EAS signs with a different key
# than local builds, so its APK can't update a locally built install. For local builds use
# scripts/build-local.sh.
set -euo pipefail

cd "$(dirname "$0")/.."  # run from apps/mobile, wherever the script is called from

PROFILE="${1:-preview}"

echo "Building Android APK (profile: $PROFILE)..."
eas build --platform android --profile "$PROFILE"
