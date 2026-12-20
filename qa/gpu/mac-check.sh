#!/usr/bin/env bash
# EXP06 Halo & Mischief — Real Mac GPU & Safari Verification (v3 §9)
# Works both inside full repo AND inside a sparse copy containing ONLY DELIVERY/FINAL/ and qa/gpu/!
# Uses installed Google Chrome (via playwright-core channel:'chrome') and macOS Safari (via safaridriver,
# Playwright WebKit is diagnostic only and never qualifies as native Safari).
# All temporary files stay strictly next to the bundle ($ROOT_DIR/.tmp/mac-check-$$) — NEVER /tmp or /var/folders!
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
WORK_DIR="$ROOT_DIR/.tmp/mac-check-$$"
mkdir -p "$WORK_DIR"
cleanup() { rm -rf "$WORK_DIR"; }
trap cleanup EXIT

ZIP_PATH="${EXP06_ZIP:-$ROOT_DIR/DELIVERY/FINAL/frontend.zip}"
DIST_DIR="${EXP06_DIST:-$WORK_DIR/dist}"
if [ ! -f "$ZIP_PATH" ]; then echo "Missing frontend ZIP" >&2; exit 1; fi
if [ -z "${EXP06_DIST:-}" ]; then
  mkdir "$DIST_DIR"
  unzip -q "$ZIP_PATH" -d "$DIST_DIR"
fi

echo "=== EXP06 Mac GPU & Safari Check (v3 §9) ==="
echo "Bundle: $DIST_DIR"
echo "Work dir (next to bundle, cleaned on exit): $WORK_DIR"
echo "Estimated temporary disk space needed: ~20 MB (reuses existing node_modules if present; 0 browser downloads)"

PW_NODE_PATH=""
if [ -d "$ROOT_DIR/node_modules/playwright-core" ] || [ -d "$ROOT_DIR/node_modules/playwright" ]; then
  PW_NODE_PATH="$ROOT_DIR/node_modules"
  echo "Reusing existing Playwright modules in $PW_NODE_PATH (0 MB extra space)"
else
  PW_DIR="$WORK_DIR/pw"
  mkdir -p "$PW_DIR"
  echo "Installing playwright-core (~18 MB, no browsers) into $PW_DIR..."
  (cd "$PW_DIR" && npm init -y >/dev/null 2>&1 && PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm install --no-audit --no-fund playwright-core >/dev/null 2>&1)
  PW_NODE_PATH="$PW_DIR/node_modules"
fi

NODE_PATH="$PW_NODE_PATH" node "$SCRIPT_DIR/mac-check.mjs" --dist "$DIST_DIR" --zip "$ZIP_PATH" --out "$SCRIPT_DIR/mac-$(date -u +%Y%m%dT%H%M%SZ)-$$/MAC-REPORT.json" "$@"
