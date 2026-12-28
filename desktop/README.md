# Argo Desktop (`desktop/`)

Unified Electron desktop host for **macOS** and **Windows**, sharing the `web/` React workbench while hosting a **single** local Node 24 + DSH runtime (`argo-host-node`).

> See [docs/architecture/electron-desktop.md](../docs/architecture/electron-desktop.md) and Roadmap issue `#36`.

## Architecture

- **Main process (`src/main/`)**:
  - `runtimeSupervisor.ts`: Exclusively owns the single Node 24 + DSH child process (`runtime/dist/launcher.js`), ephemeral loopback port, random per-launch Bearer token, `argo-runtime-ready` JSON handshake, authenticated `/v1/health`, `/v1/rpc`, `/v1/rpc/events` SSE fan-out with monotonic `seq` deduplication, crash recovery, and process-tree cleanup on exit.
  - `security.ts`: Enforces `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, strict CSP, IPC caller/main-frame/origin verification, RPC namespace allowlist, navigation/popup/permission denial, path-traversal protection, and secret redaction.
  - `ipcBridge.ts`: Restricted typed IPC handlers (`argo:runtime:status`, `argo:runtime:health`, `argo:runtime:rpc`, `argo:runtime:events:subscribe`, `argo:runtime:events:unsubscribe`) with per-window subscription lifecycle cleanup.
  - `windowManager.ts`: Creates and manages multiple windows sharing the single `RuntimeSupervisor`.
  - `assetProtocol.ts`: Serves local `web/dist` artifacts over `argo-app://renderer/...` without touching browser mode in `web/`.
- **Preload (`src/preload/index.cts`)**:
  - Self-contained sandboxed preload exposing only the typed `window.argoDesktop` bridge via `contextBridge.exposeInMainWorld`.

## Development & Verification Commands

### 1. Install dependencies & build prerequisites

```bash
# Build runtime and web first (once, or whenever changed)
cd runtime && npm ci && npm run build
cd ../web && npm ci && npm run build

# Install desktop dependencies and typecheck/build
cd ../desktop && npm ci && npm run check && npm run build
```

### 2. Launch Electron against local `web/dist` and Node 24 + DSH

```bash
cd desktop
npm run dev
```

Optional environment overrides (for local development or testing):
- `ARGO_DESKTOP_NODE_BIN`: Path to portable Node 24 binary (defaults to bundled Node when packaged, or `node` on `PATH` in dev).
- `ARGO_DESKTOP_LAUNCHER`: Path to runtime launcher script (defaults to `../runtime/dist/launcher.js`).
- `ARGO_DESKTOP_WEB_DIST`: Path to built `web/dist` directory (defaults to `../web/dist`).
- `ARGO_DESKTOP_DATA_DIR`: Isolated runtime data directory.
- `ARGO_DESKTOP_DEV_URL`: Optional loopback Vite dev server URL (`http://127.0.0.1:<port>` or `http://localhost:<port>`).

### 3. Run automated verification

```bash
cd desktop
npm run check          # TypeScript strict typecheck (main + preload + shared)
npm run test:unit      # Security, IPC rejection, single-host supervisor, crash & exit cleanup tests
npm run test:electron  # Real Electron window smoke test (local web/dist, sandbox, multi-window single host, zero orphan exit)
npm test               # Every test/*.test.mjs file serially: unit, Electron smoke, keychain bridge, migration, locator, packaging
```

From the repository root, two end-to-end suites drive the real embedded DSH with the loopback test model only:

```bash
node acceptance/electron.playwright.mjs            # Unpackaged Electron + web/dist: BYOK masking, delivery, ETag guards, sign-off
node acceptance/desktop-package.mjs dist/desktop/Argo-v0.3.0-macos-arm64.dmg   # Installed candidate (or the Windows ZIP)
```

`desktop-package.mjs` installs the archive, starts it with an isolated data directory and a PATH without any developer Node, then checks the system tray, global shortcut, Quick Panel, narrow-window Nautical Chart, Chinese input, credential storage without a plaintext `argo-secrets.json`, delivery → preview → edit → save → sign-off, restart recovery, icon, and host exit. It writes screenshots and `metrics.json` to `output/desktop`. On a developer Mac pass `--mock-keychain` so the run does not create Keychain items; CI uses the real Keychain and DPAPI.

## Candidate Packaging (macOS arm64 DMG & Windows x64 ZIP)

Both macOS (`#39`) and Windows (`#38`) candidate packages are built by the shared script `desktop/scripts/package.mjs`, directly from `desktop/node_modules/electron/dist` without external packager downloads.

### Prerequisites

In CI and local builds, install dependencies and build all three workspaces first:

```bash
cd runtime && npm ci && npm run build
cd ../web && npm ci && npm run build
cd ../desktop && npm ci && npm run build
```

