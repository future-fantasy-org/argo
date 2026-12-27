#!/usr/bin/env node
/**
 * Brand icon single-source & real-pixel transparency verification (runs in CI).
 * Zero external dependencies — decodes PNG RGBA pixels directly with Node's built-in `zlib`.
 *
 * Verifies:
 * 1. assets/argo-starboat.svg <-> web/public/argo.svg <-> windows/.../argo.svg exact match.
 * 2. assets/brand-icons.lock.json matches live SHA-256 of source SVG & all generated outputs.
 * 3. Every PNG inside macos/.../AppIcon.icns and windows/.../AppIcon.ico:
 *    - has colorType 6 (RGBA) with all 4 outer corners strictly transparent (alpha === 0)
 *    - has non-empty opaque center content (alpha >= 240 and non-background Starboat pixels)
 * 4. Build/window wiring (ApplicationIcon, SetIcon, ArgoLogoMark) and no legacy qlmanage / make-icon.swift.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Decodes an 8-bit RGBA (colorType 6) non-interlaced PNG buffer into `{ width, height, rgba }`.
 */
function decodeRgbaPng(buf, label) {
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${label}: invalid PNG signature`);
  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idatChunks = [];

  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.subarray(pos + 4, pos + 8).toString('ascii');
    const data = buf.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;

    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data.readUInt8(8);
      colorType = data.readUInt8(9);
      interlace = data.readUInt8(12);
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }

  assert.equal(bitDepth, 8, `${label}: expected 8-bit PNG, got ${bitDepth}`);
  assert.equal(colorType, 6, `${label}: expected RGBA PNG (colorType 6) with alpha channel, got ${colorType}`);
  assert.equal(interlace, 0, `${label}: interlaced PNG not supported`);

  const inflated = zlib.inflateSync(Buffer.concat(idatChunks));
  const bpp = 4;
  const stride = width * bpp;
  const rgba = Buffer.alloc(width * height * bpp);

  for (let y = 0; y < height; y++) {
    const filter = inflated[y * (stride + 1)];
    const rowIn = y * (stride + 1) + 1;
    const rowOut = y * stride;
    for (let x = 0; x < stride; x++) {
      const raw = inflated[rowIn + x];
      const left = x >= bpp ? rgba[rowOut + x - bpp] : 0;
      const up = y > 0 ? rgba[rowOut - stride + x] : 0;
      const upLeft = x >= bpp && y > 0 ? rgba[rowOut - stride + x - bpp] : 0;
      let val;
      if (filter === 0) val = raw;
      else if (filter === 1) val = (raw + left) & 0xff;
      else if (filter === 2) val = (raw + up) & 0xff;
      else if (filter === 3) val = (raw + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) val = (raw + paeth(left, up, upLeft)) & 0xff;
      else throw new Error(`${label}: unknown PNG filter ${filter}`);
      rgba[rowOut + x] = val;
    }
  }
  return { width, height, rgba };
}

function assertTransparentCornersAndOpaqueCenter(pngBuf, label) {
  const { width, height, rgba } = decodeRgbaPng(pngBuf, label);
  const pixelAt = (x, y) => {
    const i = (y * width + x) * 4;
    return [rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3]];
  };

  // 1. All four outer corners must be strictly transparent (alpha === 0)
  const corners = [
    ['top-left', 0, 0],
    ['top-right', width - 1, 0],
    ['bottom-left', 0, height - 1],
    ['bottom-right', width - 1, height - 1],
  ];
  for (const [name, cx, cy] of corners) {
    const [, , , a] = pixelAt(cx, cy);
    assert.equal(a, 0, `${label} (${width}x${height}): ${name} corner (${cx},${cy}) must be transparent (alpha=0), got alpha=${a}`);
  }

  // 2. Center area must be opaque and contain real Starboat dark/accent pixels (not blank white)
  const midX = Math.floor(width / 2);
  const midY = Math.floor(height / 2);
  const [, , , centerAlpha] = pixelAt(midX, midY);
  assert.ok(centerAlpha >= 240, `${label} (${width}x${height}): center pixel must be opaque, got alpha=${centerAlpha}`);

  const x0 = Math.floor(width * 0.2);
  const x1 = Math.ceil(width * 0.8);
  const y0 = Math.floor(height * 0.2);
  const y1 = Math.ceil(height * 0.8);
  let darkOrAccentPixels = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const [r, g, b, a] = pixelAt(x, y);
      if (a >= 200 && (r < 180 || g < 180 || b < 180)) {
        darkOrAccentPixels++;
      }
    }
  }
  assert.ok(darkOrAccentPixels > 0, `${label} (${width}x${height}): center region has no visible Starboat artwork pixels`);
}

// 1. Canonical SVG source & exact copies
const sourceSvgPath = path.join(root, 'assets/argo-starboat.svg');
const sourceSvg = fs.readFileSync(sourceSvgPath, 'utf8');
assert.ok(sourceSvg.includes('#F8CF80'), 'Source SVG must contain warm gold star #F8CF80');
assert.ok(sourceSvg.includes('#10263D'), 'Source SVG must contain deep sea hull/mast #10263D');
assert.ok(sourceSvg.includes('#7CD9ED'), 'Source SVG must contain cyan jib/wake #7CD9ED');

const webSvg = fs.readFileSync(path.join(root, 'web/public/argo.svg'), 'utf8');
const winSvg = fs.readFileSync(path.join(root, 'windows/src/Argo.Windows/Assets/Icons/argo.svg'), 'utf8');
assert.equal(webSvg, sourceSvg, 'web/public/argo.svg must match assets/argo-starboat.svg');
assert.equal(winSvg, sourceSvg, 'windows/src/Argo.Windows/Assets/Icons/argo.svg must match assets/argo-starboat.svg');

// 2. Source-change lockfile verification
const lock = JSON.parse(fs.readFileSync(path.join(root, 'assets/brand-icons.lock.json'), 'utf8'));
assert.equal(
  lock.sourceSha256,
  sha256(Buffer.from(sourceSvg, 'utf8')),
  'assets/argo-starboat.svg changed without regenerating icons — run `node assets/generate-brand-icons.mjs`',
);
for (const [relPath, expectedHash] of Object.entries(lock.outputs)) {
  const actualHash = sha256(fs.readFileSync(path.join(root, relPath)));
  assert.equal(
    actualHash,
    expectedHash,
    `${relPath} is out of sync with assets/brand-icons.lock.json — run \`node assets/generate-brand-icons.mjs\``,
  );
}

