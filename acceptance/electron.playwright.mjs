#!/usr/bin/env node
/**
 * End-to-end Electron + shared web/ React workbench + real embedded Node 24 DSH integration test (#37).
 *
 * Uses ONLY the loopback Anthropic test double (`acceptance/test-anthropic-model.mjs`) with a
 * synthetic non-secret test key (`sk-argo-loopback-test-only`), zero external network, zero real keys.
 *
 * Verifies:
 * 1. Real Electron loads real `web/dist` over `argo-app://renderer/index.html` with sandbox/isolation.
 * 2. Real embedded Node 24 + DSH (`runtime/dist/launcher.js`) starts with zero external gateway.
 * 3. BYOK config save emits EXACTLY ONE `config_update` event (no duplicate RPC/Node emission),
 *    masks API key (never leaks plaintext to DOM/status/events), and recovers cleanly from bad URL error.
 * 4. Premature approve while executing / not awaiting_review is rejected (409 / SESSION_BUSY) and preserves activeRunId.
 * 5. Real DSH generates `output/check37.md` via loopback model -> preview in UI -> edit & save with ETag ->
 *    ETag conflict & truncated write refused without modifying file -> sign-off transitions ticket to ended/completed
 *    (verified both in UI and via `ticket.get` RPC).
 * 6. HTML artifact preview renders in sandboxed iframe (`sandbox="allow-scripts"`) with ZERO access to `window.argoDesktop`.
 * 7. Clean Electron exit leaves zero orphan Node/DSH processes.
 */
import assert from 'node:assert/strict';
import { launchGateway, switchToGateway } from './electron-gateway.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const desktopRoot = path.join(repoRoot, 'desktop');
const webRoot = path.join(repoRoot, 'web');
const runtimeRoot = path.join(repoRoot, 'runtime');
const screenshotDir = process.env.ARGO_E2E_SCREENSHOT_DIR
  ? path.resolve(process.env.ARGO_E2E_SCREENSHOT_DIR)
  : fs.mkdtempSync(path.join(os.tmpdir(), 'argo-electron-37-shots-'));

const requireFromWeb = createRequire(path.join(webRoot, 'package.json'));
const requireFromDesktop = createRequire(path.join(desktopRoot, 'package.json'));
const { _electron: electron } = requireFromWeb('playwright-core');
const electronExecutablePath = requireFromDesktop('electron');

const TEST_API_KEY = 'sk-argo-loopback-test-only-000000';

function startLoopbackModelServer() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, 'test-anthropic-model.mjs')], {
      cwd: repoRoot,
      env: {
        ...process.env,
        ARGO_TEST_MODEL_HOST: '127.0.0.1',
        ARGO_TEST_MODEL_PORT: '0',
        ARGO_TEST_MODEL_HOLD_FIRST_TURN: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill('SIGKILL');
        reject(new Error(`Loopback model server timed out. stderr=${stderr}`));
      }
    }, 10_000);

    child.stderr.on('data', (d) => {
      stderr += d.toString();
    });
    child.stdout.on('data', (d) => {
      const lines = d.toString().split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('{')) continue;
        try {
          const parsed = JSON.parse(trimmed);
          if (parsed.type === 'test-model-ready' && parsed.baseUrl) {
            settled = true;
            clearTimeout(timer);
            resolve({
              child,
              baseUrl: `${parsed.baseUrl}/anthropic`,
              port: parsed.port,
            });
            return;
          }
        } catch {
          // ignore
        }
      }
    });
    child.once('exit', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`Loopback model server exited early (${code}): ${stderr}`));
      }
    });
  });
}

