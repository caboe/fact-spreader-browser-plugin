#!/bin/bash
# Sequential variant driver. Starts the fake provider once, then runs the given variants.
# Usage: ./run-seq.sh "idle" "lang|lang --lang es" "A" ...
set -u
cd "$(dirname "$0")"
PORT="${PORT:-8791}"
RUNNER="${RUNNER:-run-variant.cjs}"
node server.js --port "$PORT" >> server.out 2>&1 &
SERVER_PID=$!
trap 'kill "$SERVER_PID" >/dev/null 2>&1' EXIT
sleep 1.5
for spec in "$@"; do
  variant="${spec%%|*}"
  extra=""
  if [[ "$spec" == *"|"* ]]; then extra="${spec#*|}"; fi
  echo "### $(date -u +%H:%M:%S) START $spec"
  # shellcheck disable=SC2086
  node "$RUNNER" --variant "$variant" $extra --port "$PORT"
  echo "### $(date -u +%H:%M:%S) END $spec exit=$?"
done
echo "### driver done"
