import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';

// Use a second real host with its own home and credentials. Its private handshake never goes to CI output.
export async function launchGateway(runtimeRoot) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-e2e-node-'));
  const token = randomUUID();
  const child = spawn(process.execPath, [path.join(runtimeRoot, 'dist', 'launcher.js')], {
    cwd: runtimeRoot,
    env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
      HOME: root, USERPROFILE: root, DSH_HOME: path.join(root, 'dsh'),
      ARGO_RUNTIME_DATA_DIR: path.join(root, 'data'), ARGO_RUNTIME_HOST: '127.0.0.1',
      ARGO_RUNTIME_PORT: '0', ARGO_RUNTIME_TOKEN: token,
    },
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const close = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      if (process.platform === 'win32') {
        spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true });
      } else child.kill('SIGTERM');
      const guard = setTimeout(() => child.kill('SIGKILL'), 5000);
      await exited.finally(() => clearTimeout(guard));
    }
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  };
  try {
    const lines = createInterface({ input: child.stdout, signal: AbortSignal.timeout(30_000) });
    for await (const line of lines) {
      if (!line.startsWith('{')) continue;
      let ready;
      try { ready = JSON.parse(line); } catch { continue; }
      if (ready.type !== 'argo-runtime-ready' || !ready.port) continue;
      child.stdout.resume();
      return { url: 'http://127.0.0.1:' + ready.port, token, close };
    }
    throw new Error('The second DSH node did not become ready');
  } catch (error) {
    await close();
    throw error;
  }
}

export async function switchToGateway(page, gateway) {
  const nodes = page.getByTestId('desktop-nodes');
  await nodes.locator('summary').click();
  await nodes.locator('input').first().fill('Remote QA');
  await nodes.locator('input[type=url]').fill(gateway.url);
  await nodes.locator('input[type=password]').fill(gateway.token);
  await nodes.locator('details button').click();
  await nodes.getByText('Remote QA', { exact: true }).waitFor({ timeout: 15_000 });
  assert.equal(await nodes.locator('input[type=password]').inputValue(), '');
  page.once('dialog', dialog => dialog.accept());
  await nodes.getByRole('button', { name: /切换|Switch/ }).click();
  await page.waitForFunction(async () => {
    const status = await window.argoDesktop.getHostStatus();
    return status.state === 'ready' && status.node?.kind === 'remote';
  }, undefined, { timeout: 20_000 });
  await nodes.getByText('Remote QA', { exact: true }).waitFor({ timeout: 15_000 });
  await page.waitForFunction(url => {
    const notice = document.querySelector('[data-testid="model-key-destination"]');
    return notice?.textContent?.includes(url);
  }, gateway.url, { timeout: 15_000 });
  const leaked = await page.evaluate(async token => {
    const listed = await window.argoDesktop.listNodes();
    return JSON.stringify([listed, localStorage, sessionStorage]).includes(token);
  }, gateway.token);
  assert.equal(leaked, false, 'The remote token must stay out of the node view and browser storage');
}
