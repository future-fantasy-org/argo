import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { bundledHost, closeApplication } from './archive.mjs'
import {
  MIGRATION_MANIFEST_FILE,
  rollbackMigration,
} from '../../desktop/dist/main/dataMigration.js'

const FIRST_WINDOW_MS = 90_000
const LEGACY_CONFIG_SECRET = 'sk-legacy-config-secret-must-not-copy'
const LEGACY_FILE_SECRET = 'sk-legacy-file-secret-do-not-export'

function createIsolatedLegacyCopy(rootDir) {
  const legacyDir = join(rootDir, 'legacy-copy')
  mkdirSync(join(legacyDir, 'workspaces', 'local', 'legacy-sess'), { recursive: true })
  mkdirSync(join(legacyDir, 'sessions'), { recursive: true })
  writeFileSync(join(legacyDir, 'SOUL.md'), '# Legacy Soul Snapshot\n', 'utf8')
  writeFileSync(join(legacyDir, 'argo-kv.json'), JSON.stringify({ theme: 'day', lang: 'zh' }), 'utf8')
  writeFileSync(
    join(legacyDir, 'config.json'),
    JSON.stringify({ model: 'deepseek-chat', apiKey: LEGACY_CONFIG_SECRET }),
    'utf8',
  )
  writeFileSync(
    join(legacyDir, 'argo-secrets.json'),
    JSON.stringify({ apiKey: LEGACY_FILE_SECRET }),
    'utf8',
  )
  writeFileSync(
    join(legacyDir, 'workspaces', 'local', 'legacy-sess', 'deliverable.md'),
    '# Legacy Deliverable\n',
    'utf8',
  )
  writeFileSync(
    join(legacyDir, 'sessions', 'legacy-sess.json'),
    JSON.stringify({ id: 'legacy-sess', title: 'Legacy Session' }),
    'utf8',
  )
  return legacyDir
}

