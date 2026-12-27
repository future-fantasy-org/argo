import { methodReviewer, latestSubmission, validSubmission } from './publishing.ts'
import type { Method } from './studio.ts'
import {
  customChannel,
  activePeople,
  translator,
  bot,
  canReadDoc,
  isMember,
  latest,
  makeMessage,
  padded,
  person,
  taskPair,
  uid,
} from './model.ts'
import type { Data, Task, Work, Version, FileRef } from './model.ts'
import { event, hasAdmin, ownRun, userAccess, sourceInfo, readableRun } from './studio.ts'
import type { Platform, Request } from './studio.ts'

export const currentMember = (d: Data, id: string) =>
  activePeople(d).some((p) => p.id === id) &&
  !d.studio.spaces.find((s) => s.id === (d.studio.active || 'local'))?.locked
export const allowedPerson = (d: Data, id: string) => !!person(id) && !d.studio.disabled.includes(id)
export const currentSources = (d: Data, files: string[]) =>
  Object.fromEntries(files.map((id) => [id, d.docs.find((f) => f.id === id)?.v ?? 0]))
export const available = (d: Data, id: string, who: string, v?: number) =>
  d.docs.some((f) => f.id === id && canReadDoc(d, f, who, v) && (v === undefined || !!fileAt(f, v)))
export const canWork = (d: Data, a: Task, who: string) => a.files.every((id) => available(d, id, who))
export const canSeeVersion = (d: Data, a: Task, who: string, v?: Version) =>
  Object.entries(v?.sources ?? a.sources ?? currentSources(d, a.files)).every(([id, version]) =>
    available(d, id, who, version),
  )
export function fileAt(f: FileRef, v?: number) {
  if (v === undefined || v === f.v) return f
  const found = f.versions?.find((x) => x.v === v)
  return found ? { ...f, ...found } : undefined
}
export const changedSources = (d: Data, a: Task, v?: Version) =>
  Object.entries(v?.sources ?? a.sources ?? {}).filter(
    ([id, version]) => d.docs.find((x) => x.id === id)?.v !== version,
  )
