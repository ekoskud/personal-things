# shellcheck shell=bash
# Shared helpers for the nyuciyuk-hub operations scripts. Source it; do not execute it.
#
# Conventions
#   - Every script takes the environment name as its first argument (prod, staging-lan, ...).
#     An environment is a compose override file env/<env>.yml plus an optional dotenv file
#     .env.<env> (override the path with ENV_FILE).
#   - Variables already set in the caller's shell win over the dotenv file and release.env,
#     matching Docker Compose's own precedence.
#   - Logs go to stderr with a UTC timestamp, so stdout stays usable for data.

HUB_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
SCRIPT_NAME=$(basename "$0")
APPS=(balance kartu garasi)

log() { printf '%s [%s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$SCRIPT_NAME" "$*" >&2; }
warn() { log "WARNING: $*"; }
die() {
  log "ERROR: $*"
  exit 1
}

require_cmd() {
  local c
  for c in "$@"; do
    command -v "$c" >/dev/null 2>&1 || die "required command not found: $c"
  done
}

upper() { printf '%s' "$1" | tr '[:lower:]' '[:upper:]'; }

# Indirect read of a variable that may be unset (safe under `set -u`).
var() {
  local name=$1
  printf '%s' "${!name:-}"
}

# --- per-app facts -----------------------------------------------------------------------

# SQLite database file inside the app container (all three apps use WAL journal mode).
app_db_file() {
  case $1 in
    balance) echo /data/balance-sheet.db ;;
    kartu) echo /data/tracker.db ;;
    garasi) echo /data/garage.db ;;
    *) die "unknown app: $1" ;;
  esac
}

# A table every valid database of the app has; used to reject unrelated files on restore.
app_marker_table() {
  case $1 in
    balance | kartu) echo users ;;
    garasi) echo vehicles ;;
    *) die "unknown app: $1" ;;
  esac
}

is_app() {
  local a
  for a in "${APPS[@]}"; do [[ $a == "$1" ]] && return 0; done
  return 1
}

default_app_dir() { echo "$HUB_DIR/apps/$1"; }

# --- dotenv loading ----------------------------------------------------------------------

