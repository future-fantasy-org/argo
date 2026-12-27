import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { ARGO_DESKTOP_RENDERER_ORIGIN, DesktopBridgeError } from '../dist/shared/bridge.js';
import { DesktopCredentialStore } from '../dist/main/credentialStore.js';
import { NativeFileAccessService } from '../dist/main/nativeFiles.js';
import { registerSystemIpcHandlers, SYSTEM_IPC_CHANNELS } from '../dist/main/systemIpc.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(__dirname, '..');

function createMockIpcMain() {
  const handlers = new Map();
  return {
    handle(channel, fn) {
      handlers.set(channel, fn);
    },
    removeHandler(channel) {
      handlers.delete(channel);
    },
    async invoke(channel, event, ...args) {
      const fn = handlers.get(channel);
      if (!fn) throw new Error(`No handler for ${channel}`);
      return await fn(event, ...args);
    },
    size: () => handlers.size,
  };
}

test('registerSystemIpcHandlers enforces caller auth on every channel, masks credentials, and cleans up on dispose', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-sys-ipc-'));
  const sampleFile = path.join(tmpDir, 'doc.txt');
  fs.writeFileSync(sampleFile, 'hello', 'utf8');

  const ipcMain = createMockIpcMain();
  const trustedIds = new Set([1]);
  const mainFrame = { url: `${ARGO_DESKTOP_RENDERER_ORIGIN}/index.html` };
  const trustedEvent = { sender: { id: 1, mainFrame }, senderFrame: mainFrame };
  const forgedEvent = { sender: { id: 99, mainFrame }, senderFrame: mainFrame };
  const iframeEvent = {
    sender: { id: 1, mainFrame },
    senderFrame: { url: `${ARGO_DESKTOP_RENDERER_ORIGIN}/artifact.html` },
  };

  let quickVisible = false;
  const quickPanel = {
    async toggleQuickPanel() {
      quickVisible = !quickVisible;
      return { visible: quickVisible };
    },
    async showQuickPanel() {
      quickVisible = true;
    },
    hideQuickPanel() {
      quickVisible = false;
    },
    isQuickPanelVisible: () => quickVisible,
    getWindowByWebContentsId: () => null,
  };

  const nativeFiles = new NativeFileAccessService({
    dialog: {
      async showOpenDialog() {
        return { canceled: false, filePaths: [sampleFile] };
      },
    },
    shell: {
      async openPath() {
        return '';
      },
      showItemInFolder() {},
    },
  });

  const credentialStore = new DesktopCredentialStore({
    dataDir: tmpDir,
    safeStorage: {
      isEncryptionAvailable: () => true,
      encryptString: (s) => Buffer.from(`MOCK:${s}`, 'utf8'),
      decryptString: (b) => b.toString('utf8').replace(/^MOCK:/, ''),
      getSelectedStorageBackend: () => 'keychain',
    },
    platform: 'darwin',
  });

  const handle = registerSystemIpcHandlers({
    ipcMain,
    trustedWebContentsIds: trustedIds,
    quickPanel,
    nativeFiles,
    credentialStore,
    getShellStatus: () => ({
      menuInstalled: true,
      trayCreated: true,
      shortcutAccelerator: 'Alt+Shift+A',
      shortcutRegistered: true,
      shortcutError: null,
    }),
    dataDir: tmpDir,
    platform: 'darwin',
  });

  try {
    // 1. Forged caller and iframe caller rejected on EVERY system IPC channel.
    for (const ch of Object.values(SYSTEM_IPC_CHANNELS)) {
      await assert.rejects(
        () => ipcMain.invoke(ch, forgedEvent, 'byok.apiKey', 'dummy'),
        (err) => err instanceof DesktopBridgeError && err.code === 'UNAUTHORIZED_CALLER'
      );
      await assert.rejects(
        () => ipcMain.invoke(ch, iframeEvent, 'byok.apiKey', 'dummy'),
        (err) => err instanceof DesktopBridgeError && err.code === 'UNAUTHORIZED_CALLER'
      );
    }

    // 2. Trusted caller queries capabilities & toggles QuickPanel.
    const caps = await ipcMain.invoke(SYSTEM_IPC_CHANNELS.CAPABILITIES, trustedEvent);
    assert.equal(caps.quickPanel.supported, true);
    assert.equal(caps.credentials.available, true);

    const toggled = await ipcMain.invoke(SYSTEM_IPC_CHANNELS.QUICK_PANEL_TOGGLE, trustedEvent);
    assert.equal(toggled.visible, true);
    const hidden = await ipcMain.invoke(SYSTEM_IPC_CHANNELS.QUICK_PANEL_HIDE, trustedEvent);
    assert.equal(hidden.visible, false);

    // 3. Trusted caller selects & opens authorized file.
    const picked = await ipcMain.invoke(SYSTEM_IPC_CHANNELS.FILES_SELECT, trustedEvent, { mode: 'file' });
    assert.equal(picked.files.length, 1);
    const openRes = await ipcMain.invoke(SYSTEM_IPC_CHANNELS.FILES_OPEN, trustedEvent, picked.files[0].grantId);
    assert.equal(openRes.ok, true);

    // 4. Trusted caller sets credential and receives ONLY masked status.
    const secretVal = 'sk-synthetic-ipc-secret-5555';
    const setRes = await ipcMain.invoke(SYSTEM_IPC_CHANNELS.CREDENTIALS_SET, trustedEvent, 'byok.apiKey', secretVal);
    assert.equal(setRes.configured, true);
    assert.equal(setRes.hint, '••••5555');
    assert.equal(JSON.stringify(setRes).includes(secretVal), false);

    const mig = await ipcMain.invoke(SYSTEM_IPC_CHANNELS.MIGRATION_STATUS, trustedEvent);
    assert.equal(mig.status, 'not_started');

    // 5. Built preload includes all SYSTEM_IPC_CHANNELS and keeps only require('electron').
    const preloadBuilt = fs.readFileSync(path.join(desktopRoot, 'dist', 'preload', 'index.cjs'), 'utf8');
    for (const ch of Object.values(SYSTEM_IPC_CHANNELS)) {
      assert.ok(preloadBuilt.includes(ch), `Missing system channel ${ch} in built preload`);
    }
    const requires = [...preloadBuilt.matchAll(/require\((['"])([^'"]+)\1\)/g)].map((m) => m[2]);
    assert.deepEqual(requires, ['electron']);
  } finally {
    handle.dispose();
    assert.equal(ipcMain.size(), 0);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