### Build a Candidate Package

Run from the repository root with a SemVer tag:

```bash
node desktop/scripts/package.mjs v0.3.0
```

Outputs under `dist/desktop/`:
- **macOS (`darwin/arm64`)**: `dist/desktop/Argo-v0.3.0-macos-arm64.dmg` (+ `.sha256`), containing `Argo.app` and an `/Applications` symlink.
- **Windows (`win32/x64`)**: `dist/desktop/Argo-v0.3.0-windows-x64.zip` (+ `.sha256`), with `Argo.exe` directly at the ZIP root.

Useful options for isolated local testing:
- `--out-dir <dir>`: write artifacts to an isolated output directory instead of `dist/desktop`.
- `--work-dir <dir>`: use a specific staging directory.
- `--node-bin <path>`: override the Node 24 binary embedded into `resources/runtime/bin/`.
- `--build-number <n>`: set macOS `CFBundleVersion` (defaults to `GITHUB_RUN_NUMBER` or `1`).

### Bundle Layout, Identifiers & Verification

- **Non-colliding app identifiers**:
  - macOS candidate bundle uses `CFBundleIdentifier = com.futurefantasy.argo.desktop` (helpers: `com.futurefantasy.argo.desktop.helper`) so it does not overwrite the existing native SwiftUI app (`com.futurefantasy.argo.macos`).
  - Windows candidate package uses `appId = com.futurefantasy.argo.desktop` and `Argo.exe` at ZIP root.
- **Original project icons**:
  - macOS embeds `macos/Sources/ArgoMac/Resources/AppIcon.icns`.
  - Windows bundles `windows/src/Argo.Windows/Assets/AppIcon.ico` into `resources/AppIcon.ico` and `resources/app/assets/AppIcon.ico` and embeds the same Starboat icon into `Argo.exe` (via `resedit`, no external tool). Packaging verifies every icon size against the original PNG data.
  - `npm run build` runs `scripts/starboat.mjs`, which extracts the 16/32/256 px frames of that ICO into `dist/icons/` for the development Dock icon, window icons, and the tray (`tray.png` + `tray@2x.png`).
- **Embedded runtime & licenses**:
  - Embeds Node 24 (`resources/runtime/bin/node` or `node.exe`), `runtime/dist/`, `runtime/config/`, and production-only `runtime/node_modules/` (including `@deepseek-ai/dsh`, pruning `devDependencies` via `runtime/package-lock.json` without mutating the workspace).
  - Embeds built `web/dist/` into `resources/web/` and desktop main/preload into `resources/app/` (removing `default_app.asar`).
  - Preserves `LICENSE`, `NOTICE`, `LICENSE.electron`, and `LICENSES.chromium.html`.
- **Strict packaged locator (`src/main/runtimeLocator.ts`)**:
  - When `app.isPackaged` is `true`, `resolveDesktopPaths` strictly resolves bundled Node 24, `launcher.js`, `runtime/`, `web/`, and `preload/index.cjs` inside `process.resourcesPath`, rejects symlink escapes, ignores external `ARGO_DESKTOP_NODE_BIN` / `ARGO_DESKTOP_LAUNCHER` / `ARGO_DESKTOP_RUNTIME_CWD` / `ARGO_DESKTOP_WEB_DIST` overrides, and never falls back to `PATH`.
  - `ARGO_DESKTOP_DATA_DIR` remains honored so candidate testing can use an isolated data directory.
- **Signing & integrity checks**:
  - macOS runs inside-out `codesign` (ad-hoc `-` by default, or `ARGO_MACOS_SIGN_IDENTITY` when explicitly supplied), verifies `codesign --verify --deep --strict`, confirms `Identifier=com.futurefantasy.argo.desktop`, validates `Info.plist` via `plutil -lint`, verifies the DMG via `hdiutil verify`, and writes `.sha256`.
  - Windows verifies ZIP root `Argo.exe` and required payload entries, then writes `.sha256`.

### 执行节点与过渡策略

macOS 与 Windows 共用 Electron + React 工作台。旧 macos/ 和 windows/ 目录暂留作交互对照与回退基线，新增桌面功能在 desktop/ 和 web/ 开发。现有打包与发布流程继续使用 Electron。

首次启动或进入「设置 → 运行时」可添加远程节点。填写名称、HTTPS 地址与 Bearer 令牌，测试通过后保存。仅回环地址可使用 HTTP。令牌由主进程存入系统凭据库。切换前保存编辑，切换会停止本机子进程或断开远程订阅，其他窗口同步切换。各节点使用独立工作区缓存，切回本机沿用原工作区。先切回本机再移除远程节点。

插件管理要求节点支持 dsh_plugins。先获取目录，再检查来源和权限。安装后检查生效状态，构建脚本需单独同意。卸载仅适用于可移除的包。
