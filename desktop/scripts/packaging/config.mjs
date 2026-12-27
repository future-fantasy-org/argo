import path from 'node:path';

export const APP_NAME = 'Argo';
export const MACOS_BUNDLE_ID = 'com.futurefantasy.argo.desktop';
export const MACOS_HELPER_BUNDLE_ID = 'com.futurefantasy.argo.desktop.helper';
export const WINDOWS_APP_ID = 'com.futurefantasy.argo.desktop';
export const EXPECTED_NODE_MAJOR = 24;

export function parseReleaseVersion(rawInput) {
  const raw = String(rawInput ?? '').trim();
  if (!raw) {
    throw new Error('Missing release version argument. Example: node desktop/scripts/package.mjs v0.3.0');
  }
  const version = raw.startsWith('v') ? raw.slice(1) : raw;
  const match = /^(\d+\.\d+\.\d+)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.exec(version);
  if (!match) {
    throw new Error(`Invalid release version "${raw}". Expected SemVer such as v0.3.0 or v0.3.0-rc.1.`);
  }
  const tag = raw.startsWith('v') ? raw : `v${version}`;
  const numericVersion = match[1];
  return { tag, version, numericVersion };
}

export function resolveTarget(platformInput, archInput) {
  const platform = platformInput || process.platform;
  if (platform !== 'darwin' && platform !== 'win32') {
    throw new Error(
      `Unsupported target platform "${platform}". Argo Electron packaging supports darwin (macOS arm64) and win32 (Windows x64).`
    );
  }

  const defaultArch = platform === 'darwin' ? 'arm64' : 'x64';
  const arch = archInput || defaultArch;

  if (platform === 'darwin' && arch !== 'arm64') {
    throw new Error(`Unsupported macOS architecture "${arch}". Expected arm64.`);
  }
  if (platform === 'win32' && arch !== 'x64') {
    throw new Error(`Unsupported Windows architecture "${arch}". Expected x64.`);
  }

  return { platform, arch };
}

export function getArtifactFileName(tag, platform, arch) {
  if (platform === 'darwin' && arch === 'arm64') {
    return `${APP_NAME}-${tag}-macos-arm64.dmg`;
  }
  if (platform === 'win32' && arch === 'x64') {
    return `${APP_NAME}-${tag}-windows-x64.zip`;
  }
  throw new Error(`Unsupported artifact target: ${platform}/${arch}`);
}

export function parseCliArgs(argv, defaultRepoRoot) {
  let versionArg = null;
  let platform = null;
  let arch = null;
  let outDir = null;
  let workDir = null;
  let nodeBin = null;
  let electronDist = null;
  let repoRoot = defaultRepoRoot;
  let buildNumber = process.env.GITHUB_RUN_NUMBER?.trim() || '1';
  let skipArchive = false;
  let skipSign = false;
  let allowNonNode24 = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--platform') {
      platform = argv[++i] ?? '';
    } else if (arg === '--arch') {
      arch = argv[++i] ?? '';
    } else if (arg === '--out-dir') {
      outDir = argv[++i] ?? '';
    } else if (arg === '--work-dir') {
      workDir = argv[++i] ?? '';
    } else if (arg === '--node-bin') {
      nodeBin = argv[++i] ?? '';
    } else if (arg === '--electron-dist') {
      electronDist = argv[++i] ?? '';
    } else if (arg === '--repo-root') {
      repoRoot = path.resolve(argv[++i] ?? '');
    } else if (arg === '--build-number') {
      buildNumber = argv[++i] ?? '1';
    } else if (arg === '--skip-archive') {
      skipArchive = true;
    } else if (arg === '--skip-sign') {
      skipSign = true;
    } else if (arg === '--allow-non-node24') {
      allowNonNode24 = true;
    } else if (arg === '--help' || arg === '-h') {
      return { help: true };
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else if (!versionArg) {
      versionArg = arg;
    } else {
      throw new Error(`Unexpected extra positional argument: ${arg}`);
    }
  }

  const release = parseReleaseVersion(versionArg);
  const target = resolveTarget(platform, arch);
  const resolvedOutDir = path.resolve(outDir || path.join(repoRoot, 'dist', 'desktop'));
  const resolvedWorkDir = workDir ? path.resolve(workDir) : null;
  const resolvedElectronDist = path.resolve(
    electronDist || path.join(repoRoot, 'desktop', 'node_modules', 'electron', 'dist')
  );
  const resolvedNodeBin = path.resolve(nodeBin || process.execPath);

  return {
    help: false,
    ...release,
    ...target,
    repoRoot,
    outDir: resolvedOutDir,
    workDir: resolvedWorkDir,
    electronDist: resolvedElectronDist,
    nodeBin: resolvedNodeBin,
    buildNumber: /^\d+$/.test(buildNumber) ? buildNumber : '1',
    skipArchive,
    skipSign,
    allowNonNode24,
  };
}
