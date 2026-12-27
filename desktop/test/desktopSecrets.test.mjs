import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { RuntimeSupervisor } from '../dist/main/runtimeSupervisor.js'

test('real DSH uses the desktop keychain across restarts without a plaintext file', { timeout: 90000 }, async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'argo-keychain-'))
  const runtimeCwd = resolve(import.meta.dirname, '../../runtime')
  const secret = randomUUID()
  const keychain = new Map()
  const supervisor = new RuntimeSupervisor({
    nodeBin: process.execPath,
    runtimeCwd,
    launcherPath: join(runtimeCwd, 'dist/launcher.js'),
    dataDir,
    extraEnv: { HOME: dataDir, USERPROFILE: dataDir, ARGO_LLM_API_KEY: '', OPENAI_API_KEY: '', DEEPSEEK_API_KEY: '' },
    keychain: {
      setSecret(slot, value) { keychain.set(slot, value) },
      deleteSecret(slot) { keychain.delete(slot) },
      resolveSecretForRuntime(slot) {
        return keychain.has(slot) ? { ok: true, secret: keychain.get(slot) } : { ok: false }
      },
    },
  })
  try {
    const settings = { baseUrl: 'http://127.0.0.1:43210', protocol: 'anthropic', model: 'deepseek-chat' }
    await supervisor.ensureStarted()
    const result = await supervisor.rpc('runtime.config.set', { ...settings, apiKey: secret })
    assert(!JSON.stringify(result).includes(secret))
    assert(keychain.get('byok.apiKey') === secret)
    assert(!existsSync(join(dataDir, 'argo-secrets.json')))
    await supervisor.stop()
    await supervisor.ensureStarted()
    const restored = await supervisor.rpc('runtime.config.get')
    assert(restored.configured && restored.apiKeySet)
    assert(!JSON.stringify(restored).includes(secret))
    await supervisor.rpc('runtime.config.set', { ...settings, apiKey: '' })
    assert.equal(keychain.size, 0)
    assert(!existsSync(join(dataDir, 'argo-secrets.json')))
  } finally {
    await supervisor.stop()
    rmSync(dataDir, { recursive: true, force: true })
  }
})
