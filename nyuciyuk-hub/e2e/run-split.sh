#!/usr/bin/env bash
# Run the suite split into shards on one or two Docker hosts, from a developer machine. shards.json says which
# tests each shard runs and on which host; with one host, that host runs them all. Each host gets a copy of this directory and runs its shards at the same time, every
# shard on its own stack (run-shards.sh). Fails unless all shards pass and together ran every test of the
# suite (check-split.mjs).
#
# Usage: E2E_HOST_A=<ssh host> [E2E_HOST_B=<ssh host>] e2e/run-split.sh
# Environment: E2E_SPLIT_DIR  directory on each host, relative to the remote home and used for nothing
#                             else: files not in this checkout are deleted (default e2e/nyuciyuk-hub-split)
#              E2E_PORT       first of the ports to use on each host, one per shard (default 18100)
# Needs here: ssh (key login), rsync, node, npm. On the hosts: Docker + Compose, rsync, git, bash.
# Results: e2e/output/split/<shard>/ and e2e/output/split/host-<A|B>.log.
set -euo pipefail
# shellcheck source=bin/lib/common.sh
source "$(dirname "$0")/../bin/lib/common.sh"

# --- settings ------------------------------------------------------------------------------
(($# == 0)) || die "no arguments expected: a split run is always the whole suite (use e2e/run.sh for a part)"
HOST_A=${E2E_HOST_A:-}
HOST_B=${E2E_HOST_B:-}
REMOTE_DIR=${E2E_SPLIT_DIR-e2e/nyuciyuk-hub-split}
PORT=${E2E_PORT:-18100}
MARKER=.e2e-split-dir

[[ -n $HOST_A ]] || die "set E2E_HOST_A to an ssh host (and E2E_HOST_B to a second one to use two)"
HOSTS=("$HOST_A")
[[ -z $HOST_B ]] || HOSTS+=("$HOST_B")
for h in "${HOSTS[@]}"; do
  [[ $h =~ ^[A-Za-z0-9][A-Za-z0-9._@-]*$ ]] || die "not a plain ssh host name: $h"
done
[[ $HOST_A != "$HOST_B" ]] || die "E2E_HOST_A and E2E_HOST_B must be different hosts"
# rsync --delete runs on this path: at least two levels below the remote home, no "..", no hidden
# directories, nothing a shell would expand.
[[ $REMOTE_DIR =~ ^[A-Za-z0-9][A-Za-z0-9._-]*(/[A-Za-z0-9][A-Za-z0-9._-]*)+$ ]] ||
  die "E2E_SPLIT_DIR must look like 'e2e/some-name' (relative to the remote home): '$REMOTE_DIR'"
[[ $PORT =~ ^[0-9]+$ ]] || die "E2E_PORT is not a number: $PORT"
for a in "${APPS[@]}"; do
  [[ -z $(var "$(upper "$a")_DIR") ]] || die "$(upper "$a")_DIR is not supported here: a split run tests apps/$a"
  [[ -d $(default_app_dir "$a")/.git ]] || die "$a: no checkout in apps/$a (run bin/fetch-apps)"
done
require_cmd ssh rsync node npm

cd "$HUB_DIR"
shards_of() { # <A|B>
  node -p 'const s = JSON.parse(fs.readFileSync("e2e/shards.json", "utf8"));
    Object.keys(s).filter((name) => s[name].host === process.argv[1]).join(" ")' "$1"
}
# Split on spaces on purpose; names are checked because they end up in a remote command line.
read -ra SHARDS_A <<<"$(shards_of A)"
read -ra SHARDS_B <<<"$(shards_of B)"
((${#SHARDS_A[@]} && ${#SHARDS_B[@]})) || die "shards.json: each host needs at least one shard"
SHARDS=("${SHARDS_A[@]}" "${SHARDS_B[@]}")
[[ -n $HOST_B ]] || SHARDS_A=("${SHARDS[@]}")
for s in "${SHARDS[@]}"; do
  [[ $s =~ ^[a-z0-9]+$ ]] || die "shards.json: shard names are lower-case letters and digits: $s"
done

OUT=e2e/output/split
SSH=(ssh -o BatchMode=yes -o ConnectTimeout=10 -o ServerAliveInterval=15 -o ServerAliveCountMax=4)
START=$(date +%s)
WORK=$(mktemp -d "${TMPDIR:-/tmp}/e2e-split.XXXXXX")
trap 'rm -rf "$WORK"' EXIT

# shellcheck disable=SC2329 # invoked by the INT/TERM trap
abort() {
  trap '' INT TERM
  log "interrupted; waiting for the hosts to remove their stacks"
  touch "$WORK/aborted"
  exec 8>&- 9>&- # closes the remote commands' stdin; run-attached.sh then stops run-shards.sh
  wait
  exit 130
}
trap abort INT TERM

# --- one host, start to finish (runs in the background) ------------------------------------
run_host() { # <A|B> <ssh host> <shard>...
  local name=$1 host=$2 status=0 began
  shift 2
  began=$(date +%s)

  # Never sync into a directory this script did not create.
  # shellcheck disable=SC2029 # the paths are meant to expand here
  "${SSH[@]}" "$host" "if [ -L $REMOTE_DIR ] || { [ -e $REMOTE_DIR ] && [ ! -f $REMOTE_DIR/$MARKER ]; }; then
      echo '$REMOTE_DIR exists and is not a split-run directory' >&2; exit 1
    fi
    mkdir -p $REMOTE_DIR && touch $REMOTE_DIR/$MARKER && rm -rf $REMOTE_DIR/e2e/output" </dev/null || return 1
  # No owner/group (-a would set them): git on the host must see its own user's files.
  rsync -rlptz --delete -e "${SSH[*]}" \
    --exclude="/$MARKER" --exclude=/e2e/output --exclude=node_modules --exclude=.DS_Store \
    --include='.env.example' --include='.env.*.example' --exclude=.env --exclude='.env.*' \
    ./ "$host:$REMOTE_DIR/" </dev/null || return 1
  [[ ! -e $WORK/aborted ]] || return 130

  # shellcheck disable=SC2029 # the arguments are meant to expand here
  "${SSH[@]}" "$host" "cd $REMOTE_DIR && exec env E2E_PORT=$PORT bash e2e/run-attached.sh bash e2e/run-shards.sh $*" ||
    status=$?
  [[ ! -e $WORK/aborted ]] || return 130

  rsync -rltz -e "${SSH[*]}" "$host:$REMOTE_DIR/e2e/output/" "$OUT/" </dev/null || status=${status/#0/1}
  echo "$(($(date +%s) - began))" >"$WORK/$name.seconds"
  return "$status"
}

# --- run -----------------------------------------------------------------------------------
log "installing Playwright here and listing the full suite"
(cd e2e && npm ci --no-audit --no-fund >/dev/null) || die "npm ci failed in e2e/"
(cd e2e && env -u E2E_SHARD npx playwright test --list --reporter=json >"$WORK/expected.json") ||
  die "playwright test --list failed"

for h in "${HOSTS[@]}"; do
  "${SSH[@]}" "$h" 'command -v rsync git bash >/dev/null && docker compose version >/dev/null' </dev/null ||
    die "$h: not reachable over ssh, or docker compose, rsync, git or bash is missing"
done

rm -rf "$OUT"
mkdir -p "$OUT"
# Each host's command reads a pipe as stdin that stays open, and empty, until this script ends or aborts.
# One pipe each: with a shared one, only one of the two readers may notice that it closed.
mkfifo "$WORK/A.stdin" "$WORK/B.stdin"
exec 8<>"$WORK/A.stdin" 9<>"$WORK/B.stdin"
run_host A "$HOST_A" "${SHARDS_A[@]}" <"$WORK/A.stdin" 8>&- 9>&- >"$OUT/host-A.log" 2>&1 &
pid_A=$!
log "host A ($HOST_A): ${SHARDS_A[*]}"
NAMES=(A)
if [[ -n $HOST_B ]]; then
  run_host B "$HOST_B" "${SHARDS_B[@]}" <"$WORK/B.stdin" 8>&- 9>&- >"$OUT/host-B.log" 2>&1 &
  pid_B=$!
  log "host B ($HOST_B): ${SHARDS_B[*]}"
  NAMES+=(B)
fi
log "follow with: tail -f nyuciyuk-hub/$OUT/host-*.log"

status_A=0 status_B=0 check_status=0
wait "$pid_A" || status_A=$?
[[ -z $HOST_B ]] || wait "$pid_B" || status_B=$?

# --- verdict -------------------------------------------------------------------------------
reports=()
for s in "${SHARDS[@]}"; do reports+=("$s=$OUT/$s/results.json"); done
node e2e/check-split.mjs "$WORK/expected.json" "${reports[@]}" || check_status=$?
for name in "${NAMES[@]}"; do
  host_status=status_$name
  printf 'host %s: exit %s, %ss including sync and image build (log: %s)\n' \
    "$name" "${!host_status}" "$(cat "$WORK/$name.seconds" 2>/dev/null || echo '?')" "$OUT/host-$name.log"
done
printf 'total wall time: %ss\n' "$(($(date +%s) - START))"
if ((status_A || status_B || check_status)); then die "split run FAILED"; fi
log "split run passed"
