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

function resolveBundledNodeBin(resourcesPath: string): string | null {
  const candidates =
    process.platform === 'win32'
      ? [
          path.join(resourcesPath, 'runtime', 'node', 'node.exe'),
          path.join(resourcesPath, 'runtime', 'node.exe'),
        ]
      : [
          path.join(resourcesPath, 'runtime', 'node', 'bin', 'node'),
          path.join(resourcesPath, 'runtime', 'bin', 'node'),
          path.join(resourcesPath, 'runtime', 'node'),
        ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function resolveDesktopPaths(options: PathResolutionOptions = {}): ResolvedDesktopPaths {
  const env = options.env ?? process.env;
  const desktopRoot = options.desktopRoot ?? path.resolve(__dirname, '..', '..');
  const repoRoot = path.resolve(desktopRoot, '..');
  const isPackaged = Boolean(options.isPackaged);
  const resourcesPath = options.resourcesPath ?? desktopRoot;

  const preloadPath = path.join(desktopRoot, 'dist', 'preload', 'index.cjs');

  const webDistDir = env.ARGO_DESKTOP_WEB_DIST?.trim()
    ? path.resolve(env.ARGO_DESKTOP_WEB_DIST.trim())
    : isPackaged
      ? path.join(resourcesPath, 'web')
      : path.join(repoRoot, 'web', 'dist');

  const launcherPath = env.ARGO_DESKTOP_LAUNCHER?.trim()
    ? path.resolve(env.ARGO_DESKTOP_LAUNCHER.trim())
    : isPackaged
      ? path.join(resourcesPath, 'runtime', 'dist', 'launcher.js')
      : path.join(repoRoot, 'runtime', 'dist', 'launcher.js');

  const runtimeCwd = env.ARGO_DESKTOP_RUNTIME_CWD?.trim()
    ? path.resolve(env.ARGO_DESKTOP_RUNTIME_CWD.trim())
    : isPackaged
      ? path.join(resourcesPath, 'runtime')
      : path.dirname(path.dirname(launcherPath));

  const bundledNode = isPackaged ? resolveBundledNodeBin(resourcesPath) : null;
  const nodeBin = env.ARGO_DESKTOP_NODE_BIN?.trim() || bundledNode || 'node';

  return {
    nodeBin,
    launcherPath,
    runtimeCwd,
    webDistDir,
    dataDir: defaultDesktopDataDir(env),
    preloadPath,
  };
}
