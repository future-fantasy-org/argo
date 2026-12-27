import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { APP_NAME, EXPECTED_NODE_MAJOR, MACOS_BUNDLE_ID, WINDOWS_APP_ID } from './config.mjs';

function assertExists(targetPath, label, kind = 'any') {
  if (!fs.existsSync(targetPath)) {
    throw new Error(`Missing required ${label}: ${targetPath}`);
  }
  const stat = fs.statSync(targetPath);
  if (kind === 'file' && !stat.isFile()) {
    throw new Error(`Expected ${label} to be a file: ${targetPath}`);
  }
  if (kind === 'dir' && !stat.isDirectory()) {
    throw new Error(`Expected ${label} to be a directory: ${targetPath}`);
  }
}

export function copyTreePreservingSymlinks(src, dst) {
  fs.cpSync(src, dst, {
    recursive: true,
    force: true,
    verbatimSymlinks: true,
  });
}

export function validateNode24Binary(nodeBin, { targetPlatform, targetArch, allowNonNode24 = false } = {}) {
  assertExists(nodeBin, 'Node 24 binary', 'file');

  // If packaging for the host platform, execute `<nodeBin> -v` to verify it is a working Node 24 binary.
  if (!targetPlatform || targetPlatform === process.platform) {
    const versionOutput = execFileSync(nodeBin, ['-v'], { encoding: 'utf8' }).trim();
    const match = /^v(\d+)\./.exec(versionOutput);
    if (!match) {
      throw new Error(`Unable to parse Node version from "${nodeBin} -v": ${versionOutput}`);
    }
    const major = Number(match[1]);
    if (!allowNonNode24 && major !== EXPECTED_NODE_MAJOR) {
      throw new Error(
        `Expected Node ${EXPECTED_NODE_MAJOR}.x for embedded runtime, got ${versionOutput} (${nodeBin}).`
      );
    }

    if (process.platform === 'darwin' && targetArch) {
      try {
        const archs = execFileSync('lipo', ['-archs', nodeBin], { encoding: 'utf8' }).trim().split(/\s+/);
        if (!archs.includes(targetArch)) {
          throw new Error(
            `Node binary ${nodeBin} architectures [${archs.join(', ')}] do not include required ${targetArch}.`
          );
        }
      } catch (err) {
        if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
          // lipo unavailable; ignore
        } else {
          throw err;
        }
      }
    }

    return versionOutput;
  }

  return null;
}

export function pruneDevDependenciesFromStagedRuntime(runtimeSrcDir, runtimeDstDir) {
  const lockPath = path.join(runtimeSrcDir, 'package-lock.json');
  if (!fs.existsSync(lockPath)) {
    throw new Error(`Missing runtime/package-lock.json required to prune devDependencies: ${lockPath}`);
  }

  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  const packages = lock?.packages ?? {};
  const removed = [];

  // Remove deepest paths first so nested dev dependencies don't conflict with parent removal.
  const devRelPaths = Object.entries(packages)
    .filter(([relPath, meta]) => relPath.startsWith('node_modules/') && Boolean(meta?.dev))
    .map(([relPath]) => relPath)
    .sort((a, b) => b.length - a.length);

  for (const relPath of devRelPaths) {
    const absPath = path.join(runtimeDstDir, relPath);
    if (fs.existsSync(absPath)) {
      fs.rmSync(absPath, { recursive: true, force: true });
      removed.push(relPath);
    }
  }

  // Remove empty @scope directories under staged node_modules.
  const nodeModulesDir = path.join(runtimeDstDir, 'node_modules');
  if (fs.existsSync(nodeModulesDir)) {
    for (const entry of fs.readdirSync(nodeModulesDir, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name.startsWith('@')) {
        const scopeDir = path.join(nodeModulesDir, entry.name);
        if (fs.readdirSync(scopeDir).length === 0) {
          fs.rmdirSync(scopeDir);
        }
      }
    }

    // Remove dangling symlinks inside node_modules/.bin after pruning dev packages.
    const binDir = path.join(nodeModulesDir, '.bin');
    if (fs.existsSync(binDir)) {
      for (const entry of fs.readdirSync(binDir)) {
        const entryPath = path.join(binDir, entry);
        const lstat = fs.lstatSync(entryPath);
        if (lstat.isSymbolicLink() && !fs.existsSync(entryPath)) {
          fs.unlinkSync(entryPath);
        }
      }
    }
  }

  return removed;
}

export function validatePrerequisites({ repoRoot, electronDist, platform }) {
  const runtimeDir = path.join(repoRoot, 'runtime');
  const webDistDir = path.join(repoRoot, 'web', 'dist');
  const desktopDir = path.join(repoRoot, 'desktop');

  assertExists(electronDist, 'Electron dist directory', 'dir');
  assertExists(path.join(repoRoot, 'LICENSE'), 'repository LICENSE', 'file');
  assertExists(path.join(repoRoot, 'NOTICE'), 'repository NOTICE', 'file');

  assertExists(path.join(desktopDir, 'dist', 'main', 'index.js'), 'built desktop main entrypoint', 'file');
  assertExists(path.join(desktopDir, 'dist', 'preload', 'index.cjs'), 'built desktop preload script', 'file');

  assertExists(path.join(webDistDir, 'index.html'), 'built web/dist/index.html', 'file');

  assertExists(path.join(runtimeDir, 'package.json'), 'runtime/package.json', 'file');
  assertExists(path.join(runtimeDir, 'package-lock.json'), 'runtime/package-lock.json', 'file');
  assertExists(path.join(runtimeDir, 'config'), 'runtime/config', 'dir');
  assertExists(path.join(runtimeDir, 'dist', 'launcher.js'), 'built runtime/dist/launcher.js', 'file');
  assertExists(path.join(runtimeDir, 'node_modules', '@deepseek-ai', 'dsh', 'package.json'), 'DSH package', 'file');

  if (platform === 'darwin') {
    assertExists(path.join(electronDist, 'Electron.app'), 'Electron.app bundle', 'dir');
    assertExists(
      path.join(repoRoot, 'macos', 'Sources', 'ArgoMac', 'Resources', 'AppIcon.icns'),
      'macOS AppIcon.icns',
      'file'
    );
  } else if (platform === 'win32') {
    assertExists(path.join(electronDist, 'electron.exe'), 'Electron electron.exe', 'file');
    assertExists(
      path.join(repoRoot, 'windows', 'src', 'Argo.Windows', 'Assets', 'AppIcon.ico'),
      'Windows AppIcon.ico',
      'file'
    );
  }
}

