import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

const useDev = process.argv.includes('--dev')
const url = useDev ? 'http://127.0.0.1:5173/' : new URL('../../output/Argo-Web.html', import.meta.url).href
const capture = process.env.ARGO_TEST_SHOTS || process.argv.find((a) => a.startsWith('--shots='))?.slice(8)
if (capture) await mkdir(capture, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true })
let page
const browserErrors = []
const requests = []
async function start(width = 1366, height = 768, lang = 'zh') {
  if (page) await page.context().close()
  const context = await browser.newContext({ locale: 'zh-CN', viewport: { width, height }, offline: !useDev })
  await context.route('**/*', (route) => {
    const address = route.request().url()
    if (/^https?:/.test(address) && (!useDev || !address.startsWith('http://127.0.0.1:5173/'))) {
      requests.push(address)
      return route.abort()
    }
    return route.continue()
  })
  page = await context.newPage()
  page.on('pageerror', (e) => browserErrors.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error') browserErrors.push(e.text().slice(0, 160))
  })
  page.setDefaultTimeout(4500)
  if (lang === 'en') await page.addInitScript(() => localStorage.setItem('argo.language', 'en'))
  await page.goto(url + '#messages')
  await page.locator('.chat-main').waitFor()
  await page.evaluate(() => document.fonts.ready)
}
const dialog = () => page.locator('dialog').last()
const button = (name, root = page) => root.getByRole('button', { name, exact: true }).first()
const click = (name, root = page) => button(name, root).click()
const field = (sel) => page.locator(sel).first()
const store = () => page.evaluate(() => JSON.parse(localStorage.getItem('argo.workspace.1')))
const snap = async (name) => {
  if (!capture) return
  await page.waitForTimeout(230)
  await page.screenshot({ path: join(capture, name + '.png') })
}
const switchUser = async (name) => {
  await click('切换演示身份')
  await page.locator('.role-list .team-row').filter({ hasText: name }).first().click()
}
async function checkBounds() {
  const overflow = await page.evaluate(() => {
    const targets = [
      '.nav-main',
      '.room-head',
      '.composer',
      '.dialog-head',
      '.dialog-body',
      '.dialog-footer',
      '.chat-row',
      '.chat-main',
      '.panel-body',
      '.task-line',
      '.card-foot',
      '.work-table',
      '.detail-task',
      '.workspace-scroll',
      '.member-card',
      '.filters',
      '.feed',
    ]
    return Array.from(document.querySelectorAll(targets.join(',')))
      .filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 3)
      .map((el) => [el.className, el.clientWidth, el.scrollWidth])
  })
  assert.deepEqual(overflow, [])
}
const waitDraft = () =>
  page.waitForFunction(
    () =>
      JSON.parse(localStorage.getItem('argo.workspace.1')).works.every((w) =>
        w.tasks.every((a) => a.stage !== 'run'),
      ),
    null,
    { timeout: 9000 },
  )
