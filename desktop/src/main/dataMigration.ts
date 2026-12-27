import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DesktopBridgeError, sanitizeForRenderer } from '../shared/bridge.js';

export const MIGRATION_MANIFEST_FILE = 'migration-manifest.json';
export const MIGRATION_STAGING_DIR = '.migration-staging';

export const NON_SECRET_MIGRATION_FILES = [
  'argo-kv.json',
  'agent-profile.json',
  'SOUL.md',
  'MEMORY.md',
  'superagent-state.json',
  'sessions.json',
  'config.json',
] as const;

export const NON_SECRET_MIGRATION_DIRS = [
  'workspaces',
  'sessions',
  'history',
  'plugins',
] as const;

export const SECRET_FILENAMES_NEVER_COPY = new Set([
  'argo-secrets.json',
  'secrets.json',
  'credentials.json',
  'credentials.enc.json',
  '.env',
  'keychain.json',
]);

export interface LegacyClientDescriptor {
  platform: NodeJS.Platform;
  legacyAppId: string;
  candidateDataDirName: string;
  legacyDataDirs: string[];
  credentialStoreRef: string;
}

export interface ReauthRequirement {
  kind: 'legacy_os_keystore' | 'legacy_secret_file';
  sourceRef: string;
  reason: 'LEGACY_KEYCHAIN_REAUTH' | 'LEGACY_DPAPI_REAUTH' | 'LEGACY_SECRET_FILE_NOT_EXPORTED';
  actionRequired: 'reauthorize_in_app';
}

export type MigrationStatus = 'not_started' | 'in_progress' | 'completed' | 'rolled_back';

export interface MigrationManifest {
  schemaVersion: 1;
  status: MigrationStatus;
  platform: NodeJS.Platform;
  sourceAppId: string;
  sourceDir: string;
  targetDir: string;
  attemptCount: number;
  migratedFiles: string[];
  migratedDirs: string[];
  reauthRequired: ReauthRequirement[];
  startedAt: string;
  completedAt: string | null;
  rolledBackAt: string | null;
  rollbackBackupDir: string | null;
}

export interface LegacyInspectionResult {
  sourceDir: string;
  exists: boolean;
  foundFiles: string[];
  foundDirs: string[];
  detectedSecretFiles: string[];
  reauthRequired: ReauthRequirement[];
}

export interface MigrationRunOptions {
  sourceDir: string;
  targetDir: string;
  platform?: NodeJS.Platform;
  sourceAppId?: string;
}

export interface MigrationRunResult {
  outcome: 'migrated' | 'already_migrated' | 'source_missing' | 'recovered_and_migrated';
  manifest: MigrationManifest | null;
}

export interface RollbackOptions {
  targetDir: string;
  backupParentDir?: string;
}

export interface RollbackResult {
  ok: boolean;
  backupDir: string;
  legacySourceDir: string;
  legacyReadable: boolean;
  preservedEntries: string[];
  manifest: MigrationManifest;
}

export function getLegacyClientDescriptor(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  homeDir: string = os.homedir()
): LegacyClientDescriptor {
  if (platform === 'darwin') {
    return {
      platform,
      legacyAppId: 'com.futurefantasy.argo.macos',
      candidateDataDirName: '.argo-desktop-runtime',
      legacyDataDirs: [
        path.join(homeDir, '.argo-runtime'),
        path.join(homeDir, 'Library', 'Application Support', 'Argo'),
        path.join(homeDir, 'Library', 'Application Support', 'com.futurefantasy.argo.macos'),
      ],
      credentialStoreRef: 'macos-keychain:com.futurefantasy.argo.macos',
    };
  }
  if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA?.trim() || path.join(homeDir, 'AppData', 'Local');
    return {
      platform,
      legacyAppId: 'FutureFantasy.Argo',
      candidateDataDirName: '.argo-desktop-runtime',
      legacyDataDirs: [
        path.join(localAppData, 'Argo', 'runtime-data'),
        path.join(localAppData, 'Argo'),
        path.join(homeDir, '.argo-runtime'),
      ],
      credentialStoreRef: 'windows-dpapi:FutureFantasy.Argo',
    };
  }
  return {
    platform,
    legacyAppId: 'com.futurefantasy.argo.desktop',
    candidateDataDirName: '.argo-desktop-runtime',
    legacyDataDirs: [path.join(homeDir, '.argo-runtime')],
    credentialStoreRef: 'linux-secret-service:argo',
  };
}

