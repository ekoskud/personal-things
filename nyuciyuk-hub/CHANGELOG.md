# Changelog

All notable changes to the NyuciYuk suite deployment are documented here.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the suite follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html) as described in `docs/RELEASING.md`.

## [Unreleased]

## [1.10.0] - 2026-12-24

### Added
- Kartu: selected transactions are added up, like Select in Balance. The selection bar shows the total (purchases and
  fees minus payments and refunds) and, for a mixed selection, both parts. On screen only, nothing is saved. No database
  changes.

## [1.9.0] - 2026-12-21

### Added
- Balance: a Select button on Bank balances, Assets and Debts. Tap a few entries (e.g. ShopeePay + OVO + GoPay) to see
  their total in the base currency, other currencies converted at the saved rates; entries without a rate are named and
  left out. On screen only, nothing is saved. No database changes.

## [1.8.0] - 2026-12-16

### Added
- Hub and all apps: a "New version available" bar with an Update button. An installed app resumes the page it still has
  in memory, so it could keep running old code after a release; it now compares its build with the live one whenever it
  is reopened (and every 15 minutes). It never reloads by itself. Pages that are still open from 1.7.0 or older need one
  last restart before they get this.
- `GET api/version` in each app and `/version.json` in the hub. No database changes.

## [1.7.0] - 2026-12-16

### Added
- Kartu: every installment shows which months are paid, billed but unpaid, or not billed yet ("Months"), and the page
  shows the total that is billed but unpaid. Payments are recorded per card, so they settle the oldest purchases first.
  Months billed before the installment was tracked are shown as not recorded. No database changes.

## [1.6.0] - 2026-12-16

### Added
- Kartu: an Installments page. Each month is recorded as a purchase on its billing date, and the months that are not
  billed yet count against the credit limit of the card (or of its shared limit), so the available amount matches
  mobile banking. Installments that were recorded by hand ("Power Cash 1/12") are found and can be tracked in one tap.
  Plans can be paid off early and are included in backups; older backup files still restore.
- Kartu: optional `APP_TZ` setting for the day an installment is billed (default `Asia/Jakarta`).

### Upgrade notes
- The database change only adds a table and two columns, so a rollback keeps working. The previous release does not
  post installments; months that fall due meanwhile are added after upgrading again, so do not record them by hand.

## [1.5.0] - 2026-12-15

### Changed
- Garasi: on phones (below 900px) expenses are a list grouped by month instead of a table that scrolls sideways, with
  vehicle chips, a filter sheet (sort, category, year, CSV) and a detail sheet. The overview and vehicle pages are more
  compact.
- Balance: on phones each list shows its total with a split bar and one card per group, text is no longer cut off, and
  the overview is much shorter.
- The desktop layout of both apps is unchanged. No database changes.

## [1.4.0] - 2026-12-15

### Added
- Garasi: an optional purchase price per vehicle, shown on the vehicle page and in the PDF and included in backups.
  It is not counted in expense totals. Older backup files still restore. The database change only adds a column, so a
  rollback keeps working.

### Changed
- Kartu: on phones (below 900px) Transactions, Statements and Cards are lists instead of tables that scroll sideways.
  Transactions get card chips, a filter sheet, a detail sheet and a selection mode for labels and PDF. The desktop
  layout is unchanged.

## [1.3.0] - 2026-12-15

### Added
- Kartu: shared credit limits. Cards that use one bank limit can be grouped; they show the same remaining limit, and
  totals count that limit once. Set up on the Cards page ("Share a limit") or per card. Included in backups; older
  backup files still restore. The database change only adds a table and a column, so a rollback keeps working (the
  previous release ignores groups and shows each card's own limit).
- Kartu and Garasi: an eye button and a Settings switch that hide every amount, as in Balance.

### Changed
- "Hide amounts" is suite-wide: stored in `localStorage["suite-hide"]`, shared by the apps like `suite-theme` and
  followed live in open tabs. Balance's old `bs.hide` value is migrated once. Exports and backups keep real amounts.

## [1.2.0] - 2026-12-15

### Added
- Kartu and Garasi can restore a backup from inside the app; Kartu also gets a full backup download.
  Before, only Balance had both.

### Changed
- All three apps use one backup format: a JSON file, downloaded and restored in Settings > Data & backup
  with the same buttons, texts and confirmation. A file is fully checked before any data is replaced, and it
  never contains the PIN or sessions. CSV and PDF are labelled as exports that cannot be restored.
- Balance backup files downloaded before this release can still be restored.

### Removed
- Garasi: the `.db` download (it also contained the PIN hash). Operators can still restore `.db` files with
  `bin/restore`.

### Fixed
- Balance: backups now hold the whole trend history (they stopped at the newest 730 days), and restoring no
  longer changes the trend, rejects lists over 5000 entries, or rejects dates from a time zone ahead.

## [1.1.1] - 2026-12-14

### Fixed
- Updates now show up right after a deploy instead of up to 4 hours later. Cloudflare's browser
  cache TTL overrides our `no-cache` on `.js`/`.css`, so the hub, Balance and Kartu now reference
  their CSS/JS with a content-hash query (`?v=<hash>`) that changes whenever a file changes.
  The hub stamps its shell at image build time; its service worker also revalidates shell files
  with `cache: 'no-cache'`. Service worker cache bumped to v6. (Garasi's Vite assets were already
  content-hashed.)

## [1.1.0] - 2026-12-14

### Changed
- Settings pages of all three apps share one layout: single column, the same section order
  (Appearance, app-specific sections, Security, Data & backup, About, Danger zone), the same row,
  segmented-control and inline-confirmation patterns, and Theme, Language and "Lock now" rows in every app.
- Garasi: the PIN fields in Settings match the other apps, and deleting an expense or a vehicle asks
  for confirmation inside the app instead of a browser dialog.
- The theme choice is suite-wide: the hub stores it in `localStorage["suite-theme"]` (shared with the
  apps on the same origin, like `suite-lang`) and follows changes made in other tabs and apps live.
  Each app migrates its old per-app key once (`hub-theme`, `bs.theme`, `kk-theme`, `garasi-theme`).
  Service worker cache bumped to v5.

## [1.0.1] - 2026-12-14

### Changed
- Hub is titled "NyuciYuk Suite" (browser tab, installed app name, meta description, brand label).
  The home-screen short name stays "NyuciYuk". Service worker cache bumped to v4.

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
| Balance Sheet | `94ee5003700e` | path-prefix support, hub link, Ledger Suite UI sync, EN/ID i18n, CI |
| Kartu Kredit Tracker | `49d4e07c2a86` | path-prefix support, hub link, Ledger Suite UI sync, EN/ID i18n, web manifest, CI |
| Garasi | `2ea69f8848cd` | path-prefix support, Docker image, Ledger Suite redesign, PIN text input instead of keypad, EN/ID i18n, CI |

[Unreleased]: https://github.com/ekoskud/personal-things/compare/nyuciyuk-hub/v1.1.0...HEAD
[1.1.0]: https://github.com/ekoskud/personal-things/compare/nyuciyuk-hub/v1.0.1...nyuciyuk-hub/v1.1.0
[1.0.1]: https://github.com/ekoskud/personal-things/compare/nyuciyuk-hub/v1.0.0...nyuciyuk-hub/v1.0.1
[1.0.0]: https://github.com/ekoskud/personal-things/releases/tag/nyuciyuk-hub/v1.0.0
