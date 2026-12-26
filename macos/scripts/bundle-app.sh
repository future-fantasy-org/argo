#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
REPO_ROOT="$(cd "$ROOT_DIR/.." && pwd)"
APP_DIR="$ROOT_DIR/build/Argo.app"
WITH_RUNTIME=false

for arg in "$@"; do
  if [ "$arg" = "--with-runtime" ]; then
    WITH_RUNTIME=true
  fi
done

cd "$ROOT_DIR"
swift build -c release

rm -rf "$APP_DIR"
mkdir -p "$APP_DIR/Contents/MacOS" "$APP_DIR/Contents/Resources"

cp "$ROOT_DIR/.build/release/ArgoMac" "$APP_DIR/Contents/MacOS/ArgoMac"
cp "$ROOT_DIR/Sources/ArgoMac/Resources/team.webp" "$APP_DIR/Contents/Resources/team.webp"
cp "$ROOT_DIR/Sources/ArgoMac/Resources/AppIcon.icns" "$APP_DIR/Contents/Resources/AppIcon.icns"
if [ -f "$ROOT_DIR/Sources/ArgoMac/Resources/argo-idle.png" ]; then
  cp "$ROOT_DIR/Sources/ArgoMac/Resources/argo-idle.png" "$APP_DIR/Contents/Resources/argo-idle.png"
fi
if [ -f "$ROOT_DIR/Sources/ArgoMac/Resources/argo-working.png" ]; then
  cp "$ROOT_DIR/Sources/ArgoMac/Resources/argo-working.png" "$APP_DIR/Contents/Resources/argo-working.png"
fi
if [ -d "$ROOT_DIR/.build/release/ArgoMac_ArgoMac.bundle" ]; then
  cp -R "$ROOT_DIR/.build/release/ArgoMac_ArgoMac.bundle" "$APP_DIR/Contents/Resources/"
fi

if [ "$WITH_RUNTIME" = true ]; then
  RUNTIME_SRC="$REPO_ROOT/runtime"
  RUNTIME_DST="$APP_DIR/Contents/Resources/runtime"
  NODE_BIN="$(command -v node || true)"
  if [ -z "$NODE_BIN" ]; then
    echo "Error: node binary not found on PATH for --with-runtime bundling" >&2
    exit 1
  fi
  echo "Embedding portable Node ($NODE_BIN) and DSH runtime into Argo.app..."
  mkdir -p "$RUNTIME_DST/bin"
  cp "$NODE_BIN" "$RUNTIME_DST/bin/node"
  chmod +x "$RUNTIME_DST/bin/node"
  cp "$RUNTIME_SRC/package.json" "$RUNTIME_DST/package.json"
  cp -R "$RUNTIME_SRC/config" "$RUNTIME_DST/config"
  cp -R "$RUNTIME_SRC/dist" "$RUNTIME_DST/dist"
  cp -R "$RUNTIME_SRC/node_modules" "$RUNTIME_DST/node_modules"
fi

cat > "$APP_DIR/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>zh_CN</string>
  <key>CFBundleExecutable</key>
  <string>ArgoMac</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>CFBundleIdentifier</key>
  <string>com.futurefantasy.argo.mac</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>Argo</string>
  <key>CFBundleDisplayName</key>
  <string>Argo</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>0.2.0</string>
  <key>CFBundleVersion</key>
  <string>1</string>
  <key>LSMinimumSystemVersion</key>
  <string>14.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
PLIST

touch "$APP_DIR"
echo "Bundled: $APP_DIR"