// 3. macOS AppIcon.icns structure + real-pixel transparency verification on every PNG chunk
const icns = fs.readFileSync(path.join(root, 'macos/Sources/ArgoMac/Resources/AppIcon.icns'));
assert.equal(icns.subarray(0, 4).toString('ascii'), 'icns', 'AppIcon.icns must have valid icns header');
assert.equal(icns.readUInt32BE(4), icns.length, 'AppIcon.icns header length must match file size');
const icnsTypes = new Set();
let pos = 8;
let verifiedIcnsPngs = 0;
while (pos + 8 <= icns.length) {
  const tag = icns.subarray(pos, pos + 4).toString('ascii');
  const len = icns.readUInt32BE(pos + 4);
  assert.ok(len >= 8 && pos + len <= icns.length, `Malformed ICNS chunk ${tag}`);
  const payload = icns.subarray(pos + 8, pos + len);
  icnsTypes.add(tag);
  if (payload.length >= 8 && payload.subarray(0, 4).toString('hex') === '89504e47') {
    assertTransparentCornersAndOpaqueCenter(payload, `AppIcon.icns[${tag}]`);
    verifiedIcnsPngs++;
  }
  pos += len;
}
for (const required of ['ic07', 'ic08', 'ic09', 'ic10']) {
  assert.ok(icnsTypes.has(required), `AppIcon.icns missing expected scale chunk ${required}`);
}
assert.ok(verifiedIcnsPngs >= 6, `Expected >= 6 PNG scales in AppIcon.icns, verified ${verifiedIcnsPngs}`);

