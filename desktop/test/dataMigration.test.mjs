import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { DesktopBridgeError } from '../dist/shared/bridge.js';
import {
  assertIsolatedTargetDir,
  getLegacyClientDescriptor,
  getMigrationStatusView,
  MIGRATION_MANIFEST_FILE,
  MIGRATION_STAGING_DIR,
  migrateFromLegacy,
  rollbackMigration,
} from '../dist/main/dataMigration.js';

function createSyntheticLegacyFixture(rootDir) {
  const legacyDir = path.join(rootDir, 'legacy-argo-copy');
  fs.mkdirSync(path.join(legacyDir, 'workspaces', 'space-1', 'sess-a'), { recursive: true });
  fs.mkdirSync(path.join(legacyDir, 'sessions'), { recursive: true });

  fs.writeFileSync(path.join(legacyDir, 'argo-kv.json'), JSON.stringify({ theme: 'dark', lang: 'zh' }), 'utf8');
  fs.writeFileSync(path.join(legacyDir, 'SOUL.md'), '# Synthetic Soul\n', 'utf8');
  fs.writeFileSync(
    path.join(legacyDir, 'config.json'),
    JSON.stringify({ model: 'deepseek-chat', apiKey: 'sk-synthetic-must-not-copy' }),
    'utf8'
  );
  // Synthetic legacy secret file that must NEVER be copied or exported.
  fs.writeFileSync(
    path.join(legacyDir, 'argo-secrets.json'),
    JSON.stringify({ apiKey: 'sk-synthetic-legacy-secret-do-not-export' }),
    'utf8'
  );
  fs.writeFileSync(
    path.join(legacyDir, 'workspaces', 'space-1', 'sess-a', 'deliverable.md'),
    '# Draft deliverable\n',
    'utf8'
  );
  fs.writeFileSync(
    path.join(legacyDir, 'sessions', 'sess-a.json'),
    JSON.stringify({ id: 'sess-a', title: 'Synthetic Session' }),
    'utf8'
  );
  return legacyDir;
}

test('getLegacyClientDescriptor and assertIsolatedTargetDir enforce platform metadata and directory isolation', () => {
  const mac = getLegacyClientDescriptor('darwin', {}, '/Users/synthetic');
  assert.equal(mac.legacyAppId, 'com.futurefantasy.argo.macos');
  assert.equal(mac.credentialStoreRef, 'macos-keychain:com.futurefantasy.argo.macos');

  const win = getLegacyClientDescriptor('win32', { LOCALAPPDATA: 'C:\\Users\\synthetic\\AppData\\Local' }, 'C:\\Users\\synthetic');
  assert.equal(win.legacyAppId, 'FutureFantasy.Argo');
  assert.equal(win.credentialStoreRef, 'windows-dpapi:FutureFantasy.Argo');

  const base = path.join(os.tmpdir(), 'argo-iso-check');
  assert.throws(() => assertIsolatedTargetDir(base, base), DesktopBridgeError);
  assert.throws(() => assertIsolatedTargetDir(base, path.join(base, 'nested')), DesktopBridgeError);
  assert.throws(() => assertIsolatedTargetDir(path.join(base, 'nested'), base), DesktopBridgeError);
});

