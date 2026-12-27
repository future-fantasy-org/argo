#!/usr/bin/env node
/**
 * Dual-viewport Web UI Acceptance:
 * - Desktop (1280x650, 1366x768, 1440x900 aligned with macOS)
 * - Narrow mobile (390x844 aligned with iOS)
 *
 * Env:
 *   ARGO_WEB_URL      - default http://127.0.0.1:4173
 *   ARGO_RUNTIME_URL  - default http://127.0.0.1:14310 (test fixture in CI, or real DSH locally)
 *   ARGO_OUT_DIR      - default output/web
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

async function loadChromium() {
  try {
    return { chromium: (await import('playwright')).chromium, isCore: false };
  } catch {
    const req = createRequire(new URL('../web/package.json', import.meta.url));
    return { chromium: req('playwright-core').chromium, isCore: true };
  }
}

const webUrl = process.env.ARGO_WEB_URL || 'http://127.0.0.1:4173';
const runtimeUrl = process.env.ARGO_RUNTIME_URL || 'http://127.0.0.1:14310';
const outDir = path.resolve(process.env.ARGO_OUT_DIR || 'output/web');
fs.mkdirSync(outDir, { recursive: true });

async function connectIfNeeded(page) {
  const endpoint = page.getByTestId('runtime-endpoint');
  if (await endpoint.isVisible({ timeout: 3000 }).catch(() => false)) {
    await endpoint.fill(runtimeUrl);
    await page.getByTestId('runtime-connect').click();
  }
  await page.getByTestId('chat-input').waitFor({ state: 'visible', timeout: 20_000 });
}

async function assertDesktopLayoutBounds(page, label) {
  const check = await page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const docOverflowX = document.documentElement.scrollWidth - vw;
    const docOverflowY = document.documentElement.scrollHeight - vh;
    const rectOf = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
    };
    return {
      vw,
      vh,
      docOverflowX,
      docOverflowY,
      sidebar: rectOf('.agent-side'),
      chatSidebar: rectOf('[data-testid="chat-sidebar"]'),
      starboat: rectOf('[data-testid="open-voyage"]'),
      input: rectOf('[data-testid="chat-input"]'),
      send: rectOf('[data-testid="chat-send"]'),
    };
  });

  assert.ok(check.docOverflowX <= 2, `[${label}] horizontal overflow: ${check.docOverflowX}px`);
  assert.ok(check.docOverflowY <= 2, `[${label}] vertical overflow: ${check.docOverflowY}px`);
  assert.ok(check.input && check.send && check.starboat, `[${label}] missing core workbench controls: ${JSON.stringify(check)}`);
  assert.ok(
    check.input.top >= 0 && check.input.bottom <= check.vh && check.input.right <= check.vw,
    `[${label}] chat-input clipped outside ${check.vw}x${check.vh}: ${JSON.stringify(check.input)}`,
  );
  assert.ok(
    check.send.top >= 0 && check.send.bottom <= check.vh && check.send.right <= check.vw,
    `[${label}] chat-send clipped outside ${check.vw}x${check.vh}: ${JSON.stringify(check.send)}`,
  );
  assert.ok(
    check.starboat.top >= 0 && check.starboat.bottom <= check.vh && check.starboat.right <= check.vw,
    `[${label}] starboat trigger clipped: ${JSON.stringify(check.starboat)}`,
  );
  return check;
}

async function runDesktop(browser) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await context.addInitScript((url) => {
    window.localStorage.setItem('argo.dsh.url', url);
    window.localStorage.setItem('argo.language', 'zh');
  }, runtimeUrl);
  const page = await context.newPage();

  try {
    await page.goto(webUrl, { waitUntil: 'networkidle' });
    await connectIfNeeded(page);

    // 1. Verify clean local workspace + macOS-aligned shell & empty state (no default empty canvas)
    const bodyText = await page.locator('body').innerText();
    assert.ok(!bodyText.includes('远帆科技'), 'Desktop home must not show fabricated demo org 远帆科技');
    assert.ok(!bodyText.includes('林澄'), 'Desktop home must not show fabricated demo user 林澄');
    assert.ok(!bodyText.includes('切换演示身份'), 'Sidebar must not show 切换演示身份');
    assert.ok(!bodyText.includes('执行全景'), 'Sidebar must not show standalone 执行全景 nav item');
    assert.equal(await page.getByTestId('chat-send').isDisabled(), true, 'Empty send must be disabled');
    assert.equal(await page.getByTestId('artifact-canvas').count(), 0, 'Empty preview canvas must stay closed by default');
    await page.getByTestId('chat-empty-state').waitFor({ state: 'visible', timeout: 10_000 });
    await page.getByTestId('chat-suggestion-1').waitFor({ state: 'visible', timeout: 5_000 });

    const bounds1366 = await assertDesktopLayoutBounds(page, '1366x768');
    assert.ok(bounds1366.sidebar && bounds1366.sidebar.width >= 220 && bounds1366.sidebar.width <= 240, `Sidebar width unexpected: ${bounds1366.sidebar?.width}`);
    assert.ok(bounds1366.chatSidebar && bounds1366.chatSidebar.width >= 210 && bounds1366.chatSidebar.width <= 232, `Chat sidebar width unexpected: ${bounds1366.chatSidebar?.width}`);
    await page.screenshot({ path: path.join(outDir, 'desktop-home.png'), fullPage: false });

    // Check 1324x614 (RDP app size), 1280x650, and 1440x900 viewport bounds without clipping
    await page.setViewportSize({ width: 1324, height: 614 });
    await page.waitForTimeout(150);
    await assertDesktopLayoutBounds(page, '1324x614');

    await page.setViewportSize({ width: 1280, height: 650 });
    await page.waitForTimeout(150);
    await assertDesktopLayoutBounds(page, '1280x650');
    await page.screenshot({ path: path.join(outDir, 'desktop-1280x650.png'), fullPage: false });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(150);
    await assertDesktopLayoutBounds(page, '1440x900');

    await page.setViewportSize({ width: 1366, height: 768 });
    await page.waitForTimeout(150);

    // 2. Verify Shift+Enter newline + per-session draft isolation (Main chat <-> New Side chat)
    const input = page.getByTestId('chat-input');
    await input.click();
    await input.fill('Main draft line 1');
    await input.press('Shift+Enter');
    await input.type('Main draft line 2');
    const mainDraftVal = await input.inputValue();
    assert.ok(mainDraftVal.includes('\n'), `Shift+Enter must insert newline, got: ${JSON.stringify(mainDraftVal)}`);
    assert.equal(await page.getByTestId('chat-send').isDisabled(), false, 'Send must be enabled with non-empty draft');

    await page.getByTestId('chat-new-side-btn').click();
    assert.equal(await input.inputValue(), '', 'Main chat draft must not leak into new Side chat');
    assert.equal(await page.getByTestId('chat-send').isDisabled(), true, 'Send must be disabled on empty new Side chat');
    await input.fill('Isolated side draft');

    await page.getByTestId('chat-main').click();
    assert.equal(await input.inputValue(), mainDraftVal, 'Main chat draft must persist when switching back');
    await page.screenshot({ path: path.join(outDir, 'desktop-draft-isolation.png'), fullPage: false });

    // 3. Session A: send via Enter, verify deliverable card (never MANIFEST.md), click to open preview, close to return to chat
    await page.getByTestId('chat-new-side-btn').click();
    await input.fill('Compute 913+246 Save only the number to output/9same.md');
    await input.press('Enter');

    const deliverableA = page.getByTestId('deliverable-card').filter({ hasText: '9same.md' }).first();
    await deliverableA.waitFor({ state: 'visible', timeout: 60_000 });
    const manifestCards = await page.getByTestId('deliverable-card').filter({ hasText: 'MANIFEST.md' }).count();
    assert.equal(manifestCards, 0, 'MANIFEST.md must never appear as a deliverable card');

    await deliverableA.click();
    const previewBody = page.getByTestId('artifact-preview-body');
    await previewBody.filter({ hasText: '1159' }).waitFor({ state: 'visible', timeout: 15_000 });
    const selectedFile = await page.getByTestId('artifact-select').inputValue();
    assert.equal(selectedFile, 'output/9same.md', `Must select output/9same.md, got: ${selectedFile}`);
    const selectOptionsText = await page.getByTestId('artifact-select').innerText();
    assert.ok(!selectOptionsText.includes('MANIFEST.md'), 'Artifact selector must never list MANIFEST.md');
    await page.screenshot({ path: path.join(outDir, 'desktop-delivery-a.png') });

    // Close preview canvas and verify chat stays usable
    await page.getByTestId('sheet-done').click();
    assert.equal(await page.getByTestId('artifact-canvas').count(), 0, 'Closing canvas must hide preview pane');
    await assertDesktopLayoutBounds(page, '1366x768-after-close-canvas');

    // Sign off Session A
    await page.getByTestId('chat-signoff').click();
    await page.getByTestId('chat-approved').waitFor({ state: 'visible', timeout: 15_000 });
    await page.screenshot({ path: path.join(outDir, 'desktop-approved-a.png') });

    // 4. Session B: SAME filename output/9same.md with DIFFERENT content (400+223 = 623)
    await page.getByTestId('chat-new-side-btn').click();
    await input.fill('Compute 400+223 Save only the number to output/9same.md');
    await page.getByTestId('chat-send').click();

    const deliverableB = page.getByTestId('deliverable-card').filter({ hasText: '9same.md' }).first();
    await deliverableB.waitFor({ state: 'visible', timeout: 60_000 });
    await deliverableB.click();
    await previewBody.filter({ hasText: '623' }).waitFor({ state: 'visible', timeout: 15_000 });
    const previewTextB = await previewBody.innerText();
    assert.ok(previewTextB.includes('623'), `Expected Session B preview to contain 623, got: ${previewTextB}`);
    assert.ok(!previewTextB.includes('1159'), 'Session B preview must NOT leak Session A body (1159)');
    await page.screenshot({ path: path.join(outDir, 'desktop-delivery-b-same-filename.png') });
  } finally {
    await context.close();
  }
}

async function runNarrow(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript((url) => {
    window.localStorage.setItem('argo.dsh.url', url);
    window.localStorage.setItem('argo.language', 'zh');
  }, runtimeUrl);
  const page = await context.newPage();

  try {
    await page.goto(webUrl, { waitUntil: 'networkidle' });
    await connectIfNeeded(page);

    // Narrow home aligned with iOS: single header bar, stacked Goals & Ideas cards, composer fully in viewport
    await page.getByTestId('chat-new-side').click();
    await page.getByTestId('starter-goals').waitFor({ state: 'visible', timeout: 10_000 });
    await page.getByTestId('starter-ideas').waitFor({ state: 'visible', timeout: 10_000 });

    const layoutCheck = await page.evaluate(() => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const narrowTopCount = document.querySelectorAll('.narrow-top').length;
      const cards = ['starter-goals', 'starter-ideas'].map((id) => {
        const el = document.querySelector(`[data-testid="${id}"]`);
        const title = el?.querySelector('[data-testid="starter-title"]');
        const sub = el?.querySelector('[data-testid="starter-sub"]');
        const r = el.getBoundingClientRect();
        const tr = title.getBoundingClientRect();
        const sr = sub.getBoundingClientRect();
        return {
          id,
          left: r.left,
          right: r.right,
          overflowX: el.scrollWidth - el.clientWidth,
          titleBottom: tr.bottom,
          subTop: sr.top,
          titleOverflowX: title.scrollWidth - title.clientWidth,
          subOverflowX: sub.scrollWidth - sub.clientWidth,
        };
      });
      const inputRect = document.querySelector('[data-testid="chat-input"]').getBoundingClientRect();
      const sendRect = document.querySelector('[data-testid="chat-send"]').getBoundingClientRect();
      return {
        vw,
        vh,
        docOverflowX: document.documentElement.scrollWidth - vw,
        narrowTopCount,
        cards,
        inputRect: { top: inputRect.top, bottom: inputRect.bottom, left: inputRect.left, right: inputRect.right },
        sendRect: { top: sendRect.top, bottom: sendRect.bottom, left: sendRect.left, right: sendRect.right },
      };
    });

    assert.equal(layoutCheck.narrowTopCount, 0, 'Narrow home must not stack desktop .narrow-top header');
    assert.ok(layoutCheck.docOverflowX <= 2, `Narrow viewport horizontal overflow: ${layoutCheck.docOverflowX}px`);
    for (const c of layoutCheck.cards) {
      assert.ok(c.left >= 0 && c.right <= layoutCheck.vw, `${c.id} clipped horizontally: [${c.left}, ${c.right}] vs ${layoutCheck.vw}`);
      assert.ok(c.overflowX <= 1 && c.titleOverflowX <= 1 && c.subOverflowX <= 1, `${c.id} has internal text overflow: ${JSON.stringify(c)}`);
      assert.ok(c.titleBottom <= c.subTop + 2, `${c.id} title & subtitle must stack vertically, not side-by-side: ${JSON.stringify(c)}`);
    }
    assert.ok(
      layoutCheck.inputRect.top >= 0 && layoutCheck.inputRect.bottom <= layoutCheck.vh &&
      layoutCheck.sendRect.top >= 0 && layoutCheck.sendRect.bottom <= layoutCheck.vh &&
      layoutCheck.sendRect.right <= layoutCheck.vw,
      `Composer must be fully visible inside 390x844 viewport: ${JSON.stringify({ input: layoutCheck.inputRect, send: layoutCheck.sendRect })}`,
    );
    await page.screenshot({ path: path.join(outDir, 'narrow-home.png') });

    // Send task and open full-screen preview sheet
    await page.getByTestId('chat-input').fill('Compute 913+246 Save only the number to output/9m.md');
    await page.getByTestId('chat-send').click();

    const deliverableBtn = page.getByRole('button', { name: /9m\.md/ });
    await deliverableBtn.waitFor({ state: 'visible', timeout: 60_000 });
    await page.screenshot({ path: path.join(outDir, 'narrow-delivery.png') });

    await deliverableBtn.click();
    const previewBody = page.getByTestId('artifact-preview-body');
    await previewBody.filter({ hasText: '1159' }).waitFor({ state: 'visible', timeout: 15_000 });
    const doneRect = await page.getByTestId('sheet-done').boundingBox();
    assert.ok(doneRect && doneRect.height <= 44 && doneRect.x + doneRect.width <= 390, `Preview sheet-done button wrapped or clipped: ${JSON.stringify(doneRect)}`);
    await page.screenshot({ path: path.join(outDir, 'narrow-preview.png') });

    // Close preview sheet and sign off
    await page.getByTestId('sheet-done').click();
    await page.getByTestId('chat-signoff').click();
    await page.getByTestId('chat-approved').waitFor({ state: 'visible', timeout: 15_000 });
    await page.screenshot({ path: path.join(outDir, 'narrow-approved.png') });
  } finally {
    await context.close();
  }
}

const { chromium, isCore } = await loadChromium();
const browser = await chromium.launch(isCore ? { channel: 'chrome', headless: true } : { headless: true });
try {
  await runDesktop(browser);
  await runNarrow(browser);
  console.log(`[web-ui-acceptance] PASS (Desktop 1280x650 + 1366x768 + 1440x900 + Narrow 390x844). Screenshots: ${outDir}`);
} finally {
  await browser.close();
}
