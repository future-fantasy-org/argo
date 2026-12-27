import fs from 'node:fs';
import { app, ipcMain } from 'electron';
import { installLocalAssetProtocol, registerAppSchemePrivileges } from './assetProtocol.js';
import { registerDesktopIpcBridge, type DesktopIpcBridgeHandle } from './ipcBridge.js';
import { resolveDesktopPaths } from './runtimeLocator.js';
import { RuntimeSupervisor } from './runtimeSupervisor.js';
import { parseLoopbackDevOrigin } from './security.js';
import { DesktopWindowManager } from './windowManager.js';

registerAppSchemePrivileges();

const disableSingleInstanceLock = process.env.ARGO_DESKTOP_DISABLE_SINGLE_INSTANCE === '1';
const gotLock = disableSingleInstanceLock ? true : app.requestSingleInstanceLock();

if (!gotLock) {
  app.quit();
} else {
  void bootstrapDesktopApp();
}

async function bootstrapDesktopApp(): Promise<void> {
  const paths = resolveDesktopPaths({
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
  });

  const devRendererUrl = process.env.ARGO_DESKTOP_DEV_URL?.trim() || null;
  const devOrigin = parseLoopbackDevOrigin(devRendererUrl);
  const securityOptions = { devOrigin };
  const headless = process.env.ARGO_DESKTOP_HEADLESS === '1';

  const supervisor = new RuntimeSupervisor({
    nodeBin: paths.nodeBin,
    launcherPath: paths.launcherPath,
    runtimeCwd: paths.runtimeCwd,
    dataDir: paths.dataDir,
    runtimeMode: process.env.ARGO_RUNTIME_MODE === 'readonly' ? 'readonly' : 'superagent',
    onLog: (level, message) => {
      if (level === 'error') console.error(message);
      else if (level === 'warn') console.warn(message);
      else console.log(message);
    },
  });

  let ipcBridge: DesktopIpcBridgeHandle | null = null;
  const windowManager = new DesktopWindowManager({
    preloadPath: paths.preloadPath,
    supervisor,
    securityOptions,
    devRendererUrl,
    headless,
    onWindowClosed: (wcId) => {
      ipcBridge?.cleanupWindowSubscriptions(wcId);
    },
  });

  let shutdownStarted = false;
  const shutdownRuntimeAndQuit = async (): Promise<void> => {
    if (shutdownStarted) return;
    shutdownStarted = true;
    ipcBridge?.dispose();
    await supervisor.stop();
  };

  app.on('second-instance', () => {
    windowManager.focusPrimaryWindow();
  });

  app.on('before-quit', (event) => {
    if (!shutdownStarted) {
      event.preventDefault();
      void shutdownRuntimeAndQuit().finally(() => {
        app.quit();
      });
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' || headless) {
      app.quit();
    }
  });

  for (const sig of ['SIGINT', 'SIGTERM'] as const) {
    process.on(sig, () => {
      void shutdownRuntimeAndQuit().finally(() => {
        app.exit(0);
      });
    });
  }

  await app.whenReady();

  if (!devRendererUrl && !fs.existsSync(paths.webDistDir)) {
    throw new Error(
      `Local web build directory not found at ${paths.webDistDir}. Run "npm run build" in web/ first.`
    );
  }

  installLocalAssetProtocol(paths.webDistDir, securityOptions);

  ipcBridge = registerDesktopIpcBridge({
    ipcMain: ipcMain as unknown as Parameters<typeof registerDesktopIpcBridge>[0]['ipcMain'],
    supervisor,
    trustedWebContentsIds: windowManager.trustedWebContentsIds,
    getWebContentsById: (id) => windowManager.getWebContentsById(id),
    securityOptions,
  });

  app.on('activate', () => {
    if (windowManager.listWindows().length === 0) {
      void windowManager.createWindow();
    }
  });

  await supervisor.ensureStarted();
  const primaryWindow = await windowManager.createWindow();

  // Optional smoke-test hook enabled ONLY when explicitly requested via env var.
  if (process.env.ARGO_DESKTOP_SMOKE_MODE === '1') {
    await runSmokeVerification(windowManager, supervisor, primaryWindow);
    await shutdownRuntimeAndQuit();
    app.exit(0);
  }
}

async function runSmokeVerification(
  windowManager: DesktopWindowManager,
  supervisor: RuntimeSupervisor,
  primaryWindow: Awaited<ReturnType<DesktopWindowManager['createWindow']>>
): Promise<void> {
  const firstPid = supervisor.getPid();
  const firstSpawnCount = supervisor.getSpawnCount();

  // Open a second window and verify it reuses the exact same runtime host.
  const secondWindow = await windowManager.createWindow({ title: 'Argo Secondary' });
  const secondPid = supervisor.getPid();
  const secondSpawnCount = supervisor.getSpawnCount();

  const rendererProbe = await primaryWindow.webContents.executeJavaScript(
    `(async () => {
      const hasBridge = typeof window.argoDesktop === 'object' && window.argoDesktop !== null;
      const hasNodeRequire = typeof window.require !== 'undefined';
      const hasNodeProcess = typeof window.process !== 'undefined';
      const hasIpcRenderer = typeof window.ipcRenderer !== 'undefined';
      const status = await window.argoDesktop.getHostStatus();
      const health = await window.argoDesktop.getHealth();
      const rpcResp = await window.argoDesktop.rpc('runtime.handshake', {});
      const received = [];
      const unsubscribe = await window.argoDesktop.subscribeEvents({ fromSeq: 0 }, (ev) => {
        received.push(ev);
      });
      await new Promise((r) => setTimeout(r, 350));
      await unsubscribe();
      const countAfterUnsub = received.length;
      await new Promise((r) => setTimeout(r, 250));
      return {
        locationHref: window.location.href,
        hasBridge,
        hasNodeRequire,
        hasNodeProcess,
        hasIpcRenderer,
        status,
        health,
        rpcResp,
        receivedCount: received.length,
        countAfterUnsub,
        receivedTypes: received.map((e) => e.type),
      };
    })()`
  );

  const secondWindowHealth = await secondWindow.webContents.executeJavaScript(
    `(async () => window.argoDesktop.getHealth())()`
  );

  const report = {
    type: 'argo-desktop-smoke-result',
    firstPid,
    secondPid,
    firstSpawnCount,
    secondSpawnCount,
    rendererProbe,
    secondWindowHealthOk: Boolean(secondWindowHealth?.ok),
  };
  process.stdout.write(JSON.stringify(report) + '\n');
}
