import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { writeSha256File } from './checksum.mjs';
import {
  APP_NAME,
  MACOS_BUNDLE_ID,
  MACOS_HELPER_BUNDLE_ID,
  getArtifactFileName,
} from './config.mjs';
import {
  copyTreePreservingSymlinks,
  stageSharedResources,
  verifyStagedResources,
} from './stagePayload.mjs';

const HELPER_SUFFIXES = ['', ' (GPU)', ' (Plugin)', ' (Renderer)'];

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function setPlistStringKey(plistXml, key, value) {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedVal = escapeXml(value);
  const pattern = new RegExp(`(<key>${escapedKey}<\\/key>\\s*<string>)([\\s\\S]*?)(<\\/string>)`);
  if (pattern.test(plistXml)) {
    return plistXml.replace(pattern, `$1${escapedVal}$3`);
  }
  const insertPoint = plistXml.lastIndexOf('</dict>');
  if (insertPoint === -1) {
    throw new Error(`Malformed Info.plist: missing closing </dict> while setting ${key}`);
  }
  const entry = `\t<key>${key}</key>\n\t<string>${escapedVal}</string>\n`;
  return plistXml.slice(0, insertPoint) + entry + plistXml.slice(insertPoint);
}

export function removePlistDictKey(plistXml, key) {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(
    `[ \\t]*<key>${escapedKey}<\\/key>\\s*<dict>[\\s\\S]*?<\\/dict>\\s*`,
    'g'
  );
  // Handle one level of nested <dict> (as in ElectronAsarIntegrity).
  const keyTag = `<key>${key}</key>`;
  const keyIdx = plistXml.indexOf(keyTag);
  if (keyIdx === -1) {
    return plistXml;
  }
  const afterKey = keyIdx + keyTag.length;
  const dictStart = plistXml.indexOf('<dict>', afterKey);
  if (dictStart === -1) {
    return plistXml.replace(pattern, '');
  }
  let depth = 0;
  let pos = dictStart;
  while (pos < plistXml.length) {
    const nextOpen = plistXml.indexOf('<dict>', pos);
    const nextClose = plistXml.indexOf('</dict>', pos);
    if (nextClose === -1) {
      throw new Error(`Malformed Info.plist: unclosed <dict> for key ${key}`);
    }
    if (nextOpen !== -1 && nextOpen < nextClose) {
      depth += 1;
      pos = nextOpen + '<dict>'.length;
    } else {
      depth -= 1;
      pos = nextClose + '</dict>'.length;
      if (depth === 0) {
        let lineStart = keyIdx;
        while (lineStart > 0 && (plistXml[lineStart - 1] === ' ' || plistXml[lineStart - 1] === '\t')) {
          lineStart -= 1;
        }
        while (pos < plistXml.length && (plistXml[pos] === '\r' || plistXml[pos] === '\n')) {
          pos += 1;
        }
        return plistXml.slice(0, lineStart) + plistXml.slice(pos);
      }
    }
  }
  return plistXml;
}

export function patchMainInfoPlist(plistXml, { numericVersion, buildNumber }) {
  let updated = removePlistDictKey(plistXml, 'ElectronAsarIntegrity');
  updated = setPlistStringKey(updated, 'CFBundleDisplayName', APP_NAME);
  updated = setPlistStringKey(updated, 'CFBundleExecutable', APP_NAME);
  updated = setPlistStringKey(updated, 'CFBundleIconFile', 'AppIcon.icns');
  updated = setPlistStringKey(updated, 'CFBundleIdentifier', MACOS_BUNDLE_ID);
  updated = setPlistStringKey(updated, 'CFBundleName', APP_NAME);
  updated = setPlistStringKey(updated, 'CFBundleShortVersionString', numericVersion);
  updated = setPlistStringKey(updated, 'CFBundleVersion', buildNumber);
  updated = setPlistStringKey(updated, 'CFBundleDevelopmentRegion', 'zh_CN');
  return updated;
}

export function patchHelperInfoPlist(plistXml, helperName) {
  let updated = setPlistStringKey(plistXml, 'CFBundleIdentifier', MACOS_HELPER_BUNDLE_ID);
  updated = setPlistStringKey(updated, 'CFBundleName', helperName);
  updated = setPlistStringKey(updated, 'CFBundleExecutable', helperName);
  return updated;
}