# Load KEY=VALUE lines from a dotenv file without overriding variables that are already set
# (empty counts as unset). Values are taken literally; surrounding quotes are removed.
load_dotenv() {
  local file=$1 line key val
  [[ -f $file ]] || return 0
  while IFS= read -r line || [[ -n $line ]]; do
    line=${line%$'\r'}
    [[ $line =~ ^[[:space:]]*(#|$) ]] && continue
    [[ $line =~ ^[[:space:]]*(export[[:space:]]+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$ ]] ||
      die "$file: cannot parse line: $line"
    key=${BASH_REMATCH[2]}
    val=${BASH_REMATCH[3]}
    # Strip an inline comment that follows whitespace, then optional surrounding quotes.
    if [[ $val != \"* && $val != \'* ]]; then val=${val%%[[:space:]]#*}; fi
    val=${val%"${val##*[![:space:]]}"}
    if [[ $val =~ ^\"(.*)\"$ || $val =~ ^\'(.*)\'$ ]]; then val=${BASH_REMATCH[1]}; fi
    if [[ -z ${!key:-} ]]; then export "$key=$val"; fi
  done <"$file"
}

# --- release manifest --------------------------------------------------------------------

RELEASE_FILE=${RELEASE_FILE:-$HUB_DIR/release.env}

load_release() {
  [[ -f $RELEASE_FILE ]] || die "release manifest not found: $RELEASE_FILE"
  load_dotenv "$RELEASE_FILE"
}

is_full_sha() { [[ $1 =~ ^[0-9a-f]{40}$ ]]; }

# Checks the manifest itself (not the overrides a caller may have exported).
validate_release() {
  local errors=0 a U key val
  for key in SUITE_VERSION BALANCE_REPO BALANCE_REF KARTU_REPO KARTU_REF GARASI_REPO GARASI_REF; do
    val=$(sed -n "s/^${key}=//p" "$RELEASE_FILE" | tail -n1)
    if [[ -z $val ]]; then
      log "release.env: $key is missing"
      errors=$((errors + 1))
    fi
  done
  val=$(sed -n 's/^SUITE_VERSION=//p' "$RELEASE_FILE" | tail -n1)
  if [[ -n $val && ! $val =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z.-]+)?$ ]]; then
    log "release.env: SUITE_VERSION is not semver: $val"
    errors=$((errors + 1))
  fi
  for a in "${APPS[@]}"; do
    U=$(upper "$a")
    val=$(sed -n "s/^${U}_REF=//p" "$RELEASE_FILE" | tail -n1)
    if [[ -n $val ]] && ! is_full_sha "$val"; then
      log "release.env: ${U}_REF must be a full 40-character commit SHA, got: $val"
      errors=$((errors + 1))
    fi
  done
  ((errors == 0)) || die "release.env is invalid ($errors problem(s))"
}

# --- image tags --------------------------------------------------------------------------

# Content hash of everything baked into the hub image (Dockerfile, Caddyfile, public/).
# sha256sum on Linux, shasum on macOS (only used for local checks there).
sha256_cmd() { if command -v sha256sum >/dev/null 2>&1; then echo sha256sum; else echo "shasum -a 256"; fi; }

hub_content_tag() {
  local -a h
  read -ra h <<<"$(sha256_cmd)"
  (
    cd "$HUB_DIR" || exit 1
    find Dockerfile .dockerignore Caddyfile public -type f ! -name .DS_Store -print0 |
      LC_ALL=C sort -z | xargs -0 "${h[@]}"
  ) | "${h[@]}" | cut -c1-12
}

# Content hash of a source directory without git metadata (what `docker build` would see, roughly).
dir_content_tag() {
  local -a h
  read -ra h <<<"$(sha256_cmd)"
  (
    cd "$1" || exit 1
    find . -type f ! -path './node_modules/*' ! -path './.git/*' ! -name .DS_Store -print0 |
      LC_ALL=C sort -z | xargs -0 "${h[@]}"
  ) | "${h[@]}" | cut -c1-12
}

# Sets <APP>_DIR (absolute) and <APP>_TAG for every app, plus HUB_TAG, and UNPINNED=1 when the
# build would not be exactly the pinned release (overridden source dir, non-SHA ref, local edits).
# Requires load_release first.
resolve_tags() {
  local a U dir ref head tag
  UNPINNED=0
  for a in "${APPS[@]}"; do
    U=$(upper "$a")
    dir=$(var "${U}_DIR")
    dir=${dir:-$(default_app_dir "$a")}
    [[ -d $dir ]] || die "$a: source directory not found: $dir (run bin/fetch-apps)"
    dir=$(cd "$dir" && pwd)
    ref=$(var "${U}_REF")
    if git -C "$dir" rev-parse --git-dir >/dev/null 2>&1; then
      head=$(git -C "$dir" rev-parse HEAD)
      tag=${head:0:12}
      if [[ -n $(git -C "$dir" status --porcelain 2>/dev/null) ]]; then
        tag="$tag-dirty"
        UNPINNED=1
        warn "$a: working tree has local changes ($dir)"
      fi
    else
      # No commit to name the image after (e.g. a `git archive` export): tag it by content, so a later
      # deploy of other sources never overwrites the image a recorded release (rollback) points to.
      head=""
      tag="local-$(dir_content_tag "$dir")"
      UNPINNED=1
      warn "$a: $dir is not a git checkout; image tag is '$tag'"
    fi
    if [[ $dir != "$(default_app_dir "$a")" ]]; then
      UNPINNED=1
      warn "$a: building from overridden ${U}_DIR=$dir"
    elif [[ -n $head ]] && is_full_sha "$ref" && [[ $head != "$ref" ]]; then
      die "$a: checkout is at $head, release pins $ref (run bin/fetch-apps)"
    fi
    is_full_sha "$ref" || UNPINNED=1
    export "${U}_DIR=$dir" "${U}_TAG=$tag"
  done
  HUB_TAG=$(hub_content_tag)
  export HUB_TAG UNPINNED
}

# --- environments ------------------------------------------------------------------------

# load_env <env>: reads .env.<env>, release.env, and sets PROJECT, COMPOSE_ARGS, STATE_DIR
# (from STATE_ROOT), BACKUP_ROOT (from BACKUP_DIR), SMOKE_URL, SMOKE_HOST.
load_env() {
  ENV_NAME=${1:-}
  [[ -n $ENV_NAME ]] || die "usage: $SCRIPT_NAME <env> ... (environments: $(list_envs))"
  [[ $ENV_NAME =~ ^[a-z0-9][a-z0-9-]*$ ]] || die "invalid environment name: $ENV_NAME"
  local override="$HUB_DIR/env/$ENV_NAME.yml"
  [[ -f $override ]] || die "unknown environment '$ENV_NAME' (available: $(list_envs))"

  ENV_FILE=${ENV_FILE:-$HUB_DIR/.env.$ENV_NAME}
  if [[ -f $ENV_FILE ]]; then
    load_dotenv "$ENV_FILE"
  else
    warn "no $ENV_FILE; using built-in defaults (copy .env.$ENV_NAME.example to create it)"
  fi
  load_release

  case $ENV_NAME in
    prod)
      : "${COMPOSE_PROJECT_NAME:=nyuciyuk-hub}" "${HUB_PORT:=8090}" "${PUBLIC_HOST:=my.nyuciyuk.id}"
      : "${SMOKE_URL:=http://127.0.0.1:$HUB_PORT}" "${SMOKE_HOST:=$PUBLIC_HOST}"
      ;;
    staging-lan)
      : "${COMPOSE_PROJECT_NAME:=nyuciyuk-test}" "${HUB_PORT:=8091}"
      [[ -n ${BIND_ADDR:-} ]] || die "staging-lan: set BIND_ADDR (the LAN address to publish on) in $ENV_FILE"
      [[ -n ${ALLOWED_HOSTS:-} ]] || die "staging-lan: set ALLOWED_HOSTS in $ENV_FILE"
      : "${SMOKE_URL:=http://$BIND_ADDR:$HUB_PORT}" "${SMOKE_HOST:=${ALLOWED_HOSTS%%,*}}"
      ;;
    *)
      : "${COMPOSE_PROJECT_NAME:=nyuciyuk-$ENV_NAME}" "${HUB_PORT:=8090}"
      : "${SMOKE_URL:=http://${BIND_ADDR:-127.0.0.1}:$HUB_PORT}" "${SMOKE_HOST:=localhost}"
      ;;
  esac
  export COMPOSE_PROJECT_NAME HUB_PORT SMOKE_URL SMOKE_HOST
  PROJECT=$COMPOSE_PROJECT_NAME
  COMPOSE_ARGS=(-p "$PROJECT" --project-directory "$HUB_DIR" -f "$HUB_DIR/compose.yml" -f "$override")
  # STATE_ROOT / BACKUP_DIR are the user-facing roots; the per-project paths below are derived
  # (and deliberately not exported, so child scripts derive them again from the roots).
  STATE_DIR=${STATE_ROOT:-$HOME/.local/state/nyuciyuk}/$PROJECT
  BACKUP_ROOT=${BACKUP_DIR:-$HOME/backups/nyuciyuk}/$PROJECT
}

list_envs() {
  local f out=()
  for f in "$HUB_DIR"/env/*.yml; do
    out+=("$(basename "$f" .yml)")
  done
  echo "${out[*]}"
}

dc() { docker compose "${COMPOSE_ARGS[@]}" "$@"; }

# Name of the Docker volume holding an app's data in the current project.
app_volume() { echo "${PROJECT}_$1-data"; }

service_running() {
  grep -qx -- "$1" <<<"$(dc ps --status running --services 2>/dev/null)"
}

# wait_healthy <service> <timeout-seconds>
wait_healthy() {
  local svc=$1 timeout=$2 id state i
  id=$(dc ps -a -q "$svc" | head -n1)
  [[ -n $id ]] || return 1
  for ((i = 0; i < timeout; i += 2)); do
    state=$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id")
    [[ $state == healthy ]] && return 0
    [[ $state == unhealthy || $state == exited || $state == dead ]] && break
    sleep 2
  done
  log "$svc: not healthy (state: ${state:-unknown})"
  return 1
}

# Serialise mutating operations per project (deploy, rollback, restore, backup).
# Child scripts started by a lock holder (deploy -> backup) inherit NYUCIYUK_LOCKED and skip it.
acquire_lock() {
  [[ ${NYUCIYUK_LOCKED:-} == "$PROJECT" ]] && return 0
  mkdir -p "$STATE_DIR"
  if command -v flock >/dev/null 2>&1; then
    exec 9>"$STATE_DIR/lock"
    flock -n 9 || die "another operation holds $STATE_DIR/lock"
  fi
  export NYUCIYUK_LOCKED=$PROJECT
}

# --- release state -----------------------------------------------------------------------
# $STATE_DIR/current.env and previous.env record what is (and was) deployed:
#   SUITE_VERSION, HUB_TAG, BALANCE_TAG, KARTU_TAG, GARASI_TAG, REPO_COMMIT, DEPLOYED_AT

STATE_KEYS=(SUITE_VERSION HUB_TAG BALANCE_TAG KARTU_TAG GARASI_TAG)

write_state() {
  local file=$1 tmp
  mkdir -p "$(dirname "$file")"
  tmp="$file.tmp"
  {
    local k
    for k in "${STATE_KEYS[@]}"; do printf '%s=%s\n' "$k" "$(var "$k")"; done
    printf 'REPO_COMMIT=%s\n' "$(git -C "$HUB_DIR" rev-parse HEAD 2>/dev/null || echo unknown)"
    printf 'DEPLOYED_AT=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  } >"$tmp"
  mv "$tmp" "$file"
}

# Exports the image tags recorded in a state file (overriding the current values).
use_state() {
  local file=$1 k v
  [[ -f $file ]] || die "state file not found: $file"
  for k in "${STATE_KEYS[@]}"; do
    v=$(sed -n "s/^$k=//p" "$file" | tail -n1)
    [[ -n $v ]] || die "$file: $k missing"
    export "$k=$v"
  done
}

state_get() { sed -n "s/^$2=//p" "$1" 2>/dev/null | tail -n1; }

history_log() {
  mkdir -p "$STATE_DIR"
  printf '%s %s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$ENV_NAME" "$*" >>"$STATE_DIR/history.log"
}

release_images() {
  printf 'nyuciyuk/hub:%s\nnyuciyuk/balance:%s\nnyuciyuk/kartu:%s\nnyuciyuk/garasi:%s\n' \
    "$HUB_TAG" "$BALANCE_TAG" "$KARTU_TAG" "$GARASI_TAG"
}

images_present() {
  local img missing=0
  while IFS= read -r img; do
    if ! docker image inspect "$img" >/dev/null 2>&1; then
      log "image missing: $img"
      missing=1
    fi
  done < <(release_images)
  return "$missing"
}

# --- smoke checks ------------------------------------------------------------------------

# Checks the stack through Caddy, as a browser would reach it: hub page, manifest, each app's
# health endpoint and the 308 redirect from the bare prefix. Retries briefly while things settle.
smoke_check() {
  local attempts=${SMOKE_ATTEMPTS:-10} i failures a out code loc
  local curl_opts=(-sS -o /dev/null --max-time 10 -H "Host: $SMOKE_HOST")
  for ((i = 1; i <= attempts; i++)); do
    failures=()
    for path in / /manifest.webmanifest /sw.js; do
      code=$(curl "${curl_opts[@]}" -w '%{http_code}' "$SMOKE_URL$path" 2>/dev/null) || code=000
      [[ $code == 200 ]] || failures+=("GET $path -> $code")
    done
    for a in "${APPS[@]}"; do
      code=$(curl "${curl_opts[@]}" -w '%{http_code}' "$SMOKE_URL/$a/api/health" 2>/dev/null) || code=000
      [[ $code == 200 ]] || failures+=("GET /$a/api/health -> $code")
      out=$(curl "${curl_opts[@]}" -w '%{http_code} %{redirect_url}' "$SMOKE_URL/$a" 2>/dev/null) || out=000
      code=${out%% *}
      loc=${out#* }
      [[ $code == 308 && $loc == */"$a"/ ]] || failures+=("GET /$a -> $out (want 308 to /$a/)")
    done
    if ((${#failures[@]} == 0)); then
      log "smoke checks passed ($SMOKE_URL, Host: $SMOKE_HOST)"
      return 0
    fi
    ((i < attempts)) && sleep 3
  done
  for out in "${failures[@]}"; do log "smoke check failed: $out"; done
  return 1
}

# --- SQLite snapshot / restore (run with the app's own Node inside its image) -------------

# node -e SNAPSHOT_JS <live|copy> <db-path>  ->  consistent database snapshot on stdout.
#   live: the app is running. A second, read-only connection runs VACUUM INTO, which reads one
#         consistent WAL snapshot while the app keeps writing (the same method the apps' own
#         backup.js uses). The shared -shm coordinates both processes; nothing is modified.
#   copy: the app is stopped and /data is mounted read-only. The database and any leftover -wal
#         are copied to /tmp, opened there (recovering the WAL), then vacuumed.
# The snapshot is integrity-checked before a single byte is written to stdout.
# shellcheck disable=SC2016,SC2034
SNAPSHOT_JS='
const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs");
const [mode, src] = process.argv.slice(1);
const work = fs.mkdtempSync("/tmp/nyuciyuk-backup-");
const fail = (msg, code) => { fs.rmSync(work, { recursive: true, force: true }); console.error(msg); process.exit(code); };
try {
  if (!fs.existsSync(src)) fail("database not found: " + src, 3);
  let file = src;
  if (mode === "copy") {
    file = work + "/copy.db";
    fs.copyFileSync(src, file);
    if (fs.existsSync(src + "-wal")) fs.copyFileSync(src + "-wal", file + "-wal");
  }
  const out = work + "/snapshot.db";
  const db = new DatabaseSync(file, mode === "live" ? { readOnly: true } : {});
  db.exec("VACUUM INTO '\''" + out.replace(/'\''/g, "'\'''\''") + "'\''");
  db.close();
  const chk = new DatabaseSync(out, { readOnly: true });
  const res = Object.values(chk.prepare("PRAGMA integrity_check").get())[0];
  chk.close();
  if (res !== "ok") fail("integrity_check failed: " + res, 4);
  process.stdout.write(fs.readFileSync(out), () => fs.rmSync(work, { recursive: true, force: true }));
} catch (e) { fail(e.message, 2); }
'

# node -e RESTORE_JS <db-path> <marker-table> < database  ->  validates stdin and swaps it in.
# Run only while the app is stopped. Writes next to the database and renames, so a failure
# never leaves a half-written database behind.
# shellcheck disable=SC2016,SC2034
RESTORE_JS='
const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs");
const path = require("node:path");
const [dst, marker] = process.argv.slice(1);
const tmp = path.join(path.dirname(dst), ".restore-" + process.pid + ".db");
const clean = () => { for (const f of [tmp, tmp + "-wal", tmp + "-shm"]) fs.rmSync(f, { force: true }); };
const chunks = [];
process.stdin.on("data", (c) => chunks.push(c));
process.stdin.on("end", () => {
  try {
    const buf = Buffer.concat(chunks);
    if (buf.length < 512 || buf.subarray(0, 15).toString() !== "SQLite format 3") throw new Error("input is not an SQLite database");
    fs.writeFileSync(tmp, buf);
    const db = new DatabaseSync(tmp);
    const res = Object.values(db.prepare("PRAGMA integrity_check").get())[0];
    if (res !== "ok") throw new Error("integrity_check failed: " + res);
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = '\''table'\'' AND name = ?").get(marker))
      throw new Error("not a database of this app (table " + marker + " missing)");
    db.exec("PRAGMA journal_mode = DELETE");
    db.close();
    for (const f of [dst + "-wal", dst + "-shm"]) fs.rmSync(f, { force: true });
    fs.renameSync(tmp, dst);
    clean();
    console.log("restored " + buf.length + " bytes into " + dst);
  } catch (e) { clean(); console.error(e.message); process.exit(2); }
});
'

# Image of the app container in this project (running or stopped), else the release tag.
app_image() {
  local app=$1 id
  id=$(dc ps -a -q "$app" 2>/dev/null | head -n1)
  if [[ -n $id ]]; then
    docker inspect --format '{{.Config.Image}}' "$id"
  else
    echo "nyuciyuk/$app:$(var "$(upper "$app")_TAG")"
  fi
}

# snapshot_app <app> > file : consistent snapshot of the app's database on stdout.
snapshot_app() {
  local app=$1 db volume image
  db=$(app_db_file "$app")
  if service_running "$app"; then
    dc exec -T "$app" node --no-warnings -e "$SNAPSHOT_JS" live "$db"
  else
    volume=$(app_volume "$app")
    docker volume inspect "$volume" >/dev/null 2>&1 || {
      log "$app: volume $volume does not exist"
      return 3
    }
    image=$(app_image "$app")
    docker run --rm --network none --read-only --tmpfs /tmp:size=256m \
      --cap-drop ALL --security-opt no-new-privileges:true \
      -v "$volume:/data:ro" --entrypoint node "$image" --no-warnings -e "$SNAPSHOT_JS" copy "$db"
  fi
}

# backup_app <app> <reason> : writes $BACKUP_ROOT/<app>/<app>-<UTC stamp>-<reason>.db.gz and prints
# its path. Partial files never keep the final name.
backup_app() {
  local app=$1 reason=$2 dir file
  dir="$BACKUP_ROOT/$app"
  mkdir -p "$dir"
  chmod 700 "$BACKUP_ROOT" "$dir" 2>/dev/null || true
  file="$dir/$app-$(date -u +%Y%m%dT%H%M%SZ)-$reason.db.gz"
  if ! (
    set -o pipefail
    snapshot_app "$app" | gzip -6 >"$file.partial"
  ); then
    rm -f "$file.partial"
    return 1
  fi
  gzip -t "$file.partial" && [[ $(gzip -dc "$file.partial" | head -c 15) == "SQLite format 3" ]] || {
    rm -f "$file.partial"
    log "$app: snapshot is not a valid SQLite database"
    return 1
  }
  chmod 600 "$file.partial"
  mv "$file.partial" "$file"
  echo "$file"
}

latest_backup() { find "$BACKUP_ROOT/$1" -maxdepth 1 -name "$1-*.db.gz" 2>/dev/null | LC_ALL=C sort | tail -n1; }
