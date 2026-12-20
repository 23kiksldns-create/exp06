#!/usr/bin/env bash
# EXP06 §13 CI Task Runner — executes ONE task on Ubuntu/macOS runner and writes
# ci-results/<task>/SUMMARY.json + task proof artifacts.
set -euo pipefail

TASK="${1:?usage: run.sh <task>}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"


OUT_DIR="$ROOT/ci-results/$TASK"
mkdir -p "$OUT_DIR"
T0=$(date +%s)
STATUS="PASS"
EXIT_CODE=0

build_dist() {
  echo "=== Building frontend dist ==="
  python3 code/scripts/h09-native.py
  node qa/ci/native.mjs
  (cd "$ROOT/code" && npm run build)
}

run_step() {
  local label="$1"; shift
  echo ">>> [$TASK] $label"
  if ! "$@"; then
    echo "!!! [$TASK] FAILED: $label"
    STATUS="FAIL"
    EXIT_CODE=1
  fi
}

case "$TASK" in
  spine_motion|spine_webkit|spine_film|series30|series60|spine_compact)
    build_dist
    python3 qa/ci/candidate.py "$OUT_DIR"
    if [ "$TASK" = spine_motion ]; then run_step mesh node qa/ci/mesh-sweep.mjs "$OUT_DIR"; fi
    opt=()
    if [[ "$TASK" = series* ]]; then opt=(--fps "${TASK#series}"); fi
    if [ "$TASK" = spine_compact ]; then opt=(--compact true); fi
    if [ "$TASK" = spine_webkit ]; then opt=(--engine webkit); fi
    if [ "$TASK" = spine_film ]; then opt=(--film true); fi
    run_step live node qa/ci/spine-live.mjs --dist build/spine-restored --out "$OUT_DIR/live.json" "${opt[@]}"
    if [ -f "$OUT_DIR/live.json" ]; then
      run_step silhouette python3 qa/ci/inspect-silhouette.py "$OUT_DIR"
      python3 - "$OUT_DIR/live.json" <<'PYLOG'
import json,sys
x=json.load(open(sys.argv[1]))
for r in x['results']:
 print('TTI',r['id'],r.get('playReady'),r.get('waitForInput'),r.get('readyMs'),r.get('frames'),r.get('filmSeconds'),r.get('unknown'))
