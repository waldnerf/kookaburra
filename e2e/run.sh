#!/usr/bin/env bash
# Builds the demo-mode app, serves it on :3100 (kills only that process), runs the mobile e2e.
# Playwright is preinstalled outside the repo: NODE_PATH=/opt/node-tools/node_modules. Set SKIP_BUILD=1 to reuse .next.
set -uo pipefail
cd "$(dirname "$0")/.."
export NODE_PATH="${NODE_PATH:-/opt/node-tools/node_modules}"
if [ "${SKIP_BUILD:-0}" != 1 ]; then NEXT_PUBLIC_DEMO_MODE=1 npm run build >/dev/null || { echo "build failed"; exit 1; }; fi
NEXT_PUBLIC_DEMO_MODE=1 ./node_modules/.bin/next start -p 3100 >qa-artifacts-server.log 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null; wait $SRV 2>/dev/null; rm -f qa-artifacts-server.log' EXIT
for i in $(seq 1 40); do curl -sf localhost:3100/manifest.json >/dev/null && break; sleep 0.5; done
node e2e/mobile.e2e.cjs