export function nextSession(d: Data) {
  const ids = d.works.flatMap((w) =>
    w.tasks.flatMap((a) => [a.session, ...(a.previous || []), ...a.versions.map((v) => v.session)]),
  )
  return 'S-' + padded(1 + Math.max(0, ...ids.map((s) => Number(s?.replace(/^S-/, '')) || 0)))
}
export function updateSource(
  d: Data,
  who: string,
  id: string,
  base: number,
  body: string,
  time = Date.now(),
) {
  const file = d.docs.find((x) => x.id === id)
  if (
    !file ||
    !body.trim() ||
    file.removed ||
    base !== file.v ||
    body === file.body ||
    who !== (file.owner ?? 'owner')
  )
    return false
  const versions = (file.versions ??= [])
  versions.unshift({ v: file.v, body: file.body, size: file.size, time: file.created || time })
  Object.assign(file, {
    v: base + 1,
    body,
    size: new TextEncoder().encode(body).length + ' B',
    created: time,
  })
  event(d, who, '更新资料', 'Updated source', id, time)
  return true
}
export function taskNotice(d: Data, to: string, w: Work, a: Task, zh: string, en: string, time: number) {
  d.messages.push(
    makeMessage(bot(to), 'argo', zh + ' · ' + a.title, time, {
      kind: 'context',
      work: w.id,
      task: a.id,
      alt: en + ' · ' + a.title,
    }),
  )
}
export function occupiedBy(d: Data, task: Task) {
  if (!task.session || task.newSession) return
  return d.works
    .flatMap((w) => w.tasks)
    .find((other) => other.id !== task.id && other.stage === 'run' && other.session === task.session)
}
export function halt(d: Data, id: string, who: string, time = Date.now(), expectedTrace?: string) {
  const pair = taskPair(d, id)
  if (
    !pair ||
    pair.task.stage !== 'run' ||
    (expectedTrace && expectedTrace !== pair.task.trace) ||
    (pair.task.by !== who && !hasAdmin(d, who))
  )
    return false
  const { task } = pair
  task.stage = 'stopped'
  delete task.finish
  task.history.push({ type: 'stopped', time, who, trace: task.trace })
  event(d, who, '停止任务', 'Stopped task', id, time)
  return true
}
export function releaseAssignment(d: Data, id: string, who: string, note: string, time = Date.now()) {
  const pair = taskPair(d, id)
  if (!pair || pair.task.by !== who || pair.task.stage !== 'start' || !note.trim() || pair.w.owner === who)
    return false
  const { w, task } = pair
  task.stage = 'declined'
  task.history.push({ type: 'declined', time, who, note })
  taskNotice(d, w.owner, w, task, '分工已退回，请调整', 'Assignment declined. Reassign', time)
  event(d, who, '退回分工', 'Declined assignment', id, time)
  return true
}
export type Change = {
  title: string
  by: string
  reviewer: string
  files: string[]
  due: string
  note: string
}
export function modifyTask(
  d: Data,
  wid: string,
  id: string | undefined,
  who: string,
  patch: Change,
  cancel = false,
  now = Date.now(),
) {
  const w = d.works.find((w) => w.id === wid)
  const a = w?.tasks.find((x) => x.id === id)
  if (!w || w.completed || w.archived || w.owner !== who || !currentMember(d, who) || (!!id && !a))
    return false
  if (a && ['run', 'approved', 'canceled'].includes(a.stage)) return false
  if (a && cancel) {
    if (
      !patch.note.trim() ||
      w.tasks.some((t) => t.reference === id && t.stage !== 'canceled') ||
      w.tasks.filter((t) => t.stage !== 'canceled').length === 1
    )
      return false
    a.stage = 'canceled'
    a.history.push({ type: 'canceled', who, time: now, note: patch.note })
    for (const p of new Set([a.by, a.reviewer])) taskNotice(d, p, w, a, '任务已取消', 'Task canceled', now)
    event(d, who, '取消任务', 'Canceled task', a.id, now)
    return true
  }
  const { title, by, reviewer, files, due, note } = patch
  if (
    !title.trim() ||
    by === reviewer ||
    !currentMember(d, by) ||
    !currentMember(d, reviewer) ||
    (!!due && due !== a?.due && !(+new Date(due) > now)) ||
    files.some((x) => !available(d, x, who))
  )
    return false
  const attrs = { title: title.trim(), by, reviewer, files, due }
  if (!a) {
    const task: Task = {
      ...attrs,
      id: 'T-' + (1 + d.works.reduce((n, w) => n + w.tasks.length, 0)),
      language: w.tasks[0].language,
      stage: 'start',
      versions: [],
      history: [{ type: 'assigned', who, time: now }],
      session: '',
      sources: currentSources(d, files),
    }
    w.tasks.push(task)
    taskNotice(d, by, w, task, '新分工待确认', 'Confirm assignment', now)
    event(d, who, '追加任务', 'Added task', task.id)
  } else {
    if (!note.trim()) return false
    const changeOwner = a.by !== by,
      changeFiles = [...a.files].sort().join('/') !== [...files].sort().join('/')
    const reassigned = changeOwner || a.reviewer !== reviewer
    const old = [a.by, a.reviewer]
    if (changeOwner || changeFiles || a.title !== title.trim() || a.stage === 'declined') {
      a.stage = a.versions.length ? 'revise' : 'start'
      if (changeOwner || changeFiles) {
        a.newSession = !!a.session
        delete a.requested
      }
      if (changeFiles) a.sources = currentSources(d, files)
    }
    Object.assign(a, attrs)
    a.history.push({ type: reassigned ? 'reassigned' : 'changed', who, time: now, note })
    for (const p of new Set([...old, by, reviewer])) {
      if (isMember(w, p)) taskNotice(d, p, w, a, '任务已调整', 'Assignment changed', now)
    }
    event(d, who, '调整分工', 'Updated assignment', a.id)
  }
  return true
}
export function reconcile(d: Data, id: string, who: string, time = Date.now()) {
  const pair = taskPair(d, id)
  if (!pair) return false
  const { w, task } = pair
  if (task.by !== who && !hasAdmin(d, who)) return false
  const v = latest(task)
  if (!v) return false
  let count = 0
  for (const target of new Set([task.by, task.reviewer, w.owner])) {
    const room = bot(target)
    if (
      !canSeeVersion(d, task, target, v) ||
      d.messages.some(
        (m) => m.room === room && m.task === task.id && m.version === v.v && m.kind === 'delivery',
      )
    )
      continue
    d.messages.push(
      makeMessage(room, 'argo', task.title + ' v' + v.v + ' · 已核对交付', time, {
        task: id,
        work: w.id,
        version: v.v,
        kind: 'delivery',
        read: [target],
        alt: task.title + ' v' + v.v + ' · Delivery reconciled',
      }),
    )
    count++
  }
  if (count) {
    event(d, who, '修复交付回执', 'Recovered delivery receipt', id, time)
  }
  return count
}
export function responsibilityOwner(d: Data, target: string) {
  const channel = customChannel(d, target)
  if (channel) return channel.owner
  const file = d.docs.find((f) => f.id === target && !f.removed)
  if (file) return file.owner ?? 'owner'
  return d.works.find((w) => w.id === target && !w.archived)?.owner
}
export function canTransfer(d: Data, who: string, target: string, from: string) {
  const space = d.studio.spaces.find((x) => x.id === (d.studio.active || 'local'))
  return (
    !!space &&
    currentMember(d, who) &&
    responsibilityOwner(d, target) === from &&
    (from === who ||
      (space.admin === who && space.members.includes(from) && d.studio.disabled.includes(from)))
  )
}
export function pendingResponsibilities(d: Data, id: string) {
  return (
    d.works.some(
      (w) =>
        !w.completed &&
        (w.owner === id || w.tasks.some((a) => a.stage !== 'canceled' && (a.by === id || a.reviewer === id))),
    ) ||
    d.docs.some((f) => !f.removed && (f.owner ?? 'owner') === id) ||
    d.studio.channels?.some((c) => c.space === d.studio.active && c.owner === id)
  )
}
export function removeMember(d: Data, who: string, id: string) {
  const space = d.studio.spaces.find((x) => x.id === d.studio.active)
  if (
    !space ||
    who === id ||
    space.admin !== who ||
    !currentMember(d, who) ||
    !space.members.includes(id) ||
    pendingResponsibilities(d, id)
  )
    return false
  space.members = space.members.filter((p) => p !== id)
  for (const channel of d.studio.channels ?? []) if (channel.space === space.id) delete channel.since[id]
  for (const req of d.studio.requests)
    if (req.space === space.id && (req.owner === id || req.to === id)) {
      if (req.state === 'waiting') req.state = 'withdrawn'
      if (isControlled(req)) req.voided = Date.now()
    }
  for (const f of d.docs) {
    f.readers = f.readers?.filter((x) => x !== id)
    if (f.versionAccess) delete f.versionAccess[id]
  }
  for (const item of d.works) if (item.shared) item.shared = item.shared.filter((x) => x !== id)
  event(d, who, '移出空间', 'Removed member', id)
  return true
}
export function ask(
  d: Data,
  who: string,
  to: string,
  kind: Exclude<Request['kind'], 'template'>,
  target: string,
  note: string,
  detail?: string,
  time = Date.now(),
  version?: number,
) {
  if (who === to || !allowedPerson(d, who) || !allowedPerson(d, to) || !note.trim()) return
  if (kind === 'invite' || kind === 'join') {
    const space = d.studio.spaces.find((s) => s.id === target)
    const admin = kind === 'invite' ? who : to
    const next = kind === 'invite' ? to : who
    if (
      !space ||
      space.locked ||
      space.admin !== admin ||
      space.members.includes(next) ||
      (kind === 'join' && space.discoverable === false)
    )
      return
  }
  const from = kind === 'handoff' ? responsibilityOwner(d, target) : undefined
  if (kind === 'handoff' && (!from || !canTransfer(d, who, target, from) || !currentMember(d, to))) return
  const file = kind === 'source' ? d.docs.find((f) => f.id === target && !f.removed) : undefined
  const sourceVersion = file ? (version ?? file.v) : undefined
  if (
    kind === 'source' &&
    (!file ||
      !fileAt(file, sourceVersion) ||
      (file.owner ?? 'owner') !== to ||
      !currentMember(d, who) ||
      !currentMember(d, to))
  )
    return
  const old = d.studio.requests.find(
    (x) =>
      x.space === d.studio.active &&
      x.from === from &&
      x.sourceVersion === sourceVersion &&
      x.kind === kind &&
      x.target === target &&
      x.owner === who &&
      x.to === to &&
      x.state === 'waiting' &&
      (!x.expires || x.expires > time),
  )
  if (old) return old.id
  const id = uid()
  d.studio.requests.unshift({
    id,
    space: d.studio.active,
    kind,
    from,
    sourceVersion,
    owner: who,
    to,
    target,
    note,
    detail,
    time,
    state: 'waiting',
    expires: time + 7 * 86400000,
  })
  event(d, who, '提交申请', 'Submitted request', target, time)
  return id
}
export function answer(
  d: Data,
  id: string,
  who: string,
  action: 'accepted' | 'withdrawn' | 'declined',
  now = Date.now(),
) {
  const r = d.studio.requests.find((x) => x.id === id)
  if (
    !r ||
    (r.space && r.space !== d.studio.active && !['join', 'invite'].includes(r.kind)) ||
    r.state !== 'waiting' ||
    !allowedPerson(d, who) ||
    (r.expires && now >= r.expires) ||
    who !== (action === 'withdrawn' ? r.owner : r.to)
  )
    return false
  if (action === 'accepted') {
    if (r.kind === 'template') {
      if (!validSubmission(d, r) || methodReviewer(d, r.owner) !== who) return false
      delete r.expires
    }
    if (!allowedPerson(d, r.owner) && r.kind !== 'handoff') return false
    if (
      !['join', 'invite'].includes(r.kind) &&
      (!currentMember(d, who) || (!currentMember(d, r.owner) && r.kind !== 'handoff'))
    )
      return false
    const space = d.studio.spaces.find((s) => s.id === r.target)
    if (r.kind === 'join' || r.kind === 'invite') {
      if (
        !space ||
        space.locked ||
        space.admin !== (r.kind === 'join' ? r.to : r.owner) ||
        (r.kind === 'join' && space.discoverable === false)
      )
        return false
      const member = r.kind === 'join' ? r.owner : r.to
      if (!space.members.includes(member)) space.members.push(member)
    }
    if (r.kind === 'channel') {
      const c = customChannel(d, r.target)
      if (!d.studio.rules.channels || !c || c.owner !== r.owner || c.since[who] != null) return false
      c.since[who] = now
    }
    if (r.kind === 'source') {
      const file = d.docs.find((f) => f.id === r.target)
      if (!file || file.removed || (file.owner ?? 'owner') !== who) return false
      if (!r.sourceVersion || !fileAt(file, r.sourceVersion)) return false
      if (!canReadDoc(d, file, r.owner, r.sourceVersion)) {
        const rights = (file.versionAccess ??= {})
        rights[r.owner] = [...new Set([...(rights[r.owner] ?? []), r.sourceVersion])]
      }
      file.restricted = file.restricted?.filter((x) => x !== r.owner)
    }
    if (r.kind === 'handoff') {
      const w = d.works.find((x) => x.id === r.target)
      const f = d.docs.find((x) => x.id === r.target)
      const from = r.from ?? r.owner
      if (!canTransfer(d, r.owner, r.target, from) || r.to === from) return false
      const channel = customChannel(d, r.target)
      if (channel) {
        if (!d.studio.rules.channels) return false
        channel.owner = r.to
        channel.since[r.to] ??= now
        for (const invite of d.studio.requests)
          if (
            invite.space === r.space &&
            invite.kind === 'channel' &&
            invite.target === r.target &&
            invite.state === 'waiting'
          ) {
            invite.state = 'withdrawn'
            invite.decided = now
          }
      } else if (f) {
        f.owner = r.to
        f.restricted = f.restricted?.filter((x) => x !== r.to)
        if (f.versionAccess) delete f.versionAccess[r.to]
      } else if (w) {
        w.owner = r.to
        d.messages.push(
          makeMessage(bot(r.to), 'argo', '已接手事项 · ' + w.id, now, {
            work: w.id,
            kind: 'card',
            alt: 'Ownership accepted · ' + w.id,
          }),
        )
      } else return false
      for (const other of d.studio.requests)
        if (
          other !== r &&
          other.space === r.space &&
          other.kind === 'handoff' &&
          other.target === r.target &&
          other.state === 'waiting'
        ) {
          other.state = 'withdrawn'
          other.decided = now
        }
    }
    if (isControlled(r) && !validAction(d, r, now)) return false
  }
  r.state = action
  r.decided = now
  event(
    d,
    who,
    action === 'accepted' ? '批准申请' : action === 'declined' ? '拒绝申请' : '撤回申请',
    action,
    r.target,
    now,
  )
  return true
}

