import { newStudio, seedStudio } from './studio.ts'
import type { Studio } from './studio.ts'
export type Lang = 'zh' | 'en'
export type Translate = (zh: string, en: string) => string
export const translator =
  (lang: Lang): Translate =>
  (zh, en) =>
    lang === 'en' ? en : zh
export const people = [
  { id: 'lin', name: '林澄', role: '项目经理', title: 'Project manager', team: '项目组', dept: 'Projects' },
  { id: 'zhou', name: '周宁', role: '交付负责人', title: 'Delivery lead', team: '项目组', dept: 'Projects' },
  { id: 'chen', name: '陈嘉', role: '产品经理', title: 'Product manager', team: '产品部', dept: 'Product' },
  { id: 'su', name: '苏晴', role: '产品设计师', title: 'Product designer', team: '设计部', dept: 'Design' },
  {
    id: 'xu',
    name: '许安',
    role: '技术负责人',
    title: 'Engineering lead',
    team: '研发部',
    dept: 'Engineering',
  },
  {
    id: 'li',
    name: '李禾',
    role: '运营经理',
    title: 'Operations manager',
    team: '运营部',
    dept: 'Operations',
  },
  { id: 'wu', name: '吴航', role: '客户经理', title: 'Account manager', team: '商务部', dept: 'Sales' },
  { id: 'song', name: '宋月', role: '品牌设计师', title: 'Brand designer', team: '设计部', dept: 'Design' },
  { id: 'yang', name: '杨帆', role: '研发工程师', title: 'Developer', team: '研发部', dept: 'Engineering' },
]
export const localOwner = {
  id: 'owner',
  name: '我',
  role: '本机用户',
  title: 'Local user',
  team: '本机',
  dept: 'Local',
}
export const person = (id: string) =>
  id === 'owner' ? localOwner : people.find((p) => p.id === id)!
export const channels = [
  { id: 'island', name: '青屿项目组', color: 'teal', detail: '项目进展、交付计划和客户反馈。' },
  { id: 'product', name: '产品与设计', color: 'violet', detail: '产品需求、设计评审和版本计划。' },
  { id: 'weekly', name: '团队周报', color: 'orange', detail: '分享每周完成的工作和下周的安排。' },
]
export const customChannel = (db: Data, id: string) =>
  db.studio.channels?.find((c) => c.id === id && c.space === db.studio.active)
export const channel = (id: string, db?: Data) =>
  channels.find((c) => c.id === id) ?? (db ? customChannel(db, id) : undefined)
export const isChannel = (id: string) => id.startsWith('ch-') || !!channel(id)
export const activePeople = (db: Data) =>
  people.filter(
    (p) =>
      !db.studio.disabled.includes(p.id) &&
      db.studio.spaces.find((s) => s.id === (db.studio.active || 'qingyu'))?.members.includes(p.id),
  )
export function activeChannels(db: Data, who: string) {
  if (!db.studio.rules.channels || !activePeople(db).some((x) => x.id === who)) return []
  const shared = !db.studio.active || db.studio.active === 'qingyu' ? channels : []
  return [
    ...shared,
    ...(db.studio.channels ?? []).filter((c) => c.space === db.studio.active && c.since[who] != null),
  ]
}
export const roomMembers = (db: Data, id: string) => {
  const c = customChannel(db, id)
  return activePeople(db).filter((p) => !c || c.since[p.id] != null)
}
export function canPost(db: Data, who: string, contact: string, files: string[]) {
  const group = isChannel(contact)
  if (
    group
      ? !activeChannels(db, who).some((c) => c.id === contact)
      : contact !== 'argo' && !activePeople(db).some((x) => x.id === contact)
  )
    return false
  const recipients = group ? roomMembers(db, contact).map((x) => x.id) : [contact]
  return files.every((id) =>
    db.docs.some(
      (f) =>
        f.id === id &&
        canReadDoc(db, f, who) &&
        !recipients.some(
          (p) => f.restricted?.includes(p) || (f.versionAccess?.[p] && !f.versionAccess[p].includes(f.v)),
        ),
    ),
  )
}
export const direct = (a: string, b: string) => 'dm:' + [a, b].sort().join(':')
export const bot = (id: string) => 'bot:' + id
export const roomId = (who: string, contact: string) =>
  contact === 'argo' ? bot(who) : isChannel(contact) ? contact : direct(who, contact)
