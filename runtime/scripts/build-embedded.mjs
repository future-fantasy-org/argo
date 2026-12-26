import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const runtimeRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(runtimeRoot, '..');

const candidates = [
  path.join(runtimeRoot, 'node_modules', '.bin', 'esbuild'),
  path.join(repoRoot, 'web', 'node_modules', '.bin', 'esbuild'),
  'esbuild',
];

const esbuildBin = candidates.find((c) => c === 'esbuild' || fs.existsSync(c));
if (!esbuildBin) {
  console.error('Could not find esbuild binary');
  process.exit(1);
}

const outDir = path.join(runtimeRoot, 'dist', 'embedded');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'argo-embedded.js');

const result = spawnSync(
  esbuildBin,
  [
    path.join(runtimeRoot, 'src', 'host-embedded', 'browser-entry.ts'),
    '--bundle',
    '--platform=browser',
    '--target=es2022',
    '--format=iife',
    `--outfile=${outFile}`,
    '--sourcemap',
    '--minify',
  ],
  { stdio: 'inherit', cwd: runtimeRoot }
);

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

const stat = fs.statSync(outFile);
console.log(`Built ${path.relative(repoRoot, outFile)} (${(stat.size / 1024).toFixed(1)} KiB)`);
