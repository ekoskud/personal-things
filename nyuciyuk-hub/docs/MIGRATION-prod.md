# Migrating production to this repository

Moves prod (oracle-server, user `ubuntu`) from the ad-hoc layout

```
~/stillmen/ekoskud/hub                    # standalone hub checkout, docker-compose.yml (name: nyuciyuk-hub)
~/stillmen/ekoskud/balance-sheet          # rsynced app sources, built by compose
~/stillmen/ekoskud/kartukredit-tracker
~/stillmen/ekoskud/garage-management
```

to a clone of `personal-things` driven by `bin/deploy`, **without losing data and with the old stack kept
as a rollback**.

Data stays where it is: the new stack uses the same compose project name (`nyuciyuk-hub`) and the same
volume keys, so it mounts the existing volumes `nyuciyuk-hub_balance-data`, `nyuciyuk-hub_kartu-data` and
`nyuciyuk-hub_garasi-data` as they are; no volume copy is needed. The cloudflared ingress
(`http://127.0.0.1:8090`) does not change. Expected downtime: a few seconds while the four containers
are recreated, plus ~10 s for the cold volume copy in step 3.

This procedure was rehearsed end to end on a throwaway copy of the old layout (old stack with data →
online + cold backups → `bin/deploy prod` → data present → rollback to the old stack → cold restore →
migrate again).

## Before you start

- **App versions.** Release 1.0.0 pins the current `main` of each app. If prod currently runs code from
  the feature branches (`feat/ui-sync` for balance/kartu, `feat/ledger-suite-ui` for garasi), the
  migration switches the UI back to `main` until those branches are merged and pinned. The database
  schemas of `main` and those branches are identical, so data is safe either way. To keep the new UI,
  merge and push those branches first, put the merge commits in `release.env` and release (see
  `RELEASING.md`) before migrating. Step 1 shows what runs now.
- Have a terminal on oracle-server and a browser with the app PINs at hand.
- Pick a quiet time; announce a short interruption if anyone else uses the apps.

## 0. Variables (paste into the shell you use for all steps)

```sh
OLD=~/stillmen/ekoskud/hub
NEW=~/stillmen/ekoskud/personal-things
P=nyuciyuk-hub
B=~/backups/nyuciyuk/premigration-$(date -u +%Y%m%dT%H%M%SZ)
```

## 1. Inspect (read-only)

```sh
cd "$OLD" && docker compose ps && docker compose images
docker volume ls --filter label=com.docker.compose.project=$P
for d in balance-sheet kartukredit-tracker garage-management; do
  (cd ../$d && echo "$d: $(git log -1 --format='%h %s' 2>/dev/null || echo 'no git metadata')")
done
docker --version && docker compose version && git --version && curl --version | head -n1 && flock --version | head -n1
df -h / ~
```

Expect four running services (`caddy`, `balance`, `kartu`, `garasi`) and the three data volumes (plus the
old `caddy-data`/`caddy-config`, which the new stack no longer uses). Need ≥ 3 GB free.

## 2. Install the tooling (no effect on the running stack)

```sh
git clone https://github.com/ekoskud/personal-things.git "$NEW"
cd "$NEW" && git checkout main          # or the release tag, e.g. nyuciyuk-hub/v1.0.0
cd nyuciyuk-hub
cp .env.prod.example .env.prod         # defaults match prod; check BACKUP_DIR (/home/ubuntu/backups/nyuciyuk)
chmod 600 .env.prod
bin/fetch-apps                          # clones the three apps at the pinned SHAs into apps/
```

(Until the branch is merged, use `git checkout feat/platform`. If the repository is private, authenticate
git on the server first, e.g. with a read-only deploy key.)

## 3. Back up first

