import { approvedSchedule } from './publishing.ts'
import { buildReport } from './report.ts'
import type { OutputOptions } from './report.ts'
import { canReadDoc, translator, uid } from './model.ts'
import type { Data, Lang, Translate } from './model.ts'

export const platforms = [
  'feishu',
  'github',
  'notion',
  'jira',
  'calendar',
  'gmail',
  'slack',
  'figma',
] as const
export type Platform = (typeof platforms)[number]
export const sourceInfo = (t: Translate) => ({
  feishu: {
    name: t('飞书', 'Feishu'),
    area: t('团队协作', 'Team'),
    scope: t('青屿项目组 · 会议纪要', 'Qingyu · Meeting notes'),
    action: t('梳理项目群纪要', 'Read project notes'),
    sample: t(
      '联调阶段增加两轮测试。林澄负责整理调整方案，周宁复核交付文案。\n周五的项目例会需要讨论客户确认进度。',
      'Two more integration test cycles. 林澄 will update the plan. 周宁 will review delivery copy.\nCheck customer confirmation at the project meeting on Friday.',
    ),
  },
  github: {
    name: 'GitHub',
    area: t('研发', 'Engineering'),
    scope: 'argo-team / workspace',
    action: t('汇总合并记录与未结问题', 'Inspect merged PRs and issues'),
    sample: t(
      '#248 已合并 · 修复多语言切换后搜索结果丢失。\n#251 已合并 · 缩短资料预览加载时间。\n#257 待评审 · 离线恢复后重新核对执行记录。',
      '#248 Merged · Preserve search results across languages.\n#251 Merged · Faster previews for library files.\n#257 In review · Reconcile runs after reconnecting.',
    ),
  },
  notion: {
    name: 'Notion',
    area: t('知识库', 'Knowledge'),
    scope: t('产品空间 / 版本规划', 'Product / Roadmap'),
    action: t('提取产品规划与里程碑', 'Extract roadmap milestones'),
    sample: t(
      '下一版本优先交付资料检索、任务批注与执行恢复。\n排期草案计划在周四冻结需求，发布前完成可访问性验收。',
      'Next release covers source search, task comments and run recovery.\nDraft scope freezes Thursday. Accessibility sign-off is required before release.',
    ),
  },
  jira: {
    name: 'Jira',
    area: t('项目管理', 'Projects'),
    scope: 'ARGO · Sprint 24',
    action: t('核对迭代进度与阻塞项', 'Check sprint progress and blockers'),
    sample: t(
      'ARGO-83 资料检索已完成，ARGO-91 批注定位在测试中。\nARGO-96 等待测试环境，许安将在周四前更新进度。',
      'ARGO-83 search is complete. ARGO-91 comments are in QA.\nARGO-96 awaits a test environment. 许安 will update by Thursday.',
    ),
  },
  calendar: {
    name: t('谷歌日历', 'Google Calendar'),
    area: t('日程', 'Calendar'),
    scope: t('我的工作日历', 'Work calendar'),
    action: t('核对会议与空闲时段', 'Check meetings and availability'),
    sample: t(
      '周四 10:00–10:30 产品评审，参会人林澄、陈嘉、苏晴。\n周五 14:00–15:00 项目例会。周五 10:00–11:00 暂无安排。',
      'Thu 10:00–10:30 product review with 林澄, 陈嘉 and 苏晴.\nFri 14:00–15:00 project meeting. Fri 10:00–11:00 is open.',
    ),
  },
  gmail: {
    name: 'Gmail',
    area: t('邮件', 'Email'),
    scope: t('青屿 · 客户来信', 'Qingyu · Customer messages'),
    action: t('归纳待回复邮件', 'Summarize pending emails'),
    sample: t(
      '客户希望补充原交付日期和变更原因，并在本周内提供书面说明。\n客户尚未书面确认拟议的新日期。',
      'The customer requests the original date and reason for the change in writing this week.\nThey have not confirmed the proposed date in writing.',
    ),
  },
  slack: {
    name: 'Slack',
    area: t('团队协作', 'Team'),
    scope: '#product-feedback',
    action: t('整理反馈与后续行动', 'Group feedback and next steps'),
    sample: t(
      '用户反馈长文批注难以定位，建议增加上一处和下一处。\n一线团队提出增加周报模板。',
      'People need previous and next controls for comments in long documents.\nThe support team requested a weekly report template.',
    ),
  },
  figma: {
    name: 'Figma',
    area: t('设计', 'Design'),
    scope: 'Design / Review',
    action: t('整理设计评审批注', 'Read design review comments'),
    sample: t(
      '检查高对比度状态，空白页补充恢复入口。\n已更新中英文按钮间距。',
      'Check high contrast and offer recovery on empty pages.\nButton spacing is updated in both languages.',
    ),
  },
})
export const recipes = (
  t: Translate,
): { title: string; short: string; prompt: string; tools: Platform[] }[] => [
  {
    title: t('产品研发周报', 'Product & engineering update'),
    short: t('生成周报', 'Weekly report'),
    prompt: t(
      '汇总本周 GitHub 和 Jira 的研发进展，结合飞书纪要，整理一份含风险和后续行动的周报。',
      'Summarize this week’s GitHub, Jira and Feishu updates as a weekly report with risks and next steps.',
    ),
    tools: ['github', 'jira', 'feishu'],
  },
  {
    title: t('项目例会准备', 'Project meeting brief'),
    short: t('准备会议', 'Prep a meeting'),
    prompt: t(
      '查看日历里的项目例会，对照飞书会议纪要和 Notion 规划，整理议程和待确认的问题。',
      'Check the project meeting in my calendar, Feishu notes and Notion roadmap. Prepare an agenda and open questions.',
    ),
    tools: ['calendar', 'feishu', 'notion'],
  },
  {
    title: t('客户邮件回复草稿', 'Client reply draft'),
    short: t('起草邮件', 'Draft an email'),
    prompt: t(
      '根据 Gmail 里的客户邮件和飞书纪要，草拟一封青屿项目进度回复，先不发送。',
      'Draft a response to the Qingyu client using Gmail and Feishu notes. Do not send.',
    ),
    tools: ['gmail', 'feishu'],
  },
  {
    title: t('迭代风险与待办清单', 'Sprint risks and follow-ups'),
    short: t('跟进项目', 'Track a project'),
    prompt: t(
      '对照 Notion 规划和 Jira 当前迭代，找出未完成的需求，列出优先跟进清单。',
      'Compare the Notion roadmap with Jira. List unfinished sprint work by priority.',
    ),
    tools: ['notion', 'jira'],
  },
  {
    title: t('设计反馈汇总', 'Design feedback'),
    short: t('汇总反馈', 'Collect feedback'),
    prompt: t(
      '按主题整理 Figma 与 Slack 的产品反馈，标出已处理项和需要确认的事项。',
      'Group product feedback from Figma and Slack, separating resolved issues from open questions.',
    ),
    tools: ['figma', 'slack'],
  },
  {
    title: t('客户交付前检查', 'Delivery readiness review'),
    short: t('交付检查', 'Check delivery'),
    prompt: t(
      '帮我核对青屿项目的交付条件，结合邮件和会议纪要列出仍需确认的内容。',
      'Check the delivery conditions and list unresolved items from email and meeting notes.',
    ),
    tools: ['gmail', 'feishu'],
  },
]
export type RunStatus = 'plan' | 'queue' | 'running' | 'paused' | 'blocked' | 'done' | 'stopped'
export type Evidence = {
  id: Platform | 'local' | 'brief'
  name: string
  scope: string
  body: string
  version?: number
}
export type Run = OutputOptions & {
  id: string
  title: string
  who: string
  prompt: string
  tools: Platform[]
  files: string[]
  lang: Lang
  status: RunStatus
  at: number
  created: number
  recipe?: number
  parent?: string
  schedule?: string
  began?: number
  elapsed: number
  evidence: Evidence[]
  output?: string
  doc?: string
  archived?: boolean
  pinned?: boolean
  inputVersions?: number[]
  stale?: boolean
  trace: { event: RunStatus; time: number }[]
}
export type Schedule = OutputOptions & {
  approvalId?: string
  files?: string[]
  versions?: Record<string, number>
  id: string
  owner: string
  title: string
  prompt: string
  lang: Lang
  tools: Platform[]
  kind: 'daily' | 'weekly' | 'weekdays'
  day: number
  time: string
  enabled: boolean
  archived?: boolean
  next: number
}
export type Access = { enabled: boolean; text?: string; version: number; updated?: number; pending?: string }
export type Event = {
  role?: string
  note?: string
  space?: string
  id: string
  by: string
  action: string
  alt: string
  target: string
  time: number
}
export type Pref = {
  theme?: 'day' | 'night' | 'auto'
  scale?: number
  motion?: boolean
  quiet?: boolean
  notify?: boolean
  privacy?: boolean
  enter?: boolean
  home?: string
  lang?: 'system' | Lang
  compact?: boolean
  shortcut?: string
  quick?: boolean
}
export type Request = {
  method?: Method
  sourceVersion?: number
  from?: string
  decided?: number
  executed?: number
  opened?: number
  received?: number
  voided?: number
  delivery?: { version: number; approval: number; label: string; completion?: number }
  space?: string
  id: string
  kind: 'invite' | 'join' | 'source' | 'handoff' | 'tool' | 'share' | 'export' | 'channel' | 'template'
  owner: string
  to: string
  target: string
  note: string
  state: 'waiting' | 'accepted' | 'declined' | 'withdrawn'
  time: number
  detail?: string
  expires?: number
  role?: string
}
export type Method = OutputOptions & {
  id: string
  name: string
  prompt: string
  tools: Platform[]
  by: string
  lang?: Lang
  tasks?: { title: string; language: Lang; reference?: number }[]
}
export type CheckRecord = {
  version: string
  reviewer: string
  time: number
  proof: string
  status: 'review' | 'sample'
}
export type Studio = {
  reviews?: Record<string, CheckRecord>
  active?: string
  extraSpaces?: boolean
  defaultDisconnected?: boolean
  channels?: {
    id: string
    name: string
    detail: string
    color: string
    space: string
    owner: string
    since: Record<string, number>
  }[]
  runs: Run[]
  integrations: Record<string, Partial<Record<Platform, Access>>>
  schedules: Schedule[]
  events: Event[]
  prefs: Record<string, Pref>
  disabled: string[]
  admins: string[]
  paused: boolean
  limit: number
  concurrency: number
  requests: Request[]
  groups: string[]
  devices: string[]
  spaces: {
    id: string
    name: string
    admin: string
    members: string[]
    locked?: boolean
    discoverable?: boolean
  }[]
  views: Record<string, { name: string; filter: number; role: string; q: string }[]>
  templates: Method[]
  seen: Record<string, number>
  rules: { writes: boolean; external: boolean; channels: boolean }
}
export const event = (
  d: Data,
  by: string,
  action: string,
  alt: string,
  target: string,
  time = Date.now(),
) => {
  d.studio.events.unshift({
    role: d.studio.admins.includes(by) ? 'admin' : 'member',
    space: d.studio.active || 'qingyu',
    id: uid(),
    by,
    action,
    alt,
    target,
    time,
  })
}
export const userAccess = (d: Data, who: string, id: Platform): Access =>
  d.studio.integrations[who]?.[id] ?? {
    enabled: !d.studio.defaultDisconnected && id !== 'slack' && id !== 'figma',
    version: 1,
  }