function isMachOBinary(filePath) {
  try {
    const stat = fs.lstatSync(filePath);
    if (!stat.isFile() || stat.size < 4) return false;
    const fd = fs.openSync(filePath, 'r');
    try {
      const buf = Buffer.allocUnsafe(4);
      fs.readSync(fd, buf, 0, 4, 0);
      const magic = buf.readUInt32BE(0);
      // Mach-O 32/64 big/little endian + Fat Mach-O
      return (
        magic === 0xfeedface ||
        magic === 0xcefaedfe ||
        magic === 0xfeedfacf ||
        magic === 0xcffaedfe ||
        magic === 0xcafebabe ||
        magic === 0xbebafeca
      );
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

function findMachOFiles(dirPath, results = []) {
  if (!fs.existsSync(dirPath)) return results;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      findMachOFiles(fullPath, results);
    } else if (entry.isFile()) {
      if (entry.name.endsWith('.node') || entry.name.endsWith('.dylib') || entry.name === 'node') {
        if (isMachOBinary(fullPath)) {
          results.push(fullPath);
        }
      }
    }
  }
  return results;
}

function codesignTarget(targetPath, identity, extraArgs = []) {
  execFileSync('codesign', ['--force', '--sign', identity, ...extraArgs, targetPath], {
    stdio: 'pipe',
  });
}

function signAndVerifyMacApp(appPath) {
  // Default to ad-hoc signing (`-`). Never read external certificates/credentials implicitly.
  const identity = process.env.ARGO_MACOS_SIGN_IDENTITY?.trim() || '-';
  const signFlags = identity === '-' ? [] : ['--options', 'runtime', '--timestamp'];

  // 1. Sign embedded Mach-O binaries inside Contents/Resources/runtime (node + native addons/dylibs).
  const runtimeDir = path.join(appPath, 'Contents', 'Resources', 'runtime');
  const machOFiles = findMachOFiles(runtimeDir);
  for (const filePath of machOFiles) {
    codesignTarget(filePath, identity, signFlags);
  }

  // 2. Sign frameworks and helper apps inside Contents/Frameworks.
  const frameworksDir = path.join(appPath, 'Contents', 'Frameworks');
  if (fs.existsSync(frameworksDir)) {
    const entries = fs.readdirSync(frameworksDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory() && entry.name.endsWith('.framework')) {
        codesignTarget(path.join(frameworksDir, entry.name), identity, ['--deep', ...signFlags]);
      }
    }
    for (const entry of entries) {
      if (entry.isDirectory() && entry.name.endsWith('.app')) {
        codesignTarget(path.join(frameworksDir, entry.name), identity, ['--deep', ...signFlags]);
      }
    }
  }

  // 3. Sign the outer Argo.app bundle.
  codesignTarget(appPath, identity, ['--deep', ...signFlags]);

  // 4. Verify signature integrity and bundle identifier.
  execFileSync('codesign', ['--verify', '--deep', '--strict', '--verbose=2', appPath], {
    stdio: 'pipe',
  });
  const dv = spawnSync('codesign', ['-dv', '--verbose=2', appPath], {
    encoding: 'utf8',
  });
  if (dv.status !== 0) {
    throw new Error(`codesign -dv failed for ${appPath}: ${dv.stderr || dv.stdout}`);
  }
  const sigMetadata = `${dv.stdout ?? ''}\n${dv.stderr ?? ''}`;
  if (!sigMetadata.includes(`Identifier=${MACOS_BUNDLE_ID}`)) {
    throw new Error(
      `Signed bundle identifier mismatch: expected Identifier=${MACOS_BUNDLE_ID} in:\n${sigMetadata}`
    );
  }
  return { identity, signedEmbeddedMachOCount: machOFiles.length, bundleIdentifier: MACOS_BUNDLE_ID };
}

