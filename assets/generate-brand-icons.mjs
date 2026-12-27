#!/usr/bin/env node
/**
 * Reproducible brand icon generator from the single source of truth:
 *   assets/argo-starboat.svg  (shapes & original colors preserved, #FAFAF7 -> #EFF6FC tile)
 *
 * Uses Playwright Chromium with `omitBackground: true` to preserve true RGBA transparency
 * (alpha = 0 at all four corners) at every target pixel size.
 *
 * Outputs:
 *   - macos/Sources/ArgoMac/Resources/AppIcon.icns   (16..1024px via macOS iconutil)
 *   - windows/src/Argo.Windows/Assets/AppIcon.ico    (16, 24, 32, 48, 64, 128, 256px PNG-in-ICO)
 *   - windows/src/Argo.Windows/Assets/Icons/argo.svg (exact copy of assets/argo-starboat.svg)
 *   - web/public/argo.svg                            (exact copy of assets/argo-starboat.svg)
 *   - assets/brand-icons.lock.json                   (source SVG & output SHA-256 manifest for CI)
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const sourceSvgPath = path.join(repoRoot, 'assets', 'argo-starboat.svg');

const macIcnsPath = path.join(repoRoot, 'macos', 'Sources', 'ArgoMac', 'Resources', 'AppIcon.icns');
const winIcoPath = path.join(repoRoot, 'windows', 'src', 'Argo.Windows', 'Assets', 'AppIcon.ico');
const winSvgPath = path.join(repoRoot, 'windows', 'src', 'Argo.Windows', 'Assets', 'Icons', 'argo.svg');
const webSvgPath = path.join(repoRoot, 'web', 'public', 'argo.svg');
const lockPath = path.join(repoRoot, 'assets', 'brand-icons.lock.json');

const rawSvg = fs.readFileSync(sourceSvgPath, 'utf8');
const innerMatch = rawSvg.match(/<svg[^>]*>([\s\S]*?)<\/svg>/i);
if (!innerMatch) {
  throw new Error(`Unable to parse inner SVG content from ${sourceSvgPath}`);
}
const innerMarkup = innerMatch[1].trim();

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/**
 * macOS AppIcon SVG (1024x1024):
 * - Single-layer HIG continuous rounded squircle (x=100..924, width=824, rx=186)
 * - Four outer corners strictly transparent (alpha = 0)
 * - Soft sail-white (#FAFAF7) to whisper ice-blue (#EFF6FC) gradient, gentle rim, subtle shadow
 * - Starboat scaled to ~78% of the 824px visible tile width and optically centered
 */
function buildMacIconSvg(px) {
  const showSoftShadow = px >= 64;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 1024 1024" fill="none">
  <defs>
    <linearGradient id="macBg" x1="120" y1="100" x2="904" y2="924" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#FAFAF7"/>
      <stop offset="58%" stop-color="#F7FAFC"/>
      <stop offset="100%" stop-color="#EDF5FC"/>
    </linearGradient>
    <filter id="macSoftShadow" x="64" y="76" width="896" height="896" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
      <feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="#10263D" flood-opacity="0.11"/>
    </filter>
  </defs>
  <g${showSoftShadow ? ' filter="url(#macSoftShadow)"' : ''}>
    <rect x="100" y="100" width="824" height="824" rx="186" fill="url(#macBg)"/>
    <rect x="101.5" y="101.5" width="821" height="821" rx="184.5" stroke="#10263D" stroke-opacity="0.07" stroke-width="3"/>
  </g>
  <!-- Starboat actual bounds in 120x120: x=14..106 (92u, mid=60), y=12..104.7 (92.7u, mid=58.3).
       Scale 6.95 => boat width = 639.4px (~77.6% of 824px visible tile), optically centered at (512, 512). -->
  <g transform="translate(95, 106) scale(6.95)">
    ${innerMarkup}
  </g>
</svg>`;
}

/**
 * Windows AppIcon SVG (512x512):
 * - Single-layer rounded tile (x=20..492, width=472, rx=104), four outer corners strictly transparent
 * - Crisp even at 16x16 and 24x24: boat fills ~82% of the tile width
 */
function buildWindowsIconSvg(px) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 512 512" fill="none">
  <defs>
    <linearGradient id="winBg" x1="28" y1="20" x2="484" y2="492" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#FAFAF7"/>
      <stop offset="60%" stop-color="#F7FAFC"/>
      <stop offset="100%" stop-color="#EDF5FC"/>
    </linearGradient>
  </defs>
  <rect x="20" y="20" width="472" height="472" rx="104" fill="url(#winBg)"/>
  <rect x="22" y="22" width="468" height="468" rx="102" stroke="#10263D" stroke-opacity="0.08" stroke-width="4"/>
  <!-- Scale 4.20 => boat width = 386.4px (~81.9% of 472px tile), optically centered at (256, 256). -->
  <g transform="translate(4, 11) scale(4.20)">
    ${innerMarkup}
  </g>
</svg>`;
}

async function loadChromium() {
  try {
    return { chromium: (await import('playwright')).chromium, isCore: false };
  } catch {
    const req = createRequire(path.join(repoRoot, 'web', 'package.json'));
    return { chromium: req('playwright-core').chromium, isCore: true };
  }
}