print('errors',x['errors'][:3])
PYLOG
    fi
    ;;
  sync_desktop|sync_mobile)
    build_dist
    python3 qa/ci/candidate.py "$OUT_DIR"
    run_step sync node qa/ci/sync.mjs "$OUT_DIR" "$TASK"
    ;;
  spine_budget)
    build_dist
    python3 qa/ci/candidate.py "$OUT_DIR"
    run_step performance env EXP06_REPORTS="$OUT_DIR" node code/scripts/qa-v2-suite.mjs build/spine-restored
    ;;
  spine_clean)
    build_dist
    python3 qa/ci/candidate.py "$OUT_DIR"
    run_step clean_spine node qa/ci/clean-spine.mjs "$OUT_DIR"
    ;;
  spine_platform)
    build_dist
    python3 qa/ci/candidate.py "$OUT_DIR"
    run_step platform node code/scripts/qa-v2-platform-stage5.mjs build/spine-restored
    cp qa/qa-platform-v2.json "$OUT_DIR/platform.json"
    run_step firstframe node qa/webkit-portrait-head.mjs --dist build/spine-restored --out "$OUT_DIR/head.json" --shot "$OUT_DIR/head.png"
    ;;
  spine_money)
    build_dist
    python3 qa/ci/candidate.py "$OUT_DIR"
    run_step rgs_10000 node code/scripts/qa-v2-rgs-10k.mjs artifacts/math/fast-mobile-premium 1250 "$OUT_DIR/10k.json"
    run_step hostile node qa/hostile-network.mjs --dist build/spine-restored --out "$OUT_DIR/hostile.json"
    ;;
  spine_zip)
    build_dist
    python3 qa/ci/candidate.py "$OUT_DIR"
    ;;
  spine_package)
    build_dist
    python3 qa/ci/candidate.py "$OUT_DIR"
    run_step video node qa/no-video-audit.mjs --zip "$OUT_DIR/frontend.zip" --out "$OUT_DIR/no-video.json"
    run_step occlusion node qa/occlusion.mjs --dist build/spine-restored --out "$OUT_DIR/occlusion.json"
    ;;
  spine_probe)
    run_step spine_contract node qa/ci/spine-proof.mjs "$OUT_DIR"
    ;;
  smoke)
    build_dist
    python3 qa/ci/candidate.py "$OUT_DIR"
    run_step mac_harness_syntax node --check qa/gpu/mac-check.mjs
    run_step mac_shell_syntax bash -n qa/gpu/mac-check.sh
    run_step inputs node qa/ci/text-inputs.mjs "$OUT_DIR/frontend.zip" "$OUT_DIR"
    run_step "restore_pair" python3 qa/ci/pair.py "$OUT_DIR"
    run_step "spine_contract" node qa/ci/spine-proof.mjs "$OUT_DIR"
    run_step "smoke_chromium_20" node qa/ci/smoke.mjs --dist build/spine-restored --engine chromium --rounds 20 --out "$OUT_DIR/smoke-chromium.json"
    run_step "unit_tests" bash -c "cd '$ROOT/code' && npm test"

    ;;

  media_build)
    run_step "remaster_audio_v3" python3 code/scripts/remaster-audio-v3.py
    run_step "build_v3_splash_video" python3 code/scripts/build-v3-splash-video.py
    run_step "unit_tests" bash -c "cd '$ROOT/code' && npm test"
    build_dist
    run_step "intro_check_cr" node qa/intro-check.mjs --quick true --out "$OUT_DIR/INTRO-CHECK-quick.json"
    # Pack remastered audio + v3 splash videos into ci-results/media_build/ so Mac can pull them cleanly!
    mkdir -p "$OUT_DIR/media/audio" "$OUT_DIR/media/video" "$OUT_DIR/qa"
    cp -R code/assets/production/audio/. "$OUT_DIR/media/audio/"
    cp -R code/assets/production/video/. "$OUT_DIR/media/video/"
    cp qa/AUDIO-CHECK.json qa/audio-v2-audit.json "$OUT_DIR/qa/" 2>/dev/null || true
    cp -R qa/compare/intro-frames "$OUT_DIR/qa/" 2>/dev/null || true
    ;;

  video_refresh)
    run_step "build_v3_splash_video" python3 code/scripts/build-v3-splash-video.py
    build_dist
    run_step "intro_check_cr" node qa/intro-check.mjs --quick true --out "$OUT_DIR/INTRO-CHECK-quick.json"
    mkdir -p "$OUT_DIR/media/video" "$OUT_DIR/qa"
    cp -R code/assets/production/video/. "$OUT_DIR/media/video/"
    cp -R qa/compare/intro-frames "$OUT_DIR/qa/" 2>/dev/null || true
    ;;

  visual_gates)
    run_step "unit_tests" bash -c "cd '$ROOT/code' && npm test"
    build_dist
    run_step "originality" node qa/originality.mjs --out qa/ORIGINALITY.json
    run_step "pixel_density" node qa/pixel-density.mjs --out qa/PIXEL-DENSITY.json
    run_step "occlusion" node qa/occlusion.mjs --out qa/OCCLUSION.json
    run_step "hostile_network" node qa/hostile-network.mjs --out qa/HOSTILE.json
    run_step "intro_check" node qa/intro-check.mjs --out qa/INTRO-CHECK.json
    run_step "rig_spline_audit" node qa/rig-spline-audit.mjs --out qa/RIG-SPLINE-AUDIT.json --posesOut qa/HEROINE-POSES.json
    run_step "transition_check" node qa/transition-check.mjs --out qa/TRANSITION-CHECK.json
    run_step "webkit_edges" node qa/webkit-edges.mjs --out qa/WEBKIT-EDGES.json --sheet qa/compare/webkit-edges.png
    mkdir -p "$OUT_DIR/qa/compare"
    cp qa/ORIGINALITY.json qa/PIXEL-DENSITY.json qa/OCCLUSION.json qa/HOSTILE.json qa/INTRO-CHECK.json qa/RIG-SPLINE-AUDIT.json qa/HEROINE-POSES.json qa/TRANSITION-CHECK.json qa/WEBKIT-EDGES.json "$OUT_DIR/qa/" 2>/dev/null || true
    cp qa/compare/webkit-edges.png qa/compare/heroine-poses.png "$OUT_DIR/qa/compare/" 2>/dev/null || true
    cp -R qa/compare/intro-frames qa/compare/bonus-transition-frames qa/compare/rig-spline-frames "$OUT_DIR/qa/compare/" 2>/dev/null || true
    ;;

  compare_and_videos)
    build_dist
    run_step "compare_sheets_and_videos" node code/scripts/build-v2-compare-sheets.mjs
    run_step "rig_seams" node code/scripts/qa-v2-browser-campaign.mjs --mode seams
    mkdir -p "$OUT_DIR/qa/compare" "$OUT_DIR/qa/videos"
    cp qa/anim-seam-v2.json "$OUT_DIR/qa/" 2>/dev/null || true
    cp qa/compare/vs-002-*.png qa/compare/before-after-*.png qa/compare/symbols-bw-400x225.png qa/compare/ui-fixes-proof.png "$OUT_DIR/qa/compare/" 2>/dev/null || true
    cp qa/videos/v2-*.mp4 "$OUT_DIR/qa/videos/" 2>/dev/null || true
    ;;

  rgs_and_platform)
    build_dist
    run_step "rgs_10k" node code/scripts/qa-v2-rgs-10k.mjs
    run_step "platform_stage5" node code/scripts/qa-v2-platform-stage5.mjs
    run_step "optimization_v2" node code/scripts/qa-v2-suite.mjs
    mkdir -p "$OUT_DIR/qa"
    cp qa/qa-rgs-10k.json qa/qa-platform-v2.json qa/optimization-v2.json qa/perf-v2.json qa/splash-v2.json "$OUT_DIR/qa/" 2>/dev/null || true
    ;;

  campaign_cr_1a)
    build_dist
    python3 qa/ci/candidate.py "$OUT_DIR"
    run_step "cr_modes_1_2" node qa/browser-campaign-v3.mjs --dist build/spine-restored --engine chromium --modes BASE,SERAPH_BOOST --rounds 200 --concurrency 2 --out "$OUT_DIR/chunk-cr-1a.json"
    ;;

  campaign_cr_1b)
    build_dist
    python3 qa/ci/candidate.py "$OUT_DIR"
    run_step "cr_modes_3_4" node qa/browser-campaign-v3.mjs --dist build/spine-restored --engine chromium --modes ARCHANGEL_SURGE,HALO_AWAKENING --rounds 200 --concurrency 2 --out "$OUT_DIR/chunk-cr-1b.json"
    ;;

  campaign_cr_2a)
    build_dist
    python3 qa/ci/candidate.py "$OUT_DIR"
    run_step "cr_modes_5_6" node qa/browser-campaign-v3.mjs --dist build/spine-restored --engine chromium --modes LOCKET_BREACH,DIVINE_RADIANCE --rounds 200 --concurrency 2 --out "$OUT_DIR/chunk-cr-2a.json"
    ;;

  campaign_cr_2b)
    build_dist
    python3 qa/ci/candidate.py "$OUT_DIR"
    run_step "cr_modes_7_8" node qa/browser-campaign-v3.mjs --dist build/spine-restored --engine chromium --modes VELVET_BOX,MISCHIEF_DOMINION --rounds 200 --concurrency 2 --out "$OUT_DIR/chunk-cr-2b.json"
    ;;

  campaign_wk_1a)
    build_dist
    python3 qa/ci/candidate.py "$OUT_DIR"
    run_step "wk_modes_1_2" node qa/browser-campaign-v3.mjs --dist build/spine-restored --engine webkit --modes BASE,SERAPH_BOOST --rounds 100 --concurrency 2 --out "$OUT_DIR/chunk-wk-1a.json"
    ;;

  campaign_wk_1b)
    build_dist
    python3 qa/ci/candidate.py "$OUT_DIR"
    run_step "wk_modes_3_4" node qa/browser-campaign-v3.mjs --dist build/spine-restored --engine webkit --modes ARCHANGEL_SURGE,HALO_AWAKENING --rounds 100 --concurrency 2 --out "$OUT_DIR/chunk-wk-1b.json"
    ;;

  campaign_wk_2a)
    build_dist
    python3 qa/ci/candidate.py "$OUT_DIR"
    run_step "wk_modes_5_6" node qa/browser-campaign-v3.mjs --dist build/spine-restored --engine webkit --modes LOCKET_BREACH,DIVINE_RADIANCE --rounds 100 --concurrency 2 --out "$OUT_DIR/chunk-wk-2a.json"
    ;;

  campaign_wk_2b)
    build_dist
    python3 qa/ci/candidate.py "$OUT_DIR"
    run_step "wk_modes_7_8" node qa/browser-campaign-v3.mjs --dist build/spine-restored --engine webkit --modes VELVET_BOX,MISCHIEF_DOMINION --rounds 100 --concurrency 2 --out "$OUT_DIR/chunk-wk-2b.json"
    ;;

  monkey_cr)
    build_dist
    python3 qa/ci/candidate.py "$OUT_DIR"
    run_step "monkey_chromium_30m" node qa/monkey-v3.mjs --dist build/spine-restored --engine chromium --minutes 30 --seed 20261216 --out "$OUT_DIR/monkey-cr.json"
    ;;

  monkey_wk)
    build_dist
    python3 qa/ci/candidate.py "$OUT_DIR"
    run_step "monkey_webkit_30m" node qa/monkey-v3.mjs --dist build/spine-restored --engine webkit --minutes 30 --seed 20261217 --out "$OUT_DIR/monkey-wk.json"
    ;;

  clean_passes)
    build_dist
    run_step "two_clean_passes" node qa/clean-passes.mjs
    mkdir -p "$OUT_DIR/qa"
    cp qa/qa-pass2-clean.json qa/optimization-v2.json qa/perf-v2.json "$OUT_DIR/qa/" 2>/dev/null || true
    ;;

  package_verify)
    build_dist
    mkdir -p "$OUT_DIR/qa"
    rm -rf "$ROOT/.ci-committed-final" "$ROOT/.ci-restore-test"
    if [ -f "$ROOT/DELIVERY/FINAL/math.zip.parts.sha256" ]; then
      cp -R "$ROOT/DELIVERY/FINAL" "$ROOT/.ci-committed-final"
      rm -f "$ROOT/.ci-committed-final/math.zip"
    fi
    rm -rf "$ROOT/DELIVERY/FINAL"
    run_step "pack_final" python3 code/scripts/package-release.py pack --dist "$ROOT/build/dist-1.8.3" --math "$ROOT/artifacts/math/fast-mobile-premium" --out "$ROOT/DELIVERY/FINAL" --release 1.8.3 --split-math
    if [ -d "$ROOT/.ci-committed-final" ]; then
      run_step "verify_committed_parts_parity" bash -c '
        set -euo pipefail
        cmp -s "$0/frontend.zip" "$1/frontend.zip"
        cmp -s "$0/math.zip.parts.sha256" "$1/math.zip.parts.sha256"
        for p in "$1"/math.zip.part[0-9][0-9]; do
          b="$(basename "$p")"
          cmp -s "$0/$b" "$p"
        done
        echo "COMMITTED_FINAL_PARTS_PARITY_OK"
      ' "$ROOT/.ci-committed-final" "$ROOT/DELIVERY/FINAL"
    fi
    run_step "verify_final" python3 code/scripts/package-release.py verify --dir "$ROOT/DELIVERY/FINAL"
    run_step "no_video_audit" node qa/no-video-audit.mjs --zip "$ROOT/DELIVERY/FINAL/frontend.zip" --out "$OUT_DIR/qa/NO-VIDEO-AUDIT.json"
    mkdir -p "$ROOT/qa/compare/admission" "$ROOT/qa/telemetry" "$OUT_DIR/qa/compare/admission" "$OUT_DIR/qa/telemetry"
    run_step "admission_scenes" node qa/admission-scenes.mjs --zip "$ROOT/DELIVERY/FINAL/frontend.zip" --out "$OUT_DIR/qa/admission-scenes-raw.json" --sheetDir "$ROOT/qa/compare/admission" --telemetryDir "$ROOT/qa/telemetry"
    cp "$ROOT/qa/compare/admission/"*.png "$OUT_DIR/qa/compare/admission/" 2>/dev/null || true
    cp "$ROOT/qa/telemetry/"*.json "$OUT_DIR/qa/telemetry/" 2>/dev/null || true
    RESTORE_SRC="$ROOT/DELIVERY/FINAL"
    if [ -d "$ROOT/.ci-committed-final" ]; then RESTORE_SRC="$ROOT/.ci-committed-final"; fi
    run_step "restore_final" python3 code/scripts/package-release.py restore --dir "$RESTORE_SRC" --work "$ROOT/.ci-restore-test" --code "$ROOT/code" --from-parts --out "$ROOT/qa/restore-final.json"
    cp "$ROOT/.ci-restore-test/ORACLE-RESTORED.json" "$OUT_DIR/qa/oracle-stage3.json" 2>/dev/null || true
    run_step "math_risk_audit" python3 code/scripts/verify-math-risk.py --math "$ROOT/artifacts/math/fast-mobile-premium" --out "$OUT_DIR/qa/math-risk-stage3.json"
    rm -rf "$ROOT/.ci-restore-test" "$ROOT/.ci-committed-final"
    cp "$ROOT/qa/restore-final.json" "$OUT_DIR/qa/" 2>/dev/null || true
    mkdir -p "$OUT_DIR/delivery"
    cp "$ROOT/DELIVERY/FINAL/frontend.zip" "$ROOT/DELIVERY/FINAL/RELEASE-MANIFEST.json" "$ROOT/DELIVERY/FINAL/SHA256SUMS" "$ROOT/DELIVERY/FINAL/math-certificate.json" "$ROOT/DELIVERY/FINAL/math-model.json" "$ROOT/DELIVERY/FINAL/math.zip.parts.sha256" "$ROOT/DELIVERY/FINAL/RESTORE.md" "$OUT_DIR/delivery/" 2>/dev/null || true
    ;;

  safari)
    build_dist
    mkdir -p "$OUT_DIR/qa/gpu" "$OUT_DIR/qa/compare"
    run_step "macos_webkit_smoke_20" node qa/ci/smoke.mjs --engine webkit --rounds 20 --out "$OUT_DIR/safari-webkit-20.json"
    run_step "macos_webkit_portrait_head_6x" node qa/webkit-portrait-head.mjs --out "$OUT_DIR/qa/webkit-portrait-head.json" --shot "$OUT_DIR/qa/compare/webkit-portrait-425x812-proof.png"
    run_step "macos_gpu_check" bash qa/gpu/mac-check.sh --dryRun true --out "$OUT_DIR/MAC-REPORT.json"
    cp "$OUT_DIR/MAC-REPORT.json" "$OUT_DIR/qa/gpu/MAC-REPORT.json" 2>/dev/null || true
    ;;

  admission_independent)
    mkdir -p "$ROOT/qa/compare/admission-ind" "$ROOT/qa/telemetry-ind" "$OUT_DIR/qa/compare/admission-ind" "$OUT_DIR/qa/telemetry-ind"
    run_step "verify_committed_final_parts" python3 code/scripts/package-release.py verify --dir "$ROOT/DELIVERY/FINAL"
    run_step "no_video_audit_zip" node qa/no-video-audit.mjs --zip "$ROOT/DELIVERY/FINAL/frontend.zip" --out "$OUT_DIR/qa/NO-VIDEO-AUDIT-ind.json"
    run_step "admission_scenes_ind" node qa/admission-scenes.mjs --zip "$ROOT/DELIVERY/FINAL/frontend.zip" --out "$ROOT/qa/admission-scenes-ind-raw.json" --sheetDir "$ROOT/qa/compare/admission-ind" --telemetryDir "$ROOT/qa/telemetry-ind"
    # Rewrite sheet paths in raw JSON to admission-ind so independent sheets never collide with writer sheets
    python3 - <<'PYIND'
