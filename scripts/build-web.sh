#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export PATH="$ROOT/layaair-home:$PATH"
cd "$ROOT"
layaair build web -o "$ROOT/out-web" --skip-package-install
"$ROOT/scripts/patch-web.sh" "$ROOT/out-web"
mkdir -p "$ROOT/out-web/res" && cp "$ROOT/extra_v3_1/"*.glb "$ROOT/out-web/res/"
echo "OK: $ROOT/out-web"
