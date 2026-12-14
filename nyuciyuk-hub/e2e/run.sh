#!/usr/bin/env bash
# Build the hub stack from the sources in apps/ (see bin/fetch-apps), run the Playwright suite
# against it through Caddy, and tear everything down (containers, volumes, the images it built).
# Needs only Docker + Compose on the host. Results: e2e/output/report (HTML) and e2e/output/screenshots.
#
# Usage: e2e/run.sh [playwright args]      e.g. e2e/run.sh --project=hub-desktop
# Environment: E2E_PROJECT (default e2e-nyuciyuk-hub), E2E_PORT (default 18090),
#              E2E_KEEP_IMAGES=1 to keep the built images, <APP>_DIR to test other sources.
set -euo pipefail
# shellcheck source=bin/lib/common.sh
source "$(dirname "$0")/../bin/lib/common.sh"

require_cmd docker
E2E_DIR="$HUB_DIR/e2e"
cd "$HUB_DIR"

load_release
resolve_tags
# Separate tags, so cleanup only ever untags images this run created (never a deployed release).
for t in HUB_TAG BALANCE_TAG KARTU_TAG GARASI_TAG; do export "$t=$(var "$t")-e2e"; done

PLAYWRIGHT_VERSION=$(sed -n 's/.*"@playwright\/test": *"\([0-9][0-9.]*\)".*/\1/p' "$E2E_DIR/package.json" | head -n1)
[[ -n $PLAYWRIGHT_VERSION ]] || die "cannot read the @playwright/test version from e2e/package.json"
if ! grep -q "\"version\": \"$PLAYWRIGHT_VERSION\"" <<<"$(grep -A2 '"node_modules/@playwright/test"' "$E2E_DIR/package-lock.json")"; then
  die "e2e/package-lock.json does not lock @playwright/test $PLAYWRIGHT_VERSION; run npm install in e2e/"
fi
export PLAYWRIGHT_VERSION
export HUB_PORT=${E2E_PORT:-18090}
E2E_UID=$(id -u)
E2E_GID=$(id -g)
export E2E_UID E2E_GID
PROJECT=${E2E_PROJECT:-e2e-nyuciyuk-hub}
COMPOSE_ARGS=(-p "$PROJECT" --project-directory "$HUB_DIR" -f "$HUB_DIR/compose.yml" -f "$E2E_DIR/compose.e2e.yml" --profile e2e)

# shellcheck disable=SC2329 # invoked by the EXIT trap
cleanup() {
  dc down -v --remove-orphans >/dev/null 2>&1 || true
  if [[ ${E2E_KEEP_IMAGES:-0} != 1 ]]; then
    release_images | xargs docker image rm >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT
trap 'exit 130' INT TERM

log "suite $SUITE_VERSION: hub=$HUB_TAG balance=$BALANCE_TAG kartu=$KARTU_TAG garasi=$GARASI_TAG playwright=$PLAYWRIGHT_VERSION"

# Fresh volumes every run: the first visitor creates each app's PIN.
dc down -v --remove-orphans >/dev/null 2>&1 || true
rm -rf "$E2E_DIR/output"
mkdir -p "$E2E_DIR/output"

dc build caddy balance kartu garasi
dc up -d --wait --wait-timeout 180 caddy balance kartu garasi

status=0
if (($#)); then
  dc run --rm playwright sh -c 'npm ci --no-audit --no-fund && npx playwright test "$@"' sh "$@" || status=$?
else
  dc run --rm playwright || status=$?
fi

if ((status != 0)); then
  dc logs --no-color caddy balance kartu garasi >"$E2E_DIR/output/stack.log" 2>&1 || true
  log "E2E failed (exit $status). Report: e2e/output/report/index.html, stack logs: e2e/output/stack.log"
else
  log "E2E passed. Report: e2e/output/report/index.html"
fi
exit "$status"