export const contactName = (id: string, t: Translate, db?: Data) =>
  id === 'argo' ? t('Argo 助手', 'Argo Assistant') : (channel(id, db)?.name ?? person(id)?.name ?? id)
export const padded = (n: number) => String(n).padStart(2, '0')
export const stamp = (time: number) =>
  padded(new Date(time).getHours()) + ':' + padded(new Date(time).getMinutes())
export function day(time: number, t: Translate) {
  const d = new Date(time)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return t('今天', 'Today')
  now.setDate(now.getDate() - 1)
  if (d.toDateString() === now.toDateString()) return t('昨天', 'Yesterday')
  return t(
    d.getMonth() + 1 + '月' + d.getDate() + '日',
    d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
  )
}
export const shortTime = (time: number, t: Translate) =>
  day(time, t) === t('今天', 'Today') ? stamp(time) : day(time, t)
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
export type FileRef = {
  id: string
  name: string
  type: 'pdf' | 'sheet' | 'doc' | 'text'
  size: string
  v: number
  body: string
  owner?: string
  removed?: boolean
  group?: string
  collections?: Record<string, string[]>
  restricted?: string[]
  readers?: string[]
  versionAccess?: Record<string, number[]>
  versions?: { v: number; body: string; size: string; time: number }[]
  created?: number
  origin?: string
}
export type Stage = 'start' | 'run' | 'review' | 'revise' | 'approved' | 'stopped' | 'canceled' | 'declined'
export type LogType =
  | 'assigned'
  | 'started'
  | 'delivered'
  | 'returned'
  | 'revised'
  | 'approved'
  | 'reopened'
  | 'recheck'
  | 'stopped'
  | 'canceled'
  | 'declined'
  | 'reassigned'
  | 'changed'
  | 'replacement'
  | 'reconciled'
export type Activity = {
  type: LogType
  time: number
  who: string
  v?: number
  note?: string
  trace?: string
  session?: string
  sources?: Record<string, number>
}
export type Version = {
  trace?: string
  v: number
  text: string
  created: number
  note?: string
  approved?: number
  session: string
  sources?: Record<string, number>
  author?: string
  retained?: string
}
export type Task = {
  trace?: string
  id: string
  title: string
  by: string
  reviewer: string
  files: string[]
  stage: Stage
  due: string
  reference?: string
  versions: Version[]
  history: Activity[]
  session: string
  finish?: number
  language: Lang
  extra?: string
  sources?: Record<string, number>
  previous?: string[]
  newSession?: boolean
  requested?: string
  comments?: { by: string; body: string; time: number; v?: number }[]
}
export type Work = {
  id: string
  title: string
  owner: string
  created: number
  requirement: string
  tasks: Task[]
  archived?: boolean
  completed?: number
  sample?: boolean
  shared?: string[]
}
export type Message = {
  id: string
  room: string
  author: string
  time: number
  body: string
  files?: string[]
  kind?:
    | 'card'
    | 'assign'
    | 'returned'
    | 'delivery'
    | 'approval'
    | 'complete'
    | 'suggest'
    | 'reopen'
    | 'context'
    | 'recheck'
  work?: string
  task?: string
  version?: number
  reply?: string
  thread?: string
  quote?: string
  read: string[]
  reactions?: Record<string, string[]>
  alt?: string
}
export type Draft = {
  id: string
  title: string
  requirement: string
  language: Lang
  files: string[]
  due: string
  source: string
  rows: {
    title: string
    by: string
    reviewer: string
    reference?: number
    files?: string[]
    due?: string
    language?: Lang
  }[]
}
export type Data = {
  areas?: Record<string, import('./workspaces.ts').Area>
  schema: number
  studio: Studio
  works: Work[]
  messages: Message[]
  docs: FileRef[]
  drafts: Record<string, Draft>
  unsent: Record<string, string>
  mute: Record<string, boolean>
  pins: Record<string, boolean>
  personal: {
    id: string
    title: string
    by: string
    archived?: boolean
    entries: {
      text: string
      answer: string
      time: number
      files?: string[]
      versions?: Record<string, number>
    }[]
  }[]
}
export type Pair = { w: Work; task: Task }
export const latest = (task: Task) => task.versions.at(-1)
export const activeTasks = (w: Work) => w.tasks.filter((x) => x.stage !== 'canceled')
export const done = (w: Work) => w.tasks.filter((item) => item.stage === 'approved').length
export const ready = (w: Work) => activeTasks(w).length > 0 && done(w) === activeTasks(w).length
export const prerequisite = (w: Work, task: Task) => w.tasks.find((item) => item.id === task.reference)
export const canReview = (w: Work, task: Task, user: string) =>
  task.stage === 'review' && task.reviewer === user && task.by !== user && !w.archived && !w.completed