test('migrateFromLegacy copies non-secret test data, flags reauth without exporting secrets, is idempotent, recovers from interruption, and rolls back cleanly', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-migration-test-'));
  try {
    const legacyDir = createSyntheticLegacyFixture(tmpRoot);
    const targetDir = path.join(tmpRoot, 'electron-candidate-data');

    // 1. First migration run.
    const first = migrateFromLegacy({ sourceDir: legacyDir, targetDir, platform: 'darwin' });
    assert.equal(first.outcome, 'migrated');
    assert.ok(first.manifest);
    assert.equal(first.manifest.status, 'completed');
    assert.equal(fs.existsSync(path.join(targetDir, 'SOUL.md')), true);
    assert.equal(fs.existsSync(path.join(targetDir, 'workspaces', 'space-1', 'sess-a', 'deliverable.md')), true);
    assert.equal(fs.existsSync(path.join(targetDir, 'sessions', 'sess-a.json')), true);

    // Secret file must NEVER be copied, and config.json must have apiKey stripped.
    assert.equal(fs.existsSync(path.join(targetDir, 'argo-secrets.json')), false);
    const migratedConfig = fs.readFileSync(path.join(targetDir, 'config.json'), 'utf8');
    assert.equal(migratedConfig.includes('sk-synthetic-must-not-copy'), false);
    assert.equal(migratedConfig.includes('deepseek-chat'), true);

    // Re-authorization requirements are recorded explicitly.
    const reasons = first.manifest.reauthRequired.map((r) => r.reason);
    assert.ok(reasons.includes('LEGACY_SECRET_FILE_NOT_EXPORTED'));
    assert.ok(reasons.includes('LEGACY_KEYCHAIN_REAUTH'));

    // 2. Idempotency: modify a file in Electron targetDir and re-run -> must NOT re-import or overwrite.
    fs.writeFileSync(path.join(targetDir, 'SOUL.md'), '# Updated in Electron\n', 'utf8');
    const second = migrateFromLegacy({ sourceDir: legacyDir, targetDir, platform: 'darwin' });
    assert.equal(second.outcome, 'already_migrated');
    assert.equal(fs.readFileSync(path.join(targetDir, 'SOUL.md'), 'utf8'), '# Updated in Electron\n');

    // Original legacy file remains untouched.
    assert.equal(fs.readFileSync(path.join(legacyDir, 'SOUL.md'), 'utf8'), '# Synthetic Soul\n');

    // 3. Rollback preserves new Electron data in backup snapshot and verifies legacy source readable.
    fs.writeFileSync(path.join(targetDir, 'electron-only-note.txt'), 'new electron work', 'utf8');
    const rollback = rollbackMigration({ targetDir, backupParentDir: tmpRoot });
    assert.equal(rollback.ok, true);
    assert.equal(rollback.legacyReadable, true);
    assert.equal(rollback.manifest.status, 'rolled_back');
    assert.equal(fs.existsSync(path.join(rollback.backupDir, 'electron-only-note.txt')), true);
    assert.equal(fs.readFileSync(path.join(rollback.backupDir, 'SOUL.md'), 'utf8'), '# Updated in Electron\n');
    // Migrated working copies cleared from targetDir.
    assert.equal(fs.existsSync(path.join(targetDir, 'SOUL.md')), false);
    // Legacy source still completely intact.
    assert.equal(fs.existsSync(path.join(legacyDir, 'workspaces', 'space-1', 'sess-a', 'deliverable.md')), true);
    assert.equal(getMigrationStatusView(targetDir).status, 'rolled_back');

    // 4. Interruption recovery: simulate a crashed migration (in_progress + leftover staging).
    const recoveryTarget = path.join(tmpRoot, 'electron-recovery-target');
    fs.mkdirSync(path.join(recoveryTarget, MIGRATION_STAGING_DIR), { recursive: true });
    fs.writeFileSync(path.join(recoveryTarget, MIGRATION_STAGING_DIR, 'partial.tmp'), 'partial', 'utf8');
    fs.writeFileSync(
      path.join(recoveryTarget, MIGRATION_MANIFEST_FILE),
      JSON.stringify({
        schemaVersion: 1,
        status: 'in_progress',
        platform: 'win32',
        sourceAppId: 'FutureFantasy.Argo',
        sourceDir: legacyDir,
        targetDir: recoveryTarget,
        attemptCount: 1,
        migratedFiles: [],
        migratedDirs: [],
        reauthRequired: [],
        startedAt: new Date().toISOString(),
        completedAt: null,
        rolledBackAt: null,
        rollbackBackupDir: null,
      }),
      'utf8'
    );

    const recovered = migrateFromLegacy({ sourceDir: legacyDir, targetDir: recoveryTarget, platform: 'win32' });
    assert.equal(recovered.outcome, 'recovered_and_migrated');
    assert.equal(recovered.manifest?.attemptCount, 2);
    assert.equal(recovered.manifest?.status, 'completed');
    assert.equal(fs.existsSync(path.join(recoveryTarget, MIGRATION_STAGING_DIR)), false);
    assert.equal(fs.existsSync(path.join(recoveryTarget, 'SOUL.md')), true);
    assert.ok(recovered.manifest?.reauthRequired.some((r) => r.reason === 'LEGACY_DPAPI_REAUTH'));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('migration refuses a populated target and rollback rejects an unexpected path', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-rollback-'))
  try {
    const sourceDir = path.join(root, 'legacy')
    const targetDir = path.join(root, 'candidate')
    fs.mkdirSync(sourceDir)
    fs.mkdirSync(targetDir)
    fs.writeFileSync(path.join(sourceDir, 'SOUL.md'), 'legacy')
    const local = path.join(targetDir, 'SOUL.md')
    fs.writeFileSync(local, 'current')
    assert.throws(() => migrateFromLegacy({ sourceDir, targetDir }), /empty/)
    assert.equal(fs.readFileSync(local, 'utf8'), 'current')
    fs.unlinkSync(local)
    const { manifest } = migrateFromLegacy({ sourceDir, targetDir })
    fs.writeFileSync(path.join(targetDir, MIGRATION_MANIFEST_FILE),
      JSON.stringify({ ...manifest, migratedDirs: ['../legacy'] }))
    assert.throws(() => rollbackMigration({ targetDir }), /manifest/)
    assert.equal(fs.readFileSync(path.join(sourceDir, 'SOUL.md'), 'utf8'), 'legacy')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
