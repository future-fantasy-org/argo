import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { ARGO_DESKTOP_RENDERER_ORIGIN, DesktopBridgeError, IPC_CHANNELS } from '../dist/shared/bridge.js';
import { registerDesktopIpcBridge } from '../dist/main/ipcBridge.js';
import { RuntimeSupervisor } from '../dist/main/runtimeSupervisor.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mockLauncher = path.join(__dirname, 'fixtures', 'mock-runtime.mjs');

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
  };
}

function createMockWebContents(id, url = `${ARGO_DESKTOP_RENDERER_ORIGIN}/index.html`) {
  const sent = [];
  const destroyListeners = [];
  let destroyed = false;
  const mainFrame = { url };
  return {
    id,
    mainFrame,
    sent,
    isDestroyed: () => destroyed,
    send(channel, payload) {
      sent.push({ channel, payload });
    },
    once(event, listener) {
      if (event === 'destroyed') destroyListeners.push(listener);
    },
    destroy() {
      destroyed = true;
      for (const fn of destroyListeners.splice(0)) fn();
    },
  };
}

test('IPC bridge rejects forged callers & disallowed methods, and shares one host across multiple windows', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-desktop-ipc-'));
  const supervisor = new RuntimeSupervisor({
    nodeBin: process.execPath,
    launcherPath: mockLauncher,
    runtimeCwd: __dirname,
    dataDir,
    handshakeTimeoutMs: 10_000,
    shutdownTimeoutMs: 3_000,
  });

  const ipcMain = createMockIpcMain();
  const win1 = createMockWebContents(1);
  const win2 = createMockWebContents(2);
  const windows = new Map([
    [1, win1],
    [2, win2],
  ]);
  const trustedIds = new Set([1, 2]);

  const bridge = registerDesktopIpcBridge({
    ipcMain,
    supervisor,
    trustedWebContentsIds: trustedIds,
    getWebContentsById: (id) => windows.get(id),
  });

  try {
    const evWin1 = { sender: win1, senderFrame: win1.mainFrame };
    const evWin2 = { sender: win2, senderFrame: win2.mainFrame };

    // 1. Forged / untrusted window is rejected on every IPC channel.
    const forgedWin = createMockWebContents(999);
    const evForged = { sender: forgedWin, senderFrame: forgedWin.mainFrame };
    for (const ch of [
      IPC_CHANNELS.RUNTIME_STATUS,
      IPC_CHANNELS.RUNTIME_HEALTH,
      IPC_CHANNELS.RUNTIME_RPC,
      IPC_CHANNELS.RUNTIME_EVENTS_SUBSCRIBE,
      IPC_CHANNELS.RUNTIME_EVENTS_UNSUBSCRIBE,
    ]) {
      await assert.rejects(
        () => ipcMain.invoke(ch, evForged, 'runtime.handshake', {}),
        (err) => err instanceof DesktopBridgeError && err.code === 'UNAUTHORIZED_CALLER'
      );
    }

    // 2. Subframe (e.g., sandboxed artifact preview iframe) inside trusted window is rejected.
    const iframeEv = { sender: win1, senderFrame: { url: `${ARGO_DESKTOP_RENDERER_ORIGIN}/artifact.html` } };
    await assert.rejects(
      () => ipcMain.invoke(IPC_CHANNELS.RUNTIME_HEALTH, iframeEv),
      (err) => err instanceof DesktopBridgeError && err.code === 'UNAUTHORIZED_CALLER'
    );

    // 3. Disallowed RPC method is rejected.
    await assert.rejects(
      () => ipcMain.invoke(IPC_CHANNELS.RUNTIME_RPC, evWin1, 'shell.exec', { cmd: 'whoami' }),
      (err) => err instanceof DesktopBridgeError && err.code === 'METHOD_FORBIDDEN'
    );

    // 4. Both trusted windows call health & subscribe -> single runtime host (spawnCount === 1).
    const [h1, h2] = await Promise.all([
      ipcMain.invoke(IPC_CHANNELS.RUNTIME_HEALTH, evWin1),
      ipcMain.invoke(IPC_CHANNELS.RUNTIME_HEALTH, evWin2),
    ]);
    assert.equal(h1.ok, true);
    assert.equal(h2.ok, true);
    assert.equal(supervisor.getSpawnCount(), 1);

    const sub1 = await ipcMain.invoke(IPC_CHANNELS.RUNTIME_EVENTS_SUBSCRIBE, evWin1, { fromSeq: 0 });
    const sub2 = await ipcMain.invoke(IPC_CHANNELS.RUNTIME_EVENTS_SUBSCRIBE, evWin2, { fromSeq: 0 });
    assert.equal(supervisor.getActiveSubscriptionCount(), 2);

    await ipcMain.invoke(IPC_CHANNELS.RUNTIME_RPC, evWin1, 'pool.echo', { value: 'multi-window' });
    await new Promise((r) => setTimeout(r, 250));

    assert.ok(win1.sent.some((m) => m.channel === IPC_CHANNELS.RUNTIME_EVENT_PUSH));
    assert.ok(win2.sent.some((m) => m.channel === IPC_CHANNELS.RUNTIME_EVENT_PUSH));

    // 5. Window 1 closes -> its subscription is automatically cleaned up, Window 2 keeps receiving.
    trustedIds.delete(1);
    win1.destroy();
    assert.equal(supervisor.getActiveSubscriptionCount(), 1);

    // 6. Window 2 explicitly unsubscribes -> active subscriptions drops to 0.
    const unsubRes = await ipcMain.invoke(IPC_CHANNELS.RUNTIME_EVENTS_UNSUBSCRIBE, evWin2, sub2.subscriptionId);
    assert.equal(unsubRes.ok, true);
    assert.equal(supervisor.getActiveSubscriptionCount(), 0);

    // Unsubscribing an already removed sub1 from win2 is safely rejected/false.
    const crossUnsub = await ipcMain.invoke(IPC_CHANNELS.RUNTIME_EVENTS_UNSUBSCRIBE, evWin2, sub1.subscriptionId);
    assert.equal(crossUnsub.ok, false);
  } finally {
    bridge.dispose();
    await supervisor.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
