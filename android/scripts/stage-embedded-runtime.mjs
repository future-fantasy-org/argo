#!/usr/bin/env node
/**
 * Builds `@futurefantasy/argo-host-embedded` and stages it as an Android app asset.
 *
 * Run by the `bundleEmbeddedRuntime` Gradle task before every debug/release build so the
 * APK always carries the embedded runtime that the Headless WebView boots
 * (产品设计/07 §4.3, Android route A). Requires Node 24 and `npm ci` in `runtime/`.
 *
 * usage: node stage-embedded-runtime.mjs <assetsOutDir>
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const runtimeRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../runtime');
const outDir = process.argv[2];
if (!outDir) {
  console.error('usage: node stage-embedded-runtime.mjs <assetsOutDir>');
  process.exit(2);
}
if (!fs.existsSync(path.join(runtimeRoot, 'node_modules', 'esbuild', 'package.json'))) {
  console.error(
    `Embedded runtime toolchain is missing. Run \`npm ci\` in ${runtimeRoot} (requires Node 24), then build again.`
  );
  process.exit(1);
}

const build = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build:embedded'], {
  cwd: runtimeRoot,
  stdio: 'inherit',
});
if (build.status !== 0) {
  process.exit(build.status ?? 1);
}

const bundle = path.join(runtimeRoot, 'dist', 'embedded', 'argo-embedded.js');
const target = path.join(outDir, 'argo', 'argo-embedded.js');
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.copyFileSync(bundle, target);
console.log(`Staged embedded runtime: ${target} (${(fs.statSync(target).size / 1024).toFixed(1)} KiB)`);
