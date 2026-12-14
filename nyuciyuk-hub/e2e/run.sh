#!/usr/bin/env sh
# Build the hub stack, run the Playwright suite against it through Caddy, tear everything down.
# Needs only Docker + Compose on the host. Results: e2e/output/report (HTML) and e2e/output/screenshots.
# Extra arguments are passed to `playwright test` (e.g. ./e2e/run.sh --project=hub-desktop).
set -eu

E2E_DIR=$(cd "$(dirname "$0")" && pwd)
HUB_DIR=$(dirname "$E2E_DIR")
cd "$HUB_DIR"

export HUB_PORT=18090
export E2E_UID="$(id -u)" E2E_GID="$(id -g)"
PROJECT=e2e-nyuciyuk-hub
dc() { docker compose -p "$PROJECT" -f docker-compose.yml -f e2e/docker-compose.e2e.yml --profile e2e "$@"; }

cleanup() {
  dc down -v --remove-orphans --rmi local >/dev/null 2>&1 || true
}
trap cleanup EXIT INT TERM

# Fresh volumes every run: the first visitor creates each app's PIN.
dc down -v --remove-orphans >/dev/null 2>&1 || true
rm -rf "$E2E_DIR/output"
mkdir -p "$E2E_DIR/output"

dc build balance kartu garasi
dc up -d --wait caddy balance kartu garasi

status=0
if [ "$#" -gt 0 ]; then
  dc run --rm playwright sh -c 'npm ci --no-audit --no-fund && npx playwright test "$@"' sh "$@" || status=$?
else
  dc run --rm playwright || status=$?
fi

if [ "$status" -ne 0 ]; then
  dc logs --no-color caddy balance kartu garasi > "$E2E_DIR/output/stack.log" 2>&1 || true
  echo "E2E failed (exit $status). Report: e2e/output/report/index.html, stack logs: e2e/output/stack.log" >&2
else
  echo "E2E passed. Report: e2e/output/report/index.html"
fi
exit "$status"
