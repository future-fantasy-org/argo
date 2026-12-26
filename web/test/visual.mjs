import { chromium } from 'playwright-core'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
const [arg, ...cases] = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const dest = arg || join(tmpdir(), 'argo-layout')
const quick = cases.length > 0
const dev = process.argv.includes('--dev')
const url = dev ? 'http://127.0.0.1:5173/' : new URL('../../output/Argo-Web.html', import.meta.url).href
const routes = [
  'home',
  'panorama',
  'run/demo-0',
  'work',
  'work/M-07',
  'sessions',
  'platforms',
  'automations',
  'automations/s-weekly',
  'library',
  'today',
  'messages',
  'members',
  'enterprise',
  'admin',
  'admin/directory',
  'admin/spaces',
  'admin/policy',
  'admin/runs',
  'admin/budget',
  'admin/audit',
]
const matrix = ['1440x900', '1024x768', '780x860', '390x844', '340x720'].flatMap((viewport) =>
  ['zh', 'en'].flatMap((lang) => routes.map((route) => [viewport, route, lang].join(':'))),
)
const specs = quick
  ? cases
  : process.argv.includes('--both-themes')
    ? matrix.flatMap((test) => [test, test + ':night'])
    : matrix
await mkdir(dest, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
let count = 0
try {
  // Read one fresh browser fixture. Set each preference before mounting so that
  // opening a message cannot race a test-only edit to the same storage key.
  const initialPage = await browser.newPage({ offline: !dev })
  await initialPage.goto(url + '#home')
  await initialPage.waitForFunction(() => localStorage.getItem('argo.workspace.1') !== null, null, {
    timeout: 8000,
  })
  const seed = await initialPage.evaluate(() => JSON.parse(localStorage.getItem('argo.workspace.1')))
  await initialPage.context().close()
  for (const spec of specs) {
    const [viewport, route = 'home', lang = 'zh', theme = 'day'] = spec.split(':')
    const [width, height] = viewport.split('x').map(Number)
    const page = await browser.newPage({
      viewport: { width, height },
      locale: lang === 'zh' ? 'zh-CN' : 'en-US',
      offline: !dev,
    })
    await page.addInitScript(
      ({ seed, lang, theme }) => {
        localStorage.setItem('argo.language', lang)
        seed.studio.prefs.lin = { ...seed.studio.prefs.lin, theme }
        localStorage.setItem('argo.workspace.1', JSON.stringify(seed))
      },
      { seed, lang, theme },
    )
    page.on('pageerror', (e) => errors.push([spec, e.message]))
    await page.goto(url + '#' + route)
    try {
      await page
        .locator('html[data-theme="' + theme + '"][lang="' + (lang === 'zh' ? 'zh-CN' : 'en') + '"] .app')
        .waitFor({ timeout: 8000 })
      await page.evaluate(() => document.fonts.ready)
    } catch (error) {
      const state = await page.evaluate(() => ({
        theme: document.documentElement.dataset.theme,
        lang: document.documentElement.lang,
        title: document.title,
      }))
      console.error('Layout did not initialize', spec, state, errors.slice(-3))
      throw error
    }
    const problems = await page.evaluate(() => {
      const containers =
        'main, .dialog-body, .dialog-footer, .page-head, .page-inner, .head-tools, .workspace-scroll, .home-body,.app,.home-page,.goal-bottom,.filters,.recents-head,.run-split,.agent-side,.admin-nav,.control-bank,.personal-detail,.goal-box,.work-summary,.connect-tile,.home-row,.line-between,.task-board,.section-brief,.run-row-item,.admin-metrics,.menu-line,.task-line,.turn,.today-grid,.run-page,.note-page,.preview-tools,.dense-list,.recents,.member-card,.run-sheet,.follow-input,.output-actions,.run-plan,.plan-footer,.result-article,.home-bar,.prompts,.connect-grid,.task-layout,.overview,.detail-task,.dialog'
      const bad = [...document.querySelectorAll(containers)]
        .filter(
          (el) => el.clientWidth && el.scrollWidth > el.clientWidth + 4 && !el.classList.contains('cut'),
        )
        .map((el) => [el.className, el.scrollWidth - el.clientWidth])
      if (document.body.innerText.length < 20) bad.push('Unexpected empty body')
      return bad
    })
    if (problems.length) errors.push([spec, problems])
    if (quick || problems.length || process.argv.includes('--all-shots'))
      await page.screenshot({
        path: join(dest, spec.replaceAll(/[:/]/g, '-') + '.png'),
        animations: 'disabled',
      })
    if (quick || problems.length) console.log(spec, problems)
    await page.context().close()
    count++
    if (!quick && count % 42 === 0) console.log(count + ' / ' + specs.length + ' checked')
  }
  console.log(count + ' pages checked, ' + errors.length + ' issues')
  if (errors.length) {
    process.exitCode = 1
    console.log(JSON.stringify(errors.slice(0, 10)))
  }
} finally {
  await browser.close()
}
