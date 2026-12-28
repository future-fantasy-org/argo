/**
 * The package manager argo-host-node hands to `@deepseek-ai/dsh-plugin-manager` through launcher facts.
 *
 * Argo ships a self-contained pnpm inside its runtime (`node_modules/pnpm`), executed by the very Node that runs the
 * host (the embedded Node 24 of a desktop or worker bundle). The manager runs it with a scrubbed environment plus
 * this invocation's `env`, so the only addition is the embedded Node's directory on `PATH`: dependency lifecycle
 * scripts (`node-gyp`, `postinstall`) then use the same Node as the host instead of whatever a machine happens to
 * have installed. No global pnpm, no external toolchain.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { ProfilePnpmInvocation } from '@deepseek-ai/dsh-app-boot';

/** Where the portable entry lives inside the `pnpm` package (`bin/pnpm.mjs` loads the bundled `dist/pnpm.mjs`). */
const PNPM_ENTRY = path.join('node_modules', 'pnpm', 'bin', 'pnpm.mjs');

export type PackageManagerSource = 'bundled' | 'system' | 'none';

export interface PackageManagerDescriptor {
  source: PackageManagerSource;
  version?: string;
}

/** Absolute path of the bundled pnpm entry, or undefined when the runtime was staged without it. */
export function resolveBundledPnpm(runtimeRoot: string): string | undefined {
  const entry = path.join(runtimeRoot, PNPM_ENTRY);
  return fs.existsSync(entry) ? entry : undefined;
}

/** Launcher fact for the profile: embedded Node runs the bundled pnpm; undefined falls back to `pnpm` on `PATH`. */
export function createPnpmInvocation(runtimeRoot: string): ProfilePnpmInvocation | undefined {
  const pnpmEntry = resolveBundledPnpm(runtimeRoot);
  if (!pnpmEntry) return undefined;
  const nodeDir = path.dirname(process.execPath);
  const inherited = process.env.PATH ?? '';
  return {
    command: process.execPath,
    args: [pnpmEntry],
    env: {
      PATH: inherited ? `${nodeDir}${path.delimiter}${inherited}` : nodeDir,
    },
  };
}

/** What `plugin.list` reports under `profile.packageManager`, derived from the live launcher fact. */
export function describePackageManager(invocation: ProfilePnpmInvocation | undefined): PackageManagerDescriptor {
  if (!invocation) return { source: 'system' };
  const manifest = path.resolve(invocation.args[0] ?? '', '..', '..', 'package.json');
  try {
    const parsed = JSON.parse(fs.readFileSync(manifest, 'utf8')) as { version?: unknown };
    return {
      source: 'bundled',
      ...(typeof parsed.version === 'string' ? { version: parsed.version } : {}),
    };
  } catch {
    return { source: 'bundled' };
  }
}
