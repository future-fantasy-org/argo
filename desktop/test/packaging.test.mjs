import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { resolveDesktopPaths } from '../dist/main/runtimeLocator.js';
import { computeFileSha256 } from '../scripts/packaging/checksum.mjs';
import {
  MACOS_BUNDLE_ID,
  MACOS_HELPER_BUNDLE_ID,
  getArtifactFileName,
  parseReleaseVersion,
} from '../scripts/packaging/config.mjs';
import { patchHelperInfoPlist, patchMainInfoPlist } from '../scripts/packaging/macos.mjs';
import { runPackaging } from '../scripts/package.mjs';

const SAMPLE_ELECTRON_PLIST = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
\t<key>CFBundleDisplayName</key>
\t<string>Electron</string>
\t<key>CFBundleExecutable</key>
\t<string>Electron</string>
\t<key>CFBundleIconFile</key>
\t<string>electron.icns</string>
\t<key>CFBundleIdentifier</key>
\t<string>com.github.Electron</string>
\t<key>CFBundleName</key>
\t<string>Electron</string>
\t<key>CFBundleShortVersionString</key>
\t<string>35.7.5</string>
\t<key>CFBundleVersion</key>
\t<string>35.7.5</string>
\t<key>ElectronAsarIntegrity</key>
\t<dict>
\t\t<key>Resources/default_app.asar</key>
\t\t<dict>
\t\t\t<key>algorithm</key>
\t\t\t<string>SHA256</string>
\t\t\t<key>hash</key>
\t\t\t<string>deadbeef</string>
\t\t</dict>
\t</dict>
</dict>
</plist>
`;

const SAMPLE_HELPER_PLIST = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
\t<key>CFBundleIdentifier</key>
\t<string>com.github.Electron.helper</string>
\t<key>CFBundleName</key>
\t<string>Electron Helper</string>
</dict>
</plist>
`;