export const canApprove = (w: Work, task: Task, user: string) =>
  canReview(w, task, user) && (!task.reference || prerequisite(w, task)?.stage === 'approved')
export const taskPair = (db: Data, id?: string): Pair | undefined => {
  if (!id) return
  for (const w of db.works) {
    const task = w.tasks.find((a) => a.id === id)
    if (task) return { w, task }
  }
}
export const isMember = (w: Work, id: string) =>
  id === w.owner || !!w.shared?.includes(id) || w.tasks.some((t) => t.by === id || t.reviewer === id)
export function canReadDoc(data: Data, doc: FileRef, who: string, version = doc.v) {
  if (doc.removed || doc.restricted?.includes(who) || !activePeople(data).some((p) => p.id === who))
    return false
  const access = doc.versionAccess?.[who]
  if (access && who !== (doc.owner ?? 'lin')) return access.includes(version)
  return (
    doc.readers?.includes(who) ||
    !doc.owner ||
    doc.owner === who ||
    data.works.some((w) => isMember(w, who) && w.tasks.some((t) => t.files.includes(doc.id))) ||
    data.messages.some((m) => m.files?.includes(doc.id) && visibleMessage(data, who, m))
  )
}
export const byTime = <T extends { time: number }>(a: T, b: T) => a.time - b.time
export function visibleMessage(db: Data, user: string, m: Message) {
  if (m.work && !db.works.some((w) => w.id === m.work && isMember(w, user))) return false
  if (!isChannel(m.room)) {
    if (!m.room.split(':').includes(user)) return false
    if (m.thread && m.room === bot(user)) {
      const pair = taskPair(db, m.thread)
      if (pair && !isMember(pair.w, user)) return false
    }
    return true
  }
  if (!activeChannels(db, user).some((c) => c.id === m.room)) return false
  const since = customChannel(db, m.room)?.since[user] ?? 0
  if (since > m.time) return false
  if (m.thread && !db.messages.some((p) => p.id === m.thread && p.room === m.room && p.time >= since))
    return false
  return true
}
export function searchRoom(db: Data, who: string, contact: string, query: string) {
  const filter = query.trim().toLowerCase(),
    room = roomId(who, contact)
  return filter
    ? db.messages
        .filter(
          (m) =>
            m.room === room &&
            visibleMessage(db, who, m) &&
            [m.body, m.alt].some((s) => s?.toLowerCase().includes(filter)),
        )
        .sort(byTime)
    : []
}
export const inChat = (db: Data, user: string, contact: string) =>
  db.messages
    .filter((m) => m.room === roomId(user, contact) && !m.thread && visibleMessage(db, user, m))
    .sort(byTime)
export const inThread = (db: Data, room: string, root: string, user: string) =>
  db.messages.filter((m) => m.room === room && m.thread === root && visibleMessage(db, user, m)).sort(byTime)
