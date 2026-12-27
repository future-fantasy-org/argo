/**
 * The persistent, application-owned DSH profile every argo-host-node boots: `<dataDir>/profile/`.
 *
 * The directory is an npm project whose manifest carries the ordered bundle selection (`dsh.profile.bundles`) and
 * the plugins the person installs; its `cordis.patch.yml` is the user/Plugin-Manager tweak layer. Argo's own policy
 * (disabled ACP surfaces, sandbox mode, persona) stays a launcher overlay shipped with the runtime, so it keeps
 * winning over user edits and upgrades with the app. Nothing here writes a credential: the bridge plugin reads its
 * runtime facts from the environment, never from a file under the profile.
 */
import fs from 'node:fs';
import path from 'node:path';
import { initProfile, loadProfileDirectory, type Profile } from '@deepseek-ai/dsh-app-boot';
import { INSTALL_ANCHOR } from '@deepseek-ai/dsh/profile-boot';

/** The profile name reported by `profileContext`; the directory itself lives under the Argo data directory. */
export const ARGO_PROFILE_NAME = 'argo';

/** The composition Argo has always run: the DSH base plus the ACP app bundle, with ACP surfaces disabled by policy. */
export const ARGO_PROFILE_BUNDLES = ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-acp-app'] as const;

/** Launcher overlay that mounts the argo-bridge plugin; rewritten on every launch because the build path moves. */
export const BRIDGE_OVERLAY_FILENAME = 'argo-plugin.patch.yml';

export type ArgoRuntimeMode = 'superagent' | 'readonly';

export interface ProfileBootstrapOptions {
  dataDir: string;
  mode: ArgoRuntimeMode;
  /** Absolute path of the built argo-bridge plugin entry. */
  bridgePluginPath: string;
  /** Directory holding `config/argo-superagent-patch.yml` and `config/argo-p0-patch.yml`. */
  runtimeRoot: string;
}

export interface ProfileBootstrap {
  /** `<dataDir>/profile`, created on this launch when it did not exist yet. */
  readonly dir: string;
  /** True when `initProfile` created the directory; false when an existing profile was reused. */
  readonly created: boolean;
  readonly profile: Profile;
  readonly installAnchor: string;
  /** Argo policy overlay followed by the bridge overlay, in application order. */
  readonly overlayPaths: readonly string[];
}

/** The policy overlay for a runtime mode; read-only hardening for `readonly`, full capability for `superagent`. */
export function policyPatchPath(runtimeRoot: string, mode: ArgoRuntimeMode): string {
  return path.join(runtimeRoot, 'config', mode === 'readonly' ? 'argo-p0-patch.yml' : 'argo-superagent-patch.yml');
}

/**
 * Mount the bridge plugin without any configuration: every `ArgoBridgeConfig` field falls back to `ARGO_RUNTIME_*`
 * environment variables, so the access token and every other runtime fact stay out of files under `dataDir`.
 */
export function renderBridgeOverlay(bridgePluginPath: string): string {
  return ['- insert:', '    - id: argo-bridge', `      name: ${JSON.stringify(bridgePluginPath)}`, ''].join('\n');
}

export function bootstrapProfile(options: ProfileBootstrapOptions): ProfileBootstrap {
  const dir = path.join(options.dataDir, 'profile');
  const existed = fs.existsSync(path.join(dir, 'package.json'));
  if (!existed) initProfile(dir, ARGO_PROFILE_BUNDLES);

  const bridgeOverlayPath = path.join(options.dataDir, BRIDGE_OVERLAY_FILENAME);
  const overlay = renderBridgeOverlay(options.bridgePluginPath);
  // Rewrite only when the content differs so HMR's overlay watch sees no spurious recomposition at startup.
  if (!fs.existsSync(bridgeOverlayPath) || fs.readFileSync(bridgeOverlayPath, 'utf8') !== overlay) {
    fs.writeFileSync(bridgeOverlayPath, overlay, { encoding: 'utf8', mode: 0o600 });
  }

  const overlays = [policyPatchPath(options.runtimeRoot, options.mode), bridgeOverlayPath];
  for (const overlayPath of overlays) {
    if (!fs.existsSync(overlayPath)) {
      throw new Error(`Argo runtime overlay missing: ${overlayPath}`);
    }
  }

  const profile = loadProfileDirectory('argo', dir, INSTALL_ANCHOR, { userLayer: true });
  for (const skipped of profile.skippedBundles) {
    console.error(`[argo-launcher] skipped bundle ${skipped.packageName}: ${skipped.reason}`);
  }
  return { dir, created: !existed, profile, installAnchor: INSTALL_ANCHOR, overlayPaths: overlays };
}
