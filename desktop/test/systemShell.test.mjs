import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildAppMenuTemplate,
  DEFAULT_QUICK_PANEL_SHORTCUT,
  DesktopSystemShell,
  normalizeShortcutAccelerator,
} from '../dist/main/systemShell.js';

function createShellMocks(options = {}) {
  const registeredShortcuts = new Map();
  let trayDestroyed = false;
  let templateImageSet = false;
  let lastTooltip = '';
  let lastTrayMenu = null;
  let lastAppMenu = null;
  const trayListeners = new Map();

  const menu = {
    buildFromTemplate(template) {
      return { template };
    },
    setApplicationMenu(m) {
      lastAppMenu = m;
    },
  };

  const nativeImage = {
    createFromDataURL(_url) {
      return {
        setTemplateImage(val) {
          templateImageSet = Boolean(val);
        },
        isEmpty: () => false,
      };
    },
  };

  const createTray = () => ({
    setToolTip(tip) {
      lastTooltip = tip;
    },
    setContextMenu(m) {
      lastTrayMenu = m;
    },
    on(event, listener) {
      trayListeners.set(event, listener);
    },
    destroy() {
      trayDestroyed = true;
    },
    isDestroyed: () => trayDestroyed,
  });

  const globalShortcut = {
    register(accel, cb) {
      if (options.rejectShortcut) return false;
      registeredShortcuts.set(accel, cb);
      return true;
    },
    unregister(accel) {
      registeredShortcuts.delete(accel);
    },
    isRegistered(accel) {
      return registeredShortcuts.has(accel);
    },
  };

  return {
    menu,
    nativeImage,
    createTray,
    globalShortcut,
    registeredShortcuts,
    trayListeners,
    getState: () => ({
      trayDestroyed,
      templateImageSet,
      lastTooltip,
      lastTrayMenu,
      lastAppMenu,
    }),
  };
}

test('buildAppMenuTemplate produces platform-appropriate macOS and Windows menus with Edit and QuickPanel', () => {
  const noop = () => {};
  const actions = {
    onToggleQuickPanel: noop,
    onFocusPrimaryWindow: noop,
    onCreateNewWindow: noop,
    onQuit: noop,
  };

  const macMenu = buildAppMenuTemplate({
    platform: 'darwin',
    isDev: false,
    shortcutAccelerator: DEFAULT_QUICK_PANEL_SHORTCUT,
    actions,
  });
  assert.equal(macMenu[0]?.label, 'Argo');
  assert.ok(macMenu.some((item) => item.role === 'editMenu'));
  assert.ok(macMenu.some((item) => item.role === 'windowMenu'));

  const winMenu = buildAppMenuTemplate({
    platform: 'win32',
    isDev: false,
    shortcutAccelerator: DEFAULT_QUICK_PANEL_SHORTCUT,
    actions,
  });
  assert.equal(winMenu[0]?.label, 'File');
  assert.ok(winMenu.some((item) => item.role === 'editMenu'));
  assert.equal(normalizeShortcutAccelerator('none'), null);
  assert.equal(normalizeShortcutAccelerator('Alt+Shift+A'), 'Alt+Shift+A');
  assert.equal(normalizeShortcutAccelerator('bad shortcut!'), null);
});

test('DesktopSystemShell installs menu, tray, globalShortcut, updates runtime status, and tears down cleanly', () => {
  const mocks = createShellMocks();
  const calls = [];
  const shell = new DesktopSystemShell({
    platform: 'darwin',
    isDev: false,
    headless: false,
    menu: mocks.menu,
    createTray: mocks.createTray,
    nativeImage: mocks.nativeImage,
    globalShortcut: mocks.globalShortcut,
    actions: {
      onToggleQuickPanel: () => calls.push('toggle'),
      onFocusPrimaryWindow: () => calls.push('focus'),
      onCreateNewWindow: () => calls.push('new-window'),
      onQuit: () => calls.push('quit'),
    },
  });

  const status = shell.initialize(null);
  assert.equal(status.menuInstalled, true);
  assert.equal(status.trayCreated, true);
  assert.equal(status.shortcutRegistered, true);
  assert.equal(status.shortcutAccelerator, DEFAULT_QUICK_PANEL_SHORTCUT);
  assert.equal(mocks.getState().templateImageSet, true);

  // Trigger registered global shortcut callback.
  const cb = mocks.registeredShortcuts.get(DEFAULT_QUICK_PANEL_SHORTCUT);
  assert.equal(typeof cb, 'function');
  cb();
  assert.deepEqual(calls, ['toggle']);

  // Update runtime status -> tray tooltip & menu reflect ready state.
  shell.updateRuntimeStatus({
    state: 'ready',
    protocolVersion: '1.0',
    hostProfile: 'node',
    dshVersion: '0.3.0',
    runtimeMode: 'superagent',
    restartCount: 0,
    lastSeq: 4,
    lastError: null,
  });
  assert.match(mocks.getState().lastTooltip, /Runtime: Ready/);

  // Dispose unregisters shortcut and destroys tray idempotently.
  shell.dispose();
  shell.dispose();
  assert.equal(mocks.registeredShortcuts.size, 0);
  assert.equal(mocks.getState().trayDestroyed, true);
  assert.equal(shell.getStatus().trayCreated, false);
  assert.equal(shell.getStatus().shortcutRegistered, false);
});

test('DesktopSystemShell handles Windows tray click and globalShortcut conflict gracefully', () => {
  const mocks = createShellMocks({ rejectShortcut: true });
  const calls = [];
  const shell = new DesktopSystemShell({
    platform: 'win32',
    isDev: false,
    headless: false,
    menu: mocks.menu,
    createTray: mocks.createTray,
    nativeImage: mocks.nativeImage,
    globalShortcut: mocks.globalShortcut,
    actions: {
      onToggleQuickPanel: () => calls.push('toggle'),
      onFocusPrimaryWindow: () => calls.push('focus'),
      onCreateNewWindow: () => calls.push('new-window'),
      onQuit: () => calls.push('quit'),
    },
  });

  const status = shell.initialize(null);
  assert.equal(status.trayCreated, true);
  assert.equal(status.shortcutRegistered, false);
  assert.ok(status.shortcutError);

  mocks.trayListeners.get('click')?.();
  mocks.trayListeners.get('double-click')?.();
  assert.deepEqual(calls, ['focus', 'toggle']);

  shell.dispose();
  assert.equal(mocks.getState().trayDestroyed, true);
});