export const isControlled = (request: Request) => ['tool', 'export', 'share'].includes(request.kind)
export const activeRequest = (r: Request, time = Date.now()) => !r.voided && (!r.expires || time < r.expires)
export const awaitsExecution = (r: Request, time = Date.now()) =>
  isControlled(r) && r.state === 'accepted' && !!r.decided && !r.executed && activeRequest(r, time)
export function writeTarget(r: Request) {
  if (r.kind !== 'tool' || !r.detail) return
  try {
    return JSON.parse(r.detail) as { app: Platform; version: number; output: string }
  } catch {
    return
  }
}
export function validAction(d: Data, r: Request, now = Date.now()) {
  if (
    !activeRequest(r, now) ||
    !isControlled(r) ||
    r.space !== d.studio.active ||
    r.owner === r.to ||
    !currentMember(d, r.owner) ||
    !currentMember(d, r.to) ||
    d.studio.paused
  )
    return false
  if (r.kind === 'tool') {
    const body = writeTarget(r)
    if (!body?.output || !d.studio.rules.writes) return false
    const a = userAccess(d, r.owner, body.app)
    const run = ownRun(d, r.target, r.owner)
    return (
      !!run &&
      run.status === 'done' &&
      a.enabled &&
      !a.pending &&
      a.version === body.version &&
      run.output === body.output &&
      !run.archived &&
      readableRun(d, run)
    )
  }
  const pack = r.delivery,
    p = taskPair(d, r.target)
  if (!pack || !p || p.w.archived || !isMember(p.w, r.owner) || p.task.stage !== 'approved') return false
  const v = latest(p.task)
  if (
    !v ||
    v.v !== pack.version ||
    v.approved !== pack.approval ||
    !canSeeVersion(d, p.task, r.owner, v) ||
    !isMember(p.w, r.to) ||
    !canSeeVersion(d, p.task, r.to, v)
  )
    return false
  if (r.kind === 'share')
    return (
      d.studio.rules.external && !!p.w.completed && p.w.completed === pack.completion && p.w.owner === r.owner
    )
  return d.studio.rules.writes && (p.task.by === r.owner || p.w.owner === r.owner)
}
export function requestDelivery(
  d: Data,
  who: string,
  id: string,
  v: number,
  kind: 'export' | 'share',
  to: string,
  label: string,
  ttl: number,
  now = Date.now(),
) {
  const p = taskPair(d, id)
  if (!p || !label.trim() || !Number.isFinite(ttl) || ttl <= 0 || ttl > 86400000) return
  const version = latest(p.task)
  if (!version?.approved || v !== version.v) return
  const request: Request = {
    id: uid(),
    kind,
    space: d.studio.active,
    owner: who,
    to,
    target: id,
    state: 'waiting',
    time: now,
    expires: now + ttl,
    note: id + ' v' + v + ' → ' + label.trim(),
    delivery: { version: v, label: label.trim(), approval: version.approved, completion: p.w.completed },
  }
  if (!validAction(d, request, now)) return
  const existing = d.studio.requests.find(
    (x) =>
      x.space === request.space &&
      x.kind === kind &&
      x.owner === who &&
      x.to === to &&
      x.note === request.note &&
      x.target === id &&
      (x.state === 'waiting' || awaitsExecution(x, now)) &&
      validAction(d, x, now),
  )
  if (existing) return existing.id
  d.studio.requests.unshift(request)
  event(
    d,
    who,
    kind === 'share' ? '申请交付预演' : '申请保存交付',
    kind === 'share' ? 'Requested rehearsal' : 'Requested export',
    id,
    now,
  )
  return request.id
}
// An approval permits a specific action. Only the originator can consume it, once.
export function executeApproved(d: Data, id: string, who: string, now = Date.now()) {
  const r = d.studio.requests.find((x) => x.id === id)
  if (!r || r.owner !== who || !awaitsExecution(r, now) || !validAction(d, r, now)) return false
  if (r.kind === 'tool') {
    const body = writeTarget(r)!,
      run = ownRun(d, r.target, who)!
    const a = userAccess(d, who, body.app)
    const m = (d.studio.integrations[who] ??= {})
    m[body.app] = {
      ...a,
      text: (a.text ?? sourceInfo(translator(run.lang))[body.app].sample) + '\n' + body.output,
      version: a.version + 1,
      updated: now,
    }
  }
  r.executed = now
  event(
    d,
    who,
    r.kind === 'tool' ? '写回本地快照' : r.kind === 'share' ? '生成交付预演' : '发起文件下载',
    r.kind === 'tool'
      ? 'Updated local snapshot'
      : r.kind === 'share'
        ? 'Rehearsal created'
        : 'Download requested',
    r.target,
    now,
  )
  return true
}
export function updateReceipt(
  d: Data,
  id: string,
  who: string,
  cmd: 'open' | 'received' | 'void',
  now = Date.now(),
) {
  const r = d.studio.requests.find((x) => x.id === id)
  if (
    !r ||
    !isControlled(r) ||
    r.state !== 'accepted' ||
    r.owner !== who ||
    !activeRequest(r, now) ||
    r.space !== d.studio.active
  )
    return false
  if (cmd === 'void') {
    if (r.executed && r.kind !== 'share') return false
    r.voided = now
  } else {
    if (!r.executed || r.kind === 'tool' || r.received) return false
    if (r.kind === 'share' && !validAction(d, r, now)) return false
    if (cmd === 'open') {
      if (r.kind !== 'share' || r.opened) return false
      r.opened = now
    }
    if (cmd === 'received') {
      if (r.kind === 'share' && !r.opened) return false
      r.received = now
    }
  }
  event(
    d,
    who,
    cmd === 'void'
      ? '撤销授权或预演'
      : cmd === 'open'
        ? '预演接收人查看'
        : r.kind === 'share'
          ? '预演接收确认'
          : '本人核对下载',
    cmd === 'void' ? 'Action revoked' : cmd === 'open' ? 'Simulated view' : 'Acknowledged',
    r.target,
    now,
  )
  return true
}

