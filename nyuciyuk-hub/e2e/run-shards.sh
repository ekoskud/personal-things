#!/usr/bin/env bash
# Run several shards of the suite at once on this Docker host. Each shard is a complete stack of its own
# (compose project, volumes, port, Playwright container); only the images and node_modules are shared, and
# those are prepared once, before the shards start. run-split.sh runs this on each host, through run-attached.sh.
#
# Usage: e2e/run-shards.sh <shard>...      shard names from e2e/shards.json
# Environment: E2E_PORT  first of the ports to use, one per shard (default 18100)
# Results: e2e/output/<shard>/. A failing shard does not stop the others; the exit code is 1 if any failed.
set -euo pipefail
# shellcheck source=bin/lib/common.sh
source "$(dirname "$0")/../bin/lib/common.sh"

require_cmd docker
(($#)) || die "usage: e2e/run-shards.sh <shard>..."
SHARDS=("$@")
E2E_DIR="$HUB_DIR/e2e"
cd "$HUB_DIR"

load_release
resolve_tags
# Tags of their own, so a run.sh on the same host cannot remove these images, nor this script those.
for t in HUB_TAG BALANCE_TAG KARTU_TAG GARASI_TAG; do export "$t=$(var "$t")-e2e-split"; done
PLAYWRIGHT_VERSION=$(sed -n 's/.*"@playwright\/test": *"\([0-9][0-9.]*\)".*/\1/p' "$E2E_DIR/package.json" | head -n1)
E2E_UID=$(id -u)
E2E_GID=$(id -g)
export PLAYWRIGHT_VERSION E2E_UID E2E_GID
FIRST_PORT=${E2E_PORT:-18100}
export E2E_CPUS=${E2E_CPUS:-0} # 0: no CPU limit on the app containers

use_project() { # <name>: the compose project dc works on
  PROJECT=e2e-nyuciyuk-hub-split-$1
  COMPOSE_ARGS=(-p "$PROJECT" --project-directory "$HUB_DIR" -f "$HUB_DIR/compose.yml" -f "$E2E_DIR/compose.e2e.yml" --profile e2e)
}

remove_stacks() {
  local s
  for s in setup "${SHARDS[@]}"; do
    (use_project "$s" && dc down -v --remove-orphans >/dev/null 2>&1) &
  done
  wait
}

# Containers, volumes and networks that still exist for this run.
# shellcheck disable=SC2329 # used by cleanup
leftovers() {
  local s f
  for s in setup "${SHARDS[@]}"; do
    f="label=com.docker.compose.project=e2e-nyuciyuk-hub-split-$s"
    docker ps -aq --filter "$f"
    docker volume ls -q --filter "$f"
    docker network ls -q --filter "$f"
  done
}

# shellcheck disable=SC2329 # invoked by the EXIT trap
cleanup() {
  local clean=0 tries=0
  trap '' TERM # the commands below must finish; they inherit this
  wait         # interrupted shards: let their docker commands end before removing what they started
  remove_stacks
  # Docker may still be creating what an interrupted `up` asked for: only stop once nothing new shows up.
  while ((INTERRUPTED && clean < 3 && tries++ < 20)); do
    sleep 2
    if [[ -z $(leftovers) ]]; then clean=$((clean + 1)); else clean=0 && remove_stacks; fi
  done
  release_images | xargs docker image rm >/dev/null 2>&1 || true
}
INTERRUPTED=0
trap cleanup EXIT
trap 'INTERRUPTED=1; exit 130' TERM

run_shard() { # <shard> <port>
  local shard=$1 out="$E2E_DIR/output/$1" status=0
  # Without this trap the shell would die at once, before the docker command it is waiting for.
  trap 'exit 143' TERM
  use_project "$shard"
  export HUB_PORT=$2 E2E_SHARD=$shard
  {
    dc up -d --wait --wait-timeout 180 caddy balance kartu garasi &&
      dc run --rm -v "$out:/e2e/output" playwright npx playwright test
  } >"$out/run.log" 2>&1 || status=$?
  if ((status != 0)); then dc logs --no-color caddy balance kartu garasi >"$out/stack.log" 2>&1 || true; fi
  dc down -v --remove-orphans >/dev/null 2>&1 || true
  return "$status"
}

log "suite $SUITE_VERSION: hub=$HUB_TAG balance=$BALANCE_TAG kartu=$KARTU_TAG garasi=$GARASI_TAG playwright=$PLAYWRIGHT_VERSION"
remove_stacks
rm -rf "$E2E_DIR/output"
for s in "${SHARDS[@]}"; do mkdir -p "$E2E_DIR/output/$s"; done

use_project setup
dc build caddy balance kartu garasi &
build_pid=$!
dc run --rm --no-deps playwright npm ci --no-audit --no-fund || die "npm ci failed"
wait "$build_pid" || die "image build failed"

pids=()
for i in "${!SHARDS[@]}"; do
  run_shard "${SHARDS[i]}" "$((FIRST_PORT + i))" &
  pids+=("$!")
done
log "started: ${SHARDS[*]}"

failed=0
for i in "${!SHARDS[@]}"; do
  if wait "${pids[i]}"; then
    log "${SHARDS[i]}: passed"
  else
    failed=1
    log "${SHARDS[i]}: FAILED, see run.log and stack.log in e2e/output/${SHARDS[i]}"
  fi
done
exit "$failed"