import json
from pathlib import Path
p = Path("qa/admission-scenes-ind-raw.json")
d = json.loads(p.read_text())
for sc in d.get("scenes", {}).values():
    for scr in ("desktop", "mobile"):
        if scr in sc and "sheet" in sc[scr]:
            sc[scr]["sheet"] = sc[scr]["sheet"].replace("qa/compare/admission/", "qa/compare/admission-ind/")
            for tr in sc[scr].get("trace", []):
                if "telemetryPath" in tr:
                    tr["telemetryPath"] = tr["telemetryPath"].replace("qa/telemetry/", "qa/telemetry-ind/")
p.write_text(json.dumps(d, indent=2) + "\n")
PYIND
    run_step "build_independent_json" node qa/build-admission.mjs --role INDEPENDENT --raw "$ROOT/qa/admission-scenes-ind-raw.json" --zip "$ROOT/DELIVERY/FINAL/frontend.zip" --selfCheck "$ROOT/qa/SELF-CHECK.json" --matrix "$ROOT/qa/ANIMATION-MATRIX.md" --runId "${CI_RUN_ID:-0}" --out "$ROOT/qa/INDEPENDENT.json"
    cp "$ROOT/qa/INDEPENDENT.json" "$OUT_DIR/qa/" 2>/dev/null || true
    cp "$ROOT/qa/compare/admission-ind/"*.png "$OUT_DIR/qa/compare/admission-ind/" 2>/dev/null || true
    cp "$ROOT/qa/telemetry-ind/"*.json "$OUT_DIR/qa/telemetry-ind/" 2>/dev/null || true
    ;;

  aggregate)
    INC="${CI_INCOMING_DIR:-$ROOT/.ci-incoming}"
    mkdir -p "$ROOT/qa/gpu" "$OUT_DIR/qa/gpu" "$ROOT/qa/compare/admission" "$ROOT/qa/telemetry"
    # Copy every JSON report + compare proof PNGs produced by parallel tasks into qa/
    find "$INC" -type f -path "*/qa/*.json" -exec cp {} "$ROOT/qa/" \; 2>/dev/null || true
    find "$INC" -type f -path "*/qa/gpu/*.json" -exec cp {} "$ROOT/qa/gpu/" \; 2>/dev/null || true
    find "$INC" -type f -path "*/qa/telemetry/*.json" -exec cp {} "$ROOT/qa/telemetry/" \; 2>/dev/null || true
    mkdir -p "$ROOT/qa/compare"
    find "$INC" -type f -path "*/qa/compare/*.png" -exec cp {} "$ROOT/qa/compare/" \; 2>/dev/null || true
    find "$INC" -type f -path "*/qa/compare/admission/*.png" -exec cp {} "$ROOT/qa/compare/admission/" \; 2>/dev/null || true
    # Copy built frontend.zip if present so self-check & build-admission verify exact package SHA-256
    if [ -f "$INC/package_verify/delivery/frontend.zip" ]; then
      mkdir -p "$ROOT/DELIVERY/FINAL"
      cp "$INC/package_verify/delivery/frontend.zip" "$ROOT/DELIVERY/FINAL/frontend.zip"
    fi

    # Merge all 8 browser campaign chunks -> qa/qa-browser-campaign-v3.json
    CAMP_CHUNKS=$(find "$INC" -type f -name "chunk-*.json" | sort | paste -sd, -)
    if [ -n "$CAMP_CHUNKS" ]; then
      run_step "merge_campaign" node qa/browser-campaign-v3.mjs \
        --merge "$CAMP_CHUNKS" \
        --out "$ROOT/qa/qa-browser-campaign-v3.json"
    fi

    # Merge 2 monkey chunks -> qa/qa-monkey-report.json
    if [ -f "$INC/monkey_cr/monkey-cr.json" ] && [ -f "$INC/monkey_wk/monkey-wk.json" ]; then
      run_step "merge_monkey" node qa/monkey-v3.mjs \
        --merge "$INC/monkey_cr/monkey-cr.json,$INC/monkey_wk/monkey-wk.json" \
        --out "$ROOT/qa/qa-monkey-report.json"
    fi

    # Run independent threshold re-check -> qa/SELF-CHECK.json
    run_step "self_check" node qa/self-check.mjs
    # Assemble §17f / §17i qa/ADMISSION.json bound to exact zip + SELF-CHECK + ANIMATION-MATRIX + CI_RUN_ID
    if [ -f "$ROOT/qa/admission-scenes-raw.json" ]; then
      run_step "build_admission" node qa/build-admission.mjs --role ADMISSION --raw "$ROOT/qa/admission-scenes-raw.json" --zip "$ROOT/DELIVERY/FINAL/frontend.zip" --selfCheck "$ROOT/qa/SELF-CHECK.json" --matrix "$ROOT/qa/ANIMATION-MATRIX.md" --runId "${CI_RUN_ID:-0}" --out "$ROOT/qa/ADMISSION.json"
    fi
    cp "$ROOT/qa/SELF-CHECK.json" "$ROOT/qa/ADMISSION.json" "$ROOT/qa/qa-browser-campaign-v3.json" "$ROOT/qa/qa-monkey-report.json" "$OUT_DIR/qa/" 2>/dev/null || true
    cp "$ROOT/qa/gpu/MAC-REPORT.json" "$OUT_DIR/qa/gpu/" 2>/dev/null || true
    ;;

  *)
    echo "Unknown CI task: $TASK" >&2
    exit 2
    ;;
