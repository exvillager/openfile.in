// Extends app.json: derive the app version from apps/mobile/package.json (the mobile app's own
// version in this monorepo; the root package.json is the repo-wide version).
// versionCode = major * 10000 + minor * 100 + patch (0.0.28 -> 28, 0.1.0 -> 100, 1.0.0 -> 10000),
// which always increases as long as minor/patch stay below 100.
const { version } = require("./package.json");

module.exports = ({ config }) => {
  const [major, minor, patch] = version.split(".").map(Number);
  if ([major, minor, patch].some((n) => !Number.isInteger(n) || n < 0 || n > 99)) {
    throw new Error(
      `apps/mobile/package.json version "${version}" must be x.y.z with each part 0-99`,
    );
  }
  return {
    ...config,
    version,
    android: { ...config.android, versionCode: major * 10000 + minor * 100 + patch },
  };
};