function createSyntheticRepoFixture(root) {
  fs.writeFileSync(path.join(root, 'LICENSE'), 'Apache-2.0\n', 'utf8');
  fs.writeFileSync(path.join(root, 'NOTICE'), 'Argo Notice\n', 'utf8');

  // Desktop dist
  fs.mkdirSync(path.join(root, 'desktop', 'dist', 'main'), { recursive: true });
  fs.mkdirSync(path.join(root, 'desktop', 'dist', 'preload'), { recursive: true });
  fs.writeFileSync(path.join(root, 'desktop', 'dist', 'main', 'index.js'), 'export {};\n', 'utf8');
  fs.writeFileSync(path.join(root, 'desktop', 'dist', 'preload', 'index.cjs'), 'module.exports = {};\n', 'utf8');

  // Web dist
  fs.mkdirSync(path.join(root, 'web', 'dist'), { recursive: true });
  fs.writeFileSync(path.join(root, 'web', 'dist', 'index.html'), '<!doctype html><div id="root"></div>', 'utf8');

  // Runtime dist + prod/dev node_modules + lockfile
  fs.mkdirSync(path.join(root, 'runtime', 'config'), { recursive: true });
  fs.mkdirSync(path.join(root, 'runtime', 'dist'), { recursive: true });
  fs.mkdirSync(path.join(root, 'runtime', 'node_modules', '@deepseek-ai', 'dsh'), { recursive: true });
  fs.mkdirSync(path.join(root, 'runtime', 'node_modules', 'typescript'), { recursive: true });
  fs.mkdirSync(path.join(root, 'runtime', 'node_modules', '@esbuild', 'darwin-arm64'), { recursive: true });
  fs.mkdirSync(path.join(root, 'runtime', 'node_modules', 'esbuild'), { recursive: true });

  fs.writeFileSync(
    path.join(root, 'runtime', 'package.json'),
    JSON.stringify({ name: '@futurefantasy/argo-runtime', type: 'module', dependencies: { '@deepseek-ai/dsh': '0.3.0-rc.4' } }),
    'utf8'
  );
  fs.writeFileSync(
    path.join(root, 'runtime', 'package-lock.json'),
    JSON.stringify({
      lockfileVersion: 3,
      packages: {
        '': { name: '@futurefantasy/argo-runtime' },
        'node_modules/@deepseek-ai/dsh': { version: '0.3.0-rc.4' },
        'node_modules/typescript': { version: '5.8.3', dev: true },
        'node_modules/esbuild': { version: '0.28.2', dev: true },
        'node_modules/@esbuild/darwin-arm64': { version: '0.28.2', dev: true },
      },
    }),
    'utf8'
  );
  fs.writeFileSync(path.join(root, 'runtime', 'config', 'argo-superagent-patch.yml'), 'ok: true\n', 'utf8');
  fs.writeFileSync(path.join(root, 'runtime', 'dist', 'launcher.js'), 'console.log("ok");\n', 'utf8');
  fs.writeFileSync(
    path.join(root, 'runtime', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'),
    JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.3.0-rc.4' }),
    'utf8'
  );
  fs.writeFileSync(path.join(root, 'runtime', 'node_modules', 'typescript', 'package.json'), '{}', 'utf8');
  fs.writeFileSync(path.join(root, 'runtime', 'node_modules', 'esbuild', 'package.json'), '{}', 'utf8');
  fs.writeFileSync(path.join(root, 'runtime', 'node_modules', '@esbuild', 'darwin-arm64', 'package.json'), '{}', 'utf8');

  // Icons
  fs.mkdirSync(path.join(root, 'macos', 'Sources', 'ArgoMac', 'Resources'), { recursive: true });
  fs.writeFileSync(path.join(root, 'macos', 'Sources', 'ArgoMac', 'Resources', 'AppIcon.icns'), 'icns-fixture', 'utf8');
  fs.mkdirSync(path.join(root, 'windows', 'src', 'Argo.Windows', 'Assets'), { recursive: true });
  fs.writeFileSync(path.join(root, 'windows', 'src', 'Argo.Windows', 'Assets', 'AppIcon.ico'), 'ico-fixture', 'utf8');

  // Fake Electron dist (macOS)
  const macDist = path.join(root, 'electron-dist-mac');
  const appContents = path.join(macDist, 'Electron.app', 'Contents');
  fs.mkdirSync(path.join(appContents, 'MacOS'), { recursive: true });
  fs.mkdirSync(path.join(appContents, 'Resources'), { recursive: true });
  fs.mkdirSync(path.join(appContents, 'Frameworks'), { recursive: true });
  fs.writeFileSync(path.join(appContents, 'MacOS', 'Electron'), '#!/bin/sh\n', 'utf8');
  fs.writeFileSync(path.join(appContents, 'Info.plist'), SAMPLE_ELECTRON_PLIST, 'utf8');
  fs.writeFileSync(path.join(appContents, 'Resources', 'default_app.asar'), 'asar', 'utf8');
  fs.writeFileSync(path.join(appContents, 'Resources', 'electron.icns'), 'old-icon', 'utf8');
  fs.writeFileSync(path.join(macDist, 'LICENSE'), 'Electron MIT\n', 'utf8');
  fs.writeFileSync(path.join(macDist, 'LICENSES.chromium.html'), '<html>chromium</html>', 'utf8');

  for (const suffix of ['', ' (GPU)', ' (Plugin)', ' (Renderer)']) {
    const hName = `Electron Helper${suffix}`;
    const hContents = path.join(appContents, 'Frameworks', `${hName}.app`, 'Contents');
    fs.mkdirSync(path.join(hContents, 'MacOS'), { recursive: true });
    fs.writeFileSync(path.join(hContents, 'MacOS', hName), '#!/bin/sh\n', 'utf8');
    fs.writeFileSync(path.join(hContents, 'Info.plist'), SAMPLE_HELPER_PLIST, 'utf8');
  }

  // Fake Electron dist (Windows)
  const winDist = path.join(root, 'electron-dist-win');
  fs.mkdirSync(path.join(winDist, 'resources'), { recursive: true });
  fs.writeFileSync(path.join(winDist, 'electron.exe'), 'MZ-fake-electron', 'utf8');
  fs.writeFileSync(path.join(winDist, 'resources', 'default_app.asar'), 'asar', 'utf8');
  fs.writeFileSync(path.join(winDist, 'LICENSE'), 'Electron MIT\n', 'utf8');
  fs.writeFileSync(path.join(winDist, 'LICENSES.chromium.html'), '<html>chromium</html>', 'utf8');

  return { macDist, winDist };
}

test('version parsing and artifact naming match v0.3.0 desktop contract', () => {
  assert.deepEqual(parseReleaseVersion('v0.3.0'), {
    tag: 'v0.3.0',
    version: '0.3.0',
    numericVersion: '0.3.0',
  });
  assert.deepEqual(parseReleaseVersion('0.3.0-rc.1'), {
    tag: 'v0.3.0-rc.1',
    version: '0.3.0-rc.1',
    numericVersion: '0.3.0',
  });
  assert.throws(() => parseReleaseVersion(''), /Missing release version/);
  assert.throws(() => parseReleaseVersion('not-a-version'), /Invalid release version/);

  assert.equal(getArtifactFileName('v0.3.0', 'darwin', 'arm64'), 'Argo-v0.3.0-macos-arm64.dmg');
  assert.equal(getArtifactFileName('v0.3.0', 'win32', 'x64'), 'Argo-v0.3.0-windows-x64.zip');
});

test('macOS Info.plist patching uses distinct desktop bundle ID and strips ElectronAsarIntegrity', () => {
  const patched = patchMainInfoPlist(SAMPLE_ELECTRON_PLIST, {
    numericVersion: '0.3.0',
    buildNumber: '42',
  });
  assert.equal(patched.includes('ElectronAsarIntegrity'), false);
  assert.equal(patched.includes(`<string>${MACOS_BUNDLE_ID}</string>`), true);
  assert.equal(patched.includes('com.futurefantasy.argo.macos'), false);
  assert.equal(patched.includes('<string>AppIcon.icns</string>'), true);
  assert.equal(patched.includes('<string>Argo</string>'), true);
  assert.equal(patched.includes('<string>0.3.0</string>'), true);
  assert.equal(patched.includes('<string>42</string>'), true);

  const helperPatched = patchHelperInfoPlist(SAMPLE_HELPER_PLIST, 'Argo Helper (Renderer)');
  assert.equal(helperPatched.includes(`<string>${MACOS_HELPER_BUNDLE_ID}</string>`), true);
  assert.equal(helperPatched.includes('<string>Argo Helper (Renderer)</string>'), true);
  assert.equal(helperPatched.includes('<key>CFBundleExecutable</key>'), true);
});

test('macOS staging builds Argo.app with branded helpers, icon, licenses, pruned runtime, and strict locator compatibility', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-pkg-mac-test-'));
  const workDir = path.join(root, 'stage');
  const outDir = path.join(root, 'out');
  const { macDist } = createSyntheticRepoFixture(root);

  try {
    const result = runPackaging({
      tag: 'v0.3.0',
      version: '0.3.0',
      numericVersion: '0.3.0',
      platform: 'darwin',
      arch: 'arm64',
      repoRoot: root,
      electronDist: macDist,
      outDir,
      workDir,
      nodeBin: process.execPath,
      buildNumber: '7',
      skipArchive: true,
      skipSign: true,
      allowNonNode24: false,
    });

    const appPath = result.appPath;
    const resourcesDir = path.join(appPath, 'Contents', 'Resources');
    assert.ok(fs.existsSync(path.join(appPath, 'Contents', 'MacOS', 'Argo')));
    assert.equal(fs.existsSync(path.join(appPath, 'Contents', 'MacOS', 'Electron')), false);
    assert.ok(fs.existsSync(path.join(appPath, 'Contents', 'Frameworks', 'Argo Helper (Renderer).app', 'Contents', 'MacOS', 'Argo Helper (Renderer)')));
    assert.equal(fs.readFileSync(path.join(resourcesDir, 'AppIcon.icns'), 'utf8'), 'icns-fixture');
    assert.equal(fs.existsSync(path.join(resourcesDir, 'electron.icns')), false);
    assert.equal(fs.existsSync(path.join(resourcesDir, 'default_app.asar')), false);
    assert.ok(fs.existsSync(path.join(resourcesDir, 'LICENSE')));
    assert.ok(fs.existsSync(path.join(resourcesDir, 'NOTICE')));
    assert.ok(fs.existsSync(path.join(resourcesDir, 'LICENSE.electron')));
    assert.ok(fs.existsSync(path.join(resourcesDir, 'LICENSES.chromium.html')));
    assert.equal(fs.existsSync(path.join(resourcesDir, 'runtime', 'node_modules', 'typescript')), false);
    assert.equal(fs.existsSync(path.join(resourcesDir, 'runtime', 'node_modules', 'esbuild')), false);
    assert.equal(fs.existsSync(path.join(resourcesDir, 'runtime', 'node_modules', '@esbuild')), false);
    assert.ok(fs.existsSync(path.join(resourcesDir, 'runtime', 'node_modules', '@deepseek-ai', 'dsh', 'package.json')));

    // Verify packaged runtimeLocator resolves strictly inside the staged Argo.app bundle.
    const located = resolveDesktopPaths({
      isPackaged: true,
      platform: 'darwin',
      resourcesPath: resourcesDir,
      desktopRoot: path.join(resourcesDir, 'app'),
      env: { ARGO_DESKTOP_NODE_BIN: '/should/be/ignored' },
    });
    assert.equal(located.nodeBin, path.join(resourcesDir, 'runtime', 'bin', 'node'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Windows packaging produces Argo-v0.3.0-windows-x64.zip with Argo.exe at root, checksum, licenses, and strict locator compatibility', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-pkg-win-test-'));
  const workDir = path.join(root, 'stage');
  const outDir = path.join(root, 'out');
  const { winDist } = createSyntheticRepoFixture(root);
  const fakeWinNode = path.join(root, 'fake-node.exe');
  fs.writeFileSync(fakeWinNode, 'MZ-fake-node24', 'utf8');

  try {
    const result = runPackaging({
      tag: 'v0.3.0',
      version: '0.3.0',
      numericVersion: '0.3.0',
      platform: 'win32',
      arch: 'x64',
      repoRoot: root,
      electronDist: winDist,
      outDir,
      workDir,
      nodeBin: fakeWinNode,
      buildNumber: '7',
      skipArchive: false,
      skipSign: true,
      allowNonNode24: false,
    });

    assert.equal(result.artifactPath, path.join(outDir, 'Argo-v0.3.0-windows-x64.zip'));
    assert.ok(fs.existsSync(result.artifactPath));
    assert.ok(fs.existsSync(result.checksumPath));
    assert.equal(result.sha256, computeFileSha256(result.artifactPath));
    assert.equal(
      fs.readFileSync(result.checksumPath, 'utf8').trim(),
      `${result.sha256}  Argo-v0.3.0-windows-x64.zip`
    );

    const resourcesDir = path.join(result.appDir, 'resources');
    const located = resolveDesktopPaths({
      isPackaged: true,
      platform: 'win32',
      resourcesPath: resourcesDir,
      desktopRoot: path.join(resourcesDir, 'app'),
      env: { ARGO_DESKTOP_NODE_BIN: 'C:\\should\\be\\ignored\\node.exe' },
    });
    assert.equal(located.nodeBin, path.join(resourcesDir, 'runtime', 'bin', 'node.exe'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
