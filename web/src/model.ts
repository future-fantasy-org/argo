import type { Studio } from './studio.ts'
export type Lang = 'zh' | 'en'
export type Translate = (zh: string, en: string) => string
export const translator =
  (lang: Lang): Translate =>
  (zh, en) =>
    lang === 'en' ? en : zh
export type Person = {
  id: string
  name: string
  role: string
  title: string
  team: string
  dept: string
}
export type Channel = {
  id: string
  name: string
  color: string
  detail: string
}
export const people: Person[] = []
export const localOwner: Person = {
  id: 'owner',
  name: '我',
  role: '本机用户',
  title: 'Local user',
  team: '本机',
  dept: 'Local',
}
export const person = (id: string): Person =>
  id === 'owner'
    ? localOwner
    : (people.find((p) => p.id === id) ?? {
        id,
        name: id,
        role: '成员',
        title: 'Member',
        team: '工作空间',
        dept: 'Workspace',
      })
export const channels: Channel[] = []
export const customChannel = (db: Data, id: string) =>
  db.studio.channels?.find((c) => c.id === id && c.space === db.studio.active)
export const channel = (id: string, db?: Data) =>
  channels.find((c) => c.id === id) ?? (db ? customChannel(db, id) : undefined)
export const isChannel = (id: string) => id.startsWith('ch-') || !!channel(id)
export const activePeople = (db: Data) => {
  const space = db.studio.spaces.find((s) => s.id === (db.studio.active || 'local')) ?? db.studio.spaces[0]
  const roster = [localOwner, ...people.filter((p) => p.id !== localOwner.id)]
  return roster.filter((p) => !db.studio.disabled.includes(p.id) && space?.members.includes(p.id))
}
export function activeChannels(db: Data, who: string) {
  if (!db.studio.rules.channels || !activePeople(db).some((x) => x.id === who)) return []
  const firstSpace = db.studio.spaces[0]?.id
  const shared = !db.studio.active || db.studio.active === firstSpace ? channels : []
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
  if (access && who !== (doc.owner ?? 'owner')) return access.includes(version)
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

export function makeMessage(
  room: string,
  author: string,
  body: string,
  time: number,
  meta: Partial<Message> = {},
): Message {
  return { id: uid(), room, author, time, body, read: [author], ...meta }
}
