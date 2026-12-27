import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(desktopRoot, '..');
const mockLauncher = path.join(__dirname, 'fixtures', 'mock-runtime.mjs');

const require = createRequire(import.meta.url);
const electronBin = require('electron');

function isProcessAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code !== 'ESRCH';
  }
}

// CI runners and developer machines must not see a Keychain prompt for Chromium safe storage.
function electronLaunchArgs() {
  const flags = [];
  if (process.platform === 'linux') flags.push('--no-sandbox');
  if (process.platform === 'darwin') flags.push('--use-mock-keychain');
  return [...flags, desktopRoot];
}

test('Electron loads local web/dist with sandbox/isolation, shares single host across windows, and exits cleanly', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-electron-smoke-'));
  let webDistDir = path.join(repoRoot, 'web', 'dist');
  let tempWebDir = null;

  if (!fs.existsSync(path.join(webDistDir, 'index.html'))) {
    tempWebDir = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-web-dist-smoke-'));
    fs.writeFileSync(
      path.join(tempWebDir, 'index.html'),
      '<!doctype html><html><head><meta charset="utf-8"><title>Argo Smoke</title></head><body><div id="root">ok</div></body></html>',
      'utf8'
    );
    webDistDir = tempWebDir;
  }

  try {
    const args = electronLaunchArgs();
    const child = spawn(electronBin, args, {
      cwd: desktopRoot,
      env: {
        ...process.env,
        ARGO_DESKTOP_HEADLESS: '1',
        ARGO_DESKTOP_SMOKE_MODE: '1',
        ARGO_DESKTOP_DISABLE_SINGLE_INSTANCE: '1',
        ARGO_DESKTOP_NODE_BIN: process.execPath,
        ARGO_DESKTOP_LAUNCHER: mockLauncher,
        ARGO_DESKTOP_RUNTIME_CWD: __dirname,
        ARGO_DESKTOP_WEB_DIST: webDistDir,
        ARGO_DESKTOP_DATA_DIR: dataDir,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });

    const exitCode = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new Error(`Electron smoke test timed out.\nstdout:\n${stdout}\nstderr:\n${stderr}`));
      }, 30_000);
      child.once('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.once('exit', (code) => {
        clearTimeout(timer);
        resolve(code ?? 1);
      });
    });

    assert.equal(exitCode, 0, `Electron exited with code ${exitCode}.\nstdout:\n${stdout}\nstderr:\n${stderr}`);

    const resultLine = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l.startsWith('{"type":"argo-desktop-smoke-result"'));

    assert.ok(resultLine, `Missing smoke result line in stdout.\nstdout:\n${stdout}\nstderr:\n${stderr}`);
    const report = JSON.parse(resultLine);

    // Multi-window single host guarantee (primary + secondary + independent QuickPanel).
    assert.ok(typeof report.firstPid === 'number' && report.firstPid > 0);
    assert.equal(report.secondPid, report.firstPid, 'Second window must reuse the same runtime PID');
    assert.equal(report.quickPanelPid, report.firstPid, 'QuickPanel window must reuse the same runtime PID');
    assert.equal(report.firstSpawnCount, 1);
    assert.equal(report.secondSpawnCount, 1);
    assert.equal(report.quickPanelSpawnCount, 1);
    assert.equal(report.secondWindowHealthOk, true);

    // QuickPanel independent window verification.
    assert.equal(report.quickPanelProbe.locationHref, 'argo-app://renderer/index.html?window=quick-panel');
    assert.equal(report.quickPanelProbe.hasSystemBridge, true);
    assert.equal(report.quickPanelProbe.healthOk, true);

    // Renderer isolation & local asset origin checks.
    const probe = report.rendererProbe;
    assert.equal(probe.locationHref, 'argo-app://renderer/index.html');
    assert.equal(probe.hasBridge, true);
    assert.equal(probe.hasSystemBridge, true);
    assert.equal(probe.hasNodeRequire, false, 'window.require must not exist in sandboxed renderer');
    assert.equal(probe.hasNodeProcess, false, 'window.process must not exist in sandboxed renderer');
    assert.equal(probe.hasIpcRenderer, false, 'window.ipcRenderer must not be exposed directly');

    // Restricted system integration bridge checks.
    assert.equal(probe.systemCapabilities.quickPanel.supported, true);
    assert.equal(probe.systemCapabilities.nativeFiles.grantScoped, true);
    assert.equal(probe.systemCapabilities.shell.menuInstalled, true);
    assert.equal(probe.migrationStatus.status, 'not_started');
    assert.equal(probe.credentialSlotCount, 5);
    assert.equal(probe.forgedOpenRejected, true, 'Forged file grantId must be rejected over IPC');

    // Typed bridge health, RPC, event stream, and unsubscribe.
    assert.equal(probe.status.state, 'ready');
    assert.equal(probe.health.ok, true);
    assert.equal('token' in probe.health, false, 'Health response must not leak runtime token');
    assert.equal(probe.rpcResp.protocolVersion, '1.0');
    assert.ok(probe.receivedCount >= 1, 'Expected live events through preload bridge');
    assert.equal(probe.receivedCount, probe.countAfterUnsub, 'Unsubscribe must stop further event delivery');

    // Zero residual runtime process after Electron exits.
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(isProcessAlive(report.firstPid), false, `Runtime process ${report.firstPid} leaked after Electron quit`);
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
    if (tempWebDir) fs.rmSync(tempWebDir, { recursive: true, force: true });
  }
});
