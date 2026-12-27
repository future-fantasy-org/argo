import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface ResolvedDesktopPaths {
  nodeBin: string;
  launcherPath: string;
  runtimeCwd: string;
  webDistDir: string;
  dataDir: string;
  preloadPath: string;
}

export interface PathResolutionOptions {
  env?: NodeJS.ProcessEnv;
  resourcesPath?: string;
  isPackaged?: boolean;
  desktopRoot?: string;
  platform?: NodeJS.Platform;
}

function defaultDesktopDataDir(env: NodeJS.ProcessEnv): string {
  if (env.ARGO_DESKTOP_DATA_DIR?.trim()) {
    return path.resolve(env.ARGO_DESKTOP_DATA_DIR.trim());
  }
  if (env.ARGO_RUNTIME_DATA_DIR?.trim()) {
    return path.resolve(env.ARGO_RUNTIME_DATA_DIR.trim());
  }
  return path.join(os.homedir(), '.argo-desktop-runtime');
}

function isWithinRoot(rootDir: string, targetPath: string): boolean {
  const realRoot = fs.realpathSync(rootDir);
  const realTarget = fs.realpathSync(targetPath);
  const relative = path.relative(realRoot, realTarget);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function assertBundledFile(resourcesPath: string, candidatePath: string, label: string): string {
  if (!fs.existsSync(candidatePath) || !fs.statSync(candidatePath).isFile()) {
    throw new Error(`Packaged ${label} not found at ${candidatePath}`);
  }
  if (!isWithinRoot(resourcesPath, candidatePath)) {
    throw new Error(`Packaged ${label} must stay inside app resources: ${candidatePath}`);
  }
  return candidatePath;
}

function assertBundledDir(resourcesPath: string, candidatePath: string, label: string): string {
  if (!fs.existsSync(candidatePath) || !fs.statSync(candidatePath).isDirectory()) {
    throw new Error(`Packaged ${label} directory not found at ${candidatePath}`);
  }
  if (!isWithinRoot(resourcesPath, candidatePath)) {
    throw new Error(`Packaged ${label} directory must stay inside app resources: ${candidatePath}`);
  }
  return candidatePath;
}

function resolveBundledNodeBin(resourcesPath: string, platform: NodeJS.Platform): string {
  const candidates =
    platform === 'win32'
      ? [
          path.join(resourcesPath, 'runtime', 'bin', 'node.exe'),
          path.join(resourcesPath, 'runtime', 'node', 'node.exe'),
          path.join(resourcesPath, 'runtime', 'node.exe'),
        ]
      : [
          path.join(resourcesPath, 'runtime', 'bin', 'node'),
          path.join(resourcesPath, 'runtime', 'node', 'bin', 'node'),
        ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      if (!isWithinRoot(resourcesPath, candidate)) {
        throw new Error(`Packaged Node binary escapes app resources: ${candidate}`);
      }
      if (platform !== 'win32') {
        try {
          fs.accessSync(candidate, fs.constants.X_OK);
        } catch {
          throw new Error(`Packaged Node binary is not executable: ${candidate}`);
        }
      }
      return candidate;
    }
  }

  throw new Error(
    `Bundled Node 24 executable not found in packaged resources (${candidates.join(', ')}). Refusing to fall back to PATH.`
  );
}

export function resolveDesktopPaths(options: PathResolutionOptions = {}): ResolvedDesktopPaths {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const desktopRoot = options.desktopRoot ?? path.resolve(__dirname, '..', '..');
  const repoRoot = path.resolve(desktopRoot, '..');
  const isPackaged = Boolean(options.isPackaged);
  const resourcesPath = options.resourcesPath ?? desktopRoot;

  if (isPackaged) {
    if (!fs.existsSync(resourcesPath) || !fs.statSync(resourcesPath).isDirectory()) {
      throw new Error(`Packaged resources directory not found: ${resourcesPath}`);
    }

    // In packaged builds, always resolve binaries and resources strictly inside the bundle.
    // Never honor external executable/script overrides or fall back to PATH.
    const runtimeCwd = assertBundledDir(resourcesPath, path.join(resourcesPath, 'runtime'), 'runtime');
    const launcherPath = assertBundledFile(
      resourcesPath,
      path.join(runtimeCwd, 'dist', 'launcher.js'),
      'runtime launcher'
    );
    const webDistDir = assertBundledDir(resourcesPath, path.join(resourcesPath, 'web'), 'web');
    assertBundledFile(resourcesPath, path.join(webDistDir, 'index.html'), 'web entry');
    const nodeBin = resolveBundledNodeBin(resourcesPath, platform);
    const preloadPath = assertBundledFile(
      resourcesPath,
      path.join(desktopRoot, 'dist', 'preload', 'index.cjs'),
      'preload script'
    );

    return {
      nodeBin,
      launcherPath,
      runtimeCwd,
      webDistDir,
      dataDir: defaultDesktopDataDir(env),
      preloadPath,
    };
  }

  const preloadPath = path.join(desktopRoot, 'dist', 'preload', 'index.cjs');

  const webDistDir = env.ARGO_DESKTOP_WEB_DIST?.trim()
    ? path.resolve(env.ARGO_DESKTOP_WEB_DIST.trim())
    : path.join(repoRoot, 'web', 'dist');

  const launcherPath = env.ARGO_DESKTOP_LAUNCHER?.trim()
    ? path.resolve(env.ARGO_DESKTOP_LAUNCHER.trim())
    : path.join(repoRoot, 'runtime', 'dist', 'launcher.js');

  const runtimeCwd = env.ARGO_DESKTOP_RUNTIME_CWD?.trim()
    ? path.resolve(env.ARGO_DESKTOP_RUNTIME_CWD.trim())
    : path.dirname(path.dirname(launcherPath));

  const nodeBin = env.ARGO_DESKTOP_NODE_BIN?.trim() || 'node';

  return {
    nodeBin,
    launcherPath,
    runtimeCwd,
    webDistDir,
    dataDir: defaultDesktopDataDir(env),
    preloadPath,
  };
}
