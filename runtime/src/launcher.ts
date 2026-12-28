/**
 * argo-host-node launcher: boots the DSH kernel in-process against the persistent Argo profile.
 *
 * The launcher used to spawn `dsh --profile acp --patch …` as a child. It now owns the profile the way packaged DSH
 * applications do: `<dataDir>/profile` is initialized once as an application-owned npm project, loaded through
 * `loadProfileDirectory`, and handed to `runProfile` together with the bundled package manager. That is what enables
 * `dsh-plugin-manager` (and HMR for live recomposition) on the running host, so plugins install, toggle and remove
 * without a restart. Because the launcher *is* the DSH process, the desktop's IPC credential channel reaches the
 * bridge plugin directly and no secrets are relayed or persisted here.
 */
import path from 'node:path';
import { ListenPolicyError, resolveListenPolicy } from './host-node/listenPolicy.js';
import { fileURLToPath } from 'node:url';
import { StartupError, loadLayeredEnv } from '@deepseek-ai/dsh-app-boot';
import { runProfile } from '@deepseek-ai/dsh/profile-boot';
import { createPnpmInvocation } from './host-node/packageManager.js';
import { applyLauncherEnv, ensureDataDir, readLauncherEnv } from './host-node/launcherEnv.js';
import { bootstrapProfile } from './host-node/profileBootstrap.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const runtimeRoot = path.resolve(__dirname, '..');
const bridgePluginPath = path.join(__dirname, 'plugin', 'index.js');

const decisions = readLauncherEnv(process.env);
applyLauncherEnv(process.env, decisions);
// Fail before the kernel boots: a network-reachable gateway without a strong token must never listen.
try {
  resolveListenPolicy(process.env.ARGO_RUNTIME_HOST || '127.0.0.1', process.env.ARGO_RUNTIME_TOKEN || '');
} catch (err) {
  if (err instanceof ListenPolicyError) {
    process.stderr.write(`argo-host-node: ${err.message}\n`);
    process.exit(2);
  }
  throw err;
}
ensureDataDir(decisions.dataDir);

const boot = bootstrapProfile({
  dataDir: decisions.dataDir,
  mode: decisions.mode,
  bridgePluginPath,
  runtimeRoot,
});

try {
  const { shutdown } = await runProfile({
    environment: loadLayeredEnv('argo', runtimeRoot, (line) => process.stderr.write(`${line}\n`)),
    profile: 'argo',
    resolvedProfile: { profile: boot.profile, installAnchor: boot.installAnchor },
    patchFiles: [...boot.overlayPaths],
    args: [],
    packageManager: createPnpmInvocation(runtimeRoot),
  });
  // Electron closes the IPC channel when it stops owning the runtime; nothing may keep serving after that.
  process.once('disconnect', () => void shutdown.interrupt(0));
} catch (error) {
  if (error instanceof StartupError) {
    process.stderr.write(`argo-launcher: profile startup failed\n${error.message}\n`);
  } else {
    process.stderr.write(
      `argo-launcher: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`
    );
  }
  process.exit(1);
}
