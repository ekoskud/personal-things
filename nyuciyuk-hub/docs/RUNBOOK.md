# Runbook

All commands run from `nyuciyuk-hub/` on the target host. `<env>` is `prod` (oracle-server) or
`staging-lan` (stillmen.dell). Scripts log to stderr with UTC timestamps, are safe to re-run, and refuse
to run two mutating operations on the same project at once (`flock`).

| Task | Command |
|---|---|
| What is running, is it healthy? | `bin/status <env>` |
| Deploy the release in `release.env` | `git pull && bin/deploy <env>` |
| Roll back to the previous release | `bin/rollback <env>` |
| Back up now | `bin/backup <env>` |
| Restore an app | `bin/restore <env> <app> <file>` |
| Any compose command | `bin/dc <env> ps` / `logs -f --tail 100 balance` / `exec -it kartu sh` |

Never run `docker compose down -v` (or `bin/dc <env> down -v`): `-v` deletes the data volumes.

## Deploy

```sh
cd ~/stillmen/ekoskud/personal-things && git pull --ff-only
cd nyuciyuk-hub && bin/deploy prod
```

What happens: preflight (Docker, ≥ `MIN_FREE_GB` free, `release.env` valid, compose config valid) →
`bin/fetch-apps` (pinned SHAs) → build images (the running stack is untouched) → `bin/backup --reason
predeploy` → `docker compose up -d --wait` → smoke checks through Caddy (`/`, manifest, service worker,
each `/<app>/api/health`, the 308 redirects) → release recorded in `current.env`.

If containers do not become healthy or a smoke check fails, the deploy **automatically rolls back** to the
release recorded before it, saves `docker compose ps` and the last 200 log lines to
`~/.local/state/nyuciyuk/<project>/failed-<time>.log`, and exits non-zero. On the very first deploy with this
tooling there is nothing recorded to roll back to; follow `docs/MIGRATION-prod.md`.

Prod refuses unpinned builds (overridden `*_DIR`, branch refs, modified checkouts). For an emergency
hotfix from a local checkout: `ALLOW_UNPINNED=1 BALANCE_DIR=/path/to/checkout bin/deploy prod`, and pin
the commit in `release.env` right after.

### Staging app branches before they are pinned

`staging-lan` may run unpinned sources (only prod refuses them). Put the overrides in `.env.staging-lan` so
every later `bin/deploy staging-lan` builds the same thing:

```sh
ALLOW_UNPINNED=1
BALANCE_REF=feat/my-branch          # any branch or tag; bin/fetch-apps resolves it to a commit
# Not pushed yet? Point <APP>_REPO at a local mirror, e.g. from a bundle made on your workstation:
#   git -C ~/src/balance-sheet bundle create balance.bundle feat/my-branch   (copy it to the host)
#   git clone --bare balance.bundle ~/stillmen/nyuciyuk-staging-src/balance-sheet.git
#   (to update: git -C …/balance-sheet.git fetch <new bundle> 'refs/heads/*:refs/heads/*')
BALANCE_REPO=file:///home/stillmen/stillmen/nyuciyuk-staging-src/balance-sheet.git
```

Images are still tagged by commit, so `bin/rollback staging-lan` works as usual. Alternatives without git:
`BALANCE_DIR=/path/to/sources` (any directory), or a `git archive` export in `apps/<app>` deployed with
`SKIP_FETCH=1` (otherwise `bin/fetch-apps` replaces it). Such builds are tagged `local-<content hash>`.
Remove the overrides again once the commits are pinned in `release.env`.

## Rollback

```sh
bin/rollback prod        # back to previous.env; run again to undo the rollback
```

It takes a backup, starts the previous release's images (kept locally by `bin/deploy`), runs the smoke
checks, and swaps `current.env`/`previous.env`. Limits:

- **Data is not rolled back.** If the abandoned release migrated a database schema and the old version
  cannot read it, restore the `predeploy` backup made just before that release (next section). The apps'
  migrations so far only add tables/columns, which older versions ignore.
- The compose files of the current checkout are used. If `compose.yml`/`env/` changed between the two
  releases, first `git checkout <REPO_COMMIT from previous.env>`.