export function createPackagedAppPackageJson(version, platform) {
  return {
    name: 'argo-desktop',
    productName: APP_NAME,
    version,
    description: 'Unified Electron desktop host for Argo Super Agent',
    license: 'Apache-2.0',
    private: true,
    type: 'module',
    main: './dist/main/index.js',
    appId: platform === 'darwin' ? MACOS_BUNDLE_ID : WINDOWS_APP_ID,
  };
}

export function stageSharedResources({
  repoRoot,
  resourcesDir,
  platform,
  version,
  nodeBin,
}) {
  const desktopDir = path.join(repoRoot, 'desktop');
  const webDistDir = path.join(repoRoot, 'web', 'dist');
  const runtimeSrcDir = path.join(repoRoot, 'runtime');

  // Remove Electron's default app placeholder so packaged Electron boots resources/app.
  const defaultAsar = path.join(resourcesDir, 'default_app.asar');
  if (fs.existsSync(defaultAsar)) {
    fs.rmSync(defaultAsar, { force: true });
  }

  // 1. Desktop main + preload app payload -> resources/app/
  const appDstDir = path.join(resourcesDir, 'app');
  fs.rmSync(appDstDir, { recursive: true, force: true });
  fs.mkdirSync(appDstDir, { recursive: true });
  copyTreePreservingSymlinks(path.join(desktopDir, 'dist'), path.join(appDstDir, 'dist'));
  fs.writeFileSync(
    path.join(appDstDir, 'package.json'),
    JSON.stringify(createPackagedAppPackageJson(version, platform), null, 2) + '\n',
    'utf8'
  );

  // 2. Built web workbench -> resources/web/
  const webDstDir = path.join(resourcesDir, 'web');
  fs.rmSync(webDstDir, { recursive: true, force: true });
  copyTreePreservingSymlinks(webDistDir, webDstDir);

  // 3. Embedded Node 24 + DSH runtime (production dependencies only) -> resources/runtime/
  const runtimeDstDir = path.join(resourcesDir, 'runtime');
  fs.rmSync(runtimeDstDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(runtimeDstDir, 'bin'), { recursive: true });

  const bundledNodeName = platform === 'win32' ? 'node.exe' : 'node';
  const bundledNodePath = path.join(runtimeDstDir, 'bin', bundledNodeName);
  fs.copyFileSync(nodeBin, bundledNodePath);
  if (platform !== 'win32') {
    fs.chmodSync(bundledNodePath, 0o755);
  }

  fs.copyFileSync(path.join(runtimeSrcDir, 'package.json'), path.join(runtimeDstDir, 'package.json'));
  copyTreePreservingSymlinks(path.join(runtimeSrcDir, 'config'), path.join(runtimeDstDir, 'config'));
  copyTreePreservingSymlinks(path.join(runtimeSrcDir, 'dist'), path.join(runtimeDstDir, 'dist'));
  copyTreePreservingSymlinks(path.join(runtimeSrcDir, 'node_modules'), path.join(runtimeDstDir, 'node_modules'));

  const prunedDevPackages = pruneDevDependenciesFromStagedRuntime(runtimeSrcDir, runtimeDstDir);

  return {
    appDstDir,
    webDstDir,
    runtimeDstDir,
    bundledNodePath,
    prunedDevPackages,
  };
}

export function verifyStagedResources({ resourcesDir, platform }) {
  const defaultAsar = path.join(resourcesDir, 'default_app.asar');
  if (fs.existsSync(defaultAsar)) {
    throw new Error(`Unexpected default_app.asar still present in staged resources: ${defaultAsar}`);
  }

  const requiredFiles = [
    path.join(resourcesDir, 'app', 'package.json'),
    path.join(resourcesDir, 'app', 'dist', 'main', 'index.js'),
    path.join(resourcesDir, 'app', 'dist', 'preload', 'index.cjs'),
    path.join(resourcesDir, 'web', 'index.html'),
    path.join(resourcesDir, 'runtime', 'package.json'),
    path.join(resourcesDir, 'runtime', 'dist', 'launcher.js'),
    path.join(resourcesDir, 'runtime', 'bin', platform === 'win32' ? 'node.exe' : 'node'),
    path.join(resourcesDir, 'runtime', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'),
  ];

  for (const filePath of requiredFiles) {
    assertExists(filePath, 'staged payload file', 'file');
  }
  assertExists(path.join(resourcesDir, 'runtime', 'config'), 'staged runtime config', 'dir');

  // Verify dev-only packages were pruned from staged runtime/node_modules.
  for (const devPkg of ['typescript', 'esbuild']) {
    const devPath = path.join(resourcesDir, 'runtime', 'node_modules', devPkg);
    if (fs.existsSync(devPath)) {
      throw new Error(`Dev dependency "${devPkg}" was not pruned from staged runtime: ${devPath}`);
    }
  }
}
