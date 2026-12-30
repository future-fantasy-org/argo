#!/usr/bin/env bash
# Exercise the published Compose configuration with a disposable project and volume.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
project="argo-check-$(node -p "require('node:crypto').randomUUID()")"
ARGO_RUNTIME_TOKEN=$(node -p "require('node:crypto').randomBytes(32).toString('hex')")
export ARGO_RUNTIME_TOKEN
state_dir=$(mktemp -d)
export ARGO_PROBE_STATE="$state_dir/state.json"

compose() {
  docker compose --env-file /dev/null -f compose.yaml --project-name "$project" "$@"
}
cleanup() {
  rm -f "$ARGO_PROBE_STATE"
  rmdir "$state_dir"
  compose down -v --remove-orphans
}
trap cleanup EXIT

compose up --build -d
node scripts/self-host-probe.mjs seed
first=$(compose ps -q node)
test -n "$first"
compose exec -T node sh -ec 'test "$(id -u)" != 0 && test -s /data/argo.sqlite && test -d /data/dsh'
compose down
compose up --no-build -d
node scripts/self-host-probe.mjs verify
second=$(compose ps -q node)
test -n "$second"
test "$first" != "$second"
echo 'Verified recovery in a different container using the original volume.'