- If the images are gone (`bin/status` shows them missing), redeploy the old release instead:
  `git checkout <old commit> && bin/deploy prod`.

## Backups

`bin/backup <env> [--reason <word>] [app ...]` writes one file per app:

```
~/backups/nyuciyuk/<project>/<app>/<app>-<YYYYmmddTHHMMSSZ>-<reason>.db.gz     (mode 600)
```

How it stays consistent: all three apps use SQLite in WAL mode. While an app runs, the script executes
`VACUUM INTO` from a second, **read-only** connection inside the app container (the method the apps' own
`backup.js` uses); it reads a single consistent snapshot and never blocks or modifies the live database.
If the app is stopped, the volume is mounted read-only in a throwaway container, the database and any
leftover `-wal` are copied to tmpfs and the snapshot is taken from the copy. Every snapshot passes
`PRAGMA integrity_check` before it is written; the `.gz` is verified before it gets its final name.

Retention per app (by the timestamp in the name): everything from the last 48 hours, the newest backup of
each of the last 14 days, the newest of each of the last 8 ISO weeks (`BACKUP_KEEP_RECENT_HOURS`,
`BACKUP_KEEP_DAILY`, `BACKUP_KEEP_WEEKLY`). Reasons used by the tooling: `daily` (timer), `predeploy`,
`prerollback`, `prerestore`, `manual`.

Copy backups off the host regularly (they are the only copy outside the Docker volume), e.g. from your
workstation: `rsync -a oracle-server:backups/nyuciyuk/ ~/backups/nyuciyuk-prod/`.

### Scheduled backups (systemd)

```sh
sudo sed -e "s#USER#$USER#" -e "s#HUB_DIR#$PWD#g" ops/nyuciyuk-backup@.service \
  | sudo tee /etc/systemd/system/nyuciyuk-backup@.service >/dev/null
sudo cp ops/nyuciyuk-backup@.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now nyuciyuk-backup@prod.timer      # staging: nyuciyuk-backup@staging-lan.timer
systemctl list-timers 'nyuciyuk-backup@*'                    # next run
sudo systemctl start nyuciyuk-backup@prod.service            # run once now
journalctl -u nyuciyuk-backup@prod.service -n 50             # logs
```

The user needs to be in the `docker` group. Cron alternative (same effect):
`30 2 * * * cd /home/ubuntu/stillmen/ekoskud/personal-things/nyuciyuk-hub && bin/backup prod --reason daily >>"$HOME/backups/nyuciyuk/backup.log" 2>&1`

## Restore

```sh
bin/status prod                                   # lists the newest backups
ls ~/backups/nyuciyuk/nyuciyuk-hub/kartu/
bin/restore prod kartu ~/backups/nyuciyuk/nyuciyuk-hub/kartu/kartu-20261214T023012Z-daily.db.gz
```