esac

T1=$(date +%s)
DUR=$(( T1 - T0 ))

python3 - "$OUT_DIR/SUMMARY.json" "$TASK" "$STATUS" "$DUR" <<'PY'
import json, os, platform, sys, datetime
out_path, task, status, dur = sys.argv[1:5]
cpu = platform.processor() or platform.machine()
try:
    with open('/proc/cpuinfo') as f:
        for line in f:
            if line.lower().startswith('model name'):
                cpu = line.split(':', 1)[1].strip()
                break
except Exception:
    pass
doc = {
    "schema": "exp06.ci-task-summary.v1",
    "task": task,
    "generatedAtUtc": datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z"),
    "commit": os.environ.get("CI_COMMIT", "local"),
    "snapshot": os.environ.get("CI_SNAPSHOT", "local"),
    "plan": os.environ.get("CI_PLAN", "local"),
    "runner": os.environ.get("CI_RUNNER", platform.system()),
    "os": f"{platform.system()} {platform.release()} ({platform.machine()})",
    "cpu": cpu,
    "durationSec": int(dur),
    "pass": status == "PASS",
}
with open(out_path, "w") as f:
    json.dump(doc, f, indent=2)
    f.write("\n")
print(f"CI_TASK_SUMMARY task={task} pass={doc['pass']} durationSec={dur}")
PY

exit "$EXIT_CODE"