export function unread(db: Data, user: string, contact?: string) {
  const valid = contact
    ? [roomId(user, contact)]
    : [
        'argo',
        ...activeChannels(db, user).map((c) => c.id),
        ...activePeople(db)
          .filter((p) => p.id !== user)
          .map((p) => p.id),
      ].map((c) => roomId(user, c))
  return db.messages.filter(
    (m) =>
      valid.includes(m.room) && visibleMessage(db, user, m) && m.author !== user && !m.read.includes(user),
  )
}
export function markConversation(db: Data, user: string, room: string, asRead: boolean) {
  const incoming = db.messages
    .filter((m) => m.room === room && visibleMessage(db, user, m) && m.author !== user)
    .sort(byTime)
  if (asRead) {
    for (const m of incoming) if (!m.read.includes(user)) m.read.push(user)
  } else {
    if (incoming.some((m) => !m.read.includes(user))) return
    const last = incoming.at(-1)
    if (last) last.read = last.read.filter((id) => id !== user)
  }
}
export type Job = {
  type: 'retry' | 'reassign' | 'revise' | 'review' | 'start' | 'complete'
  w: Work
  task?: Task
  time: number
}
export function pending(db: Data, user: string): Job[] {
  const jobs: Job[] = []
  for (const w of db.works) {
    if (w.archived || w.completed) continue
    if (ready(w) && w.owner === user)
      jobs.push({ type: 'complete', w, time: Math.max(...w.tasks.map((t) => t.history.at(-1)!.time)) })
    for (const task of w.tasks) {
      const time = task.history.at(-1)!.time
      const missing = db.studio.disabled.includes(task.by) || db.studio.disabled.includes(task.reviewer)
      if (missing && w.owner === user && !['canceled', 'approved', 'run'].includes(task.stage)) {
        jobs.push({ type: 'reassign', w, task, time })
        continue
      }
      if (task.by === user && task.stage === 'stopped') jobs.push({ type: 'retry', w, task, time })
      if (w.owner === user && task.stage === 'declined') jobs.push({ type: 'reassign', w, task, time })
      if (task.reviewer === user && task.stage === 'review') jobs.push({ type: 'review', w, task, time })
      if (task.by === user && (task.stage === 'revise' || task.stage === 'start'))
        jobs.push({ type: task.stage, w, task, time })
    }
  }
  return jobs.sort((a, b) => b.time - a.time)
}
export const titles = (t: Translate) => ({
  stopped: t('已停止', 'Stopped'),
  canceled: t('已取消', 'Canceled'),
  declined: t('已退回分工', 'Declined'),
  start: t('待开始', 'Not started'),
  run: t('进行中', 'In progress'),
  review: t('待验收', 'In review'),
  revise: t('待修改', 'Changes requested'),
  approved: t('已验收', 'Approved'),
  complete: t('待完成', 'Ready to complete'),
  completed: t('已完成', 'Completed'),
})
export const workStage = (w: Work) => (w.completed ? 'completed' : ready(w) ? 'complete' : 'run')
export const verbs = (t: Translate) => ({
  retry: t('重新确认', 'Review & retry'),
  reassign: t('调整分工', 'Reassign'),
  start: t('确认开始', 'Confirm and start'),
  review: t('查看并验收', 'Review'),
  revise: t('确认修改', 'Confirm changes'),
  complete: t('完成事项', 'Complete work item'),
})
export const logText = (l: Activity, t: Translate) => {
  const v = l.v ? ' v' + l.v : ''
  const name = l.who === 'argo' ? t('Argo 助手', 'Argo Assistant') : person(l.who).name
  return {
    assigned: t(name + ' 分配了任务', name + ' assigned this task'),
    started: t('开始执行任务', 'Task started'),
    delivered: t('Argo 助手交付了' + v, 'Argo Assistant delivered' + v),
    returned: t(name + ' 要求修改' + v, name + ' requested changes to' + v),
    revised: t(name + ' 提交了修改要求', name + ' submitted changes'),
    approved: t(name + ' 验收通过' + v, name + ' approved' + v),
    reopened: t(name + ' 重新打开了任务', name + ' reopened the task'),
    recheck: t('需重新核对前置任务', 'Recheck the prerequisite'),
    stopped: t('执行已停止', 'Execution stopped'),
    canceled: t(name + ' 取消了任务', name + ' canceled this task'),
    declined: t(name + ' 退回了分工', name + ' declined this assignment'),
    reassigned: t(name + ' 调整了分工', name + ' changed the assignment'),
    changed: t(name + ' 更新了任务', name + ' edited the task'),
    replacement: t('已确认改用新会话', 'Confirmed a new session'),
    reconciled: t('已核对交付回执', 'Receipt reconciled'),
  }[l.type]
}