```sh
# 3a. Online, consistent SQLite snapshots of the running old containers (no downtime).
bin/backup prod --reason premigration
ls -l ~/backups/nyuciyuk/$P/*/

# 3b. Full cold copy of each volume, including the apps' own /data/backups (about 10 s of downtime).
mkdir -p "$B" && chmod 700 "$B"
cd "$OLD" && docker compose stop balance kartu garasi
for a in balance kartu garasi; do
  docker run --rm -v ${P}_$a-data:/data:ro alpine tar czf - -C /data . > "$B/$a-data.tgz"
done
docker compose start balance kartu garasi
for f in "$B"/*.tgz; do tar tzf "$f" >/dev/null && echo "ok $f"; done
```

Optionally copy `$B` and `~/backups/nyuciyuk/` off the server now (`rsync` from your workstation).

## 4. Cut over

```sh
cd "$NEW/nyuciyuk-hub" && bin/deploy prod
```

`bin/deploy` builds the new images while the old stack keeps serving, takes another `predeploy`
backup, then recreates the four containers in the same project (same volumes, same port) and runs the
smoke checks. Because nothing is recorded yet, a failure here does **not** roll back automatically: go to
"Rollback" below.

## 5. Verify

```sh
bin/status prod                                       # all healthy, smoke checks passed, backups listed
docker inspect nyuciyuk-hub-kartu-1 --format '{{range .Mounts}}{{.Name}} {{end}}'   # nyuciyuk-hub_kartu-data
curl -sI https://my.nyuciyuk.id/ | head -n1
for a in balance kartu garasi; do printf '%s ' $a; curl -s https://my.nyuciyuk.id/$a/api/health; echo; done
```

In the browser (and the installed PWA): open the hub, sign in to each app with the existing PIN, and
check that recent records are there. The hub shows "NyuciYuk"; the service worker update (v3) is picked
up on the next visit.

## 6. Schedule backups

Install the daily backup timer (`RUNBOOK.md`, "Scheduled backups"):

```sh
sudo sed -e "s#USER#$USER#" -e "s#HUB_DIR#$PWD#g" ops/nyuciyuk-backup@.service \
  | sudo tee /etc/systemd/system/nyuciyuk-backup@.service >/dev/null
sudo cp ops/nyuciyuk-backup@.timer /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now nyuciyuk-backup@prod.timer
systemctl list-timers 'nyuciyuk-backup@*'
```

## Rollback to the old stack

Possible as long as the old directories and images exist (keep them at least a week):

```sh
cd "$NEW/nyuciyuk-hub" && bin/dc prod down       # NO -v: removes the new containers and networks only
cd "$OLD" && docker compose up -d                 # old containers from the old images (no rebuild)
docker compose ps && curl -sI http://127.0.0.1:8090/ | head -n1
```

The data volumes are shared, so the old stack sees the current data. If the data itself must go back
to the state before the migration, restore the cold copy:

```sh
cd "$OLD" && docker compose stop balance kartu garasi
for a in balance kartu garasi; do
  docker run --rm -i -v ${P}_$a-data:/data alpine sh -c 'find /data -mindepth 1 -delete && tar xzf - -C /data' < "$B/$a-data.tgz"
done
docker compose start balance kartu garasi
```

(or restore single apps from the online snapshots with `bin/restore prod <app> <file>`).

## 7. Clean up (after at least a week without problems)

```sh
docker network rm ${P}_default                         # old network, unused by the new stack
docker volume rm ${P}_caddy-data ${P}_caddy-config      # old Caddy state (no TLS data: auto_https was off)
docker image rm ${P}-balance ${P}-kartu ${P}-garasi     # old app images
mkdir -p ~/stillmen/ekoskud/legacy
mv ~/stillmen/ekoskud/{hub,balance-sheet,kartukredit-tracker,garage-management} ~/stillmen/ekoskud/legacy/
```

Keep `$B` (cold copies) for a few months, ideally off the server as well. After the clean-up, rollback is
done with `bin/rollback prod` (between releases) and `bin/restore` (data) as described in the runbook.
