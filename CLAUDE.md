# Project instructions

## Git

- Before pushing any commit that changes app source (`apps/backend`, `apps/frontend`, `apps/mobile/app`, `apps/mobile/src`), bump the version in the root `package.json` first, as its own `chore: bump version to x.y.z` commit, then push. Don't push app source changes with a stale version.
- If the change touches the mobile app (`apps/mobile/app`, `apps/mobile/src`, `apps/mobile/modules`), also bump `apps/mobile/package.json` in that same bump commit. The Android `versionName`/`versionCode` come from it (`apps/mobile/app.config.js`: versionCode = major*10000 + minor*100 + patch, so it must only go up). Follow semver for the mobile version: patch (1.0.x) for fixes, minor (1.x.0, reset patch) for new features, major (x.0.0) for breaking changes such as a new signing key or anything that needs a reinstall. Keep each part at 99 or below.
- Dev tooling changes (build scripts, `eas.json`, CI config, lint/tooling config) don't require a version bump.
