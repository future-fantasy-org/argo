import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

const SIDE_CHAT_PROMPT = 'Compute 913 + 246. Save only the number to output/check9win.md'
const NARROW_MAX_WIDTH = 780
const RESIZE_TIMEOUT_MS = 10_000

async function setWindowContentSize(win, page, width, height, { narrow }) {
  await win.evaluate((w, [targetWidth, targetHeight]) => {
    w.setContentSize(targetWidth, targetHeight)
  }, [width, height])
  await page.evaluate(({ expectNarrow, maxNarrow, timeoutMs }) => new Promise((resolve, reject) => {
    const deadline = performance.now() + timeoutMs
    let last = ''
    let stableFrames = 0
    const check = () => {
      const matches = expectNarrow ? window.innerWidth <= maxNarrow : window.innerWidth > maxNarrow
      const size = `${window.innerWidth}x${window.innerHeight}`
      stableFrames = matches && size === last ? stableFrames + 1 : 0
      last = size
      if (stableFrames >= 2) return resolve()
      if (performance.now() >= deadline) {
        return reject(new Error(`Window size did not settle for ${expectNarrow ? 'narrow' : 'wide'} layout (${size})`))
      }
      requestAnimationFrame(check)
    }
    requestAnimationFrame(check)
  }), { expectNarrow: narrow, maxNarrow: NARROW_MAX_WIDTH, timeoutMs: RESIZE_TIMEOUT_MS })
  await page.getByTestId('chat-new-side').waitFor({ state: narrow ? 'visible' : 'hidden' })
}

async function openSidebar(page) {
  const sidebar = page.getByTestId('chat-sidebar')
  if (!await sidebar.isVisible()) await page.getByTestId('toggle-chats').click()
  await sidebar.waitFor({ state: 'visible' })
  return sidebar
}

async function assertWorkState(page, expectedSideCount, expectedStage, expectedOutcome) {
  const overview = await page.evaluate(() => window.argoDesktop.compatRequest('GET', '/v1/superagent/overview'))
  assert(overview && Array.isArray(overview.tickets), `Malformed superagent overview: ${JSON.stringify(overview)}`)
  const main = overview.tickets.find(tk => tk.chatKind === 'main' || String(tk.id || '').startsWith('MAIN-'))
  const sides = overview.tickets.filter(tk => tk !== main)
  if (main) {
    assert(!main.prompt && !main.responseText && !main.errorDetail && !(main.messages?.length),
      `Main chat unexpectedly triggered: ${JSON.stringify(main)}`)
    assert(!['working', 'queued', 'blocked', 'awaiting_review', 'awaiting_answer'].includes(main.stage),
      `Main chat entered unexpected stage: ${main.stage}`)
  }
  assert.equal(sides.length, expectedSideCount,
    `Expected ${expectedSideCount} side chat(s), got ${sides.length}: ${JSON.stringify(sides)}`)
  if (expectedSideCount === 1) {
    const [side] = sides
    assert(side.prompt?.includes('913') && side.prompt?.includes('246') && side.prompt?.includes('check9win.md'),
      `Unexpected side chat prompt: ${side.prompt}`)
    assert(!side.errorDetail, `Side chat reported error: ${side.errorDetail}`)
    assert.equal(side.stage, expectedStage)
    assert.equal(side.outcome, expectedOutcome)
  }
}

async function assertCompletedSideChat(page) {
  await assertWorkState(page, 1, 'ended', 'completed')
  const sidebar = await openSidebar(page)
  const sideItems = sidebar.getByTestId('chat-side-item')
  assert.equal(await sideItems.count(), 1, 'Expected exactly 1 side chat item')
  return sideItems
}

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
  await setWindowContentSize(win, page, 600, 700, { narrow: true })
  await page.getByTestId('open-voyage').click()
  const title = page.locator('strong').filter({ hasText: /Nautical Chart|航海图/ }).first()
  await title.waitFor()
  const close = title.locator('xpath=../../..').getByRole('button', { name: '×', exact: true })
  await close.waitFor({ state: 'visible' })
  const bounds = await close.boundingBox()
  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  assert(bounds && bounds.x >= 0 && bounds.x + bounds.width <= viewport.width &&
    bounds.y >= 0 && bounds.y + bounds.height <= viewport.height, 'Drawer close control clipped')
  await page.screenshot({ path: join(out, 'narrow-chart.png') })
  await close.click()
  await title.waitFor({ state: 'hidden' })
  await setWindowContentSize(win, page, 1280, 720, { narrow: false })
  const composer = page.getByTestId('chat-input')
  await composer.focus()
  await page.keyboard.insertText('中文输入检查')
  assert.equal(await composer.inputValue(), '中文输入检查')
  await composer.fill('')
  await assertWorkState(page, 0)
  return { backend: system.credentials.backend, scale: await page.evaluate(() => devicePixelRatio) }
}

