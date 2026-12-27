#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCliArgs } from './packaging/config.mjs';
import { packageMacOS } from './packaging/macos.mjs';
import { validateNode24Binary, validatePrerequisites } from './packaging/stagePayload.mjs';
import { packageWindows } from './packaging/windows.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_REPO_ROOT = path.resolve(__dirname, '..', '..');

function printHelp() {
  console.log(`Usage: node desktop/scripts/package.mjs <version> [options]

Examples:
  node desktop/scripts/package.mjs v0.3.0
  node desktop/scripts/package.mjs v0.3.0 --out-dir /tmp/argo-pkg-out

Options:
  --platform <darwin|win32>   Target platform (default: current OS)
  --arch <arm64|x64>          Target arch (default: arm64 on macOS, x64 on Windows)
  --out-dir <path>            Output directory (default: dist/desktop)
  --work-dir <path>           Isolated staging directory (auto-created in tmp if omitted)
  --node-bin <path>           Path to Node 24 binary to embed (default: process.execPath)
  --electron-dist <path>      Path to Electron dist (default: desktop/node_modules/electron/dist)
  --repo-root <path>          Repository root override
  --build-number <number>     Bundle build number (default: GITHUB_RUN_NUMBER or 1)
  --skip-archive              Stage bundle only without creating DMG/ZIP
  --skip-sign                 Skip macOS codesign (for fixture tests only)
  -h, --help                  Show this help message
`);
}

export function runPackaging(options) {
  validatePrerequisites({
    repoRoot: options.repoRoot,
    electronDist: options.electronDist,
    platform: options.platform,
  });

  const nodeVersion = validateNode24Binary(options.nodeBin, {
    targetPlatform: options.platform,
    targetArch: options.arch,
    allowNonNode24: options.allowNonNode24,
  });

  const ownsWorkDir = !options.workDir;
  const stageRoot = options.workDir
    ? (fs.mkdirSync(options.workDir, { recursive: true }), options.workDir)
    : fs.mkdtempSync(path.join(os.tmpdir(), 'argo-desktop-package-'));

  try {
    const result =
      options.platform === 'darwin'
        ? packageMacOS({ ...options, stageRoot })
        : packageWindows({ ...options, stageRoot });

    return {
      platform: options.platform,
      arch: options.arch,
      tag: options.tag,
      version: options.version,
      nodeVersion,
      ...result,
    };
  } finally {
    if (ownsWorkDir && !options.skipArchive) {
      fs.rmSync(stageRoot, { recursive: true, force: true });
    }
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  try {
    const parsed = parseCliArgs(process.argv.slice(2), DEFAULT_REPO_ROOT);
    if (parsed.help) {
      printHelp();
      process.exit(0);
    }

    const summary = runPackaging(parsed);
    console.log(JSON.stringify(summary, null, 2));
  } catch (err) {
    console.error(`[argo-desktop-package] ERROR: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
