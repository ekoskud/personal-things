# Architecture

## Request flow

```mermaid
flowchart LR
  user([Browser / installed PWA]) -- HTTPS my.nyuciyuk.id --> cf[Cloudflare edge<br/>TLS, WAF]
  cf -- Tunnel --> cfd[cloudflared<br/>systemd on oracle-server]
  cfd -- "HTTP 127.0.0.1:8090" --> caddy

  subgraph host[oracle-server: Docker, compose project nyuciyuk-hub]
    subgraph edge[network: edge]
      caddy[caddy = nyuciyuk/hub<br/>:8080, user nobody<br/>static hub + reverse proxy]
    end
    subgraph apps[network: apps, internal, no egress]
      balance[balance<br/>Express :5000]
      kartu[kartu<br/>node:http :4000]
      garasi[garasi<br/>Node + React build :4321]
    end
    caddy -- "/balance/* (prefix stripped)" --> balance
    caddy -- "/kartu/* (prefix stripped)" --> kartu
    caddy -- "/garasi/* (prefix stripped)" --> garasi
    balance --- vb[(balance-data<br/>balance-sheet.db)]
    kartu --- vk[(kartu-data<br/>tracker.db)]
    garasi --- vg[(garasi-data<br/>garage.db)]
  end
```

- **Cloudflare** terminates TLS. **cloudflared** (a systemd service on the host, not part of this stack)
  forwards `my.nyuciyuk.id` to `http://127.0.0.1:8090`. Nothing in the stack listens on a public interface.
- **Caddy** (`Caddyfile`, baked into the `nyuciyuk/hub` image) is the only service with a published port.
  It serves the hub's static files and reverse-proxies `/balance/`, `/kartu/`, `/garasi/` with the prefix
  stripped (`handle_path`). `/balance` etc. redirect with 308 to the trailing-slash form so relative URLs
  inside the apps resolve. `auto_https` and the admin API are off. Private source ranges are trusted
  proxies, so Cloudflare's `X-Forwarded-Proto: https` and the client IP (`Cf-Connecting-Ip`) reach the apps,
  which run with `TRUST_PROXY=1`.
- **Apps** are unchanged upstream images built from their own Dockerfiles at pinned commits. They use
  base-path-relative URLs, so they work under any prefix, and `HUB_URL=/` adds a link back to the hub.
  `ALLOWED_HOSTS` (balance, kartu) rejects any other `Host` header (DNS-rebinding protection).

## Why one origin

The suite is one installable PWA. A PWA's scope is limited to its origin, so with separate subdomains the
installed app would open each tool in a browser tab instead of its standalone window, and each subdomain
would need its own manifest, install and update cycle. With path prefixes on one origin:

- one install (`manifest.webmanifest`: `id`/`start_url`/`scope` = `/`) covers the hub and all apps;
  plain links between them stay inside the standalone window;
- one tunnel hostname, one TLS certificate, one CSP-friendly origin (`'self'` everywhere);
- shared client-side preferences (language `suite-lang`, theme) through `localStorage`.

The trade-off is that the apps share an origin, so isolation between them has to be explicit (next
sections) instead of coming free with the browser's same-origin policy.

## Service worker scope rules

`public/sw.js` is registered with scope `/`, so it would see every request on the origin. It is written to
be invisible to the apps:

- Requests to `/balance`, `/kartu`, `/garasi` (and anything below them) and any path containing `/api/` are
  **never** intercepted: no `respondWith`, the browser goes to the network exactly as without a worker.
  App HTML, assets, API responses and auth cookies are never cached by the hub.
- Hub navigations are network-first with the cached hub as offline fallback; fonts and icons are
  cache-first; the shell (`/`, CSS, JS, manifest) is precached per `VERSION`.
- Bump `VERSION` whenever a hub file changes; old `hub-*` caches are deleted on activation.
- The apps do not register service workers of their own. If one ever does, it must use a scope inside its
  prefix (e.g. `/balance/`) and must not cache `/` or other prefixes.

Caddy sends `Cache-Control: no-cache` for the shell files and the worker itself so updates roll out on the
next visit.

## Update prompt

An installed PWA resumes the page it still has in memory, so a release would go unnoticed. Each front end therefore
knows its own build id and offers a reload (never forces one) when the live id differs:

- The id is 10 hex characters of the hash of `index.html`, whose asset URLs carry content hashes, so it changes
  exactly when the front end does; a server-only change prompts nobody. The page reads its own id from
  `<meta name="suite-build">`.
