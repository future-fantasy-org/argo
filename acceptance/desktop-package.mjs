import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import {
  bundledHost,
  closeApplication,
  installArchive,
  isolatedEnvironment,
  verifyInstalledIcon,
} from './desktop/archive.mjs'
import {
  configureFirstRun,
  deliver,
  exerciseSystemIntegration,
  verifyRestart,
} from './desktop/workbench.mjs'
import { verifyUpgradeAndRollback } from './desktop/migration.mjs'

// A freshly installed, ad-hoc signed bundle can need a while before its first window on a clean system.
const FIRST_WINDOW_MS = 90_000

const require = createRequire(new URL('../web/package.json', import.meta.url))
const { _electron: electron } = require('playwright-core')
// Developer machines must not gain Keychain items from a test run; CI exercises the real store.
const mockKeychain = process.argv.includes('--mock-keychain')
const archive = resolve(process.argv[2])
const out = resolve('output/desktop')
mkdirSync(out, { recursive: true })
const directory = mkdtempSync(join(tmpdir(), 'argo-test-'))
const report = {
  platform: process.platform,
  archiveBytes: statSync(archive).size,
  keychain: mockKeychain ? 'mock' : 'system',
}
const model = spawn(process.execPath, ['acceptance/test-anthropic-model.mjs'], {
  stdio: ['ignore', 'pipe', 'inherit'], env: {},
})
let marker

try {
  const lines = createInterface({ input: model.stdout })
  const [ready] = await once(lines, 'line', { signal: AbortSignal.timeout(10000) })
  const { baseUrl } = JSON.parse(ready)
  assert.match(baseUrl, /^http:\/\/127\.0\.0\.1:\d+$/)
  const executablePath = installArchive(archive, directory)
  const env = isolatedEnvironment(directory)
  // Allow macOS to locate the disposable runner's unlocked Keychain.
  // The profile and DSH state still use separate temporary directories.
  if (process.platform === 'darwin' && process.env.GITHUB_ACTIONS && !mockKeychain) env.HOME = process.env.HOME
  for (const phase of ['clean', 'restart']) {
    console.log(`Starting installed application (${phase})`)
    const start = performance.now()
    const app = await electron.launch({
      executablePath, env, cwd: directory, timeout: FIRST_WINDOW_MS,
      args: ['--user-data-dir=' + join(directory, 'profile'), ...(mockKeychain ? ['--use-mock-keychain'] : [])],
    })
    // The main-process output is what explains a slow or failed start.
    let output = ''
    const capture = chunk => {
      const safeLines = String(chunk).split('\n').filter(line =>
        !/token|secret|auth|password|api.?key|argo-runtime-ready/i.test(line))
      output = (output + safeLines.join('\n')).slice(-6000)
    }
    app.process().stdout.on('data', capture)
    app.process().stderr.on('data', capture)
    let page
    let pid
    try {
      page = await app.firstWindow({ timeout: FIRST_WINDOW_MS })
      page.setDefaultTimeout(15000)
      if (phase === 'clean') {
        await page.getByTestId('first-run-setup').waitFor({ state: 'visible', timeout: 30_000 })
      } else {
        await page.getByTestId('chat-input').waitFor()
      }
      report[phase + 'Ms'] = Math.round(performance.now() - start)
      assert.match(page.url(), /^argo-app:\/\/renderer\//)
      assert(await app.evaluate(({ app }) => app.isPackaged))
      assert(await page.evaluate(() => !window.process && !window.require && !window.ipcRenderer))
      // Playwright's launch process can be cmd.exe on Windows.
      const electronPid = await app.evaluate(() => process.pid)
      pid = bundledHost(electronPid, directory)
      console.log(`Verified embedded Node 24 host (${phase})`)
      if (phase === 'clean') {
        marker = await configureFirstRun(page, baseUrl, out)
        report.icon = await verifyInstalledIcon(executablePath)
        report.electronWorkingSetKiB = await app.evaluate(({ app }) =>
          app.getAppMetrics().reduce((total, proc) => total + proc.memory.workingSetSize, 0))
        report.system = await exerciseSystemIntegration(app, page, out)
        assert.equal(bundledHost(electronPid, directory), pid)
        console.log('System integration verified, starting delivery')
        await deliver(page, marker, out)
      } else {
        await verifyRestart(page, marker, out)
      }
      assert(!existsSync(join(env.ARGO_DESKTOP_DATA_DIR, 'argo-secrets.json')))
    } catch (error) {
      await page?.screenshot({ path: join(out, phase + '-failure.png'), timeout: 3000 }).catch(() => {})
      const tail = marker ? output.split(marker).join('<redacted>') : output
      throw new Error(`${phase} phase failed after ${Math.round(performance.now() - start)} ms\n` +
        `--- application output ---\n${tail.slice(-6000)}\n--- ${error.message}`)
    } finally {
      await closeApplication(app, pid)
    }
  }
  report.migration = await verifyUpgradeAndRollback({
    electron,
    executablePath,
    baseEnv: env,
    directory,
    mockKeychain,
    out,
  })
  report.passed = true
} finally {
  model.kill()
  writeFileSync(join(out, 'metrics.json'), JSON.stringify(report, null, 2))
  console.log(report)
  rmSync(directory, { force: true, recursive: true, maxRetries: 5 })
}