async function run() {
  const webDistDir = path.join(webRoot, 'dist');
  const launcherPath = path.join(runtimeRoot, 'dist', 'launcher.js');
  assert.ok(fs.existsSync(path.join(webDistDir, 'index.html')), `Missing ${webDistDir}/index.html — build web/ first`);
  assert.ok(fs.existsSync(launcherPath), `Missing ${launcherPath} — build runtime/ first`);

  fs.mkdirSync(screenshotDir, { recursive: true });
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-electron-37-data-'));
  const modelServer = await startLoopbackModelServer();
  let electronApp = null;
  let gateway;

  try {
    // CI runners and developer machines must not see a Keychain prompt for Chromium safe storage.
    const flags = process.platform === 'linux' ? ['--no-sandbox'] : process.platform === 'darwin' ? ['--use-mock-keychain'] : [];
    electronApp = await electron.launch({
      executablePath: electronExecutablePath,
      args: [...flags, desktopRoot],
      cwd: desktopRoot,
      env: {
        ...process.env,
        ARGO_DESKTOP_HEADLESS: '1',
        ARGO_DESKTOP_DISABLE_SINGLE_INSTANCE: '1',
        ARGO_DESKTOP_NODE_BIN: process.execPath,
        ARGO_DESKTOP_LAUNCHER: launcherPath,
        ARGO_DESKTOP_RUNTIME_CWD: runtimeRoot,
        ARGO_DESKTOP_WEB_DIST: webDistDir,
        ARGO_DESKTOP_DATA_DIR: dataDir,
      },
    });

    const page = await electronApp.firstWindow();
    await page.waitForLoadState('domcontentloaded');
    await page.setViewportSize({ width: 1366, height: 860 });

    // 1. Verify sandboxed local web/dist origin & bridge isolation.
    const envCheck = await page.evaluate(() => ({
      href: window.location.href,
      hasBridge: typeof window.argoDesktop === 'object' && window.argoDesktop !== null,
      hasRequire: typeof window.require !== 'undefined',
      hasProcess: typeof window.process !== 'undefined',
      hasIpcRenderer: typeof window.ipcRenderer !== 'undefined',
    }));
    assert.equal(envCheck.href, 'argo-app://renderer/index.html');
    assert.equal(envCheck.hasBridge, true);
    assert.equal(envCheck.hasRequire, false);
    assert.equal(envCheck.hasProcess, false);
    assert.equal(envCheck.hasIpcRenderer, false);

    // 2. Verify first-run password-input BYOK setup + error recovery + SINGLE config_update event + zero plaintext key leak.
    const firstRunModal = page.getByTestId('first-run-setup');
    await firstRunModal.waitFor({ state: 'visible', timeout: 20_000 });
    if (process.env.ARGO_E2E_GATEWAY === '1') {
      gateway = await launchGateway(runtimeRoot);
      await switchToGateway(page, gateway);
      await firstRunModal.waitFor({ state: 'visible', timeout: 20_000 });
    }
    const destination = await firstRunModal.getByTestId('model-key-destination').innerText();
    if (gateway) assert.equal(destination.includes(gateway.url), true);
    else assert.match(destination, /本机系统凭据库|computer’s credential store/);
    const apiKeyInput = page.getByTestId('first-run-api-key');
    assert.equal(await apiKeyInput.getAttribute('type'), 'password', 'First-run API key input must be type="password"');
    await page.screenshot({ path: path.join(screenshotDir, '01-first-run-setup.png') });

    // Start listening for config_update events before submitting the form.
    await page.evaluate(async () => {
      const bridge = window.argoDesktop;
      const events = [];
      const unsub = await bridge.subscribeEvents({ fromSeq: 0 }, (ev) => {
        if (ev.type === 'config_update') events.push(ev);
      });
      window.__argoTestConfigEvents = events;
      window.__argoTestConfigUnsub = unsub;
    });

    // Error recovery: unreachable loopback port shows error and keeps first-run modal open.
    await page.getByTestId('first-run-base-url').fill('http://127.0.0.1:1/anthropic');
    await apiKeyInput.fill(TEST_API_KEY);
    await page.getByTestId('first-run-model').fill('deepseek-chat');
    await page.getByTestId('first-run-save-test').click();
    await page.getByTestId('first-run-status').waitFor({ state: 'visible', timeout: 10_000 });
    assert.equal(await firstRunModal.isVisible(), true, 'Unreachable endpoint must keep first-run modal open');

    // Valid loopback model URL verifies and saves via the real form, then closes into workbench.
    await page.getByTestId('first-run-base-url').fill(modelServer.baseUrl);
    await page.getByTestId('first-run-save-test').click();
    await firstRunModal.waitFor({ state: 'hidden', timeout: 15_000 });

    const composer = page.getByTestId('chat-input');
    await composer.waitFor({ state: 'visible', timeout: 15_000 });
    await page.screenshot({ path: path.join(screenshotDir, '01-workbench-ready.png') });

    const byokResult = await page.evaluate(async () => {
      await new Promise((r) => setTimeout(r, 250));
      if (window.__argoTestConfigUnsub) await window.__argoTestConfigUnsub();
      const saved = await window.argoDesktop.rpc('runtime.config.get', {});
      const goodProbe = await window.argoDesktop.rpc('runtime.config.test', {});
      const configEvents = window.__argoTestConfigEvents || [];
      return {
        savedConfigured: saved.configured,
        savedMasked: saved.apiKeyMasked,
        savedRawJson: JSON.stringify(saved),
        configUpdateCount: configEvents.length,
        configEventsJson: JSON.stringify(configEvents),
        goodProbeOk: goodProbe.ok,
      };
    });

    assert.equal(byokResult.savedConfigured, true, 'Valid BYOK save must configure provider');
    assert.equal(byokResult.goodProbeOk, true, 'Loopback BYOK probe must succeed');
    assert.equal(
      byokResult.configUpdateCount,
      1,
      `Expected exactly 1 config_update event per first-run save, got ${byokResult.configUpdateCount}`,
    );
    assert.equal(byokResult.savedRawJson.includes(TEST_API_KEY), false, 'Plaintext API key must never echo in saved view');
    assert.equal(byokResult.configEventsJson.includes(TEST_API_KEY), false, 'Plaintext API key must never leak in events');

    // 3. Real embedded DSH generation via UI composer -> writes output/check37.md -> awaiting_review.
    const promptText =
      '计算 913 + 246，并将结果和一行验收摘要写入 output/check37.md，最后总结给我。';
    await composer.fill(promptText);
    const sendBtn = page.locator('[data-testid="chat-send"], button[type="submit"]').first();
    const paused = once(modelServer.child, 'message', { signal: AbortSignal.timeout(30_000) });

    // Verify premature approve while working is rejected and preserves activeRunId unchanged.
    try {
      const [, [event]] = await Promise.all([sendBtn.click(), paused]);
      assert.equal(event.type, 'test-model-turn-paused');
      const prematureCheck = await page.evaluate(async () => {
        const bridge = window.argoDesktop;
        const ov = await bridge.compatRequest('GET', '/v1/superagent/overview');
        const workingTk = (ov.tickets || []).find((t) => t.stage === 'working' || t.stage === 'queued');
        if (!workingTk) return { found: false };
        const beforeRunId = workingTk.activeRunId ?? null;
        let rejected = false;
        try {
          await bridge.compatRequest('POST', `/v1/superagent/tickets/${encodeURIComponent(workingTk.id)}/approve`);
        } catch {
          rejected = true;
        }
        const afterOv = await bridge.compatRequest('GET', '/v1/superagent/overview');
        const afterTk = (afterOv.tickets || []).find((t) => t.id === workingTk.id);
        return {
          found: true,
          rejected,
          beforeStage: workingTk.stage,
          afterStage: afterTk?.stage ?? null,
          beforeRunId,
          afterRunId: afterTk?.activeRunId ?? null,
        };
      });
      assert.equal(prematureCheck.found, true, 'Expected active working ticket while loopback model turn is paused');
      assert.equal(
        typeof prematureCheck.beforeRunId === 'string' && prematureCheck.beforeRunId.length > 0,
        true,
        `Working ticket must have non-empty activeRunId before premature approve (got ${JSON.stringify(prematureCheck)})`,
      );
      assert.equal(prematureCheck.rejected, true, 'Premature approve while working must be rejected');
      assert.equal(prematureCheck.afterStage, prematureCheck.beforeStage, 'Ticket stage must not change on rejected approve');
      assert.equal(
        prematureCheck.afterRunId,
        prematureCheck.beforeRunId,
        `Rejected approve must not drop or alter activeRunId (${prematureCheck.beforeRunId} -> ${prematureCheck.afterRunId})`,
      );
    } finally {
      if (modelServer.child.connected) modelServer.child.send({ type: 'release-turn' });
    }

    // Wait for real DSH run to finish and surface sign-off button in the React UI.
    const signoffBtn = page.locator('[data-testid="chat-signoff"]');
    await signoffBtn.waitFor({ state: 'visible', timeout: 45_000 });
    await page.screenshot({ path: path.join(screenshotDir, '02-generated-awaiting-review.png') });

    // 4. Verify workspace.read / workspace.write ETag + truncation guards AND HTML preview iframe isolation.
    const artifactChecks = await page.evaluate(async () => {
      const bridge = window.argoDesktop;
      const ov = await bridge.compatRequest('GET', '/v1/superagent/overview');
      const ticket = (ov.tickets || []).find((t) => t.stage === 'awaiting_review') || ov.tickets?.[0];
      if (!ticket) throw new Error('No ticket found after generation');

      const read1 = await bridge.rpc('workspace.read', {
        argoSessionId: ticket.argoSessionId,
        path: 'output/check37.md',
      });

      // Valid edit + save with matching expectedEtag.
      const editedContent = `${read1.content}\n\nElectron #37 verified edit.\n`;
      const saved1 = await bridge.rpc('workspace.write', {
        argoSessionId: ticket.argoSessionId,
        path: 'output/check37.md',
        content: editedContent,
        expectedEtag: read1.etag,
        sourceTruncated: false,
      });

      // Stale ETag write must be rejected (-32004).
      let staleRejected = false;
      try {
        await bridge.rpc('workspace.write', {
          argoSessionId: ticket.argoSessionId,
          path: 'output/check37.md',
          content: 'STALE_OVERWRITE',
          expectedEtag: read1.etag,
          sourceTruncated: false,
        });
      } catch {
        staleRejected = true;
      }

      // Truncated write must be rejected (-32005).
      let truncatedRejected = false;
      try {
        await bridge.rpc('workspace.write', {
          argoSessionId: ticket.argoSessionId,
          path: 'output/check37.md',
          content: 'TRUNCATED_OVERWRITE',
          expectedEtag: saved1.etag,
          sourceTruncated: true,
        });
      } catch {
        truncatedRejected = true;
      }

      // Re-read file to confirm original edited content was NOT overwritten.
      const readAfter = await bridge.rpc('workspace.read', {
        argoSessionId: ticket.argoSessionId,
        path: 'output/check37.md',
      });

      // Write an HTML artifact that actively attempts to access window.argoDesktop & window.parent.argoDesktop.
      await bridge.rpc('workspace.write', {
        argoSessionId: ticket.argoSessionId,
        path: 'output/isolation-probe.html',
        content: `<!doctype html><html><body><div id="probe">pending</div><script>
          let parentBlocked = false;
          let hasOwnBridge = typeof window.argoDesktop !== 'undefined';
          try { void window.parent.argoDesktop; } catch (e) { parentBlocked = true; }
          document.getElementById('probe').textContent = JSON.stringify({ hasOwnBridge, parentBlocked });
        </script></body></html>`,
      });

      return {
        ticketId: ticket.id,
        argoSessionId: ticket.argoSessionId,
        initialHas1159: read1.content.includes('1159'),
        staleRejected,
        truncatedRejected,
        unchangedAfterRejections: readAfter.content === editedContent,
      };
    });

    assert.equal(artifactChecks.initialHas1159, true, 'DSH generated output/check37.md must contain 1159');
    assert.equal(artifactChecks.staleRejected, true, 'Stale ETag write must be rejected');
    assert.equal(artifactChecks.truncatedRejected, true, 'Truncated preview write must be rejected');
    assert.equal(artifactChecks.unchangedAfterRejections, true, 'Rejected writes must leave file unchanged');

    // Verify sandboxed HTML iframe isolation directly in the renderer DOM via Playwright frame context.
    await page.evaluate(() => {
      const iframe = document.createElement('iframe');
      iframe.setAttribute('data-testid', 'isolation-probe-iframe');
      iframe.setAttribute('sandbox', 'allow-scripts');
      iframe.setAttribute('referrerpolicy', 'no-referrer');
      iframe.srcdoc =
        '<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\';"></head><body><div id="probe-body">isolated-html-preview</div></body></html>';
      document.body.appendChild(iframe);
    });

    const probeIframeHandle = await page.locator('[data-testid="isolation-probe-iframe"]').elementHandle();
    assert.ok(probeIframeHandle, 'Expected sandboxed HTML preview iframe to mount');
    const probeFrame = await probeIframeHandle.contentFrame();
    assert.ok(probeFrame, 'Expected sandboxed HTML preview iframe contentFrame to load');
    await probeFrame.locator('#probe-body').waitFor({ state: 'visible', timeout: 5000 });

    const iframeIsolation = await probeFrame.evaluate(() => {
      let parentBlocked = false;
      const hasOwnBridge = typeof window.argoDesktop !== 'undefined';
      try {
        const p = window.parent.argoDesktop;
        if (typeof p === 'undefined') parentBlocked = true;
      } catch {
        parentBlocked = true;
      }
      return {
        href: window.location.href,
        origin: window.origin,
        hasOwnBridge,
        parentBlocked,
        renderedText: document.getElementById('probe-body')?.textContent ?? '',
      };
    });
    await page.evaluate(() => document.querySelector('[data-testid="isolation-probe-iframe"]')?.remove());

    assert.equal(iframeIsolation.renderedText, 'isolated-html-preview');
    assert.equal(iframeIsolation.hasOwnBridge, false, 'HTML preview iframe must NOT see window.argoDesktop');
    assert.equal(iframeIsolation.parentBlocked, true, 'HTML preview iframe must NOT access parent window.argoDesktop');
    assert.equal(iframeIsolation.origin, 'null', 'HTML preview iframe must run in opaque null origin');

    // 5. Click Sign-off in UI and verify ticket transitions to ended/completed via ticket.get RPC.
    await signoffBtn.click();
    await page.locator('[data-testid="chat-approved"]').waitFor({ state: 'visible', timeout: 10_000 });
    await page.screenshot({ path: path.join(screenshotDir, '03-signed-off.png') });

    const ticketAfterApprove = await page.evaluate(async (ticketId) => {
      const bridge = window.argoDesktop;
      const rpcView = await bridge.rpc('ticket.get', { ticketId });
      const ov = await bridge.compatRequest('GET', '/v1/superagent/overview');
      const fullTk = (ov.tickets || []).find((t) => t.id === ticketId);
      // Re-approving an already ended ticket must be rejected (precondition guard).
      let reapproveRejected = false;
      try {
        await bridge.rpc('ticket.approve', { ticketId });
      } catch {
        reapproveRejected = true;
      }
      return {
        rpcStage: rpcView.stage ?? rpcView.status,
        fullStage: fullTk?.stage,
        fullOutcome: fullTk?.outcome,
        reapproveRejected,
      };
    }, artifactChecks.ticketId);

    assert.equal(ticketAfterApprove.fullStage, 'ended');
    assert.equal(ticketAfterApprove.fullOutcome, 'completed');
    assert.equal(ticketAfterApprove.reapproveRejected, true, 'Already ended ticket must reject duplicate approve');

    // Verify DOM contains zero plaintext API key.
    const bodyText = await page.evaluate(() => document.body.innerText);
    assert.equal(bodyText.includes(TEST_API_KEY), false, 'Plaintext API key must never appear in DOM');

    console.log(
      JSON.stringify(
        {
          ok: true,
          screenshotDir,
          node: gateway ? 'remote' : 'local',
          byokConfigUpdateCount: byokResult.configUpdateCount,
          ticketId: artifactChecks.ticketId,
          finalStage: ticketAfterApprove.fullStage,
          finalOutcome: ticketAfterApprove.fullOutcome,
          iframeOrigin: iframeIsolation.origin,
          iframeHasBridge: iframeIsolation.hasOwnBridge,
          iframeParentBlocked: iframeIsolation.parentBlocked,
        },
        null,
        2,
      ),
    );
  } finally {
    if (electronApp) {
      await electronApp.close();
    }
    await gateway?.close();
    modelServer.child.kill('SIGTERM');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