- The live id is `{"build":"..."}`, public and `no-store`: `api/version` in the apps, `/version.json` in the hub.
  The hub's id and meta tag are written in the Dockerfile's `stamp` stage; the service worker never handles
  `/version.json`. Served unstamped, the hub does not check.
- Pages check when they become visible, when the connection returns and every 15 minutes, at most once per
  30 seconds. Errors are ignored. "Not now" hides the banner for at least 30 minutes.

The banner looks and behaves the same in all four front ends (selectors: `#update-banner`, `data-update`), also on
the lock screens. Covered by `e2e/tests/update.spec.ts`.

## Cookie and session isolation

Each app keeps its own PIN and sessions; signing in to one never signs in to another (covered by
`e2e/tests/cross-app.spec.ts`).

| App     | Session carrier | Notes |
|---------|-----------------|-------|
| balance | cookie `bs_sid` | HttpOnly, SameSite=Lax, `Secure` in prod; sessions in its database |
| kartu   | cookie `kk_sid` | HttpOnly, SameSite=Strict, `Secure` in prod; sessions in its database; mutating API calls require `X-Requested-With: fetch` and a matching `Origin` |
| garasi  | bearer token    | kept in `sessionStorage`, sessions in server memory (a restart signs everyone out) |

The cookies are set with `Path=/` (the apps do not know their prefix), so the browser sends all of them to
every app. This is acceptable because the **names are unique** per app and each app only reads its own;
nothing else on the origin can read them (HttpOnly). Rules for future apps: use a unique cookie name,
HttpOnly, Secure in prod, SameSite=Lax or Strict; never read other apps' cookies or storage keys.
`COOKIE_SECURE` is only off in `staging-lan` and e2e, which run over plain HTTP.

## Data layout

| Volume (prod)                | Mounted at | Database (WAL mode)       | Owner in container |
|------------------------------|------------|---------------------------|--------------------|
| `nyuciyuk-hub_balance-data`  | `/data`    | `/data/balance-sheet.db`  | `node` (1000) |
| `nyuciyuk-hub_kartu-data`    | `/data`    | `/data/tracker.db`        | `root` (the kartu image runs as root) |
| `nyuciyuk-hub_garasi-data`   | `/data`    | `/data/garage.db`         | `node` (1000) |

Balance and kartu also write their own daily `VACUUM INTO` copies to `/data/backups/` (14 kept), inside the
same volume. Off-volume backups are made by `bin/backup` (see the runbook) into
`~/backups/nyuciyuk/<project>/<app>/`. Caddy keeps no state (its config/data dirs point at a tmpfs).

Deploy state lives outside the repository in `~/.local/state/nyuciyuk/<project>/`: `current.env` and
`previous.env` (suite version and image tags of the deployed and the previous release), `history.log`,
and `failed-*.log` captured when a deploy fails.

## Releases and images

`release.env` pins each app to a full commit SHA. `bin/fetch-apps` checks those out into `apps/<app>`;
`bin/deploy` builds `nyuciyuk/<app>:<sha12>` and `nyuciyuk/hub:<hash of Dockerfile, Caddyfile, public/>`.
Tags are immutable in practice (same inputs, same tag), so the previous release's images stay on the
host and a rollback is just `up` with the old tags. Building on the host (rather than pulling from a
registry) is deliberate; see "Releases" in the README.

## Hardening

Every service in `compose.yml`:

- `read_only: true` root filesystem; writable paths are only the data volume and a small `tmpfs` at
  `/tmp` (`noexec,nosuid,nodev`; used by the backup snapshot);
- `cap_drop: [ALL]`, `no-new-privileges`; no capability is added back. Caddy runs as `nobody` on port
  8080, so it needs no `NET_BIND_SERVICE` (the Caddy binary only carries that capability as *permitted*,
  not effective, so it executes fine with an empty bounding set). Kartu's image runs as root, but root
  without capabilities cannot bypass file permissions, change ownership or bind privileged ports;
- `init: true` for the Node apps (signal forwarding, zombie reaping);
- memory/CPU/PID limits sized for a small VM (apps 256 MB / 1 CPU / 256 PIDs, Caddy 128 MB / 0.5 CPU);
- `json-file` logs capped at 5 × 10 MB per container; healthchecks on all services; `restart: unless-stopped`;
- networks: `apps` is `internal` (no published ports, no internet egress), Caddy alone bridges `edge` and
  `apps`.

The e2e suite runs against exactly this configuration (only ports, cookies and hostnames differ).