// Template approvals contain only the reusable structure. No work, session, source or previous grant is linked.
export function submitTemplate(
  d: Data,
  by: string,
  preview: Method,
  purpose: string,
  previous?: string,
  now = Date.now(),
) {
  const m = d.studio.templates.find((x) => x.id === preview.id && x.by === by)
  const to = methodReviewer(d, by)
  if (!m || !currentMember(d, by) || !to || !purpose.trim() || !preview.name.trim() || !preview.prompt.trim())
    return
  const old = latestSubmission(d, m)
  if (
    old?.id !== previous ||
    old?.state === 'accepted' ||
    (old?.state === 'waiting' && (!old.expires || old.expires > now))
  )
    return
  if (
    m.tasks &&
    (!m.tasks.length ||
      m.tasks.length !== preview.tasks?.length ||
      preview.tasks?.some((a) => !a.title.trim()))
  )
    return
  if (
    d.studio.templates.some(
      (x) => x.id !== m.id && x.by === by && x.name.toLowerCase() === preview.name.trim().toLowerCase(),
    )
  )
    return
  m.name = preview.name.trim()
  m.prompt = preview.prompt.trim()
  m.tasks?.forEach((a, i) => {
    a.title = preview.tasks![i].title.trim()
  })
  const id = uid(),
    v = (old?.sourceVersion ?? 0) + 1
  d.studio.requests.unshift({
    id,
    target: m.id,
    kind: 'template',
    space: d.studio.active ?? 'local',
    owner: by,
    to,
    method: structuredClone(m),
    note: m.name + ' · v' + v,
    detail: purpose.trim(),
    time: now,
    state: 'waiting',
    sourceVersion: v,
    expires: now + 7 * 86400000,
  })
  event(d, by, '提交模板审批', 'Requested template review', m.id, now)
  return id
}
export function withdrawTemplate(d: Data, id: string, who: string, now = Date.now()) {
  const r = d.studio.requests.find(
    (x) =>
      x.kind === 'template' &&
      x.id === id &&
      x.state === 'accepted' &&
      x.space === (d.studio.active ?? 'local'),
  )
  if (!r || !currentMember(d, who) || ![r.owner, r.to].includes(who)) return false
  r.state = 'withdrawn'
  r.voided = now
  for (const s of d.studio.schedules)
    if (s.approvalId === r.id && s.enabled) {
      s.enabled = false
      event(d, who, '模板撤回，计划已暂停', 'Schedule paused after template withdrawal', s.id, now)
    }
  event(d, who, '撤回已发布模板', 'Withdrew published template', r.target, now)
  return true
}