export function packageMacOS({
  repoRoot,
  electronDist,
  stageRoot,
  outDir,
  tag,
  version,
  numericVersion,
  buildNumber,
  nodeBin,
  skipArchive,
  skipSign,
}) {
  const appPath = path.join(stageRoot, `${APP_NAME}.app`);
  fs.rmSync(appPath, { recursive: true, force: true });
  copyTreePreservingSymlinks(path.join(electronDist, 'Electron.app'), appPath);

  const contentsDir = path.join(appPath, 'Contents');
  const macOsDir = path.join(contentsDir, 'MacOS');
  const frameworksDir = path.join(contentsDir, 'Frameworks');
  const resourcesDir = path.join(contentsDir, 'Resources');

  // 1. Rename main executable Electron -> Argo.
  const oldExec = path.join(macOsDir, 'Electron');
  const newExec = path.join(macOsDir, APP_NAME);
  fs.renameSync(oldExec, newExec);
  fs.chmodSync(newExec, 0o755);

  // 2. Rename Helper apps & executables, and patch helper Info.plists.
  for (const suffix of HELPER_SUFFIXES) {
    const oldHelperName = `Electron Helper${suffix}`;
    const newHelperName = `${APP_NAME} Helper${suffix}`;
    const oldHelperApp = path.join(frameworksDir, `${oldHelperName}.app`);
    const newHelperApp = path.join(frameworksDir, `${newHelperName}.app`);
    if (!fs.existsSync(oldHelperApp)) continue;

    fs.renameSync(oldHelperApp, newHelperApp);
    const oldHelperExec = path.join(newHelperApp, 'Contents', 'MacOS', oldHelperName);
    const newHelperExec = path.join(newHelperApp, 'Contents', 'MacOS', newHelperName);
    if (fs.existsSync(oldHelperExec)) {
      fs.renameSync(oldHelperExec, newHelperExec);
      fs.chmodSync(newHelperExec, 0o755);
    }

    const helperPlistPath = path.join(newHelperApp, 'Contents', 'Info.plist');
    const helperPlist = fs.readFileSync(helperPlistPath, 'utf8');
    fs.writeFileSync(helperPlistPath, patchHelperInfoPlist(helperPlist, newHelperName), 'utf8');
  }

  // 3. Replace Electron icon with original Argo AppIcon.icns.
  const electronIcns = path.join(resourcesDir, 'electron.icns');
  if (fs.existsSync(electronIcns)) {
    fs.rmSync(electronIcns, { force: true });
  }
  const sourceIcns = path.join(repoRoot, 'macos', 'Sources', 'ArgoMac', 'Resources', 'AppIcon.icns');
  fs.copyFileSync(sourceIcns, path.join(resourcesDir, 'AppIcon.icns'));

  // 4. Patch main Contents/Info.plist with distinct desktop bundle ID.
  const mainPlistPath = path.join(contentsDir, 'Info.plist');
  const mainPlist = fs.readFileSync(mainPlistPath, 'utf8');
  fs.writeFileSync(mainPlistPath, patchMainInfoPlist(mainPlist, { numericVersion, buildNumber }), 'utf8');

  if (process.platform === 'darwin') {
    execFileSync('plutil', ['-lint', mainPlistPath], { stdio: 'pipe' });
  }

  // 5. Preserve Argo, Electron, and Chromium licenses inside Resources.
  fs.copyFileSync(path.join(repoRoot, 'LICENSE'), path.join(resourcesDir, 'LICENSE'));
  fs.copyFileSync(path.join(repoRoot, 'NOTICE'), path.join(resourcesDir, 'NOTICE'));
  const electronLicense = path.join(electronDist, 'LICENSE');
  if (fs.existsSync(electronLicense)) {
    fs.copyFileSync(electronLicense, path.join(resourcesDir, 'LICENSE.electron'));
  }
  const chromiumLicenses = path.join(electronDist, 'LICENSES.chromium.html');
  if (fs.existsSync(chromiumLicenses)) {
    fs.copyFileSync(chromiumLicenses, path.join(resourcesDir, 'LICENSES.chromium.html'));
  }

  // 6. Stage desktop app, web/dist, and embedded Node 24 + DSH production runtime.
  const staged = stageSharedResources({
    repoRoot,
    resourcesDir,
    platform: 'darwin',
    version,
    nodeBin,
  });
  verifyStagedResources({ resourcesDir, platform: 'darwin' });

  // 7. Code sign & verify Argo.app (mandatory on macOS unless explicitly skipped for fixture tests).
  let signing = { skipped: true };
  if (!skipSign && process.platform === 'darwin') {
    signing = { skipped: false, ...signAndVerifyMacApp(appPath) };
  }

  if (skipArchive) {
    return {
      appPath,
      artifactPath: null,
      checksumPath: null,
      sha256: null,
      signing,
      prunedDevPackages: staged.prunedDevPackages,
    };
  }

  // 8. Package into UDZO DMG with /Applications symlink and verify with hdiutil.
  const dmgStageDir = path.join(stageRoot, 'dmg-stage');
  fs.rmSync(dmgStageDir, { recursive: true, force: true });
  fs.mkdirSync(dmgStageDir, { recursive: true });
  copyTreePreservingSymlinks(appPath, path.join(dmgStageDir, `${APP_NAME}.app`));
  fs.symlinkSync('/Applications', path.join(dmgStageDir, 'Applications'));

  fs.mkdirSync(outDir, { recursive: true });
  const artifactPath = path.join(outDir, getArtifactFileName(tag, 'darwin', 'arm64'));
  fs.rmSync(artifactPath, { force: true });

  execFileSync(
    'hdiutil',
    ['create', '-volname', APP_NAME, '-srcfolder', dmgStageDir, '-ov', '-format', 'UDZO', artifactPath],
    { stdio: 'inherit' }
  );
  execFileSync('hdiutil', ['verify', artifactPath], { stdio: 'pipe' });

  const { sha256, checksumPath } = writeSha256File(artifactPath);

  return {
    appPath,
    artifactPath,
    checksumPath,
    sha256,
    signing,
    prunedDevPackages: staged.prunedDevPackages,
  };
}