const initialDocs: FileRef[] = [
  {
    id: 'contract',
    name: '青屿项目合同节选.pdf',
    v: 3,
    type: 'pdf',
    size: '1.2 MB',
    body: '青屿项目服务合同（节选）\n\n第四条　交付与验收\n\n4.1  乙方应按双方确认的项目排期完成交付。原定交付日期为 6 月 12 日。\n\n4.2  如因项目范围调整需变更交付日期，应提前告知对方并明确变更原因。交付时间变更需双方书面确认。\n\n4.3  在双方达成一致前，仍以原约定为准。',
  },
  {
    id: 'plan',
    name: '项目排期表.xlsx',
    v: 5,
    type: 'sheet',
    size: '428 KB',
    body: '青屿项目 · 交付排期\n里程碑\t原定日期\t拟定日期\t状态\n方案评审\t5 月 22 日\t5 月 22 日\t已完成\n联合测试\t6 月 5 日\t6 月 12 日\t待确认\n正式交付\t6 月 12 日\t6 月 19 日\t待确认\n\n备注：时间调整须由双方书面确认。',
  },
  {
    id: 'meeting',
    name: '项目周会纪要.docx',
    v: 2,
    type: 'doc',
    size: '86 KB',
    body: '青屿项目周会纪要\n\n本周进展\n方案评审已结束，联合测试的参与范围有所调整。\n\n后续安排\n林澄核实延期条款并起草说明，周宁复核客户口径。未确认前请勿对外发送。',
  },
  {
    id: 'check',
    name: '交付检查清单.pdf',
    v: 1,
    type: 'pdf',
    size: '316 KB',
    body: '交付检查清单\n\n1. 文件名和版本号正确。\n2. 项目排期与合同条款一致。\n3. 客户用语已通过交付负责人复核。\n4. 内部验收完成后再准备客户沟通。',
  },
]
export const firstText = '交付时间将调整至 6 月 19 日。'
export const secondText = '交付时间拟由 6 月 12 日调整至 6 月 19 日，待双方书面确认。'
export const reviewNote = '请补充原交付日期，并说明新日期仍需双方书面确认。'
export function makeMessage(
  room: string,
  author: string,
  body: string,
  time: number,
  meta: Partial<Message> = {},
): Message {
  return { id: uid(), room, author, time, body, read: [author], ...meta }
}
export function initial(): Data {
  const base = new Date()
  const at = (h: number, m: number, ago = 0) =>
    new Date(base.getFullYear(), base.getMonth(), base.getDate() - ago, h, m).getTime()
  // Keep the interactive timeline chronological even when the demo opens early in the day.
  const offset = Math.max(0, at(10, 32) - Date.now() + 1000)
  const ts = (h: number, m: number, ago = 0) => at(h, m, ago) - offset
  const due = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1, 18)
  const files = ['contract', 'plan']
  const requirement = '帮我核对青屿项目的延期条款，拟一份客户说明，交给周宁验收。'
  const common = {
    by: 'lin',
    reviewer: 'zhou',
    files,
    due: due.getFullYear() + '-' + padded(due.getMonth() + 1) + '-' + padded(due.getDate()) + 'T18:00',
    language: 'zh' as Lang,
  }
  const w: Work = {
    id: 'M-07',
    title: '青屿项目延期说明',
    owner: 'lin',
    created: ts(10, 18),
    requirement,
    sample: true,
    tasks: [
      {
        ...common,
        id: 'T-1',
        title: '合同条款核对',
        stage: 'approved',
        session: 'S-01',
        versions: [
          {
            v: 1,
            text: '合同第 4.2 条规定，交付日期变更需双方书面确认。\n\n项目排期表显示，原定交付日期为 6 月 12 日，拟调整至 6 月 19 日。双方确认前，仍以原约定为准。',
            created: ts(10, 21),
            approved: ts(10, 26),
            session: 'S-01',
          },
        ],
        history: [
          { type: 'assigned', who: 'lin', time: ts(10, 18) },
          { type: 'delivered', who: 'argo', time: ts(10, 21), v: 1 },
          { type: 'approved', who: 'zhou', time: ts(10, 26), v: 1 },
        ],
      },
      {
        ...common,
        id: 'T-2',
        title: '客户延期说明',
        stage: 'revise',
        reference: 'T-1',
        session: 'S-02',
        versions: [{ v: 1, text: firstText, created: ts(10, 23), note: reviewNote, session: 'S-02' }],
        history: [
          { type: 'assigned', who: 'lin', time: ts(10, 18) },
          { type: 'delivered', who: 'argo', time: ts(10, 23), v: 1 },
          { type: 'returned', who: 'zhou', time: ts(10, 32), note: reviewNote, v: 1 },
        ],
      },
    ],
  }
  const messages: Message[] = []
  const old = (room: string, author: string, body: string, time: number, meta: Partial<Message> = {}) =>
    messages.push(makeMessage(room, author, body, time, { read: ['lin', 'zhou', author], ...meta }))
  old(bot('lin'), 'lin', requirement, ts(10, 17), { files })
  old(bot('lin'), 'argo', '已拆分为 2 个任务，以下是当前进度。', ts(10, 18), {
    kind: 'card',
    work: 'M-07',
    alt: 'Here’s the progress on both tasks.',
  })
  old(bot('lin'), 'argo', '周宁对「客户延期说明」提出了修改意见。', ts(10, 32), {
    kind: 'returned',
    work: w.id,
    task: 'T-2',
    version: 1,
    alt: '周宁 requested changes to “客户延期说明”.',
  })
  old(bot('zhou'), 'argo', '林澄邀请你验收「青屿项目延期说明」中的 2 个任务。', ts(10, 18), {
    kind: 'assign',
    work: w.id,
    alt: '林澄 asked you to review 2 tasks in “青屿项目延期说明”.',
  })
  for (const a of w.tasks)
    old(bot('zhou'), 'argo', '已收到「' + a.title + '」v1，请核对。', latest(a)!.created, {
      kind: 'delivery',
      task: a.id,
      work: w.id,
      version: 1,
      alt: '“' + a.title + '” v1 is ready for review.',
    })
  old(bot('zhou'), 'argo', '修改意见已发给林澄。收到新稿后会再次提醒你。', ts(10, 32), {
    task: 'T-2',
    work: w.id,
    kind: 'context',
    alt: 'Your feedback was sent to 林澄. You’ll be notified when a new version is ready.',
  })
  old(direct('lin', 'zhou'), 'lin', '这次调整交付时间，合同里有没有约定需要哪种确认？', ts(9, 32))
  old(direct('lin', 'zhou'), 'zhou', '我把最新排期和合同节选放到资料库了，注意第 4.2 条。', ts(9, 41), {
    files,
  })
  old(direct('lin', 'zhou'), 'zhou', '收到，我来核对客户说明。', ts(10, 28))
  old('island', 'xu', '新一轮联调安排已经同步到排期表，请大家确认时间。', ts(9, 30))
  old('island', 'su', '设计稿也更新了，等你们确认。', ts(10, 15), { read: ['su'] })
  old('island', 'chen', '下午三点一起过一下进度。', ts(10, 26), { read: ['chen'] })
  old(direct('lin', 'chen'), 'lin', '今天方便看一下新的交互稿吗？', ts(9, 11))
  old(direct('lin', 'chen'), 'chen', '新的需求文档已更新，辛苦看下', ts(9, 48))
  old('product', 'song', '组件库已同步，大家可以试用了。', ts(9, 26))
  old(direct('lin', 'su'), 'su', '好的，稍后把设计稿发给你', ts(8, 52))
  old('weekly', 'li', '本周周报请在下班前提交。', ts(17, 38, 1))
  old(direct('lin', 'xu'), 'xu', '联调的问题已经解决了。', ts(16, 15, 1))
  old(direct('lin', 'li'), 'li', '会议纪要已经整理好了', ts(14, 25, 1))
  const db: Data = {
    schema: 1,
    studio: newStudio(),
    works: [w],
    messages,
    docs: initialDocs.map((a) => ({ ...a })),
    drafts: {},
    unsent: {},
    mute: { ['lin:' + roomId('lin', 'weekly')]: true },
    pins: {},
    personal: [],
  }
  for (const task of w.tasks) {
    task.sources = { contract: 3, plan: 5 }
    task.trace = 'TR-DEMO-' + task.id
    task.versions.forEach((version) => {
      version.sources = { ...task.sources }
      version.author = task.by
      version.trace = task.trace
    })
  }
  seedStudio(db)
  return db
}
