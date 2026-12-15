// The app's version (Semantic Versioning). Keep it equal to "version" in package.json and the
// newest release in CHANGELOG.md; tests/version.test.mjs checks both. See README → Versions
// and releases.
export const VERSION = '1.3.0';
export const RELEASE_DATE = '2026-12-15';

export const REPO_URL = 'https://github.com/rlanzafame/tides';
export const CHANGELOG_URL = `${REPO_URL}/blob/main/CHANGELOG.md`;
export const releaseUrl = (v = VERSION) => `${REPO_URL}/releases/tag/v${v}`;
