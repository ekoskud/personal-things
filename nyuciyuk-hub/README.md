# NyuciYuk hub

Deployment of the NyuciYuk suite: one installable PWA at **https://my.nyuciyuk.id** that fronts three
self-hosted apps on a single origin.

| Path        | Service | Source                                                                    | Upstream       |
|-------------|---------|---------------------------------------------------------------------------|----------------|
| `/`         | hub     | this directory (`public/`, `Caddyfile`)                                   | Caddy          |
| `/balance/` | balance | [ekoskud/balance-sheet](https://github.com/ekoskud/balance-sheet)         | `balance:5000` |
| `/kartu/`   | kartu   | [ekoskud/kartukredit-tracker](https://github.com/ekoskud/kartukredit-tracker) | `kartu:4000` |
| `/garasi/`  | garasi  | [ekoskud/garage-management](https://github.com/ekoskud/garage-management) | `garasi:4321`  |

```
Browser ─HTTPS─> Cloudflare ─Tunnel─> cloudflared ─HTTP─> 127.0.0.1:8090 ─> caddy:8080 ─┬─ /balance/* ─> balance:5000
                                                                                        ├─ /kartu/*   ─> kartu:4000
                                                                                        ├─ /garasi/*  ─> garasi:4321
                                                                                        └─ /*         ─> hub (static)
```

Each app keeps its own SQLite database in a Docker volume and has its own PIN and session.
Design and rationale: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Layout

```
nyuciyuk-hub/
├── release.env            # release manifest: suite version + pinned commit of each app
├── compose.yml            # shared, hardened service definitions
├── env/                   # per-environment overrides: prod.yml, staging-lan.yml
├── .env.<env>.example     # per-environment settings (copy to .env.<env>, never committed)
├── Dockerfile, Caddyfile  # the hub image: pinned Caddy + routing + static hub
├── public/                # the hub page (PWA shell, i18n, service worker)
├── bin/                   # fetch-apps, deploy, rollback, backup, restore, status, dc, lint
├── ops/                   # systemd timer for daily backups
├── e2e/                   # Playwright end-to-end suite (runs in Docker)
├── apps/                  # app checkouts made by bin/fetch-apps (gitignored)
└── docs/                  # ARCHITECTURE, RUNBOOK, RELEASING, MIGRATION-prod
```

## Quick start

Requirements on the host: Docker Engine with the Compose v2 plugin, `git`, `curl`, `gzip`, bash 4+
(any Linux server; x86_64 and aarch64 both work because images are built locally).

```sh
git clone https://github.com/ekoskud/personal-things.git
cd personal-things/nyuciyuk-hub
cp .env.prod.example .env.prod      # or .env.staging-lan.example -> .env.staging-lan; edit it
bin/deploy prod                     # fetch pinned apps, build, back up, start, smoke-test
bin/status prod
```

Day-to-day operations (deploy, rollback, backup/restore, PIN reset, logs, incidents):
[docs/RUNBOOK.md](docs/RUNBOOK.md).

## Environments

An environment is `env/<name>.yml` (compose override) plus `.env.<name>` (settings). Every script
takes the environment as its first argument.

| Environment   | Host            | Published on                 | Cookies  | Compose project | Notes |
|---------------|-----------------|------------------------------|----------|-----------------|-------|
| `prod`        | oracle-server   | `127.0.0.1:8090` (tunnel)    | Secure   | `nyuciyuk-hub`  | `ALLOWED_HOSTS=my.nyuciyuk.id`; only exact pinned releases |
| `staging-lan` | stillmen.dell   | `${BIND_ADDR}:8091` (LAN)    | insecure | `nyuciyuk-test` | `ALLOWED_HOSTS` from `.env.staging-lan` |
| e2e           | CI / any Docker | `127.0.0.1:18090`            | insecure | `e2e-nyuciyuk-hub` | `e2e/compose.e2e.yml`, fresh volumes, torn down after the run |

Settings (`.env.<env>`; variables already set in the shell win):

| Variable | Default | Meaning |
|---|---|---|
| `COMPOSE_PROJECT_NAME` | `nyuciyuk-hub` (prod), `nyuciyuk-test` (staging-lan) | Compose project; volume names derive from it |
| `PUBLIC_HOST` | `my.nyuciyuk.id` | prod: apps' `ALLOWED_HOSTS` and smoke-check `Host` |
| `HUB_PORT` | `8090` / `8091` | Published port |
| `BIND_ADDR`, `ALLOWED_HOSTS` | (required for staging-lan) | LAN address; accepted hostnames |
| `BACKUP_DIR` | `~/backups/nyuciyuk` | Backup root (`<project>/<app>/` below it) |
| `STATE_ROOT` | `~/.local/state/nyuciyuk` | Deploy state (`<project>/current.env`, `previous.env`, `history.log`) |
| `MIN_FREE_GB` | `3` | Free disk `bin/deploy` requires |
| `BALANCE_DIR`, `KARTU_DIR`, `GARASI_DIR` | `./apps/<app>` | Build an app from another checkout (marks the build unpinned) |
| `<APP>_REF`, `<APP>_REPO`, `ALLOW_UNPINNED` | `release.env` | Build another ref/repository of an app; non-SHA refs need `ALLOW_UNPINNED=1` (staging: [RUNBOOK](docs/RUNBOOK.md#staging-app-branches-before-they-are-pinned)) |

## Releases

`release.env` is the single source of truth for what runs: `SUITE_VERSION` (semver) and a full commit
SHA per app. `bin/fetch-apps` checks out exactly those commits; `bin/deploy` builds them into
`nyuciyuk/<app>:<sha12>` and the hub into `nyuciyuk/hub:<content hash>`, and records what it deployed
so `bin/rollback` can return to the previous release. Process: [docs/RELEASING.md](docs/RELEASING.md);
history: [CHANGELOG.md](CHANGELOG.md).

**Why build on the server instead of pulling from a registry?** The suite runs on one small VM; building
the pinned commits there needs no registry, no credentials on the server and no multi-arch build
pipeline (prod is aarch64, staging and CI are x86_64), and the commit SHA in `release.env` is still
an exact, reviewable identity for every image. The cost is a few minutes of build time per deploy and
that the image is not byte-identical to the one CI tested (same commits, same pinned base images, built
on another machine). To move to prebuilt images later: add a workflow that builds
`linux/amd64,linux/arm64` images per app with `docker/build-push-action` and pushes
`ghcr.io/ekoskud/<app>:<sha>`; pin those references (by digest) in `release.env`; replace the `build:`
keys in `compose.yml` with `image: ${BALANCE_IMAGE}` etc.; and switch the build step in `bin/deploy`
to `docker compose pull`. Rollback, backups and state handling stay as they are.

## End-to-end tests

The Playwright suite exercises the whole stack through Caddy, with the same hardened configuration as
production (read-only root filesystems, dropped capabilities, internal app network): hub, PWA manifest
and service worker, redirects, PIN setup/lock/unlock and a create flow per app, the Dashboard link and
EN/ID toggle in every app, the shared `suite-lang`, `suite-theme` and `suite-hide` choices (switching in one
app changes the others, also in open tabs), JSON backup and restore per app, Kartu's shared credit limits, the unified Settings page (section order, Appearance theme and
language rows, Lock now), cross-app session isolation, and full-page screenshots (desktop and mobile,
light and dark, including each app's Settings page; the hub and each app also in Indonesian).

```sh
bin/fetch-apps                        # sources at the pinned commits
e2e/run.sh                            # whole suite; exit code = test result
e2e/run.sh --project=hub-desktop      # extra args go to `playwright test`
BALANCE_DIR=~/src/balance-sheet e2e/run.sh   # test a local app checkout
```

It builds images tagged `…-e2e`, starts compose project `e2e-nyuciyuk-hub` with fresh volumes (Caddy on
`127.0.0.1:18090`), runs the tests in `mcr.microsoft.com/playwright` (tag derived from
`e2e/package.json`), and removes containers, volumes and those images afterwards. Results go to
`e2e/output/` (gitignored): `report/index.html`, `results.json`, `screenshots/`, and `stack.log` on failure.

### Parallel shards on one or two machines (optional)

`e2e/run-split.sh` runs the suite from a developer machine as parallel shards on a remote Docker host, or on two:

```sh
bin/fetch-apps
E2E_HOST_A=first-host e2e/run-split.sh                          # all shards on one ssh host
E2E_HOST_A=first-host E2E_HOST_B=second-host e2e/run-split.sh   # split over two
```

On an 8-core host, all six shards take about 90-110 s, against 110-120 s for `e2e/run.sh`. A second host has not made
it faster (93-140 s), so use one only when the first is busy. Nothing else heavy should run on the hosts meanwhile.

`e2e/shards.json` is the only place that says which tests a shard runs and on which host (with one host, it runs them all). An entry is the start of
`<project> <file> <title>`. Every shard is a stack of its own (databases, port, Playwright container) with one
worker. It runs `apps` first, because that creates the PINs and data the other tests need; no other test depends on
another spec file, so entries can move freely between shards. New spec files must be added to the table, or the
run fails.

It needs key-based ssh, `rsync` and Node here, and Docker + Compose, `rsync` and `git` on the hosts. This directory,
including `apps/` but no `.env` files, is copied to `~/e2e/nyuciyuk-hub-split` on each host (`E2E_SPLIT_DIR`, relative
to the remote home); anything else in that directory is deleted. Images are built once per host, and the shards use
ports from 18100 up (`E2E_PORT`). The app containers of a shard may use up to 896 MB together; allow about 1 GB
more for its browser. Do one split run at a time.

The run passes only if every shard passes and together they ran every test that `playwright test --list` reports for
the whole suite, with nothing skipped and only `apps` repeated. A failing shard does not stop the others. The summary
shows each shard's test duration, to keep the table balanced. Results: `e2e/output/split/<shard>/` and
`e2e/output/split/host-<A|B>.log`. Ctrl-C stops all shards and removes their stacks.

CI (`.github/workflows/nyuciyuk-hub.yml` at the repository root) runs `bin/lint` and the suite on every
push/PR touching `nyuciyuk-hub/`, and on demand with other app refs (Actions → nyuciyuk-hub → Run
workflow) to test an app branch before pinning it.

## Hub

- Static, framework-free page in `public/` using the Ledger Suite design tokens shared with the apps
  (self-hosted Geist / Geist Mono). Strict CSP, no inline scripts. Each app card shows a status dot from
  `/<app>/api/health`.
- Light/dark/system theme in `localStorage["suite-theme"]`, shared with the apps on the same origin and
  followed live across open tabs; the old `hub-theme` value is migrated once.
- English (default) or Indonesian via the `EN`/`ID` toggle, stored in `localStorage["suite-lang"]`,
  which the apps on the same origin share. Strings live in `public/i18n.js`.
- PWA: `manifest.webmanifest` (`id`/`start_url`/`scope` = `/`, standalone). The service worker
  (`public/sw.js`) only serves hub files; bump its `VERSION` whenever a hub file changes.

## Cloudflare Tunnel

```yaml
# /etc/cloudflared/config.yml
ingress:
  - hostname: my.nyuciyuk.id
    service: http://127.0.0.1:8090
  - service: http_status:404
```

Do not enable Cloudflare cache rules for `/balance/*`, `/kartu/*` or `/garasi/*`.

## More

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): request flow, single-origin rationale, service worker
  scope, cookie/session isolation, data layout, hardening
- [docs/RUNBOOK.md](docs/RUNBOOK.md): operations and incident checklist
- [docs/RELEASING.md](docs/RELEASING.md): how a change reaches production
- [docs/MIGRATION-prod.md](docs/MIGRATION-prod.md): moving prod from the old ad-hoc layout to this one
- [SECURITY.md](SECURITY.md): reporting issues, secret handling
