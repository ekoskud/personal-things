# nyuciyuk hub

One installable PWA at **https://my.nyuciyuk.id** that fronts three existing apps on a single origin:

| Path       | Service  | Source repo (sibling checkout) | Upstream      |
|------------|----------|--------------------------------|---------------|
| `/`        | hub      | this repo (`public/`)          | Caddy `file_server` |
| `/balance/`| balance  | `../balance-sheet`             | `balance:5000` |
| `/kartu/`  | kartu    | `../kartukredit-tracker`       | `kartu:4000`   |
| `/garasi/` | garasi   | `../garage-management`         | `garasi:4321`  |

```
Browser ──HTTPS──> Cloudflare ──Tunnel──> cloudflared ──HTTP──> 127.0.0.1:8090 ──> caddy:80
                                                                                  ├─ /balance/* ─> balance:5000 (prefix stripped)
                                                                                  ├─ /kartu/*   ─> kartu:4000   (prefix stripped)
                                                                                  ├─ /garasi/*  ─> garasi:4321  (prefix stripped)
                                                                                  └─ everything else ─> /srv/hub (public/)
```

- **Caddy** (`Caddyfile`) is the only service with a published port, bound to `127.0.0.1:${HUB_PORT:-8090}`.
  `auto_https` is off (TLS terminates at Cloudflare). `/balance`, `/kartu`, `/garasi` redirect (308) to the
  trailing-slash form; `handle_path` strips the prefix before proxying. The original `Host` header is passed
  through, and `X-Forwarded-Proto: https` from Cloudflare is preserved because private source ranges are trusted.
- The **hub** is a static, framework-free page (`public/`) using the Ledger Suite design tokens shared with
  Balance Sheet and Kartu Kredit Tracker (self-hosted Geist / Geist Mono, light/dark/system theme stored in
  `localStorage["hub-theme"]`). Strict CSP, no inline scripts. Each app card shows a status dot from
  `/<app>/api/health` (fails silently).
- **Language**: English (default) or Indonesian, switched with the `EN`/`ID` button next to the theme toggle and
  stored in `localStorage["suite-lang"]`, which the apps on the same origin share. Strings live in
  `public/i18n.js`; it runs before first paint, so a stored Indonesian choice never flashes English.
- **PWA**: `manifest.webmanifest` (`id`/`start_url`/`scope` = `/`, standalone). Because the apps live on the same
  origin and inside the scope, plain links keep the installed app in its standalone window.
- **Service worker** (`public/sw.js`, scope `/`) only handles hub assets. Requests under `/balance/`, `/kartu/`,
  `/garasi/` and any `/api/` path are never intercepted (no `respondWith`), so app traffic and auth cookies are
  never cached. Hub navigation is network-first with a cached fallback (offline page = cached hub);
  fonts and icons are cache-first. Bump `VERSION` in `sw.js` when hub files change.

## Prerequisites

The three app repos must be checked out next to this one and be on their sub-path-ready branch
(**`feat/subpath-hub`** in each repo). Those changes make the apps use base-path-relative URLs (assets, API calls,
redirects, cookies) so they work behind a stripped prefix, and add `HUB_URL` (link back to the hub).
`garage-management` also needs its Dockerfile (runs `node server/server.mjs`).

```
ekoskud/
├── hub/                    (this repo)
├── balance-sheet/          (feat/subpath-hub)
├── kartukredit-tracker/    (feat/subpath-hub)
└── garage-management/      (feat/subpath-hub)
```

## Run

```sh
cp .env.example .env          # optional: PUBLIC_HOST, HUB_PORT
docker compose up -d --build
docker compose ps             # all services should become healthy
curl -sI http://127.0.0.1:8090/ && curl -s http://127.0.0.1:8090/balance/api/health
```

Update after pulling changes: `docker compose up -d --build`. Hub-only changes (`public/`, `Caddyfile`) need no
rebuild: `docker compose restart caddy` (the static files are bind-mounted, so even that is optional for `public/`).

### Environment

| Variable      | Default          | Used for |
|---------------|------------------|----------|
| `PUBLIC_HOST` | `my.nyuciyuk.id` | `ALLOWED_HOSTS` of balance and kartu (plus `localhost`) |
| `HUB_PORT`    | `8090`           | Host port Caddy binds on `127.0.0.1` |

Per-app settings are fixed in `docker-compose.yml` (secure cookies, `TRUST_PROXY=1`, data under `/data`).
Note: with `COOKIE_SECURE` on, logging in over plain `http://127.0.0.1:8090` will not keep a session;
test through the tunnel (HTTPS).

## End-to-end tests

A Playwright suite in `e2e/` exercises the whole stack through Caddy (hub, PWA manifest and service worker,
redirects, PIN setup/lock/unlock, a create flow per app, cross-app session isolation) and saves full-page
screenshots of every screen (desktop 1440x900 and mobile 390x844, light and dark; the hub also in Indonesian). It needs only Docker:

```sh
./e2e/run.sh                          # whole suite; exit code = test result
./e2e/run.sh --project=hub-desktop    # extra args go to `playwright test`
```

`run.sh` builds the apps from the sibling repos, starts the stack as compose project `e2e-nyuciyuk-hub` with
fresh volumes (`docker-compose.yml` + `e2e/docker-compose.e2e.yml`: Caddy on `127.0.0.1:18090`, non-secure
cookies, `ALLOWED_HOSTS=hub,...`), runs the tests in `mcr.microsoft.com/playwright` against `http://hub`, then
removes containers, volumes and built images (`down -v --rmi local`). Results land in `e2e/output/`
(gitignored): `report/index.html` (HTML report), `screenshots/`, and `stack.log` when a run fails.
Keep the Playwright image tag in `e2e/docker-compose.e2e.yml` in sync with `@playwright/test` in `e2e/package.json`.

## Cloudflare Tunnel

One public hostname for everything:

```yaml
# /etc/cloudflared/config.yml
ingress:
  - hostname: my.nyuciyuk.id
    service: http://127.0.0.1:8090
  - service: http_status:404
```

(or add the same public hostname → `http://127.0.0.1:8090` in the Zero Trust dashboard). Do not enable
Cloudflare caching rules that would cache `/balance/*`, `/kartu/*` or `/garasi/*`.

## Data & backups

Each app keeps its SQLite database in a named volume:

| Volume                       | Mounted at | Contents |
|------------------------------|------------|----------|
| `nyuciyuk-hub_balance-data`  | `/data`    | Balance Sheet database |
| `nyuciyuk-hub_kartu-data`    | `/data`    | `tracker.db` |
| `nyuciyuk-hub_garasi-data`   | `/data`    | `garage.db` |

Back up a volume (stop the app first for a consistent SQLite copy, or use the app's own backup tooling):

```sh
docker compose stop balance
docker run --rm -v nyuciyuk-hub_balance-data:/data:ro -v "$PWD/backups":/backup alpine \
  tar czf /backup/balance-$(date +%F).tgz -C /data .
docker compose start balance
```

Restore by extracting the archive into the (empty) volume the same way. `docker compose down` keeps volumes;
never use `down -v` unless you mean to delete all data.
