import path from 'node:path';
import fs from 'node:fs';
import { app, dialog, globalShortcut, ipcMain, Menu, nativeImage, safeStorage, shell, Tray } from 'electron';
import { installLocalAssetProtocol, registerAppSchemePrivileges } from './assetProtocol.js';
import { DesktopCredentialStore } from './credentialStore.js';
import { migrateFromLegacy } from './dataMigration.js';
import { registerDesktopIpcBridge, type DesktopIpcBridgeHandle } from './ipcBridge.js';
import { NativeFileAccessService } from './nativeFiles.js';
import { resolveDesktopPaths } from './runtimeLocator.js';
import { RuntimeSupervisor } from './runtimeSupervisor.js';
import { parseLoopbackDevOrigin } from './security.js';
import { registerSystemIpcHandlers, type SystemIpcHandle } from './systemIpc.js';
import { DesktopSystemShell } from './systemShell.js';
import { DesktopWindowManager } from './windowManager.js';

registerAppSchemePrivileges();

const disableSingleInstanceLock = !app.isPackaged && process.env.ARGO_DESKTOP_DISABLE_SINGLE_INSTANCE === '1';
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

  const devRendererUrl = app.isPackaged ? null : process.env.ARGO_DESKTOP_DEV_URL?.trim() || null;
  const devOrigin = parseLoopbackDevOrigin(devRendererUrl);
  const securityOptions = { devOrigin };
  const headless = process.env.ARGO_DESKTOP_HEADLESS === '1';

  // Optional legacy data migration ONLY when explicitly configured via env var (isolated targetDir).
  const legacySourceDir = process.env.ARGO_DESKTOP_LEGACY_DATA_DIR?.trim();
  if (legacySourceDir) {
    try {
      migrateFromLegacy({
        sourceDir: legacySourceDir,
        targetDir: paths.dataDir,
      });
    } catch (err) {
      console.warn(`[argo-desktop] Legacy data migration skipped: ${String(err)}`);
    }
  }

  const credentialStore = new DesktopCredentialStore({
    dataDir: paths.dataDir,
    safeStorage,
  });

  const supervisor = new RuntimeSupervisor({
    keychain: process.platform === 'win32' || process.platform === 'darwin' ? credentialStore : undefined,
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

  const nativeFiles = new NativeFileAccessService({
    dialog: {
      showOpenDialog: async (ownerWindow, opts) =>
        ownerWindow
          ? await dialog.showOpenDialog(ownerWindow as Electron.BrowserWindow, opts)
          : await dialog.showOpenDialog(opts),
    },
    shell: {
      openPath: (fullPath) => shell.openPath(fullPath),
      showItemInFolder: (fullPath) => shell.showItemInFolder(fullPath),
    },
  });

  let ipcBridge: DesktopIpcBridgeHandle | null = null;
  let systemIpc: SystemIpcHandle | null = null;
  let systemShell: DesktopSystemShell | null = null;
  let offShellStatus: (() => void) | null = null;

  const icons = path.resolve(import.meta.dirname, '..', 'icons');
  const starboat = path.join(icons, 'starboat.png');
  const windowManager = new DesktopWindowManager({
    icon: starboat,
    preloadPath: paths.preloadPath,
    supervisor,
    securityOptions,
    devRendererUrl,
    headless,
    onWindowClosed: (wcId) => {
      ipcBridge?.cleanupWindowSubscriptions(wcId);
      nativeFiles.revokeWindowGrants(wcId);
    },
  });

  let shutdownStarted = false;
  const shutdownRuntimeAndQuit = async (): Promise<void> => {
    if (shutdownStarted) return;
    shutdownStarted = true;
    windowManager.markQuitting();
    offShellStatus?.();
    offShellStatus = null;
    systemShell?.dispose();
    systemIpc?.dispose();
    ipcBridge?.dispose();
    windowManager.destroyQuickPanel();
    await supervisor.stop();
  };

  app.on('second-instance', () => {
    void windowManager.focusOrCreatePrimaryWindow();
  });

  app.on('before-quit', (event) => {
    if (!shutdownStarted) {
      event.preventDefault();
      void shutdownRuntimeAndQuit().finally(() => {
        app.quit();
      });
    }
  });

  app.on('will-quit', () => {
    systemShell?.dispose();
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
  if (process.platform === 'darwin' && !app.isPackaged) app.dock?.setIcon(starboat);
  if (process.platform === 'win32') app.setAppUserModelId('com.futurefantasy.argo.desktop');

  if (!devRendererUrl && !fs.existsSync(paths.webDistDir)) {
    throw new Error(
      `Local web build directory not found at ${paths.webDistDir}. Run "npm run build" in web/ first.`
    );
  }

  installLocalAssetProtocol(paths.webDistDir, securityOptions);

  systemShell = new DesktopSystemShell({
    isDev: Boolean(devRendererUrl),
    headless,
    shortcutAccelerator: process.env.ARGO_DESKTOP_QUICK_PANEL_SHORTCUT,
    menu: Menu,
    createTray: (icon) => new Tray(icon as Electron.NativeImage),
    nativeImage: { trayIcon: () => nativeImage.createFromPath(path.join(icons, 'tray.png')) },
    globalShortcut,
    actions: {
      onToggleQuickPanel: () => {
        void windowManager.toggleQuickPanel();
      },
      onFocusPrimaryWindow: () => {
        void windowManager.focusOrCreatePrimaryWindow();
      },
      onCreateNewWindow: () => {
        void windowManager.createWindow();
      },
      onQuit: () => {
        app.quit();
      },
    },
    onLog: (level, message) => {
      if (level === 'warn') console.warn(message);
      else console.log(message);
    },
  });
  systemShell.initialize(supervisor.getStatus());
  offShellStatus = supervisor.onStatusChange((status) => {
    systemShell?.updateRuntimeStatus(status);
  });

  const ipcMainAdapter = ipcMain as unknown as Parameters<typeof registerDesktopIpcBridge>[0]['ipcMain'];

  ipcBridge = registerDesktopIpcBridge({
    ipcMain: ipcMainAdapter,
    supervisor,
    trustedWebContentsIds: windowManager.trustedWebContentsIds,
    getWebContentsById: (id) => windowManager.getWebContentsById(id),
    securityOptions,
  });

  systemIpc = registerSystemIpcHandlers({
    ipcMain: ipcMainAdapter,
    trustedWebContentsIds: windowManager.trustedWebContentsIds,
    securityOptions,
    quickPanel: windowManager,
    nativeFiles,
    credentialStore,
    getShellStatus: () =>
      systemShell?.getStatus() ?? {
        menuInstalled: false,
        trayCreated: false,
        shortcutAccelerator: null,
        shortcutRegistered: false,
        shortcutError: null,
      },
    dataDir: paths.dataDir,
  });

  app.on('activate', () => {
    if (windowManager.listPrimaryWindows().length === 0) {
      void windowManager.createWindow();
    } else {
      windowManager.focusPrimaryWindow();
    }
  });

  await supervisor.ensureStarted();
  const primaryWindow = await windowManager.createWindow();

  // Optional smoke-test hook enabled ONLY when explicitly requested via env var.
  if (!app.isPackaged && process.env.ARGO_DESKTOP_SMOKE_MODE === '1') {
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

  // Open independent QuickPanel window and verify it also reuses the exact same runtime host.
  const quickPanel = await windowManager.showQuickPanel();
  const quickPanelPid = supervisor.getPid();
  const quickPanelSpawnCount = supervisor.getSpawnCount();

  const rendererProbe = await primaryWindow.webContents.executeJavaScript(
    `(async () => {
      const hasBridge = typeof window.argoDesktop === 'object' && window.argoDesktop !== null;
      const hasSystemBridge = typeof window.argoDesktopSystem === 'object' && window.argoDesktopSystem !== null;
      const hasNodeRequire = typeof window.require !== 'undefined';
      const hasNodeProcess = typeof window.process !== 'undefined';
      const hasIpcRenderer = typeof window.ipcRenderer !== 'undefined';
      const status = await window.argoDesktop.getHostStatus();
      const health = await window.argoDesktop.getHealth();
      const rpcResp = await window.argoDesktop.rpc('runtime.handshake', {});
      const systemCapabilities = await window.argoDesktopSystem.getCapabilities();
      const migrationStatus = await window.argoDesktopSystem.getMigrationStatus();
      const credentialList = await window.argoDesktopSystem.listCredentialStatuses();
      let forgedOpenRejected = false;
      try {
        await window.argoDesktopSystem.openAuthorizedFile('000000000000000000000000');
      } catch {
        forgedOpenRejected = true;
      }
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
        hasSystemBridge,
        hasNodeRequire,
        hasNodeProcess,
        hasIpcRenderer,
        status,
        health,
        rpcResp,
        systemCapabilities,
        migrationStatus,
        credentialSlotCount: Array.isArray(credentialList) ? credentialList.length : 0,
        forgedOpenRejected,
        receivedCount: received.length,
        countAfterUnsub,
        receivedTypes: received.map((e) => e.type),
      };
    })()`
  );

  const secondWindowHealth = await secondWindow.webContents.executeJavaScript(
    `(async () => window.argoDesktop.getHealth())()`
  );

  const quickPanelProbe = await quickPanel.webContents.executeJavaScript(
    `(async () => {
      const health = await window.argoDesktop.getHealth();
      return {
        locationHref: window.location.href,
        hasSystemBridge: typeof window.argoDesktopSystem === 'object' && window.argoDesktopSystem !== null,
        healthOk: Boolean(health?.ok),
      };
    })()`
  );

  const report = {
    type: 'argo-desktop-smoke-result',
    firstPid,
    secondPid,
    firstSpawnCount,
    secondSpawnCount,
    quickPanelPid,
    quickPanelSpawnCount,
    rendererProbe,
    secondWindowHealthOk: Boolean(secondWindowHealth?.ok),
    quickPanelProbe,
  };
  process.stdout.write(JSON.stringify(report) + '\n');
}