async function renderSvgToPng(browser, svgMarkup, px) {
  const page = await browser.newPage({
    viewport: { width: px, height: px },
    deviceScaleFactor: 1,
  });
  try {
    await page.setContent(
      `<!doctype html><html><head><style>
        html, body { margin: 0; padding: 0; width: ${px}px; height: ${px}px; background: transparent; overflow: hidden; }
        svg { display: block; width: ${px}px; height: ${px}px; }
      </style></head><body>${svgMarkup}</body></html>`,
      { waitUntil: 'load' },
    );
    return await page.screenshot({
      type: 'png',
      omitBackground: true,
      clip: { x: 0, y: 0, width: px, height: px },
    });
  } finally {
    await page.close();
  }
}

/**
 * Packs an array of `{ size, buffer }` PNG buffers into a standard Windows `.ico` binary.
 */
function packIco(entries) {
  const count = entries.length;
  const headerSize = 6;
  const dirEntrySize = 16;
  let offset = headerSize + count * dirEntrySize;

  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(count, 4);

  const dirBuffers = [];
  const dataBuffers = [];

  for (const { size, buffer } of entries) {
    const dir = Buffer.alloc(dirEntrySize);
    dir.writeUInt8(size >= 256 ? 0 : size, 0);
    dir.writeUInt8(size >= 256 ? 0 : size, 1);
    dir.writeUInt8(0, 2);
    dir.writeUInt8(0, 3);
    dir.writeUInt16LE(1, 4);
    dir.writeUInt16LE(32, 6);
    dir.writeUInt32LE(buffer.length, 8);
    dir.writeUInt32LE(offset, 12);
    offset += buffer.length;
    dirBuffers.push(dir);
    dataBuffers.push(buffer);
  }

  return Buffer.concat([header, ...dirBuffers, ...dataBuffers]);
}

const { chromium, isCore } = await loadChromium();
const browser = await chromium.launch(isCore ? { channel: 'chrome', headless: true } : { headless: true });
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-icons-'));

try {
  // 1. Copy canonical SVG to Web and Windows
  fs.writeFileSync(webSvgPath, rawSvg, 'utf8');
  fs.writeFileSync(winSvgPath, rawSvg, 'utf8');

  // 2. Render macOS AppIcon.iconset directly at every scale with true RGBA transparency
  const iconsetDir = path.join(tmpDir, 'AppIcon.iconset');
  fs.mkdirSync(iconsetDir, { recursive: true });
  const macSizes = [
    ['icon_16x16.png', 16],
    ['icon_16x16@2x.png', 32],
    ['icon_32x32.png', 32],
    ['icon_32x32@2x.png', 64],
    ['icon_128x128.png', 128],
    ['icon_128x128@2x.png', 256],
    ['icon_256x256.png', 256],
    ['icon_256x256@2x.png', 512],
    ['icon_512x512.png', 512],
    ['icon_512x512@2x.png', 1024],
  ];
  const macPngCache = new Map();
  for (const [filename, px] of macSizes) {
    let buf = macPngCache.get(px);
    if (!buf) {
      buf = await renderSvgToPng(browser, buildMacIconSvg(px), px);
      macPngCache.set(px, buf);
    }
    fs.writeFileSync(path.join(iconsetDir, filename), buf);
  }
  execFileSync('iconutil', ['-c', 'icns', iconsetDir, '-o', macIcnsPath], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  // 3. Render Windows multi-size AppIcon.ico directly at every scale with true RGBA transparency
  const winSizes = [16, 24, 32, 48, 64, 128, 256];
  const icoEntries = [];
  for (const px of winSizes) {
    const buf = await renderSvgToPng(browser, buildWindowsIconSvg(px), px);
    icoEntries.push({ size: px, buffer: buf });
  }
  fs.mkdirSync(path.dirname(winIcoPath), { recursive: true });
  fs.writeFileSync(winIcoPath, packIco(icoEntries));

  // 4. Write lockfile for CI source-change detection
  const lock = {
    sourceSvg: 'assets/argo-starboat.svg',
    sourceSha256: sha256(Buffer.from(rawSvg, 'utf8')),
    outputs: {
      'macos/Sources/ArgoMac/Resources/AppIcon.icns': sha256(fs.readFileSync(macIcnsPath)),
      'windows/src/Argo.Windows/Assets/AppIcon.ico': sha256(fs.readFileSync(winIcoPath)),
      'windows/src/Argo.Windows/Assets/Icons/argo.svg': sha256(fs.readFileSync(winSvgPath)),
      'web/public/argo.svg': sha256(fs.readFileSync(webSvgPath)),
    },
  };
  fs.writeFileSync(lockPath, JSON.stringify(lock, null, 2) + '\n', 'utf8');

  console.log('[generate-brand-icons] Generated with true RGBA transparency (Playwright Chromium):');
  console.log(`  - ${path.relative(repoRoot, macIcnsPath)} (${fs.statSync(macIcnsPath).size} bytes)`);
  console.log(`  - ${path.relative(repoRoot, winIcoPath)} (${fs.statSync(winIcoPath).size} bytes, ${winSizes.join(',')}px)`);
  console.log(`  - ${path.relative(repoRoot, winSvgPath)}`);
  console.log(`  - ${path.relative(repoRoot, webSvgPath)}`);
  console.log(`  - ${path.relative(repoRoot, lockPath)}`);
} finally {
  await browser.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
