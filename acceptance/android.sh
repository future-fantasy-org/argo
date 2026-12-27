#!/usr/bin/env bash
set -euo pipefail

# Android UI Acceptance runner (invoked inside CI emulator or local emulator).
# Uses CI-ONLY HTTP fixture on 127.0.0.1:14310 (reached as 10.0.2.2:14310 from emulator)
# unless ARGO_USE_EXISTING_RUNTIME=1.

OUT_DIR="${ARGO_OUT_DIR:-output/android}"
ENDPOINT="${ARGO_ANDROID_ENDPOINT:-http://10.0.2.2:14310}"
PKG="com.futurefantasy.argo"

FIXTURE_PID=""
cleanup() {
  if [ -n "$FIXTURE_PID" ]; then
    kill "$FIXTURE_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT

if [ "${ARGO_USE_EXISTING_RUNTIME:-0}" != "1" ]; then
  node acceptance/fixture-gateway.mjs > /tmp/argo-android-fixture.log 2>&1 &
  FIXTURE_PID=$!
  ready=0
  for _ in $(seq 1 30); do
    if curl -sf http://127.0.0.1:14310/v1/health >/dev/null; then
      ready=1
      break
    fi
    sleep 1
  done
  if [ "$ready" -ne 1 ]; then
    echo "::error::CI fixture gateway did not become healthy on 14310"
    cat /tmp/argo-android-fixture.log || true
    exit 1
  fi
fi

adb wait-for-device
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb install -r android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk

# Clean previous app-internal screenshots without creating root/shell-owned directories.
adb shell run-as "$PKG" rm -rf files/acceptance || true

LOG_FILE="/tmp/argo-android-instrument.log"
set +e
adb shell am instrument -w \
  -e class com.futurefantasy.argo.ui.main.RuntimeUiTest \
  -e runtimeEndpoint "$ENDPOINT" \
  com.futurefantasy.argo.test/androidx.test.runner.AndroidJUnitRunner | tee "$LOG_FILE"
INST_STATUS=${PIPESTATUS[0]}
set -e

mkdir -p "$OUT_DIR"
for shot in ondevice.png home.png health.png delivery.png preview.png approved.png; do
  adb exec-out run-as "$PKG" cat "files/acceptance/$shot" > "$OUT_DIR/$shot" 2>/dev/null || rm -f "$OUT_DIR/$shot"
done
ls -lh "$OUT_DIR" || true

if [ "$INST_STATUS" -ne 0 ]; then
  echo "::error::Android instrumentation exited with status $INST_STATUS"
  exit 1
fi

if ! grep -q "OK (1 test)" "$LOG_FILE"; then
  echo "::error::Expected 'OK (1 test)' in Android instrumentation output"
  exit 1
fi

for shot in ondevice.png home.png health.png delivery.png preview.png approved.png; do
  if [ ! -s "$OUT_DIR/$shot" ]; then
    echo "::error::Missing or empty Android acceptance screenshot: $OUT_DIR/$shot"
    exit 1
  fi
done

EMBEDDED_LOG="/tmp/argo-android-embedded.log"
set +e
adb shell am instrument -w \
  -e class com.futurefantasy.argo.runtime.EmbeddedRuntimeHostTest \
  com.futurefantasy.argo.test/androidx.test.runner.AndroidJUnitRunner | tee "$EMBEDDED_LOG"
EMBEDDED_STATUS=${PIPESTATUS[0]}
set -e

if [ "$EMBEDDED_STATUS" -ne 0 ]; then
  echo "::error::EmbeddedRuntimeHostTest exited with status $EMBEDDED_STATUS"
  exit 1
fi

if ! grep -q "OK (1 test)" "$EMBEDDED_LOG"; then
  echo "::error::Expected 'OK (1 test)' in EmbeddedRuntimeHostTest output"
  exit 1
fi

echo "[android-ui-acceptance] PASS: RuntimeUiTest (6 screenshots incl. ondevice.png) + EmbeddedRuntimeHostTest OK in $OUT_DIR"
