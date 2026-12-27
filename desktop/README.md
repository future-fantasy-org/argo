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
npm test               # Full suite (unit + Electron smoke)
```