try {
  await start()
  assert.equal((await field('.chat-row.selected .row-preview').innerText()).trim(), '周宁提出了修改意见')
  await click('确认修改')
  await click('提交修改', dialog())
  await page.reload()
  await waitDraft()
  let data = await store()
  assert.equal(data.works[0].tasks[1].versions.length, 2)
  assert.equal(data.works[0].tasks[1].session, 'S-02')
  assert.equal(data.messages.filter((m) => m.version === 2 && m.kind === 'delivery').length, 2)
  await click('切换至周宁')
  await page.locator('.role-list button').filter({ hasText: '周宁' }).first().click()
  await click('查看并验收')
  await snap('review')
  assert(await button('验收通过', dialog()).isDisabled())
  await dialog().getByRole('checkbox').click()
  await click('验收通过', dialog())
  await click('返回核对', dialog())
  assert.equal((await store()).works[0].tasks[1].stage, 'review')
  await click('验收通过', dialog())
  await click('确认验收 T-2 v2', dialog())
  await switchUser('林澄')
  await click('完成事项')
  await click('完成事项', dialog())
  assert((await store()).works[0].completed)
  await snap('completed')
  await click('归档')
  await click('归档', dialog())
  assert((await store()).works[0].archived)
  await click('取消归档')
  await click('取消归档', dialog())
  assert((await store()).works[0].completed && !(await store()).works[0].archived)
  await click('重新打开', page.locator('.detail-task').last())
  await dialog().locator('textarea').fill('计划重新确认')
  await click('重新打开 T-2', dialog())
  data = await store()
  assert.deepEqual(
    data.works[0].tasks.map((t) => t.stage),
    ['approved', 'revise'],
  )
  assert(!data.works[0].completed)
  console.log('OK · revision, reload during run, review, approval, completion, archive, restore and reopen')
  await start(1440, 900)
  await click('新建事项')
  const body = dialog().locator('textarea')
  await body.fill('整理周报，撰写对外说明')
  await click('拆分任务', dialog())
  await dialog().locator('.draft-ref select').selectOption('0')
  await click('添加资料', dialog())
  await dialog().getByRole('checkbox').first().click()
  await snap('draft')
  await click('预览分配', dialog())
  assert.equal((await store()).works.length, 1)
  await click('确认分配', dialog())
  await waitDraft()
  data = await store()
  assert.equal(data.works.length, 2)
  assert.deepEqual(
    data.works[0].tasks.map((a) => a.stage),
    ['review', 'review'],
  )
  assert.equal(data.works[0].tasks[1].reference, 'T-3')
  assert.equal(data.works[0].tasks[0].files.length, 1)
  await switchUser('周宁')
  await page.locator('.job-row').filter({ hasText: '撰写对外说明' }).click()
  assert(await button('验收通过', dialog()).isDisabled())
  await click('要求修改', dialog())
  await dialog().locator('textarea').fill('请加入预定时间')
  await click('退回 T-4 v1 给林澄', dialog())
  assert.equal((await store()).works[0].tasks[1].stage, 'revise')
  console.log('OK · new multi-task assignment, shared sources, prerequisite gating and return')
  await start(1440, 900)
  for (const [name, id] of [
    ['工作台', 'home'],
    ['今天', 'today'],
    ['事项', 'work'],
    ['会话', 'sessions'],
    ['资料库', 'library'],
    ['成员', 'members'],
    ['消息', 'messages'],
  ]) {
    if (id === 'today') await click('今天', field('.home-bar'))
    else await page.locator('.rail .nav-item').filter({ hasText: name }).click()
    await page.locator('.app.' + id).waitFor()
    await checkBounds()
    await snap(id)
  }
  await page.locator('.chat-row').filter({ hasText: '青屿项目组' }).click()
  await field('.composer textarea').fill('本周资料在这里')
  await click('发送')
  await page.locator('.rail .nav-item').filter({ hasText: '消息' }).click()
  await page.locator('.chat-row').filter({ hasText: 'Argo 助手' }).click()
  await field('.thread-link').click()
  await field('.thread-compose textarea').fill('这一版请标注日期。')
  await field('.thread-compose textarea').press('Enter')
  assert.equal((await store()).messages.at(-1).thread, 'T-2')
  await click('关闭面板')
  await click('切换到 English')
  await click('Confirm changes')
  await snap('english')
  await click('Cancel', dialog())
  await page.reload()
  assert(await button('Confirm changes').isVisible())
  console.log('OK · six destinations, channel, thread, language preference')
  await start(1280, 800)
  await click('聊天资料与设置')
  const before = await field('.inbox-btn').innerText()
  await click('标为未读')
  assert.equal(await field('.inbox-btn').innerText(), before)
  await click('标为已读')
  await click('关闭面板')
  const input = page.locator('.chat-main textarea')
  await input.fill('帮我整理项目周报')
  await click('添加资料')
  await page.locator('.compose-menu button').filter({ hasText: '排期表' }).click()
  await page.locator('.chat-row').filter({ hasText: '青屿项目组' }).click()
  assert.equal(await input.inputValue(), '')
  await page.locator('.chat-row').filter({ hasText: 'Argo 助手' }).click()
  assert.equal(await input.inputValue(), '帮我整理项目周报')
  await click('发送')
  await click('查看草稿')
  assert.equal(await dialog().locator('textarea').inputValue(), '帮我整理项目周报')
  await click('保存草稿')
  await click('继续草稿')
  await click('预览分配')
  await click('确认分配', dialog())
  await waitDraft()
  const single = await store()
  assert.equal(single.works[0].tasks.length, 1)
  assert.deepEqual(single.works[0].tasks[0].files, ['plan'])
  assert.equal(single.messages.filter((m) => m.kind === 'card' && m.work === single.works[0].id).length, 1)
  await switchUser('周宁')
  await page.reload()
  assert.equal(await page.locator('.panel-title').innerText(), '收件箱')
  await page.locator('.rail .nav-item').filter({ hasText: '会话' }).click()
  assert.equal(await page.locator('.session-table button').count(), 0)
  await click('个人设置')
  await click('重置演示数据', dialog())
  await click('重置演示', dialog())
  assert.equal((await store()).works.length, 1)
  assert.equal((await store()).works[0].tasks[1].stage, 'revise')
  console.log('OK · read markers, separate drafts, assistant chat assignment, privacy on reload, reset')
  for (const [width, height] of [
    [1440, 900],
    [1366, 768],
    [1280, 800],
    [1200, 720],
    [1024, 768],
    [820, 720],
    [390, 844],
    [360, 760],
  ]) {
    for (const lang of ['zh', 'en']) {
      await start(width, height, lang)
      await checkBounds()
      await snap(lang + '-' + width)
      const pos = await page.locator('.feed').evaluate((el) => el.scrollTop)
      assert(pos < 14, 'Initial feed scroll at ' + width + ' in ' + lang + ': ' + pos)
      await click(lang === 'zh' ? '确认修改' : 'Confirm changes')
      await checkBounds()
      await click(lang === 'zh' ? '取消' : 'Cancel', dialog())
      if (width < 780) {
        await click(lang === 'zh' ? '对话列表' : 'Conversations')
        await checkBounds()
        await click(lang === 'zh' ? '展开导航' : 'Open navigation')
        await click(lang === 'zh' ? '事项' : 'Work items', page.locator('nav'))
        await checkBounds()
        await click(lang === 'zh' ? '新建事项' : 'New work item')
        await checkBounds()
      }
    }
  }
  console.log('OK · 8 viewports × 2 languages')
  assert.deepEqual(requests, [])
  assert.deepEqual(browserErrors, [])
  console.log('No external requests or browser errors')
} catch (e) {
  await snap('browser-failed')
  console.error('Browser errors', browserErrors, 'external requests', requests)
  if (page) console.error((await page.locator('body').innerText()).slice(-580))
  throw e
} finally {
  await browser.close()
}