// 4. Windows AppIcon.ico structure + real-pixel transparency verification on all 7 sizes
const ico = fs.readFileSync(path.join(root, 'windows/src/Argo.Windows/Assets/AppIcon.ico'));
assert.equal(ico.readUInt16LE(0), 0, 'AppIcon.ico reserved field must be 0');
assert.equal(ico.readUInt16LE(2), 1, 'AppIcon.ico type field must be 1 (ICO)');
const count = ico.readUInt16LE(4);
assert.equal(count, 7, `Expected 7 ICO sizes, got ${count}`);
const foundSizes = [];
for (let i = 0; i < count; i++) {
  const base = 6 + i * 16;
  const w = ico.readUInt8(base) || 256;
  const h = ico.readUInt8(base + 1) || 256;
  const dataSize = ico.readUInt32LE(base + 8);
  const dataOffset = ico.readUInt32LE(base + 12);
  assert.equal(w, h, `ICO entry ${i} must be square (${w}x${h})`);
  assert.ok(dataOffset + dataSize <= ico.length, `ICO entry ${i} out of bounds`);
  const pngPayload = ico.subarray(dataOffset, dataOffset + dataSize);
  assertTransparentCornersAndOpaqueCenter(pngPayload, `AppIcon.ico[${w}px]`);
  foundSizes.push(w);
}
assert.deepEqual(foundSizes, [16, 24, 32, 48, 64, 128, 256], 'AppIcon.ico must include all standard Windows sizes');

// 5. Build, window wiring, and generator hygiene checks
const genScript = fs.readFileSync(path.join(root, 'assets/generate-brand-icons.mjs'), 'utf8');
assert.ok(!genScript.includes('qlmanage'), 'generate-brand-icons.mjs must not use qlmanage (breaks alpha transparency)');
assert.ok(!fs.existsSync(path.join(root, 'macos/scripts/make-icon.swift')), 'Legacy macos/scripts/make-icon.swift must be removed');

const csproj = fs.readFileSync(path.join(root, 'windows/src/Argo.Windows/Argo.Windows.csproj'), 'utf8');
assert.ok(csproj.includes('<ApplicationIcon>Assets\\AppIcon.ico</ApplicationIcon>'), 'Argo.Windows.csproj must set ApplicationIcon');
assert.ok(csproj.includes('Include="Assets\\AppIcon.ico"'), 'Argo.Windows.csproj must copy Assets\\AppIcon.ico to output');

const mainWin = fs.readFileSync(path.join(root, 'windows/src/Argo.Windows/MainWindow.xaml.cs'), 'utf8');
const quickWin = fs.readFileSync(path.join(root, 'windows/src/Argo.Windows/QuickPanelWindow.xaml.cs'), 'utf8');
assert.ok(mainWin.includes('AppWindow.SetIcon'), 'MainWindow must call AppWindow.SetIcon');
assert.ok(quickWin.includes('AppWindow.SetIcon'), 'QuickPanelWindow must call AppWindow.SetIcon');

const macDesign = fs.readFileSync(path.join(root, 'macos/Sources/ArgoMac/ArgoDesignSystem.swift'), 'utf8');
assert.ok(macDesign.includes('ArgoStarboatMark(state: .idle, size: size)'), 'macOS ArgoLogoMark must render ArgoStarboatMark');
assert.ok(!macDesign.includes('0x6D93FF'), 'macOS ArgoLogoMark must not keep legacy triangle-sail gradient');

console.log(
  `[verify-brand-icons] PASS: source lock valid, ${verifiedIcnsPngs} ICNS PNG scales + 7 ICO PNG sizes verified (all 4 corners alpha=0, center opaque with Starboat pixels)`,
);
