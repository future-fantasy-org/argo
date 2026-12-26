import {
  bot,
  activePeople,
  canApprove,
  canReview,
  latest,
  makeMessage,
  padded,
  person,
  ready,
  secondText,
  taskPair,
  uid,
} from './model.ts'
import {
  occupiedBy,
  currentMember,
  fileAt,
  available,
  canSeeVersion,
  canWork,
  currentSources,
  nextSession,
  changedSources,
} from './policy.ts'
import { event } from './studio.ts'
import type { Data, Draft, Lang, Message, Task, Work } from './model.ts'

export const emptyDraft = (
  who: string,
  lang: Lang,
  source = 'work',
  body = '',
  files: string[] = [],
  db?: Data,
): Draft => ({
  id: uid(),
  title: '',
  requirement: body,
  language: body ? (/[\u3400-\u9fff]/.test(body) ? 'zh' : 'en') : lang,
  files,
  source,
  due: '',
  rows: [
    {
      title: '',
      by: who,
      reviewer: db ? (activePeople(db).find((p) => p.id !== who)?.id ?? who) : who === 'lin' ? 'zhou' : 'lin',
    },
  ],
})
export const draftTitle = (draft: Draft) =>
  draft.title.trim() ||
  draft.requirement
    .trim()
    .split(/[\n。！？]/)[0]
    .slice(0, 32) ||
  draft.requirement.trim().slice(0, 32)
