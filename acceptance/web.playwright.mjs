#!/usr/bin/env node
/**
 * Dual-viewport Web UI Acceptance (Desktop 1366x840 aligned with macOS, Narrow 390x844 aligned with iOS).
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

async function runDesktop(browser) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 840 } });
  await context.addInitScript((url) => {
    window.localStorage.setItem('argo.dsh.url', url);
    window.localStorage.setItem('argo.language', 'zh');
  }, runtimeUrl);
  const page = await context.newPage();

  try {
    await page.goto(webUrl, { waitUntil: 'networkidle' });
    await connectIfNeeded(page);

    // 1. Verify clean local workspace (no fabricated demo org/people/help-demo labels)
    const bodyText = await page.locator('body').innerText();
    assert.ok(!bodyText.includes('远帆科技'), 'Desktop home must not show fabricated demo org 远帆科技');
    assert.ok(!bodyText.includes('林澄'), 'Desktop home must not show fabricated demo user 林澄');
    assert.ok(!bodyText.includes('切换演示身份'), 'Sidebar must not show 切换演示身份');
    assert.equal(await page.getByTestId('chat-send').isDisabled(), true, 'Empty send must be disabled');
    await page.screenshot({ path: path.join(outDir, 'desktop-home.png'), fullPage: false });

    // 2. Session A: send task writing output/9same.md -> 1159, verify auto-select output/9same.md (not MANIFEST.md)
    await page.getByTestId('chat-new-side-inline').click();
    await page.getByTestId('chat-input').fill('Compute 913+246 Save only the number to output/9same.md');
    await page.getByTestId('chat-send').click();

    const previewBody = page.getByTestId('artifact-preview-body');
    await previewBody.filter({ hasText: '1159' }).waitFor({ state: 'visible', timeout: 60_000 });
    const selectedFile = await page.locator('select').first().inputValue();
    assert.equal(selectedFile, 'output/9same.md', `Must auto-select output/9same.md, got: ${selectedFile}`);
    const previewTextA = await previewBody.innerText();
    assert.ok(previewTextA.includes('1159'), `Expected Session A preview to contain 1159, got: ${previewTextA}`);
    assert.ok(!previewTextA.includes('Manifest'), 'Must auto-select output deliverable instead of MANIFEST.md');
    await page.screenshot({ path: path.join(outDir, 'desktop-delivery-a.png') });

    // Sign off Session A
    await page.getByTestId('chat-signoff').click();
    await page.getByTestId('chat-approved').waitFor({ state: 'visible', timeout: 15_000 });
    await page.screenshot({ path: path.join(outDir, 'desktop-approved-a.png') });

    // 3. Session B: SAME filename output/9same.md with DIFFERENT content (400+223 = 623)
    await page.getByTestId('chat-new-side-inline').click();
    await page.getByTestId('chat-input').fill('Compute 400+223 Save only the number to output/9same.md');
    await page.getByTestId('chat-send').click();

    await previewBody.filter({ hasText: '623' }).waitFor({ state: 'visible', timeout: 60_000 });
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
  console.log(`[web-ui-acceptance] PASS (Desktop 1366x840 + Narrow 390x844). Screenshots: ${outDir}`);
} finally {
  await browser.close();
}