You are asked to type the app name (`--yes` or `ASSUME_YES=1` skips this for scripts). The script then
backs up the current database (`prerestore`), stops the app, validates the file (SQLite header,
`integrity_check`, the app's own tables, so a garasi file cannot be restored into kartu), swaps it in
atomically, starts the app and waits for it to be healthy. If validation fails the database is untouched.
Accepted files: `bin/backup` output (`.db.gz`) or a plain SQLite file, e.g. one of the apps' own
`/data/backups/*.db` (`bin/dc prod cp balance:/data/backups/<file> .`), or a `.db` downloaded from Garasi
before suite 1.2.0.

The JSON files users download in an app (Settings > Data & backup) are a different thing: every app has the
same "Download backup" / "Restore from backup" pair, and those files are restored there, not with
`bin/restore`. They hold the user's data only, never the PIN or sessions. CSV and PDF files are one-way
exports and cannot be restored.

Sessions live in the database (balance, kartu), so after a restore the sessions of the restored copy
apply; users may need to enter their PIN again.

## Reset an app PIN

Each app has a single owner with a 6-digit PIN. Resetting signs out every device of that app.

**Balance Sheet** (prompts twice; the PIN is not echoed):

```sh
bin/dc prod exec -it balance node reset-pin.js
```

**Garasi** (removes the PIN; data kept; the next visitor is asked to create a new PIN):

```sh
bin/dc prod exec -it garasi node server/reset-pin.mjs      # type YES
bin/dc prod restart garasi                                  # sessions are in memory
```

**Kartu Kredit Tracker** has no reset script at the pinned version. Set a new PIN directly (same scrypt
format the app uses; the PIN is echoed, so clear the terminal afterwards):

```sh
bin/dc prod exec -it kartu node -e '
const { DatabaseSync } = require("node:sqlite"); const crypto = require("node:crypto");
const rl = require("node:readline").createInterface({ input: process.stdin, output: process.stdout });
rl.question("New 6-digit PIN: ", (pin) => { rl.close();
  if (!/^\d{6}$/.test(pin)) { console.error("The PIN must be exactly 6 digits."); process.exit(1); }
  const db = new DatabaseSync(process.env.DB_PATH);
  const o = db.prepare("SELECT id FROM users ORDER BY id LIMIT 1").get();
  if (!o) { console.error("No PIN has been set up yet."); process.exit(1); }
  const salt = crypto.randomBytes(16).toString("hex");
  db.prepare("UPDATE users SET salt = ?, pass_hash = ?, pin_set = 1 WHERE id = ?")
    .run(salt, crypto.scryptSync(pin, salt, 64).toString("hex"), o.id);
  db.prepare("DELETE FROM sessions WHERE user_id = ?").run(o.id);
  console.log("PIN updated. All devices were signed out."); });'
bin/dc prod restart kartu     # clears the in-memory wrong-PIN lockout
```

## Logs

- Live: `bin/dc prod logs -f --tail 100` (or one service: `… logs -f caddy`).
- Rotation is automatic: Docker's `json-file` driver keeps at most 5 × 10 MB per container
  (`x-hardening.logging` in `compose.yml`). Recreating a container (deploy) starts a fresh log.
- To shrink logs immediately, recreate the service: `bin/dc prod up -d --force-recreate --no-deps <svc>`
  (never truncate files under `/var/lib/docker` by hand).
- Deploy/rollback/backup/restore events: `~/.local/state/nyuciyuk/<project>/history.log`; failed deploys
  also leave `failed-*.log` there. Backup timer: `journalctl -u nyuciyuk-backup@prod`.
- cloudflared: `journalctl -u cloudflared -n 100`.

## Disk space

`bin/status prod` shows free space. Typical clean-up, in this order:

```sh
docker image ls 'nyuciyuk/*'        # bin/deploy keeps current + previous + 3 newest per app
docker builder prune --filter until=168h
docker image prune                   # dangling images only
```

Old backups are pruned by retention; never delete the newest `predeploy` backup of a release you might
roll back.

## Incident checklist

1. **Scope.** `bin/status prod`. Which paths fail: the hub only, one app, everything? From outside:
   `curl -sI https://my.nyuciyuk.id/ https://my.nyuciyuk.id/balance/api/health`.
2. **Everything down (Cloudflare 502/1033):** `systemctl status cloudflared`, then
   `curl -sI http://127.0.0.1:8090/` on the host. If Caddy answers locally, it is the tunnel
   (`sudo systemctl restart cloudflared`); if not, `bin/dc prod ps` and `bin/dc prod logs --tail 100 caddy`.
3. **One app down (502 on `/<app>/`):** `bin/dc prod logs --tail 200 <app>`; `bin/dc prod restart <app>`.
   Check disk (`df -h`), memory (`docker stats --no-stream`: an app at its 256 MB limit gets OOM-killed;
   `docker inspect <container> --format '{{.State.OOMKilled}}'`).
4. **Started after a deploy:** `bin/rollback prod`. Data problem as well → `bin/restore` the
   `predeploy` backup of each affected app.
5. **Data looks wrong/corrupt:** stop writing (`bin/dc prod stop <app>`), take a copy
   (`bin/backup prod <app> --reason incident`), then restore the last good backup.
6. **Suspected compromise or leaked PIN:** reset the PIN (above), which signs out all devices; review
   Cloudflare logs; rotate anything in `.env.prod`; see `SECURITY.md`.
7. **Afterwards:** write down the timeline (UTC, matching `history.log`), fix the cause (release, config,
   monitoring), and add a check to `smoke_check` or the e2e suite if it could have been caught.