export function validate(draft: Draft, time = Date.now()) {
  if (!draft.requirement.trim() || !draft.rows.length) return 'empty'
  if (draft.due && !(new Date(draft.due).getTime() > time)) return 'due'
  for (const [i, row] of draft.rows.entries()) {
    if (draft.rows.length > 1 && !row.title.trim()) return 'title'
    if (row.due && !(new Date(row.due).getTime() > time)) return 'due'
    if (!person(row.by) || !person(row.reviewer) || row.by === row.reviewer) return 'people'
    if (row.reference != null && (row.reference < 0 || row.reference >= i)) return 'dependency'
  }
}
function notify(db: Data, who: string, body: string, alt: string, time: number, meta: Partial<Message>) {
  db.messages.push(makeMessage(bot(who), 'argo', body, time, { alt, ...meta }))
}
function run(task: Task, now: number, delay: number) {
  task.stage = 'run'
  task.trace = 'TR-' + uid().toUpperCase()
  task.finish = now + delay
  task.session ||= 'S-' + padded(Number(task.id.slice(2)))
}
export function assign(db: Data, draft: Draft, who: string, time = Date.now()) {
  if (validate(draft, time) || db.drafts[who]?.id !== draft.id) return
  if (
    db.studio.paused ||
    !currentMember(db, who) ||
    draft.rows.some(
      (a) =>
        !activePeople(db).some((p) => p.id === a.by) ||
        !activePeople(db).some((p) => p.id === a.reviewer) ||
        (a.files ?? draft.files).some((f) => !available(db, f, who)),
    )
  )
    return
  const title = draftTitle(draft)
  const id = 'M-' + padded(7 + db.works.length)
  const first = db.works.reduce((a, w) => a + w.tasks.length, 1)
  const sessionBase = Number(nextSession(db).slice(2))
  const tasks = draft.rows.map((row, i): Task => {
    const task: Task = {
      id: 'T-' + (first + i),
      title: row.title.trim() || title,
      by: row.by,
      reviewer: row.reviewer,
      versions: [],
      files: [...(row.files ?? draft.files)],
      sources: currentSources(db, row.files ?? draft.files),
      due: row.due ?? draft.due,
      language: row.language ?? draft.language,
      session: '',
      stage: 'start',
      reference: row.reference != null ? 'T-' + (first + row.reference) : undefined,
      history: [{ who, time, type: 'assigned' }],
    }
    if (row.by === who) {
      task.session = 'S-' + padded(sessionBase + i)
      run(task, time, 2700 + i * 1200)
      task.history.push({
        type: 'started',
        who,
        time,
        trace: task.trace,
        session: task.session,
        sources: { ...task.sources },
      })
    }
    return task
  })
  const w: Work = { id, title, created: time, owner: who, tasks, requirement: draft.requirement.trim() }
  db.works.unshift(w)
  event(db, who, '确认分配', 'Confirmed assignment', w.id, time)
  delete db.drafts[who]
  if (draft.source === 'home' && db.unsent[who + '/goal']?.trim() === draft.requirement.trim()) {
    delete db.unsent[who + '/goal']
    delete db.unsent[who + '/sources']
  }
  const room = bot(who)
  const original = db.messages.find((m) => m.id === draft.source && m.room === room && m.kind === 'suggest')
  if (original) {
    original.work = id
    original.kind = 'card'
    original.body = '已确认分配，进度会在这里更新。'
    original.alt = 'Assigned. Progress will appear here.'
  } else
    notify(db, who, '已创建事项「' + title + '」。', 'Created “' + title + '”.', time, {
      kind: 'card',
      work: id,
    })
  const recipients = new Set(tasks.flatMap((task) => [task.by, task.reviewer]))
  recipients.delete(who)
  for (const p of recipients) {
    notify(
      db,
      p,
      person(who).name + ' 邀请你参与「' + title + '」。',
      person(who).name + ' invited you to “' + title + '”.',
      time,
      { kind: 'assign', work: id },
    )
  }
  return w
}
export function start(db: Data, id: string, who: string, v: number, note: string, now = Date.now()) {
  const pair = taskPair(db, id)
  if (!pair || pair.task.by !== who || pair.w.completed || pair.w.archived) return false
  const { task } = pair
  if (
    !['revise', 'start', 'stopped'].includes(task.stage) ||
    task.versions.length !== v ||
    !canWork(db, task, who) ||
    db.studio.paused ||
    !currentMember(db, who)
  )
    return false
  if (occupiedBy(db, task)) return false
  if (task.newSession) {
    if (!task.requested) return false
    const next = nextSession(db)
    if (task.session) (task.previous ??= []).push(task.session)
    task.session = next
    delete task.newSession
    delete task.requested
  } else if (!task.session) task.session = nextSession(db)
  task.sources = currentSources(db, task.files)
  task.extra = note
  run(task, now, 3200)
  task.history.push({
    type: !v ? 'started' : 'revised',
    time: now,
    who,
    note,
    trace: task.trace,
    session: task.session,
    sources: { ...task.sources },
  })
  event(db, who, '确认执行任务', 'Started task', task.id, now)
  return true
}
// Locally deterministic text for the preview. No model endpoint or external transmission.
export function previewText(w: Work, task: Task) {
  const zh = task.language === 'zh'
  if (task.id === 'T-2' && w.sample) {
    if (task.versions.length === 1 && !task.extra) return secondText
    return (
      secondText +
      '\n\n' +
      (task.extra?.trim() || latest(task)?.note?.trim() || '如有其他安排，请告知我们，以便及时协调。')
    )
  }
  const text = w.requirement.trim()
  if (w.sample && task.id === 'T-1')
    return task.versions[0].text + '\n\n' + (task.extra?.trim() || '复核记录：书面确认前，原定日期仍然有效。')
  if (zh && /延期|合同/.test(text) && task.files.includes('contract') && task.files.includes('plan')) {
    return (
      (/核对|条款/.test(task.title)
        ? '合同第 4.2 条要求双方书面确认。排期表 v5 中，新日期为拟定时间。'
        : '') +
      secondText +
      (task.extra ? '\n\n' + task.extra : '')
    )
  }
  const feedback = task.extra?.trim() || latest(task)?.note
  return (
    (zh ? '本次工作' : 'Brief') +
    ' · ' +
    task.title +
    '\n\n' +
    text +
    (feedback ? (zh ? '\n\n本轮调整\n' : '\n\nThis revision\n') + feedback : '') +
    (zh
      ? '\n\n请在团队内核对内容与范围。确认后再安排下一步。'
      : '\n\nPlease check the content and scope with the team before proceeding.')
  )
}
export function tick(db: Data, now = Date.now()) {
  let changed = false
  for (const w of db.works)
    for (const task of w.tasks) {
      if (task.stage !== 'run' || !task.finish) continue
      if (!canSeeVersion(db, task, task.by) || !currentMember(db, task.by) || db.studio.paused) {
        task.stage = 'stopped'
        delete task.finish
        task.history.push({ type: 'stopped', who: 'argo', time: now, trace: task.trace })
        event(db, 'argo', '执行范围已失效，停止任务', 'Scope changed, task stopped', task.id, now)
        changed = true
        continue
      }
      if (task.finish > now) continue
      const at = task.finish
      const v = task.versions.length + 1
      const sources = task.files.flatMap((id) => {
        const f = db.docs.find((f) => f.id === id && f.type === 'text' && f.owner)
        const snapshot = f && fileAt(f, task.sources?.[id])
        return snapshot ? [snapshot] : []
      })
      const feedback =
        task.extra?.trim() ||
        latest(task)?.note?.trim() ||
        task.history
          .slice()
          .reverse()
          .find((x) => x.type === 'reopened' && x.v === v - 1)?.note
      const body =
        sources.length && !w.sample
          ? sources
              .map((f) => (sources.length === 1 ? f.body : f.name + ' · v' + f.v + '\n' + f.body))
              .join('\n\n') +
            (feedback
              ? (task.language === 'zh' ? '\n\n本轮修改要求\n' : '\n\nRequested changes\n') + feedback
              : '')
          : previewText(w, task)
      task.versions.push({
        trace: task.trace,
        v,
        text: body,
        created: at,
        session: task.session,
        author: task.by,
        sources: { ...task.sources },
      })
      event(db, task.by, '交付 v' + v, 'Delivered v' + v, task.id, at)
      task.history.push({ type: 'delivered', who: 'argo', v, time: at })
      task.stage = 'review'
      delete task.finish
      const meta: Partial<Message> = { work: w.id, task: task.id, version: v, kind: 'delivery' }
      for (const p of new Set([task.by, task.reviewer, w.owner])) {
        const awaiting = p === task.reviewer
        notify(
          db,
          p,
          '「' +
            task.title +
            '」v' +
            v +
            ' 已' +
            (v > 1 ? '重新' : '') +
            '交付，' +
            (awaiting ? '请核对并验收。' : '等待' + person(task.reviewer).name + '验收。'),
          '“' +
            task.title +
            '” v' +
            v +
            ' is ready. ' +
            (awaiting ? 'Please review it.' : 'Waiting for ' + person(task.reviewer).name + ' to review.'),
          at,
          meta,
        )
      }
      changed = true
    }
  return changed
}
export function decide(
  db: Data,
  id: string,
  who: string,
  v: number,
  action: 'approve' | 'return',
  reason: string,
  reference: number | undefined,
  now = Date.now(),
  retention?: string,
) {
  const pair = taskPair(db, id)
  if (!pair) return false
  const { w, task } = pair
  const version = latest(task)
  if (!version || v !== version.v || !canReview(w, task, who)) return false
  if (!canSeeVersion(db, task, who, version) || !currentMember(db, who)) return false
  const meta = { work: w.id, task: id, version: v }
  if (action === 'approve') {
    if (!canApprove(w, task, who)) return false
    const ref = w.tasks.find((a) => a.id === task.reference)
    if (ref && (reference !== latest(ref)?.approved || !canSeeVersion(db, ref, who, latest(ref))))
      return false
    if (changedSources(db, task, version).length && !retention?.trim()) return false
    if (retention?.trim()) version.retained = retention.trim()
    task.stage = 'approved'
    version.approved = now
    event(db, who, '验收通过 v' + v, 'Approved v' + v, id, now)
    task.history.push({ who, type: 'approved', time: now, v })
    for (const target of new Set([task.by, w.owner])) {
      const complete = ready(w) && target === w.owner
      notify(
        db,
        target,
        person(who).name +
          ' 已验收「' +
          task.title +
          '」v' +
          v +
          '。' +
          (complete ? '全部任务已通过，可以完成事项了。' : ''),
        person(who).name +
          ' approved “' +
          task.title +
          '” v' +
          v +
          '.' +
          (complete ? ' You can now complete the work item.' : ''),
        now,
        { ...meta, kind: 'approval' },
      )
    }
  } else {
    if (!reason.trim()) return false
    task.stage = 'revise'
    version.note = reason.trim()
    event(db, who, '退回 v' + v, 'Requested changes v' + v, id, now)
    task.history.push({ who, type: 'returned', time: now, note: version.note, v })
    notify(
      db,
      task.by,
      person(who).name + ' 对「' + task.title + '」提出了修改意见。',
      person(who).name + ' requested changes to “' + task.title + '”.',
      now,
      { ...meta, kind: 'returned' },
    )
  }
  return true
}
export function setWork(
  db: Data,
  id: string,
  who: string,
  op: 'complete' | 'archive' | 'unarchive',
  now = Date.now(),
) {
  const w = db.works.find((a) => a.id === id)
  if (!w || !currentMember(db, who) || w.owner !== who || !ready(w)) return false
  if (
    op === 'complete' &&
    w.tasks.some((a) => a.stage !== 'canceled' && !canSeeVersion(db, a, who, latest(a)))
  )
    return false
  if (op === 'complete') {
    if (w.completed || w.archived) return false
    w.completed = now
    notify(
      db,
      who,
      '「' + w.title + '」已完成，交付已保存在资料库。',
      '“' + w.title + '” is complete. The deliverables are in Library.',
      now,
      { work: id, kind: 'complete' },
    )
  } else {
    if (!w.completed || Boolean(w.archived) === (op === 'archive')) return false
    w.archived = op === 'archive'
  }
  event(db, who, { complete: '完成事项', archive: '归档事项', unarchive: '取消归档' }[op], op, w.id, now)
  return true
}
export function reopen(db: Data, id: string, who: string, note: string, time = Date.now()) {
  const pair = taskPair(db, id)
  if (
    !pair ||
    !currentMember(db, who) ||
    pair.w.owner !== who ||
    pair.w.archived ||
    pair.task.stage !== 'approved' ||
    !note.trim()
  )
    return false
  const { w, task } = pair
  event(db, who, '重新打开任务', 'Reopened task', id, time)
  delete w.completed
  task.stage = 'revise'
  task.history.push({ who, type: 'reopened', note: note.trim(), time, v: latest(task)?.v })
  notify(
    db,
    task.by,
    '「' + task.title + '」已重新打开，请确认修改。',
    '“' + task.title + '” was reopened. Confirm changes.',
    time,
    { kind: 'reopen', work: w.id, task: id, version: latest(task)?.v },
  )
  const affected = new Set([id])
  for (const a of w.tasks) {
    if (a.reference && affected.has(a.reference)) {
      affected.add(a.id)
      if (a.stage === 'approved') {
        a.stage = 'review'
        a.history.push({ type: 'recheck', time, who, v: latest(a)?.v })
        notify(
          db,
          a.reviewer,
          '「' + a.title + '」需要重新核对。',
          '“' + a.title + '” needs another review.',
          time,
          { work: w.id, task: a.id, version: latest(a)?.v, kind: 'recheck' },
        )
      }
    }
  }
  return true
}