/**
 * Ensures the Electron candidate data directory is strictly isolated from the legacy data directory
 * so two app versions can never write to the same directory.
 */
export function assertIsolatedTargetDir(sourceDir: string, targetDir: string): void {
  const absSource = path.resolve(sourceDir);
  const absTarget = path.resolve(targetDir);

  if (absSource === absTarget) {
    throw new DesktopBridgeError(
      'INVALID_PARAMS',
      'Migration target directory must be isolated from the legacy source directory'
    );
  }
  if (
    absTarget.startsWith(`${absSource}${path.sep}`) ||
    absSource.startsWith(`${absTarget}${path.sep}`)
  ) {
    throw new DesktopBridgeError(
      'INVALID_PARAMS',
      'Migration target and legacy source directories must not be nested inside each other'
    );
  }
}

export function readMigrationManifest(targetDir: string): MigrationManifest | null {
  const manifestPath = path.join(path.resolve(targetDir), MIGRATION_MANIFEST_FILE);
  if (!fs.existsSync(manifestPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Partial<MigrationManifest>;
    if (parsed.schemaVersion !== 1 || typeof parsed.status !== 'string') {
      return null;
    }
    return parsed as MigrationManifest;
  } catch {
    return null;
  }
}

function writeManifestAtomic(targetDir: string, manifest: MigrationManifest): void {
  fs.mkdirSync(targetDir, { recursive: true });
  const manifestPath = path.join(targetDir, MIGRATION_MANIFEST_FILE);
  const tmpPath = `${manifestPath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmpPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  fs.renameSync(tmpPath, manifestPath);
}

export function inspectLegacyDataDir(
  sourceDir: string,
  platform: NodeJS.Platform = process.platform
): LegacyInspectionResult {
  const absSource = path.resolve(sourceDir);
  const descriptor = getLegacyClientDescriptor(platform);
  const reauthRequired: ReauthRequirement[] = [];

  if (!fs.existsSync(absSource) || !fs.statSync(absSource).isDirectory()) {
    return {
      sourceDir: absSource,
      exists: false,
      foundFiles: [],
      foundDirs: [],
      detectedSecretFiles: [],
      reauthRequired,
    };
  }

  const foundFiles: string[] = [];
  const foundDirs: string[] = [];
  const detectedSecretFiles: string[] = [];

  for (const fileName of NON_SECRET_MIGRATION_FILES) {
    const full = path.join(absSource, fileName);
    if (fs.existsSync(full) && fs.lstatSync(full).isFile()) {
      foundFiles.push(fileName);
    }
  }

  for (const dirName of NON_SECRET_MIGRATION_DIRS) {
    const full = path.join(absSource, dirName);
    if (fs.existsSync(full) && fs.lstatSync(full).isDirectory()) {
      foundDirs.push(dirName);
    }
  }

  for (const secretName of SECRET_FILENAMES_NEVER_COPY) {
    const full = path.join(absSource, secretName);
    if (fs.existsSync(full)) {
      detectedSecretFiles.push(secretName);
      reauthRequired.push({
        kind: 'legacy_secret_file',
        sourceRef: secretName,
        reason: 'LEGACY_SECRET_FILE_NOT_EXPORTED',
        actionRequired: 'reauthorize_in_app',
      });
    }
  }

  if (foundFiles.length > 0 || foundDirs.length > 0 || detectedSecretFiles.length > 0) {
    reauthRequired.push({
      kind: 'legacy_os_keystore',
      sourceRef: descriptor.credentialStoreRef,
      reason: platform === 'win32' ? 'LEGACY_DPAPI_REAUTH' : 'LEGACY_KEYCHAIN_REAUTH',
      actionRequired: 'reauthorize_in_app',
    });
  }

  return {
    sourceDir: absSource,
    exists: true,
    foundFiles,
    foundDirs,
    detectedSecretFiles,
    reauthRequired,
  };
}

function copyDirectorySkippingSecrets(srcDir: string, dstDir: string): void {
  fs.mkdirSync(dstDir, { recursive: true });
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    if (SECRET_FILENAMES_NEVER_COPY.has(entry.name.toLowerCase()) || /^\.env\./i.test(entry.name)) {
      continue;
    }
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyDirectorySkippingSecrets(srcPath, dstPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function copySanitizedConfigOrRawFile(srcFile: string, dstFile: string, fileName: string): void {
  if (fileName === 'config.json') {
    try {
      const parsed = JSON.parse(fs.readFileSync(srcFile, 'utf8')) as unknown;
      const sanitized = sanitizeForRenderer(parsed);
      fs.writeFileSync(dstFile, JSON.stringify(sanitized, null, 2) + '\n', 'utf8');
      return;
    } catch {
      // If config.json is not valid JSON, do not risk copying raw secrets.
      return;
    }
  }
  fs.copyFileSync(srcFile, dstFile);
}

/**
 * Performs copy-only, idempotent, crash-recoverable migration from a legacy data directory
 * into an isolated Electron candidate data directory.
 * Never modifies the legacy source directory and never copies or exports plaintext credentials.
 */
export function migrateFromLegacy(options: MigrationRunOptions): MigrationRunResult {
  const platform = options.platform ?? process.platform;
  const absSource = path.resolve(options.sourceDir);
  const absTarget = path.resolve(options.targetDir);
  assertIsolatedTargetDir(absSource, absTarget);

  const existingManifest = readMigrationManifest(absTarget);
  if (existingManifest?.status === 'completed') {
    return { outcome: 'already_migrated', manifest: existingManifest };
  }

  const inspection = inspectLegacyDataDir(absSource, platform);
  if (!inspection.exists) {
    return { outcome: 'source_missing', manifest: existingManifest };
  }

  fs.mkdirSync(absTarget, { recursive: true });
  assertIsolatedTargetDir(fs.realpathSync(absSource), fs.realpathSync(absTarget));
  if (existingManifest && existingManifest.sourceDir !== absSource) {
    throw new DesktopBridgeError('INVALID_PARAMS', 'Cannot resume migration from another source');
  }
  const descriptor = getLegacyClientDescriptor(platform);
  const stagingDir = path.join(absTarget, MIGRATION_STAGING_DIR);
  const wasInterrupted = existingManifest?.status === 'in_progress' || fs.existsSync(stagingDir);
  const attemptCount = (existingManifest?.attemptCount ?? 0) + 1;
  const now = new Date().toISOString();

  if (!wasInterrupted && fs.readdirSync(absTarget).length > 0) {
    throw new DesktopBridgeError('INVALID_PARAMS', 'Migration requires a new, empty candidate directory');
  }

  // Clean up any partial staging left by a prior interrupted run.
  fs.rmSync(stagingDir, { recursive: true, force: true });
  fs.mkdirSync(stagingDir, { recursive: true });

  const inProgressManifest: MigrationManifest = {
    schemaVersion: 1,
    status: 'in_progress',
    platform,
    sourceAppId: options.sourceAppId ?? descriptor.legacyAppId,
    sourceDir: absSource,
    targetDir: absTarget,
    attemptCount,
    migratedFiles: [],
    migratedDirs: [],
    reauthRequired: inspection.reauthRequired,
    startedAt: existingManifest?.startedAt ?? now,
    completedAt: null,
    rolledBackAt: null,
    rollbackBackupDir: null,
  };
  writeManifestAtomic(absTarget, inProgressManifest);

  const migratedFiles: string[] = [];
  const migratedDirs: string[] = [];

  for (const fileName of inspection.foundFiles) {
    const srcFile = path.join(absSource, fileName);
    const stagedFile = path.join(stagingDir, fileName);
    copySanitizedConfigOrRawFile(srcFile, stagedFile, fileName);
    if (fs.existsSync(stagedFile)) {
      migratedFiles.push(fileName);
    }
  }

  for (const dirName of inspection.foundDirs) {
    const srcSubdir = path.join(absSource, dirName);
    const stagedSubdir = path.join(stagingDir, dirName);
    copyDirectorySkippingSecrets(srcSubdir, stagedSubdir);
    migratedDirs.push(dirName);
  }

  // Promote staged files and directories into targetDir.
  for (const fileName of migratedFiles) {
    const stagedFile = path.join(stagingDir, fileName);
    const finalFile = path.join(absTarget, fileName);
    if (fs.existsSync(finalFile)) continue;
    fs.renameSync(stagedFile, finalFile);
  }

  for (const dirName of migratedDirs) {
    const stagedSubdir = path.join(stagingDir, dirName);
    const finalSubdir = path.join(absTarget, dirName);
    if (fs.existsSync(finalSubdir)) continue;
    fs.renameSync(stagedSubdir, finalSubdir);
  }

  fs.rmSync(stagingDir, { recursive: true, force: true });

  const completedManifest: MigrationManifest = {
    ...inProgressManifest,
    status: 'completed',
    migratedFiles,
    migratedDirs,
    completedAt: new Date().toISOString(),
  };
  writeManifestAtomic(absTarget, completedManifest);

  return {
    outcome: wasInterrupted ? 'recovered_and_migrated' : 'migrated',
    manifest: completedManifest,
  };
}

/**
 * Rolls back a migrated Electron candidate directory:
 * 1. Preserves all Electron-side data (including new files created after migration) into a backup snapshot.
 * 2. Removes active migrated working copies from targetDir so it cannot conflict.
 * 3. Verifies the original legacy source directory remains intact and readable.
 * 4. Records status='rolled_back' in migration-manifest.json.
 */
export function rollbackMigration(options: RollbackOptions): RollbackResult {
  const absTarget = path.resolve(options.targetDir);
  const manifest = readMigrationManifest(absTarget);
  if (!manifest) {
    throw new DesktopBridgeError('INVALID_PARAMS', 'No migration manifest found in target directory');
  }

  if (manifest.status !== 'completed' || manifest.targetDir !== absTarget ||
      !manifest.migratedFiles.every(file => (NON_SECRET_MIGRATION_FILES as readonly string[]).includes(file)) ||
      !manifest.migratedDirs.every(dir => (NON_SECRET_MIGRATION_DIRS as readonly string[]).includes(dir))) {
    throw new DesktopBridgeError('INVALID_PARAMS', 'Invalid rollback manifest');
  }
  const backupParent = options.backupParentDir
    ? path.resolve(options.backupParentDir)
    : path.dirname(absTarget);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(backupParent, `${path.basename(absTarget)}.rollback-backup-${stamp}`);
  assertIsolatedTargetDir(absTarget, backupDir);
  fs.mkdirSync(backupDir, { recursive: true });

  const preservedEntries: string[] = [];
  if (fs.existsSync(absTarget)) {
    for (const entry of fs.readdirSync(absTarget, { withFileTypes: true })) {
      if (entry.name === MIGRATION_STAGING_DIR) continue;
      const src = path.join(absTarget, entry.name);
      const dst = path.join(backupDir, entry.name);
      if (entry.isDirectory()) {
        fs.cpSync(src, dst, { recursive: true });
      } else if (entry.isFile()) {
        fs.copyFileSync(src, dst);
      }
      preservedEntries.push(entry.name);
    }
  }

  // Clean active migrated working copies in targetDir while preserving backupDir and updated manifest.
  for (const fileName of manifest.migratedFiles) {
    fs.rmSync(path.join(absTarget, fileName), { force: true });
  }
  for (const dirName of manifest.migratedDirs) {
    fs.rmSync(path.join(absTarget, dirName), { recursive: true, force: true });
  }
  fs.rmSync(path.join(absTarget, MIGRATION_STAGING_DIR), { recursive: true, force: true });

  let legacyReadable = false;
  try {
    if (fs.existsSync(manifest.sourceDir) && fs.statSync(manifest.sourceDir).isDirectory()) {
      fs.readdirSync(manifest.sourceDir);
      legacyReadable = true;
    }
  } catch {
    legacyReadable = false;
  }

  const rolledBackManifest: MigrationManifest = {
    ...manifest,
    status: 'rolled_back',
    rolledBackAt: new Date().toISOString(),
    rollbackBackupDir: backupDir,
  };
  writeManifestAtomic(absTarget, rolledBackManifest);

  return {
    ok: legacyReadable,
    backupDir,
    legacySourceDir: manifest.sourceDir,
    legacyReadable,
    preservedEntries,
    manifest: rolledBackManifest,
  };
}

export function getMigrationStatusView(targetDir: string): {
  status: MigrationStatus;
  sourceAppId: string | null;
  migratedFileCount: number;
  migratedDirCount: number;
  reauthRequired: ReauthRequirement[];
  completedAt: string | null;
  rolledBackAt: string | null;
} {
  const manifest = readMigrationManifest(targetDir);
  if (!manifest) {
    return {
      status: 'not_started',
      sourceAppId: null,
      migratedFileCount: 0,
      migratedDirCount: 0,
      reauthRequired: [],
      completedAt: null,
      rolledBackAt: null,
    };
  }
  return {
    status: manifest.status,
    sourceAppId: manifest.sourceAppId,
    migratedFileCount: manifest.migratedFiles.length,
    migratedDirCount: manifest.migratedDirs.length,
    reauthRequired: manifest.reauthRequired,
    completedAt: manifest.completedAt,
    rolledBackAt: manifest.rolledBackAt,
  };
}
