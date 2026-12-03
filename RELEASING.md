# Releasing

Releases are published to npm by GitHub Actions when a version tag is pushed.
Nobody publishes from a laptop, except for the one-time first publish below.

## Every release

```bash
git checkout main && git pull
# 1. Update CHANGELOG.md and commit it
npm version patch            # or minor / major: bumps package.json, commits, tags vX.Y.Z
git push origin main --follow-tags
```

The `Release` workflow then checks that the tag matches `package.json`, runs typecheck, lint and tests, publishes to npm with provenance, and creates a GitHub release.

Semver rules for this CLI:
- `patch`: bug fixes
- `minor`: new commands or options
- `major`: anything that can break a user's pipeline (removed options, changed exit codes, changed JSON output)

## One-time setup

### 1. npm organization
1. Create an npm account with 2FA turned on (npmjs.com → Account → Two-Factor Authentication).
2. Create the `optraflow` organization (npmjs.com → Add Organization). Free for public packages.
3. Add the other maintainers to the org.

### 2. First publish (manual, once)
npm can only attach a trusted publisher to a package that already exists, so publish 0.1.0 by hand:

```bash
npm login                      # opens the browser; complete 2FA
npm ci && npm run check && npm run build
npm publish --access public    # asks for a 2FA code
```

### 3. Trusted publisher (no npm tokens in CI)
npmjs.com → `@optraflow/cli` → Settings → Trusted Publisher → GitHub Actions:
- Organization or user: `optraflow`
- Repository: `optraflow-cli`
- Workflow filename: `release.yml`
- Environment: `npm-release`
- Allow direct `npm publish`: on. Leave it off if you want every CI publish to be staged and approved with 2FA (then change the workflow to `npm stage publish`).

Then: Settings → Publishing access → **Require two-factor authentication and disallow tokens**.

### 4. GitHub
- Settings → Environments → New environment `npm-release`. Optionally add required reviewers, so a person approves each release.
- Settings → Branches → protect `main`: require pull requests and the CI checks.
- Settings → Code security: enable Dependabot alerts and secret scanning.
