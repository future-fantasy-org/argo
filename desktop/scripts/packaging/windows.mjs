import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { writeSha256File } from './checksum.mjs';
import { APP_NAME, getArtifactFileName } from './config.mjs';
import {
  copyTreePreservingSymlinks,
  stageSharedResources,
  verifyStagedResources,
} from './stagePayload.mjs';

const REQUIRED_ZIP_ENTRIES = [
  `${APP_NAME}.exe`,
  'LICENSE',
  'NOTICE',
  'resources/AppIcon.ico',
  'resources/app/package.json',
  'resources/app/dist/main/index.js',
  'resources/app/dist/preload/index.cjs',
  'resources/web/index.html',
  'resources/runtime/package.json',
  'resources/runtime/dist/launcher.js',
  'resources/runtime/bin/node.exe',
  'resources/runtime/node_modules/@deepseek-ai/dsh/package.json',
];

function runPowerShell(script, args, { capture = false } = {}) {
  const candidates = ['pwsh', 'powershell'];
  let lastErr = null;
  for (const bin of candidates) {
    try {
      return execFileSync(bin, ['-NoProfile', '-NonInteractive', '-Command', script, ...args], {
        encoding: capture ? 'utf8' : undefined,
        stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
      });
    } catch (err) {
      if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
        lastErr = err;
        continue;
      }
      throw err;
    }
  }
  throw lastErr ?? new Error('Neither pwsh nor powershell was found on PATH.');
}

function createZipArchive(sourceDir, zipPath) {
  fs.rmSync(zipPath, { force: true });
  if (process.platform === 'win32') {
    const script = [
      'Add-Type -AssemblyName System.IO.Compression.FileSystem;',
      '[System.IO.Compression.ZipFile]::CreateFromDirectory($args[0], $args[1], [System.IO.Compression.CompressionLevel]::Optimal, $false);',
    ].join(' ');
    runPowerShell(script, [sourceDir, zipPath]);
  } else {
    execFileSync('zip', ['-qry', zipPath, '.'], {
      cwd: sourceDir,
      stdio: 'inherit',
    });
  }
}

function listZipEntries(zipPath) {
  if (process.platform === 'win32') {
    const script = [
      'Add-Type -AssemblyName System.IO.Compression.FileSystem;',
      '$z = [System.IO.Compression.ZipFile]::OpenRead($args[0]);',
      'try { $z.Entries | ForEach-Object { $_.FullName -replace "\\\\", "/" } } finally { $z.Dispose() }',
    ].join(' ');
    const output = runPowerShell(script, [zipPath], { capture: true });
    return String(output)
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  }
  const output = execFileSync('unzip', ['-Z1', zipPath], { encoding: 'utf8' });
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function verifyWindowsZip(zipPath) {
  const entries = new Set(listZipEntries(zipPath));
  for (const required of REQUIRED_ZIP_ENTRIES) {
    if (!entries.has(required)) {
      throw new Error(`Windows ZIP verification failed: missing "${required}" in ${zipPath}`);
    }
  }
  if (entries.has('electron.exe')) {
    throw new Error(`Windows ZIP verification failed: unrenamed "electron.exe" found in ${zipPath}`);
  }
  if (entries.has('resources/default_app.asar')) {
    throw new Error(`Windows ZIP verification failed: "resources/default_app.asar" still present in ${zipPath}`);
  }
  return { entryCount: entries.size };
}

function maybePatchWindowsExecutable(exePath, iconPath, { numericVersion }) {
  const rceditPath = process.env.RCEDIT_PATH?.trim();
  if (!rceditPath || process.platform !== 'win32' || !fs.existsSync(rceditPath)) {
    return { patched: false };
  }
  execFileSync(
    rceditPath,
    [
      exePath,
      '--set-icon',
      iconPath,
      '--set-file-version',
      numericVersion,
      '--set-product-version',
      numericVersion,
      '--set-version-string',
      'ProductName',
      APP_NAME,
      '--set-version-string',
      'FileDescription',
      'Argo Super Agent',
      '--set-version-string',
      'CompanyName',
      'Future Fantasy',
      '--set-version-string',
      'OriginalFilename',
      `${APP_NAME}.exe`,
    ],
    { stdio: 'pipe' }
  );
  return { patched: true, rceditPath };
}

export function packageWindows({
  repoRoot,
  electronDist,
  stageRoot,
  outDir,
  tag,
  version,
  numericVersion,
  nodeBin,
  skipArchive,
}) {
  const appStageDir = path.join(stageRoot, 'argo-windows-x64');
  fs.rmSync(appStageDir, { recursive: true, force: true });
  copyTreePreservingSymlinks(electronDist, appStageDir);

  // 1. Preserve Electron LICENSE as LICENSE.electron, keep LICENSES.chromium.html, add Argo LICENSE & NOTICE.
  const electronLicense = path.join(appStageDir, 'LICENSE');
  if (fs.existsSync(electronLicense)) {
    fs.renameSync(electronLicense, path.join(appStageDir, 'LICENSE.electron'));
  }
  fs.copyFileSync(path.join(repoRoot, 'LICENSE'), path.join(appStageDir, 'LICENSE'));
  fs.copyFileSync(path.join(repoRoot, 'NOTICE'), path.join(appStageDir, 'NOTICE'));

  // 2. Rename electron.exe -> Argo.exe at ZIP root.
  const oldExe = path.join(appStageDir, 'electron.exe');
  const newExe = path.join(appStageDir, `${APP_NAME}.exe`);
  fs.renameSync(oldExe, newExe);

  const resourcesDir = path.join(appStageDir, 'resources');
  fs.mkdirSync(resourcesDir, { recursive: true });

  // 3. Stage desktop app, web/dist, and embedded Node 24 + DSH production runtime.
  const staged = stageSharedResources({
    repoRoot,
    resourcesDir,
    platform: 'win32',
    version,
    nodeBin,
  });

  // 4. Copy original Windows AppIcon.ico into resources/ and resources/app/assets/.
  const sourceIco = path.join(repoRoot, 'windows', 'src', 'Argo.Windows', 'Assets', 'AppIcon.ico');
  const stagedIco = path.join(resourcesDir, 'AppIcon.ico');
  fs.copyFileSync(sourceIco, stagedIco);
  const appAssetsDir = path.join(resourcesDir, 'app', 'assets');
  fs.mkdirSync(appAssetsDir, { recursive: true });
  fs.copyFileSync(sourceIco, path.join(appAssetsDir, 'AppIcon.ico'));

  const pePatch = maybePatchWindowsExecutable(newExe, stagedIco, { numericVersion });

  verifyStagedResources({ resourcesDir, platform: 'win32' });

  if (skipArchive) {
    return {
      appDir: appStageDir,
      artifactPath: null,
      checksumPath: null,
      sha256: null,
      pePatch,
      prunedDevPackages: staged.prunedDevPackages,
    };
  }

  // 5. Create ZIP with Argo.exe at root, verify contents, and write SHA-256 checksum.
  fs.mkdirSync(outDir, { recursive: true });
  const artifactPath = path.join(outDir, getArtifactFileName(tag, 'win32', 'x64'));
  createZipArchive(appStageDir, artifactPath);
  const zipVerification = verifyWindowsZip(artifactPath);
  const { sha256, checksumPath } = writeSha256File(artifactPath);

  return {
    appDir: appStageDir,
    artifactPath,
    checksumPath,
    sha256,
    pePatch,
    zipVerification,
    prunedDevPackages: staged.prunedDevPackages,
  };
}