export async function configureFirstRun(page, baseUrl, out) {
  const modal = page.getByTestId('first-run-setup')
  await modal.waitFor({ state: 'visible', timeout: 30_000 })
  const apiKeyInput = page.getByTestId('first-run-api-key')
  assert.equal(await apiKeyInput.getAttribute('type'), 'password', 'First-run API key field must be a password input')
  await page.screenshot({ path: join(out, 'first-run.png') })

  const marker = randomUUID()
  const anthropicBaseUrl = baseUrl.endsWith('/anthropic') ? baseUrl : `${baseUrl}/anthropic`

  // Verify invalid endpoint surfaces an error and keeps the modal open without saving.
  await page.getByTestId('first-run-base-url').fill('http://127.0.0.1:1/anthropic')
  await apiKeyInput.fill(marker)
  await page.getByTestId('first-run-model').fill('deepseek-chat')
  await page.getByTestId('first-run-save-test').click()
  await page.getByTestId('first-run-status').waitFor({ state: 'visible' })
  assert.equal(await modal.isVisible(), true, 'Failed verification must keep first-run setup open')
  assert.equal(await page.evaluate(key => document.body.innerText.includes(key), marker), false,
    'Plaintext API key leaked into first-run error UI')

  // Now enter the valid loopback model endpoint and verify connection + save via the real form.
  await page.getByTestId('first-run-base-url').fill(anthropicBaseUrl)
  await page.getByTestId('first-run-save-test').click()
  await modal.waitFor({ state: 'hidden', timeout: 15_000 })
  await page.getByTestId('chat-input').waitFor({ state: 'visible' })

  assert(await page.evaluate(async key => {
    const cfg = await window.argoDesktop.rpc('runtime.config.get')
    return cfg.configured && cfg.apiKeySet && !JSON.stringify(cfg).includes(key)
  }, marker), 'First-run configuration write or masking failed')
  assert.equal(await page.evaluate(key => document.body.innerText.includes(key), marker), false,
    'Plaintext API key leaked into DOM after first-run setup')
  return marker
}

export async function deliver(page, marker, out) {
  await assertWorkState(page, 0)
  // Returning from narrow mode leaves showChats=false in SuperAgentPanel; explicitly reopen the sidebar.
  const sidebar = await openSidebar(page)
  const newSideChat = sidebar.getByTestId('chat-new-side-btn')
  await newSideChat.waitFor({ state: 'visible' })
  await newSideChat.click()
  await page.getByTestId('chat-empty-state')
    .getByText(/Start a parallel Side chat|新建一个并行的 Side chat/)
    .waitFor({ state: 'visible' })
  await page.getByTestId('chat-input').fill(SIDE_CHAT_PROMPT)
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
  await assertCompletedSideChat(page)
  assert.equal(await page.evaluate(key => document.body.innerText.includes(key), marker), false,
    'Plaintext API key leaked into DOM')
  return marker
}

export async function verifyRestart(page, marker, out) {
  assert.equal(await page.getByTestId('first-run-setup').count(), 0,
    'Already-configured user must enter workbench directly without first-run modal')
  assert(await page.evaluate(async key => {
    const cfg = await window.argoDesktop.rpc('runtime.config.get')
    return cfg.configured && cfg.apiKeySet && !JSON.stringify(cfg).includes(key)
  }, marker), 'Credential was not restored')
  const sideItems = await assertCompletedSideChat(page)
  const card = page.getByTestId('deliverable-card').filter({ hasText: 'check9win.md' }).first()
  if (!await card.isVisible()) await sideItems.first().click()
  await page.getByTestId('chat-approved').waitFor()
  await card.waitFor({ state: 'visible' })
  await card.click()
  await page.getByTestId('artifact-preview-body').getByText(/1159 verified/).first().waitFor()
  await page.screenshot({ path: join(out, 'reopened.png') })
}