export const connections = (d: Data, who: string) => platforms.filter((id) => userAccess(d, who, id).enabled)
export const hasAdmin = (d: Data, who: string) =>
  d.studio.admins.includes(who) && !d.studio.disabled.includes(who)
export const runLabel = (s: RunStatus, t: Translate) =>
  ({
    plan: t('待确认', 'Plan ready'),
    queue: t('排队中', 'Queued'),
    running: t('执行中', 'Running'),
    done: t('已完成', 'Completed'),
    stopped: t('已停止', 'Stopped'),
    paused: t('已暂停', 'Paused'),
    blocked: t('需处理', 'Blocked'),
  })[s]
const names: Record<Platform, RegExp> = {
  feishu: /飞书|\blark\b|feishu/i,
  github: /github|代码|合并|pull request|代码库/i,
  notion: /notion|知识库|产品规划/i,
  jira: /jira|迭代|sprint/i,
  calendar: /日历|日程|calendar|空闲|开会/i,
  gmail: /邮件|邮箱|gmail|\be?mail\b/i,
  slack: /slack/i,
  figma: /figma|设计稿/i,
}
const destinationPattern =
  /(?:写回|发布到|发布至|同步到|同步至|推送到|发到|发至|保存到|追加到|发送到|发送至|post (?:it )?to|send (?:it )?to|write (?:it )?(?:back )?to|save (?:it )?to)\s*@?(飞书|lark|feishu|github|notion|jira|日历|calendar|gmail|slack|figma)/i