export async function verifyUpgradeAndRollback({
  electron,
  executablePath,
  baseEnv,
  directory,
  mockKeychain,
  out,
}) {
  const legacyDir = createIsolatedLegacyCopy(directory)
  const targetDir = join(directory, 'migrated-data')
  const profileDir = join(directory, 'migrated-profile')
  const env = {
    ...baseEnv,
    ARGO_DESKTOP_LEGACY_DATA_DIR: legacyDir,
    ARGO_DESKTOP_DATA_DIR: targetDir,
  }
  const launchArgs = [
    '--user-data-dir=' + profileDir,
    ...(mockKeychain ? ['--use-mock-keychain'] : []),
  ]

  // 1. First launch against isolated legacy copy -> migrates non-secret data and prompts re-auth.
  console.log('Starting installed application (upgrade-migrate)')
  let app = await electron.launch({
    executablePath,
    env,
    cwd: directory,
    timeout: FIRST_WINDOW_MS,
    args: launchArgs,
  })
  let pid
  let page
  try {
    page = await app.firstWindow({ timeout: FIRST_WINDOW_MS })
    page.setDefaultTimeout(15000)
    await page.getByTestId('first-run-setup').waitFor({ state: 'visible', timeout: 30_000 })
    await page.getByTestId('first-run-migration-note').waitFor({ state: 'visible' })
    await page.screenshot({ path: join(out, 'upgrade-reauth.png') })

    const electronPid = await app.evaluate(() => process.pid)
    pid = bundledHost(electronPid, directory)

    const status = await page.evaluate(() => window.argoDesktopSystem.getMigrationStatus())
    assert.equal(status.status, 'completed')
    assert.ok(status.migratedFileCount >= 3, `Expected >=3 migrated files, got ${status.migratedFileCount}`)
    assert.ok(status.migratedDirCount >= 2, `Expected >=2 migrated dirs, got ${status.migratedDirCount}`)
    assert.ok(
      status.reauthRequired.some((item) => item.reason === 'LEGACY_SECRET_FILE_NOT_EXPORTED'),
      'Expected legacy secret file re-auth requirement',
    )
    assert.ok(
      status.reauthRequired.some((item) => item.kind === 'legacy_os_keystore'),
      'Expected legacy OS keystore re-auth requirement',
    )

    const bodyText = await page.evaluate(() => document.body.innerText)
    assert.equal(bodyText.includes(LEGACY_CONFIG_SECRET), false, 'Legacy config secret leaked into DOM')
    assert.equal(bodyText.includes(LEGACY_FILE_SECRET), false, 'Legacy secret file leaked into DOM')
  } finally {
    await closeApplication(app, pid)
  }

  // Verify on-disk migration invariants.
  assert.equal(readFileSync(join(targetDir, 'SOUL.md'), 'utf8'), '# Legacy Soul Snapshot\n')
  assert.equal(
    readFileSync(join(targetDir, 'workspaces', 'local', 'legacy-sess', 'deliverable.md'), 'utf8'),
    '# Legacy Deliverable\n',
  )
  assert.equal(existsSync(join(targetDir, 'argo-secrets.json')), false, 'Secret file must not be copied')
  const migratedConfig = readFileSync(join(targetDir, 'config.json'), 'utf8')
  assert.equal(migratedConfig.includes(LEGACY_CONFIG_SECRET), false, 'Secret must be stripped from config.json')
  const manifest1 = JSON.parse(readFileSync(join(targetDir, MIGRATION_MANIFEST_FILE), 'utf8'))
  assert.equal(manifest1.status, 'completed')
  assert.equal(manifest1.attemptCount, 1)

  // 2. Repeated launch -> idempotent (must not re-import or overwrite Electron-side edits).
  writeFileSync(join(targetDir, 'SOUL.md'), '# Updated in Electron v0.3.0\n', 'utf8')
  writeFileSync(join(targetDir, 'electron-only-note.md'), 'New note created after upgrade\n', 'utf8')

  console.log('Starting installed application (upgrade-repeat)')
  app = await electron.launch({
    executablePath,
    env,
    cwd: directory,
    timeout: FIRST_WINDOW_MS,
    args: launchArgs,
  })
  pid = undefined
  try {
    page = await app.firstWindow({ timeout: FIRST_WINDOW_MS })
    page.setDefaultTimeout(15000)
    await page.getByTestId('first-run-setup').waitFor({ state: 'visible', timeout: 30_000 })
    const electronPid = await app.evaluate(() => process.pid)
    pid = bundledHost(electronPid, directory)
  } finally {
    await closeApplication(app, pid)
  }

  assert.equal(
    readFileSync(join(targetDir, 'SOUL.md'), 'utf8'),
    '# Updated in Electron v0.3.0\n',
    'Repeated launch must not overwrite Electron-side edits',
  )
  assert.equal(
    readFileSync(join(legacyDir, 'SOUL.md'), 'utf8'),
    '# Legacy Soul Snapshot\n',
    'Legacy copy must remain untouched',
  )
  const manifest2 = JSON.parse(readFileSync(join(targetDir, MIGRATION_MANIFEST_FILE), 'utf8'))
  assert.equal(manifest2.attemptCount, 1, 'Repeated launch must not re-run completed migration')

  // 3. Rollback -> preserves new Electron data in backup snapshot and keeps legacy copy readable.
  const rollback = rollbackMigration({
    targetDir,
    backupParentDir: join(directory, 'rollback-backups'),
  })
  assert.equal(rollback.ok, true)
  assert.equal(rollback.legacyReadable, true)
  assert.equal(rollback.manifest.status, 'rolled_back')
  assert.equal(
    readFileSync(join(rollback.backupDir, 'electron-only-note.md'), 'utf8'),
    'New note created after upgrade\n',
  )
  assert.equal(
    readFileSync(join(rollback.backupDir, 'SOUL.md'), 'utf8'),
    '# Updated in Electron v0.3.0\n',
  )
  assert.equal(existsSync(join(targetDir, 'SOUL.md')), false, 'Migrated copy should be cleared on rollback')
  assert.equal(
    readFileSync(join(legacyDir, 'workspaces', 'local', 'legacy-sess', 'deliverable.md'), 'utf8'),
    '# Legacy Deliverable\n',
    'Legacy deliverable must remain intact after rollback',
  )
  assert.equal(existsSync(join(legacyDir, 'argo-secrets.json')), true, 'Legacy secret file must remain intact')

  console.log('Verified isolated upgrade migration, repeated launch, and rollback')
  return {
    migrated: true,
    idempotent: true,
    rolledBack: true,
    reauthPrompted: true,
    legacyIntact: true,
  }
}
