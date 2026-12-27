import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { resolveDesktopPaths } from '../dist/main/runtimeLocator.js';

function createBundledResourcesFixture(platform) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `argo-locator-${platform}-`));
  const resourcesPath = path.join(root, 'Resources');
  const desktopRoot = path.join(resourcesPath, 'app');

  fs.mkdirSync(path.join(desktopRoot, 'dist', 'preload'), { recursive: true });
  fs.mkdirSync(path.join(resourcesPath, 'web'), { recursive: true });
  fs.mkdirSync(path.join(resourcesPath, 'runtime', 'dist'), { recursive: true });
  fs.mkdirSync(path.join(resourcesPath, 'runtime', 'bin'), { recursive: true });

  fs.writeFileSync(path.join(desktopRoot, 'dist', 'preload', 'index.cjs'), '// preload\n', 'utf8');
  fs.writeFileSync(path.join(resourcesPath, 'web', 'index.html'), '<!doctype html>', 'utf8');
  fs.writeFileSync(path.join(resourcesPath, 'runtime', 'dist', 'launcher.js'), '// launcher\n', 'utf8');

  const nodePath = path.join(resourcesPath, 'runtime', 'bin', platform === 'win32' ? 'node.exe' : 'node');
  fs.writeFileSync(nodePath, '#!/bin/sh\n', 'utf8');
  if (platform !== 'win32') {
    fs.chmodSync(nodePath, 0o755);
  }

  return { root, resourcesPath, desktopRoot, nodePath };
}

test('packaged mode resolves bundled resources strictly and ignores external env overrides (macOS)', () => {
  const fx = createBundledResourcesFixture('darwin');
  const isolatedDataDir = path.join(fx.root, 'isolated-data');

  try {
    const resolved = resolveDesktopPaths({
      isPackaged: true,
      platform: 'darwin',
      resourcesPath: fx.resourcesPath,
      desktopRoot: fx.desktopRoot,
      env: {
        ARGO_DESKTOP_NODE_BIN: '/usr/local/bin/external-node',
        ARGO_DESKTOP_LAUNCHER: '/tmp/external-launcher.js',
        ARGO_DESKTOP_RUNTIME_CWD: '/tmp/external-runtime',
        ARGO_DESKTOP_WEB_DIST: '/tmp/external-web',
        ARGO_DESKTOP_DATA_DIR: isolatedDataDir,
      },
    });

    assert.equal(resolved.nodeBin, fx.nodePath);
    assert.equal(resolved.launcherPath, path.join(fx.resourcesPath, 'runtime', 'dist', 'launcher.js'));
    assert.equal(resolved.runtimeCwd, path.join(fx.resourcesPath, 'runtime'));
    assert.equal(resolved.webDistDir, path.join(fx.resourcesPath, 'web'));
    assert.equal(resolved.preloadPath, path.join(fx.desktopRoot, 'dist', 'preload', 'index.cjs'));
    assert.equal(resolved.dataDir, path.resolve(isolatedDataDir));
  } finally {
    fs.rmSync(fx.root, { recursive: true, force: true });
  }
});

test('packaged mode resolves bundled runtime/bin/node.exe on Windows and ignores external overrides', () => {
  const fx = createBundledResourcesFixture('win32');

  try {
    const resolved = resolveDesktopPaths({
      isPackaged: true,
      platform: 'win32',
      resourcesPath: fx.resourcesPath,
      desktopRoot: fx.desktopRoot,
      env: {
        ARGO_DESKTOP_NODE_BIN: 'C:\\Program Files\\nodejs\\node.exe',
        ARGO_DESKTOP_LAUNCHER: 'C:\\temp\\launcher.js',
        ARGO_DESKTOP_WEB_DIST: 'C:\\temp\\web',
      },
    });

    assert.equal(resolved.nodeBin, fx.nodePath);
    assert.equal(resolved.launcherPath, path.join(fx.resourcesPath, 'runtime', 'dist', 'launcher.js'));
    assert.equal(resolved.runtimeCwd, path.join(fx.resourcesPath, 'runtime'));
    assert.equal(resolved.webDistDir, path.join(fx.resourcesPath, 'web'));
  } finally {
    fs.rmSync(fx.root, { recursive: true, force: true });
  }
});

test('packaged mode refuses to fall back to PATH when bundled Node binary is missing', () => {
  const fx = createBundledResourcesFixture('darwin');
  fs.rmSync(fx.nodePath);

  try {
    assert.throws(
      () =>
        resolveDesktopPaths({
          isPackaged: true,
          platform: 'darwin',
          resourcesPath: fx.resourcesPath,
          desktopRoot: fx.desktopRoot,
          env: { ARGO_DESKTOP_NODE_BIN: process.execPath },
        }),
      /Refusing to fall back to PATH/
    );
  } finally {
    fs.rmSync(fx.root, { recursive: true, force: true });
  }
});

test('packaged mode rejects symlinks escaping resourcesPath', () => {
  const fx = createBundledResourcesFixture('darwin');
  const outsideFile = path.join(fx.root, 'outside-launcher.js');
  fs.writeFileSync(outsideFile, '// outside\n', 'utf8');
  const bundledLauncher = path.join(fx.resourcesPath, 'runtime', 'dist', 'launcher.js');
  fs.rmSync(bundledLauncher);
  fs.symlinkSync(outsideFile, bundledLauncher);

  try {
    assert.throws(
      () =>
        resolveDesktopPaths({
          isPackaged: true,
          platform: 'darwin',
          resourcesPath: fx.resourcesPath,
          desktopRoot: fx.desktopRoot,
          env: {},
        }),
      /must stay inside app resources/
    );
  } finally {
    fs.rmSync(fx.root, { recursive: true, force: true });
  }
});

test('development mode continues to honor env overrides and default PATH node', () => {
  const resolved = resolveDesktopPaths({
    isPackaged: false,
    platform: 'darwin',
    desktopRoot: '/workspace/argo/desktop',
    env: {
      ARGO_DESKTOP_LAUNCHER: '/custom/runtime/dist/launcher.js',
      ARGO_DESKTOP_WEB_DIST: '/custom/web/dist',
    },
  });

  assert.equal(resolved.nodeBin, 'node');
  assert.equal(resolved.launcherPath, path.resolve('/custom/runtime/dist/launcher.js'));
  assert.equal(resolved.webDistDir, path.resolve('/custom/web/dist'));
});
