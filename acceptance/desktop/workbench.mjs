import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

export async function exerciseSystemIntegration(app, page, out) {
  const system = await page.evaluate(() => window.argoDesktopSystem.getCapabilities())
  assert(system.shell.trayCreated, 'Tray or status item missing')
  assert(system.shell.shortcutRegistered, 'Global shortcut registration failed')
  assert(system.credentials.available, 'OS credential store unavailable')
  const panelReady = app.waitForEvent('window')
  await page.evaluate(() => window.argoDesktopSystem.showQuickPanel())
  const panel = await panelReady
  await panel.getByTestId('chat-input').waitFor()
  assert((await panel.evaluate(() => window.argoDesktop.getHealth())).ok)
  await panel.screenshot({ path: join(out, 'panel.png') })
  await page.evaluate(() => window.argoDesktopSystem.hideQuickPanel())
  const win = await app.browserWindow(page)
  await win.evaluate(w => w.setContentSize(600, 700))
  await page.waitForFunction(() => innerWidth < 700)
  await page.getByTestId('open-voyage').click()
  const title = page.locator('strong').filter({ hasText: /Nautical Chart|航海图/ }).first()
  await title.waitFor()
  const close = page.getByRole('button', { name: '×', exact: true }).last()
  const bounds = await close.boundingBox()
  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  assert(bounds && bounds.x >= 0 && bounds.x + bounds.width <= viewport.width &&
    bounds.y >= 0 && bounds.y + bounds.height <= viewport.height, 'Drawer close control clipped')
  await page.screenshot({ path: join(out, 'narrow-chart.png') })
  await close.click()
  await title.waitFor({ state: 'hidden' })
  await win.evaluate(w => w.setContentSize(1280, 720))
  await page.waitForFunction(() => innerWidth >= 1100)
  const composer = page.getByTestId('chat-input')
  await composer.focus()
  await page.keyboard.insertText('中文输入检查')
  assert.equal(await composer.inputValue(), '中文输入检查')
  await composer.fill('')
  return { backend: system.credentials.backend, scale: await page.evaluate(() => devicePixelRatio) }
}

export async function deliver(page, baseUrl, out) {
  const marker = randomUUID()
  const saved = await page.evaluate(async ({ baseUrl, marker }) => {
    const result = await window.argoDesktop.rpc('runtime.config.set', {
      baseUrl, apiKey: marker, protocol: 'anthropic', model: 'deepseek-chat',
    })
    return result.configured && !JSON.stringify(result).includes(marker)
  }, { baseUrl, marker })
  assert(saved, 'Credential write or masking failed')
  // A resized or freshly launched window may keep the chat column collapsed, as after a user resize.
  const newSideChat = page.getByTestId('chat-new-side-btn')
  if (!await newSideChat.isVisible()) await page.getByTestId('toggle-chats').click()
  await newSideChat.click()
  await page.getByTestId('chat-input').fill('Compute 913 + 246. Save only the number to output/check9win.md')
  await page.getByTestId('chat-send').click()
  const card = page.getByTestId('deliverable-card').filter({ hasText: 'check9win.md' }).first()
  await card.waitFor({ timeout: 60000 })
  await card.click()
  const preview = page.getByTestId('artifact-preview-body')
  await preview.getByText(/1159/).first().waitFor()
  await page.screenshot({ path: join(out, 'preview.png') })
  await page.getByTestId('artifact-canvas').getByRole('button', { name: /^(Edit|编辑)$/ }).click()
  await preview.locator('textarea').fill('1159 verified')
  await page.getByTestId('artifact-save-btn').click()
  await page.getByText(/^(Saved|已保存)$/).first().waitFor()
  await page.getByTestId('sheet-done').click()
  await page.getByTestId('chat-signoff').click()
  await page.getByTestId('chat-approved').waitFor()
  await page.screenshot({ path: join(out, 'approved.png') })
  return marker
}

export async function verifyRestart(page, marker, out) {
  assert(await page.evaluate(async key => {
    const cfg = await window.argoDesktop.rpc('runtime.config.get')
    return cfg.configured && cfg.apiKeySet && !JSON.stringify(cfg).includes(key)
  }, marker), 'Credential was not restored')
  const card = page.getByTestId('deliverable-card').filter({ hasText: 'check9win.md' }).first()
  if (!await card.isVisible()) await page.getByTestId('chat-side-item').first().click()
  await page.getByTestId('chat-approved').waitFor()
  await card.click()
  await page.getByTestId('artifact-preview-body').getByText(/1159 verified/).first().waitFor()
  await page.screenshot({ path: join(out, 'reopened.png') })
}
