# Releasing

A release of the suite is one commit of this repository: `release.env` (suite version + one pinned commit
per app) together with the hub files, compose files and scripts at that commit. Production only ever runs
releases that went through the steps below.

## Versioning (semver for the suite)

`SUITE_VERSION` in `release.env` describes the suite as its users and operators see it:

- **MAJOR**: something that needs manual action or breaks compatibility: a database change that old app
  versions cannot read (rollback needs a restore), a changed URL/prefix, a removed app, new required
  settings in `.env.<env>`, a host requirement change.
- **MINOR**: new user-visible features in any app or the hub, a new app, new optional settings.
- **PATCH**: bug fixes, security updates (including Caddy or base image bumps), copy/style fixes,
  tooling or documentation changes that affect deployments.

Pre-releases for staging may use `-rc.N` (e.g. `1.1.0-rc.1`). Every version gets a `CHANGELOG.md` entry.

## Steps

1. **Merge in the app repository.** The change is merged to the app's `main` (or another branch that will
   not be rewritten) and pushed; note the full commit SHA (`git rev-parse HEAD`).
2. **Try it before pinning (optional).** GitHub → Actions → *nyuciyuk-hub* → *Run workflow*, with e.g.
   `balance_ref=feat/my-branch`. This runs the full e2e suite with that ref. Locally:
   `BALANCE_DIR=~/src/balance-sheet e2e/run.sh`.
3. **Open a PR here** that changes `release.env`: the new `<APP>_REF` SHA(s), the bumped
   `SUITE_VERSION`, and a `CHANGELOG.md` entry (`## [x.y.z] - YYYY-MM-DD`). Hub changes (`public/`) also
   bump `VERSION` in `public/sw.js`.
4. **CI must be green**: lint and the end-to-end suite against exactly the pinned commits. Look at the
   screenshots artifact for visual changes.
5. **Staging.** On stillmen.dell: `git fetch && git checkout <PR branch> && bin/deploy staging-lan`. Check
   the changed features on a phone and a desktop through `http://172.30.30.101:8091`, including install /
   update of the PWA when the hub changed.
6. **Sign-off.** The repo owner approves the PR (staging checked, changelog accurate, any MAJOR
   migration note understood). Merge to `main`.
7. **Tag.** `git tag -a nyuciyuk-hub/vX.Y.Z -m "NyuciYuk suite X.Y.Z" && git push origin nyuciyuk-hub/vX.Y.Z`
   (the prefix keeps tags apart from other projects in this repository).
8. **Production.** On oracle-server: `git fetch --tags && git checkout nyuciyuk-hub/vX.Y.Z` (or
   `git pull --ff-only` on `main`), then `bin/deploy prod`. The script backs up, deploys, smoke-tests and
   rolls back on failure. Afterwards check `bin/status prod` and the site through the tunnel.
9. If something is wrong later: `bin/rollback prod` (see `RUNBOOK.md`).

## Hotfixes

Same steps, smaller: fix in the app, pin the SHA, PATCH bump, CI green, staging (may be brief), deploy. An
unpinned emergency deploy (`ALLOW_UNPINNED=1`) must be followed by a normal release that pins what was
deployed.

## Dependency updates

Dependabot opens PRs for GitHub Actions, the Caddy base image (`Dockerfile`, pinned by version and digest)
and the e2e npm packages (the Playwright Docker image follows `@playwright/test` automatically). Treat
them like any release: CI green → PATCH bump if it changes what runs in production (Caddy) → deploy.
