#!/usr/bin/env bash
# Build, package, install, and launch HomeTV on a webOS Developer Mode TV.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEVICE="${1:-webostv}"
APP_ID="com.hometv.webosiptv"
OUT_DIR="$ROOT/ipk"

cd "$ROOT"
npm run build

mkdir -p "$OUT_DIR"
rm -f "$OUT_DIR"/*.ipk

npx ares-package "$ROOT/dist" "$ROOT/service" -o "$OUT_DIR"

IPK="$(ls -1 "$OUT_DIR"/*.ipk | head -n 1)"
if [[ -z "$IPK" ]]; then
  echo "No .ipk produced in $OUT_DIR"
  exit 1
fi

npx ares-install --device "$DEVICE" "$IPK"
npx ares-launch --device "$DEVICE" "$APP_ID"

echo "Launched $APP_ID on $DEVICE ($IPK)"
