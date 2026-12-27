import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const win = process.platform === 'win32'
const CLOSE_MS = 15_000

// Compare the installed app icon with the repository original instead of asking the OS icon service.
export async function verifyInstalledIcon(executable) {
  if (win) {
    const { verifyWindowsBrand } = await import('../../desktop/scripts/packaging/windowsBrand.mjs')
    const icon = new URL('../../windows/src/Argo.Windows/Assets/AppIcon.ico', import.meta.url)
    return { iconGroups: verifyWindowsBrand(executable, icon) }
  }
  const app = join(executable, '..', '..', '..')
  const name = execFileSync('/usr/libexec/PlistBuddy', ['-c', 'Print CFBundleIconFile',
    join(app, 'Contents', 'Info.plist')], { encoding: 'utf8' }).trim()
  const installed = join(app, 'Contents', 'Resources', name.endsWith('.icns') ? name : `${name}.icns`)
  assert.deepEqual(readFileSync(installed),
    readFileSync(new URL('../../macos/Sources/ArgoMac/Resources/AppIcon.icns', import.meta.url)))
  return { icns: name }
}

export function installArchive(archive, directory) {
  if (win) {
    assert.equal(process.arch, 'x64')
    assert.ok(archive.endsWith('-windows-x64.zip'))
    // Git Bash puts GNU tar first on PATH, and GNU tar reads "D:\dir\app.zip" as a remote host.
    // Always extract with the Windows bsdtar so a drive letter is never treated as a host name.
    execFileSync(join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', archive, '-C', directory])
    return join(directory, 'Argo.exe')
  }

  assert.equal(process.platform, 'darwin')
  assert.equal(process.arch, 'arm64')
  assert.ok(archive.endsWith('-macos-arm64.dmg'))
  const mount = join(directory, 'volume')
  const app = join(directory, 'Argo.app')
  execFileSync('hdiutil', ['attach', archive, '-mountpoint', mount, '-nobrowse', '-readonly'])
  try {
    execFileSync('ditto', [join(mount, 'Argo.app'), app])
  } finally {
    execFileSync('hdiutil', ['detach', mount])
  }
  execFileSync('codesign', ['--verify', '--deep', '--strict', app])
  const binary = execFileSync('/usr/libexec/PlistBuddy', ['-c', 'Print CFBundleExecutable',
    join(app, 'Contents', 'Info.plist')], { encoding: 'utf8' }).trim()
  return join(app, 'Contents', 'MacOS', binary)
}

export function isolatedEnvironment(directory) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(argo_|node_|npm_|electron_|path$|.*(?:token|api_?key|secret|password))/i.test(key)))
  // Only OS utilities are available. Prove the child cannot find a developer's Node.
  const dirs = win ? [join(process.env.SystemRoot, 'System32'), process.env.SystemRoot]
    : ['/usr/bin', '/bin', '/usr/sbin', '/sbin']
  assert(!dirs.some(dir => existsSync(join(dir, win ? 'node.exe' : 'node'))))
  return {
    ...env,
    PATH: dirs.join(win ? ';' : ':'),
    HOME: directory,
    USERPROFILE: directory,
    ARGO_DESKTOP_DATA_DIR: join(directory, 'data'),
  }
}

// Inspect the OS process tree independently of any renderer claims.
export function bundledHost(parentPid, directory) {
  const rows = win
    ? execFileSync('powershell.exe', ['-NoProfile', '-Command',
      `Get-CimInstance Win32_Process -Filter "ParentProcessId=${parentPid} AND Name='node.exe'" | ForEach-Object { "$($_.ProcessId) $($_.ExecutablePath)" }`],
      { encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean)
    : execFileSync('ps', ['-axo', 'ppid=,pid=,comm='], { encoding: 'utf8' })
      .split('\n').map(line => line.trim()).filter(line => line.startsWith(parentPid + ' ') && line.endsWith('/node'))
      .map(line => line.slice(String(parentPid).length).trim())
  assert.equal(rows.length, 1, 'Expected exactly one Node host')
  const [pid, ...parts] = rows[0].split(/\s+/)
  const binary = parts.join(' ')
  // The native realpath also expands Windows short names, which PowerShell never reports.
  const root = realpathSync.native(directory).toLowerCase()
  assert(realpathSync.native(binary).toLowerCase().startsWith(root + (win ? '\\' : '/')))
  assert.match(execFileSync(binary, ['--version'], { encoding: 'utf8' }), /^v24\./)
  return Number(pid)
}

// Never wait on an unresponsive main process, and prove the bundled host did not outlive the app.
export async function closeApplication(app, hostPid) {
  const main = app.process()
  if (main.exitCode === null && main.signalCode === null) {
    const exited = once(main, 'exit')
    // The DevTools connection can close slightly before the OS reports process exit.
    void app.close().catch(() => {})
    await Promise.race([exited, delay(CLOSE_MS, undefined, { ref: false })])
    if (main.exitCode === null && main.signalCode === null) {
      // Windows has no process groups: end the whole tree so the test itself orphans nothing.
      if (win) execFileSync('taskkill', ['/PID', String(main.pid), '/T', '/F'], { stdio: 'ignore' })
      else main.kill('SIGKILL')
      await exited
      assert.fail('Application did not exit gracefully within 15 seconds')
    }
  }
  if (!hostPid) return
  for (let i = 0; i < 50; i++) {
    try {
      process.kill(hostPid, 0)
    } catch (error) {
      if (error.code === 'ESRCH') return
      throw error
    }
    await delay(100)
  }
  assert.fail('Bundled Node process survived application exit')
}