export function destination(text: string) {
  const matched = destinationPattern.exec(text)
  if (
    !matched ||
    /(?:不|别|无需|不要|不要再|勿|don't |do not |never )\s*$/i.test(text.slice(0, matched.index))
  )
    return
  return platforms.find((p) => names[p].test(matched[1]))
}
export const planSources = (text: string): Platform[] => {
  const input = text.replace(destinationPattern, '')
  const excluded = new Set<Platform>()
  const usable = input.replace(
    /(?:不读|不使用|不用|不要读取|排除|跳过|不要用|无需|不查|without |exclude |ignore |skip )\s*@?(飞书|lark|feishu|github|notion|jira|日历|calendar|gmail|slack|figma)/gi,
    (_, name: string) => {
      const platform = platforms.find((id) => names[id].test(name))
      if (platform) excluded.add(platform)
      return ''
    },
  )
  const hits = platforms.filter((p) => names[p].test(usable))
  if (hits.length) return hits.filter((id) => !excluded.has(id))
  const fallback: Platform[] = /周报|研发|weekly|工程进展|development/i.test(usable)
    ? ['github', 'jira', 'feishu']
    : /会议|meeting|例会|纪要/i.test(usable)
      ? ['calendar', 'feishu']
      : /任务|项目|计划|project|roadmap/i.test(usable)
        ? ['notion', 'jira']
        : []
  return fallback.filter((id) => !excluded.has(id) && id !== destination(text))
}
// Suggestions only prefill the editor. They cannot create or enable a schedule.
export function scheduleSuggestion(text: string): Pick<Schedule, 'kind' | 'day' | 'time'> | undefined {
  const match =
    /(每个?工作日|每周一(?:到|至)周?五|每天|每日|每周[一二三四五六日天]?|every weekday|weekdays|daily|every day|every (?:mon|tue|wed|thu|fri|sat|sun)(?:day|sday|nesday|rsday|urday)?)/i.exec(
      text,
    )
  if (!match || /(?:不要|不必|无需|勿|do not |never )\s*$/i.test(text.slice(0, match.index))) return
  const key = match[0].toLowerCase()
  const dayName = /^每周([日一二三四五六天])$/.exec(key)
  const english = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(key.slice(6, 9))
  const day = dayName ? '日一二三四五六天'.indexOf(dayName[1]) % 7 : Math.max(0, english)
  const kind = /工作日|weekday|(?:到|至)周?五/.test(key)
    ? 'weekdays'
    : /每天|每日|every day|daily/.test(key)
      ? 'daily'
      : 'weekly'
  const digits = '零一二三四五六七八九'
  const spec = text
    .slice(match.index + key.length, match.index + key.length + 22)
    .replaceAll('两点', '二点')
    .replace(/([零一二三四五六七八九十]+)(?=点|时)/g, (word) => {
      if (!word.includes('十')) return word.length === 1 ? String(digits.indexOf(word)) : word
      const [tens, ones] = word.split('十')
      return String((tens ? digits.indexOf(tens) : 1) * 10 + (ones ? digits.indexOf(ones) : 0))
    })
  const stamp =
    /(上午|下午|晚上|中午|早上)?\s*(\d{1,2})(?:(?:点|时)(半|\d{1,2})?|[：:](\d\d)|\s?(?=[ap]m\b))\s*([ap]m\b)?/i.exec(
      spec,
    )
  let time = '09:00'
  if (stamp) {
    let h = Number(stamp[2]),
      m = stamp[3] === '半' ? 30 : Number(stamp[3] || stamp[4] || 0)
    if (h > 23 || m > 59) return
    if (h < 12 && (/下午|晚上|中午/.test(stamp[1]) || stamp[5]?.toLowerCase() === 'pm')) h += 12
    if (h === 12 && (stamp[5]?.toLowerCase() === 'am' || stamp[1] === '上午')) h = 0
    time = String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0')
  }
  return { kind, day: dayName || english >= 0 ? day : 1, time }
}
export type Goal = OutputOptions & {
  who: string
  prompt: string
  lang: Lang
  tools?: Platform[]
  files?: string[]
  recipe?: number
  parent?: string
  schedule?: string
  title?: string
}
export function makeRun(goal: Goal, at = Date.now()): Run {
  const t = translator(goal.lang),
    prompt = goal.prompt.trim()
  const match = recipes(t).findIndex((r) => r.prompt === prompt)
  const recipe = goal.recipe ?? (match >= 0 ? match : undefined)
  const title =
    goal.title?.trim() ||
    (recipe != null ? recipes(t)[recipe]?.title : '') ||
    prompt
      .replace(/^(请|帮我|请帮我)/, '')
      .split(/[。\n]/)[0]
      .slice(0, 48) ||
    prompt.slice(0, 48)
  return {
    id: uid(),
    ...goal,
    prompt,
    recipe,
    title,
    files: goal.files ?? [],
    tools: [...new Set(goal.tools ?? planSources(prompt))],
    status: 'plan',
    created: at,
    at,
    elapsed: 0,
    evidence: [],
    trace: [{ time: at, event: 'plan' }],
  }
}
export const used = (d: Data, who: string) =>
  d.studio.runs.filter(
    (r) =>
      r.who === who && r.status === 'done' && new Date(r.at).toDateString() === new Date().toDateString(),
  ).length
export function blockers(d: Data, r: Run, t: Translate) {
  const issue: string[] = []
  const space = d.studio.spaces.find((x) => x.id === (d.studio.active || 'qingyu'))
  if (space?.locked || !space?.members.includes(r.who)) issue.push(t('空间不可用', 'Workspace unavailable'))
  if (d.studio.paused) issue.push(t('企业已暂停执行', 'The organization has paused execution'))
  if (d.studio.disabled.includes(r.who)) issue.push(t('账号不可用', 'Account disabled'))
  if (r.tools.length === 0 && r.files.length === 0 && !r.prompt.trim())
    issue.push(t('请输入工作要求', 'Enter a brief'))
  if (d.studio.limit > 0 && used(d, r.who) >= d.studio.limit)
    issue.push(t('今日用量已达上限', 'Daily limit reached'))
  for (const id of r.tools) {
    const a = userAccess(d, r.who, id)
    if (!a.enabled || a.pending)
      issue.push(
        sourceInfo(t)[id].name +
          ' · ' +
          (a.pending ? t('请先处理同步冲突', 'Resolve sync conflict') : t('未连接', 'Disconnected')),
      )
  }
  for (const id of r.files)
    if (!d.docs.some((f) => f.id === id && canReadDoc(d, f, r.who) && !f.removed))
      issue.push(t('附件已不可用，请重新选择', 'A source is unavailable. Reselect files.'))
  return [...new Set(issue)]
}
export const elapsed = (r: Run, now = Date.now()) =>
  r.elapsed + (r.status === 'running' && r.began ? Math.max(0, now - r.began) : 0)
export const sourceTime = (i: number) => 1550 + i * 950
export const stepCount = (r: Run) => Math.max(1, r.tools.length + r.files.length)
export const duration = (r: Run) => sourceTime(stepCount(r) - 1) + 2300
function transition(d: Data, r: Run, status: RunStatus, time: number) {
  r.elapsed = elapsed(r, time)
  r.began = status === 'running' ? time : undefined
  r.at = time
  r.status = status
  r.trace.push({ time, event: status })
  event(
    d,
    r.who,
    '调度 · ' + runLabel(status, translator('zh')),
    'Run · ' + runLabel(status, translator('en')),
    r.id,
    time,
  )
}
// A run may collect its evidence over several ticks. Never combine inputs from
// different revisions if a file or a platform changes between those ticks.
export function inputVersions(d: Data, r: Run) {
  return [
    ...r.tools.map((id) => userAccess(d, r.who, id).version),
    ...r.files.map((id) => d.docs.find((f) => f.id === id)?.v ?? 0),
  ]
}
export function inputsChanged(d: Data, r: Run) {
  return !!r.inputVersions && inputVersions(d, r).some((v, i) => v !== r.inputVersions![i])
}
function blockRun(d: Data, r: Run, time: number) {
  r.stale = inputsChanged(d, r)
  transition(d, r, 'blocked', time)
  r.evidence = []
  r.elapsed = 0
}
export const readableRun = (d: Data, r: Run) =>
  r.files.every((id) => d.docs.some((f) => f.id === id && canReadDoc(d, f, r.who)))
export const displayRun = (d: Data, r: Run): Run =>
  readableRun(d, r) ? r : { ...r, evidence: [], output: undefined, doc: undefined }
export const ownRun = (d: Data, id: string, who: string) =>
  d.studio.runs.find((r) => r.id === id && r.who === who)
export function moveRun(
  d: Data,
  id: string,
  who: string,
  cmd: 'start' | 'pause' | 'stop' | 'edit' | 'archive' | 'pin',
  time = Date.now(),
) {
  const r = ownRun(d, id, who)
  if (!r) return false
  if (cmd === 'pin') {
    r.pinned = !r.pinned
    return true
  }
  if (cmd === 'archive' && !['running', 'queue'].includes(r.status)) {
    r.archived = !r.archived
    return true
  }
  if (r.archived) return false
  if (cmd === 'stop' && ['running', 'queue', 'paused', 'blocked'].includes(r.status)) {
    transition(d, r, 'stopped', time)
    return true
  }
  if (cmd === 'pause' && r.status === 'running') {
    transition(d, r, 'paused', time)
    return true
  }
  if (cmd === 'edit' && ['stopped', 'blocked', 'paused'].includes(r.status)) {
    transition(d, r, 'plan', time)
    r.elapsed = 0
    r.evidence = []
    delete r.stale
    delete r.inputVersions
    return true
  }
  if (cmd !== 'start' || !['plan', 'blocked', 'paused', 'stopped'].includes(r.status)) return false
  if (r.status === 'stopped' || inputsChanged(d, r)) {
    r.elapsed = 0
    r.evidence = []
  }
  if (blockers(d, r, translator(r.lang)).length) {
    blockRun(d, r, time)
    return true
  }
  r.inputVersions = inputVersions(d, r)
  delete r.stale
  const active = d.studio.runs.filter((x) => x.status === 'running')
  const reserved = active.filter((x) => x.who === who).length
  transition(
    d,
    r,
    active.length >= d.studio.concurrency || (d.studio.limit > 0 && reserved + used(d, who) >= d.studio.limit)
      ? 'queue'
      : 'running',
    time,
  )
  return true
}
export function readEvidence(d: Data, r: Run): Evidence[] {
  const t = translator(r.lang),
    info = sourceInfo(t)
  const list: Evidence[] = r.tools.map((id) => {
    const a = userAccess(d, r.who, id)
    return {
      id,
      name: info[id].name,
      scope: info[id].scope,
      body: a.text ?? info[id].sample,
      version: a.version,
    }
  })
  for (const id of r.files) {
    const f = d.docs.find((f) => f.id === id && !f.removed && canReadDoc(d, f, r.who))
    if (f) list.push({ id: 'local', name: f.name, scope: t('资料库', 'Library'), body: f.body, version: f.v })
  }
  if (!list.length)
    list.push({
      id: 'brief',
      name: t('工作要求', 'Your brief'),
      scope: t('仅当前输入', 'Prompt only'),
      body: r.prompt,
    })
  return list
}
export function composeReport(r: Run) {
  return buildReport(r, translator(r.lang))
}
export function occurrences(s: Pick<Schedule, 'day' | 'time' | 'kind'>, now = Date.now(), count = 3) {
  const [h, m] = s.time.split(':').map(Number)
  if (!Number.isFinite(h) || !Number.isFinite(m) || h > 23 || m > 59) return []
  const list: number[] = []
  for (let i = 0; i < 8 * count + 2 && list.length < count; i++) {
    const dt = new Date(now)
    dt.setDate(dt.getDate() + i)
    dt.setHours(h, m, 0, 0)
    if (+dt <= now) continue
    if (s.kind === 'weekly' && dt.getDay() !== s.day) continue
    if (s.kind === 'weekdays' && [0, 6].includes(dt.getDay())) continue
    list.push(+dt)
  }
  return list
}
export function scheduleFiles(d: Data, s: Schedule) {
  return Object.fromEntries(
    (s.files ?? []).map((id) => [id, d.docs.find((f) => f.id === id && canReadDoc(d, f, s.owner))?.v ?? 0]),
  )
}
export function scheduleIssues(d: Data, s: Schedule, t: Translate) {
  const issues: string[] = []
  if (!approvedSchedule(d, s))
    issues.push(
      t(
        '此模板版本已失效，请从已发布版本新建计划。',
        'Template version unavailable. Create a schedule from an approved version.',
      ),
    )
  const space = d.studio.spaces.find((x) => x.id === (d.studio.active || 'qingyu'))
  if (!space?.members.includes(s.owner) || space.locked || d.studio.disabled.includes(s.owner))
    issues.push(t('负责人或空间不可用', 'Owner or workspace unavailable'))
  if (d.studio.paused) issues.push(t('企业已暂停执行', 'Execution paused by your organization'))
  for (const id of s.tools) {
    const a = userAccess(d, s.owner, id)
    if (!a.enabled || a.pending)
      issues.push(
        sourceInfo(t)[id].name +
          ' · ' +
          (a.pending ? t('同步冲突', 'Conflict') : t('未连接', 'Disconnected')),
      )
  }
  for (const [id, v] of Object.entries(scheduleFiles(d, s))) {
    if (!v) issues.push(t('资料已失效，请重新选择', 'Source unavailable. Reselect files.'))
    else if (v !== s.versions?.[id])
      issues.push(
        t(
          '资料版本已变更，请编辑计划重新确认',
          'A source changed. Edit the schedule to confirm the version.',
        ),
      )
  }
  return [...new Set(issues)]
}
export const openScheduleRun = (d: Data, s: Schedule) =>
  d.studio.runs.find(
    (r) => r.schedule === s.id && !r.archived && ['queue', 'running', 'paused', 'blocked'].includes(r.status),
  )
export function trigger(d: Data, s: Schedule, now = Date.now()) {
  if (s.archived || openScheduleRun(d, s) || scheduleIssues(d, s, translator(s.lang)).length) return
  const r = makeRun(
    {
      title: s.title,
      prompt: s.prompt,
      lang: s.lang,
      who: s.owner,
      tools: [...s.tools],
      files: [...(s.files ?? [])],
      schedule: s.id,
      format: s.format,
      focus: s.focus,
    },
    now,
  )
  d.studio.runs.unshift(r)
  moveRun(d, r.id, r.who, 'start', now)
  return r.id
}
export function advance(d: Data, now = Date.now()) {
  let dirty = false
  for (const s of d.studio.schedules)
    if (!s.archived && s.enabled) {
      if (scheduleIssues(d, s, translator(s.lang)).length) {
        s.enabled = false
        dirty = true
        event(
          d,
          s.owner,
          '计划暂停，请核对来源和权限',
          'Schedule paused. Review sources and access.',
          s.id,
          now,
        )
        continue
      }
      if (s.next > now) continue
      // Never replay missed batches after the tab has been closed.
      if (now - s.next < 60000) {
        if (!trigger(d, s, now))
          event(d, s.owner, '上次运行未结束，跳过本次', 'Skipped due to an unfinished run', s.id, now)
      } else event(d, s.owner, '计划错过，未补跑', 'Schedule missed, no replay', s.id, now)
      s.next = occurrences(s, now)[0]
      dirty = true
    }
  for (const r of d.studio.runs) {
    if (!['queue', 'running', 'paused'].includes(r.status) || r.archived) continue
    if (inputsChanged(d, r) || blockers(d, r, translator(r.lang)).length) {
      blockRun(d, r, now)
      dirty = true
      continue
    }
    if (r.status !== 'running') continue
    const e = elapsed(r, now)
    if (e >= sourceTime(r.evidence.length) && r.evidence.length < stepCount(r)) {
      const all = readEvidence(d, r)
      for (let i = r.evidence.length; i < all.length && e >= sourceTime(i); i++) r.evidence.push(all[i])
      dirty = true
    }
    if (e >= duration(r)) {
      r.output = composeReport(r)
      transition(d, r, 'done', now)
      dirty = true
    }
  }
  for (const r of d.studio.runs.filter((r) => r.status === 'queue').sort((a, b) => a.at - b.at)) {
    const active = d.studio.runs.filter((a) => a.status === 'running')
    if (active.length >= d.studio.concurrency) break
    if (blockers(d, r, translator(r.lang)).length) {
      transition(d, r, 'blocked', now)
      dirty = true
      continue
    }
    if (d.studio.limit && active.filter((a) => a.who === r.who).length + used(d, r.who) >= d.studio.limit)
      continue
    transition(d, r, 'running', now)
    dirty = true
  }
  return dirty
}
export function nextWake(d: Data) {
  return Math.min(
    ...d.studio.runs
      .filter((r) => r.status === 'running')
      .map(
        (r) =>
          (r.began ?? 0) -
          r.elapsed +
          (r.evidence.length < stepCount(r) ? sourceTime(r.evidence.length) : duration(r)),
      ),
    ...d.studio.schedules.filter((s) => s.enabled && !s.archived).map((s) => s.next),
    ...d.works.flatMap((w) => w.tasks.filter((a) => a.stage === 'run').map((a) => a.finish ?? Infinity)),
  )
}
export function newStudio(): Studio {
  return {
    runs: [],
    integrations: {},
    schedules: [],
    events: [],
    prefs: {},
    disabled: [],
    admins: ['lin'],
    paused: false,
    limit: 0,
    concurrency: 3,
    requests: [],
    groups: [],
    devices: [],
    spaces: [
      {
        id: 'qingyu',
        name: '青屿项目',
        admin: 'lin',
        members: ['lin', 'zhou', 'chen', 'su', 'li', 'xu', 'wu', 'yang', 'song'],
      },
    ],
    views: {},
    templates: [],
    seen: {},
    rules: { writes: false, external: false, channels: true },
  }
}
export function seedStudio(d: Data) {
  const t = translator('zh'),
    presets = recipes(t)
  const at = Date.now()
  for (const [i, age] of [
    [0, 18],
    [1, 80],
    [3, 250],
    [2, 1450],
  ]) {
    const when = at - age * 60000,
      recipe = presets[i]
    const r = makeRun(
      { who: 'lin', prompt: recipe.prompt, tools: recipe.tools, recipe: i, lang: 'zh' },
      when - 8300,
    )
    r.id = 'demo-' + i
    d.studio.runs.push(r)
    transition(d, r, 'running', when - 7200)
    r.evidence = readEvidence(d, r)
    r.output = composeReport(r)
    transition(d, r, 'done', when)
  }
  // Sample history is independent of the enterprise task timeline.
  d.studio.events.sort((a, b) => b.time - a.time)
  const s: Schedule = {
    id: 's-weekly',
    owner: 'lin',
    title: presets[0].title,
    prompt: presets[0].prompt,
    tools: presets[0].tools,
    lang: 'zh',
    kind: 'weekly',
    time: '17:00',
    day: 5,
    enabled: false,
    next: 0,
  }
  s.next = occurrences(s)[0]
  d.studio.schedules.push(s)
}
export function normalize(d: Data) {
  if (!d.studio) {
    d.studio = newStudio()
    seedStudio(d)
  }
  for (const w of d.works)
    for (const task of w.tasks) {
      task.sources ??= Object.fromEntries(
        task.files.map((id) => [id, d.docs.find((f) => f.id === id)?.v ?? 1]),
      )
      for (const v of task.versions) {
        v.author ??= task.by
        v.sources ??= { ...task.sources }
      }
    }
  return d
}
// A saved report is a snapshot. An independently revised or transferred
// library copy must never replace the text a person is about to share.
export function savedReport(d: Data, r: Run) {
  return d.docs.find(
    (file) => file.id === r.doc && file.owner === r.who && file.v === 1 && canReadDoc(d, file, r.who),
  )
}
export function saveReport(d: Data, id: string, who: string) {
  const r = ownRun(d, id, who)
  if (!r || !r.output || r.status !== 'done' || r.archived || !readableRun(d, r)) return
  const current = savedReport(d, r)
  if (current) return current.id
  const body =
    r.output +
    '\n\n' +
    r.evidence
      .map((e, i) => '[' + (i + 1) + '] ' + e.name + ' · ' + e.scope + (e.version ? ' v' + e.version : ''))
      .join('\n')
  const file = {
    id: uid(),
    name: r.title + '.md',
    type: 'text' as const,
    v: 1,
    body,
    size: new TextEncoder().encode(body).length + ' B',
    owner: who,
  }
  d.docs.unshift(file)
  r.doc = file.id
  event(d, who, '保存结果', 'Result saved', id)
  return file.id
}
