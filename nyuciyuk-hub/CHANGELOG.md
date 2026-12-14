# Changelog

All notable changes to the NyuciYuk suite deployment are documented here.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the suite follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html) as described in `docs/RELEASING.md`.

## [Unreleased]

### Planned
- Pin the Ledger Suite UI sync of Balance Sheet and Kartu Kredit Tracker (`feat/ui-sync`) and the Garasi
  redesign (`feat/ledger-suite-ui`), including their English/Indonesian translations, once those
  branches are merged in the app repositories (`release.env` TODO).

## [1.0.0] - 2026-12-14

First versioned release of the suite at https://my.nyuciyuk.id.

### Added
- One installable PWA on a single origin: the hub at `/` and Balance Sheet (`/balance/`), Kartu Kredit
  Tracker (`/kartu/`) and Garasi (`/garasi/`) behind Caddy, exposed through Cloudflare Tunnel.
- Hub in the Ledger Suite design shared with the apps (light/dark/system theme, live status per app),
  with English (default) and Indonesian, sharing the language choice with the apps on the same origin.
- Service worker for the hub only (offline fallback); app paths and APIs are never intercepted.
- Release manifest `release.env` pinning each app to a commit; reproducible builds via `bin/fetch-apps`,
  images tagged by commit (`nyuciyuk/<app>:<sha12>`) and by content (`nyuciyuk/hub`).
- Operations tooling: `bin/deploy` (preflight, predeploy backup, health-gated start, smoke checks,
  automatic rollback), `bin/rollback`, `bin/backup` (consistent online SQLite snapshots with
  daily/weekly retention), `bin/restore` (validated, with pre-restore backup), `bin/status`, `bin/dc`,
  `bin/lint`, and a systemd timer for daily backups.
- Environments as compose overrides: `prod` and `staging-lan`; e2e override for the test suite.
- Playwright end-to-end suite against the production-hardened stack, run in CI with reports and
  screenshots as artifacts; Dependabot for actions, Caddy and e2e packages.
- Documentation: architecture, runbook, releasing, production migration, security policy.

### Changed
- Brand spelled "NyuciYuk" in all user-visible text.
- Container hardening: read-only root filesystems, all capabilities dropped, no-new-privileges, init,
  resource limits, log rotation, internal network without egress for the apps, unprivileged Caddy on
  :8080, Caddy pinned by version and digest.

### Apps in this release
| App | Commit | Notes |
|---|---|---|
| Balance Sheet | `200c2f95fdc2` (main) | path-prefix support, hub link. Ledger Suite UI sync and EN/ID i18n are on `feat/ui-sync`, not yet merged |
| Kartu Kredit Tracker | `e7df617df2ba` (main) | path-prefix support, hub link. Ledger Suite UI sync and EN/ID i18n are on `feat/ui-sync`, not yet merged |
| Garasi | `a867182be4a7` (main) | path-prefix support, Docker image. Garasi redesign (Ledger Suite) and EN/ID i18n are on `feat/ledger-suite-ui`, not yet merged |

[Unreleased]: https://github.com/ekoskud/personal-things/compare/nyuciyuk-hub/v1.0.0...HEAD
[1.0.0]: https://github.com/ekoskud/personal-things/releases/tag/nyuciyuk-hub/v1.0.0
