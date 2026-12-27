import { WorkspaceEvidence } from './Evidence'
import { useState } from 'react'
import {
  ArrowRight,
  ChevronRight,
  History,
  Link,
  List,
  Columns3,
  MessageSquareText,
  PencilLine,
  Plus,
  RotateCcw,
  ShieldCheck,
  Square,
  UserRoundCog,
} from 'lucide-react'
import { HandoverOptions } from './Controlled'
import { localLink, useApp } from './app'
import type { Dialog } from './app'
import {
  activeTasks,
  canReadDoc,
  day,
  isMember,
  logText,
  activePeople,
  person,
  stamp,
  taskPair,
  uid,
} from './model'
import type { Stage, Work, Pair } from './model'
import { canSeeVersion, canWork, halt, modifyTask, occupiedBy } from './policy'
import type { Change } from './policy'
import { Avatar, Blank, FileButton, FileIcon, IconButton, Modal, Section, State, Toggle, User } from './ui'
import { SearchBox } from './Panels'
import { copyText } from './Execution'

export function ExtraTaskButtons({ pair }: { pair: Pair }) {
  const { w, task: a } = pair
  const { who, t, show, db } = useApp()
  return (
    <div className="control-bank more-task">
      {a.stage === 'stopped' && a.by === who && (
        <button
          className="btn primary"
          disabled={!!occupiedBy(db, a)}
          onClick={() => show({ type: 'revise', id: a.id, v: a.versions.length })}
        >
          {t('重新确认', 'Review & retry')}
        </button>
      )}
      {w.owner === who &&
        !w.completed &&
        !w.archived &&
        !['canceled', 'run', 'approved'].includes(a.stage) && (
          <button className="btn" onClick={() => show({ type: 'editTask', id: a.id, source: w.id })}>
            <UserRoundCog size={15} />
            {t('调整分工', 'Reassign')}
          </button>
        )}
      {a.by === who && (
        <button className="btn" onClick={() => show({ type: 'session', id: a.id })}>
          <History size={14} />
          {t('执行记录', 'Run history')}
        </button>
      )}
      <button className="btn" onClick={() => show({ type: 'comments', id: a.id })}>
        <MessageSquareText size={14} />
        {t('评论', 'Comments')}
        {!!a.comments?.length && ' ' + a.comments.length}
      </button>
    </div>
  )
}
export function TaskBoard({ w }: { w: Work }) {
  const { openTask, t } = useApp()
  const sets: Stage[][] = [
    ['start', 'declined', 'stopped'],
    ['run', 'revise'],
    ['review'],
    ['approved', 'canceled'],
  ]
  return (
    <div className="task-board">
      {sets.map((group, i) => {
        const rows = w.tasks.filter((a) => group.includes(a.stage))
        return (
          <section key={i}>
            <h4>
              {
                [
                  t('待开始', 'To do'),
                  t('进行中', 'In progress'),
                  t('待验收', 'Review'),
                  t('已结束', 'Closed'),
                ][i]
              }{' '}
              <small>{rows.length}</small>
            </h4>
            {rows.map((a) => (
              <button key={a.id} onClick={() => openTask(a.id)}>
                <small>{a.id}</small>
                <b>{a.title}</b>
                <State stage={a.stage} />
                <span className="flex">
                  <User id={a.by} size={18} />
                  <ArrowRight size={13} />
                  <Avatar id={a.reviewer} size={18} />
                </span>
              </button>
            ))}
            {!rows.length && <small>{t('暂无任务', 'No tasks')}</small>}
          </section>
        )
      })}
    </div>
  )
}
export function TaskDisplay({ w, board, set }: { w: Work; board: boolean; set: (v: boolean) => void }) {
  const { t, who, show } = useApp()
  return (
    <div className="line-between wrap task-layout">
      <div className="flex">
        <IconButton label={t('列表', 'List')} className={!board ? 'chosen' : ''} onClick={() => set(false)}>
          <List size={17} />
        </IconButton>
        <IconButton label={t('看板', 'Board')} className={board ? 'chosen' : ''} onClick={() => set(true)}>
          <Columns3 size={17} />
        </IconButton>
      </div>
      <div className="control-bank">
        <button className="btn" onClick={() => show({ type: 'share', id: w.id })}>
          {t('可见范围', 'Access')}
        </button>
        {w.owner === who && !w.completed && !w.archived && (
          <button className="btn" onClick={() => show({ type: 'editTask', source: w.id })}>
            <Plus size={15} />
            {t('追加任务', 'Add task')}
          </button>
        )}
      </div>
    </div>
  )
}
export function EditTask({ d }: { d: Dialog }) {
  const { t, who, works, db, update, pop } = useApp()
  const peopleList = activePeople(db)
  const w = works.find((w) => w.id === d.source)
  const a = w?.tasks.find((x) => x.id === d.id)
  const [form, set] = useState<Change>({
    title: a?.title || '',
    by: a?.by || who,
    reviewer: a?.reviewer || peopleList.find((p) => p.id !== who)?.id || who,
    due: a?.due || '',
    files: a?.files || [],
    note: '',
  })
  const [phase, step] = useState<'edit' | 'review' | 'cancel'>('edit')
  const [error, setError] = useState('')
  const patch = (p: Partial<Change>) => set({ ...form, ...p })
  if (!w || w.owner !== who || w.completed || w.archived)
    return (
      <Modal title={t('分工', 'Assignment')}>
        <Blank
          title={t('仅当前负责人可调整未完成事项', 'Only the owner of an open work item can make changes')}
        />
      </Modal>
    )
  const canCancel =
    a && activeTasks(w).length > 1 && !w.tasks.some((x) => x.reference === a.id && x.stage !== 'canceled')
  const invalid =
    phase === 'cancel'
      ? !form.note.trim()
      : !form.title.trim() ||
        form.by === form.reviewer ||
        (!!a && !form.note.trim()) ||
        (!!form.due && form.due !== a?.due && +new Date(form.due) <= Date.now())
  const submit = () => {
    if (phase === 'edit') {
      step('review')
      return
    }
    if (update((x) => modifyTask(x, w.id, d.id, who, form, phase === 'cancel'))) pop()
    else
      setError(
        t('无法更新，请核对任务、权限和当前分工。', 'Cannot update. Check task, access and assignment.'),
      )
  }
  const unavailable =
    !peopleList.some((p) => p.id === form.by) || !peopleList.some((p) => p.id === form.reviewer)
  const description = (
    <label className="form-group">
      {t('变更原因', 'Reason')}
      <textarea
        rows={2}
        maxLength={800}
        value={form.note}
        onChange={(e) => patch({ note: e.target.value })}
      />
    </label>
  )
  return (
    <Modal
      title={
        phase === 'cancel'
          ? t('取消任务', 'Cancel task')
          : phase === 'review'
            ? t('确认影响', 'Confirm impact')
            : a
              ? t('调整分工', 'Edit assignment')
              : t('追加任务', 'Add task')
      }
      onBack={phase === 'edit' ? undefined : () => step('edit')}
      footer={
        <>
          {canCancel && phase === 'edit' && (
            <button className="link danger-link" onClick={() => step('cancel')}>
              {t('取消任务', 'Cancel task')}
            </button>
          )}
          <button className="btn" onClick={pop}>
            {t('关闭', 'Close')}
          </button>
          <button
            className={'btn ' + (phase === 'cancel' ? 'danger' : 'primary')}
            onClick={submit}
            disabled={invalid || (phase !== 'cancel' && unavailable)}
          >
            {phase === 'edit'
              ? t('预览变更', 'Preview')
              : phase === 'cancel'
                ? t('确认取消任务', 'Confirm cancellation')
                : t('确认变更', 'Apply changes')}
          </button>
        </>
      }
    >
      <div className="meta-row">
        {w.id} · {w.title}
        {a ? ' / ' + a.id : ''}
      </div>
      {phase === 'edit' ? (
        <>
          <label className="form-group">
            {t('任务名称', 'Task name')}
            <input
              data-first
              maxLength={70}
              value={form.title}
              onChange={(e) => patch({ title: e.target.value })}
            />
          </label>
          <div className="form-pair">
            {(['by', 'reviewer'] as const).map((k) => (
              <label key={k} className="form-group">
                {k === 'by' ? t('经办人', 'Assignee') : t('验收人', 'Reviewer')}
                <select value={form[k]} onChange={(e) => patch({ [k]: e.target.value })}>
                  {!peopleList.some((p) => p.id === form[k]) && (
                    <option disabled value={form[k]}>
                      {t('已不可用，请重选', 'Unavailable. Choose another')}
                    </option>
                  )}
                  {peopleList.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          {unavailable && (
            <p className="error">{t('请改选本空间的在职成员。', 'Choose active members of this space.')}</p>
          )}
          {form.by === form.reviewer && (
            <p className="error">{t('验收人和经办人必须不同', 'A different reviewer is required')}</p>
          )}
          <label className="form-group">
            {t('截止时间', 'Due')}
            <input type="datetime-local" value={form.due} onChange={(e) => patch({ due: e.target.value })} />
          </label>
          <Section title={t('处理资料', 'Sources')}>
            {db.docs
              .filter((f) => canReadDoc(db, f, who))
              .map((f) => (
                <Toggle
                  key={f.id}
                  value={form.files.includes(f.id)}
                  onClick={() =>
                    patch({
                      files: form.files.includes(f.id)
                        ? form.files.filter((x) => x !== f.id)
                        : [...form.files, f.id],
                    })
                  }
                >
                  <FileIcon kind={f.type} small />
                  {f.name}
                </Toggle>
              ))}
          </Section>
          {a && description}
        </>
      ) : phase === 'cancel' ? (
        <>
          <h3>{a?.title}</h3>
          <div className="notice warn">
            {t('取消后保留记录，不再计入验收进度。', 'Keep history and remove this task from progress.')}
          </div>
          {description}
        </>
      ) : (
        <>
          <h3>{form.title}</h3>
          <div className="flex">
            <User id={form.by} />
            <ArrowRight size={15} />
            <User id={form.reviewer} />
          </div>
          {form.files.map((id) => (
            <FileButton key={id} id={id} />
          ))}
          <p>{form.note}</p>
          <div className="notice">
            <ShieldCheck size={15} />
            {t(
              '交付历史保留。更换经办人或资料后，需要重新确认执行范围。不会转交旧私信。',
              'History stays. New assignees or sources need a new scope confirmation. Private chats stay private.',
            )}
          </div>
        </>
      )}
      {error && <p className="error">{error}</p>}
    </Modal>
  )
}
export function Comments({ d }: { d: Dialog }) {
  const { db, t, update, who } = useApp()
  const pair = taskPair(db, d.id)
  const [query, set] = useState('')
  const key = who + '/comment/' + d.id + '/' + (d.v || 'all')
  const text = db.unsent[key] || ''
  if (!pair || !isMember(pair.w, who))
    return (
      <Modal title={t('评论', 'Comments')}>
        <Blank title={t('失去访问权限', 'No access')} />
      </Modal>
    )
  const comments = (pair.task.comments ?? []).filter(
    (c) =>
      (!d.v || c.v === d.v) &&
      (!c.v || canSeeVersion(db, pair.task, who, pair.task.versions[c.v - 1])) &&
      (c.body + person(c.by).name).toLowerCase().includes(query.toLowerCase()),
  )
  const send = () => {
    if (!text.trim()) return
    update((x) => {
      const p = taskPair(x, d.id)
      if (!p || !isMember(p.w, who) || p.w.archived) return false
      ;(p.task.comments ??= []).push({ by: who, body: text.trim(), time: Date.now(), v: d.v })
      delete x.unsent[key]
    })
    set('')
  }
  return (
    <Modal
      title={t('任务评论', 'Task comments')}
      footer={
        !pair.w.archived && (
          <button className="btn primary" disabled={!text.trim()} onClick={send}>
            {t('发表评论', 'Post comment')}
          </button>
        )
      }
    >
      <h3>
        {pair.task.id} · {pair.task.title} {d.v && 'v' + d.v}
      </h3>
      <SearchBox placeholder={t('搜索发言人或内容', 'Search by person or text')} value={query} set={set} />
      {comments.map((c, i) => (
        <div key={i} className="comment">
          <div className="line-between">
            <User id={c.by} />
            <small>
              {c.v && 'v' + c.v + ' · '}
              {day(c.time, t)} {stamp(c.time)}
            </small>
          </div>
          <p>{c.body}</p>
        </div>
      ))}
      {!comments.length && <Blank title={t('暂无匹配评论', 'No matching comments')} />}
      {!pair.w.archived && (
        <label className="form-group">
          {t(
            '所有事项参与者可见，评论不改变任务状态。',
            'Visible to participants. Comments do not change task status.',
          )}
          <textarea
            value={text}
            maxLength={2000}
            rows={3}
            onChange={(e) =>
              update((x) => {
                x.unsent[key] = e.target.value
              })
            }
          />
        </label>
      )}
    </Modal>
  )
}

export function InspectRun({ d }: { d: Dialog }) {
  const { db, who, t, update, view, pop, admin, show, space } = useApp()
  const p = taskPair(db, d.id)
  const [action, setAction] = useState(d.mode || '')
  const [stopTrace, targetTrace] = useState(p?.task.trace)
  const [response, setResponse] = useState('')
  const [agree, setAgree] = useState(false)
  if (!p || (p.task.by !== who && !admin))
    return (
      <Modal title={t('执行记录', 'Run history')}>
        <Blank title={t('只有经办人可查看', 'Assignee only')} />
      </Modal>
    )
  const { w, task: a } = p,
    self = a.by === who,
    valid = self && canWork(db, a, who)
  if (action === 'new' || action === 'stop')
    return (
      <Modal
        title={
          action === 'new'
            ? t('新建会话继续', 'Continue in a new session')
            : t('停止当前执行？', 'Stop this run?')
        }
        onBack={d.mode ? undefined : () => setAction('')}
        footer={
          <>
            <button className="btn" onClick={pop}>
              {t('取消', 'Cancel')}
            </button>
            <button
              className={'btn ' + (action === 'new' ? 'primary' : 'danger')}
              disabled={action === 'new' && (!valid || !agree)}
              onClick={() => {
                const success = update((data) => {
                  const pair = taskPair(data, a.id)
                  if (!pair) return false
                  if (action === 'stop') return halt(data, a.id, who, Date.now(), stopTrace)
                  const task = pair.task
                  if (
                    !self ||
                    who !== task.by ||
                    !canWork(data, task, who) ||
                    !['revise', 'start', 'stopped'].includes(task.stage) ||
                    task.session !== a.session ||
                    task.history.length !== a.history.length ||
                    JSON.stringify(task.files) !== JSON.stringify(a.files)
                  )
                    return false
                  task.requested = uid()
                  task.newSession = true
                  task.history.push({ type: 'replacement', who, time: Date.now() })
                })
                if (success) {
                  pop()
                  if (!d.mode && action === 'new') show({ type: 'revise', id: a.id, v: a.versions.length })
                } else setResponse(t('状态已变化，请返回核对', 'State changed. Check again.'))
              }}
            >
              {action === 'new' ? t('确认范围', 'Confirm scope') : t('确认停止', 'Stop')}
            </button>
          </>
        }
      >
        <h3>
          {a.id} · {a.session || '—'} {action === 'new' ? ' → ' + t('新会话', 'New session') : ''}
        </h3>
        {action === 'new' ? (
          <>
            <p>
              {t(
                '仅传入工作要求和本次允许处理的资料。确认范围后，还需要确认执行。',
                'Carry over the brief and authorized sources only. Confirm execution separately.',
              )}
            </p>
            <p>{w.requirement}</p>
            {a.files.map((f) => (
              <FileButton key={f} id={f} />
            ))}
            <Toggle value={agree} onClick={() => setAgree(!agree)}>
              {t('不继承私密会话和旧上下文', 'Exclude private chats and old context')}
            </Toggle>
          </>
        ) : (
          <p>
            {stopTrace} ·{' '}
            {t(
              '停止后不生成新稿，保留原有版本和历史。',
              'Stop without producing a new version. Keep all history.',
            )}
          </p>
        )}
        {response && <p className="error">{response}</p>}
      </Modal>
    )
  return (
    <Modal
      title={t('执行记录', 'Run history')}
      footer={
        <>
          <button className="btn" onClick={pop}>
            {t('关闭', 'Close')}
          </button>
          {a.stage === 'run' && (
            <button
              className="btn danger"
              onClick={() => {
                targetTrace(a.trace)
                setAction('stop')
              }}
            >
              <Square size={13} />
              {t('申请停止', 'Stop run')}
            </button>
          )}
          {self && ['stopped', 'revise', 'start'].includes(a.stage) && (
            <button
              className="btn primary"
              disabled={!!occupiedBy(db, a)}
              onClick={() => show({ type: 'revise', id: a.id, v: a.versions.length })}
            >
              <RotateCcw size={14} />
              {a.stage === 'stopped' ? t('重新确认', 'Confirm retry') : t('确认执行', 'Confirm run')}
            </button>
          )}
        </>
      }
    >
      <div className="line-between">
        <span className="meta-row">
          {w.id} / {a.id}
        </span>
        <State stage={a.stage} />
      </div>
      {self && <h2>{a.title}</h2>}
      <dl className="confirm-table">
        <dt>{t('会话', 'Session')}</dt>
        <dd>{[...(a.previous ?? []), a.session || t('未建立', 'Not started')].join(' → ')}</dd>
        <dt>{t('工作区', 'Workspace')}</dt>
        <dd>
          {space.name} · {person(a.by).name}
        </dd>
        <dt>DSH ID</dt>
        <dd>{t('尚未核实 · 本地空间', 'Unverified · local workspace')}</dd>
        <dt>{t('交付次数', 'Deliveries')}</dt>
        <dd>{a.versions.length}</dd>
      </dl>
      {self ? (
        <WorkspaceEvidence task={a} />
      ) : (
        <p className="hint">
          {t(
            '仅限执行元数据，资料与私信仅经办人可核对。',
            'Run metadata only. The assignee checks files and private messages.',
          )}
        </p>
      )}
      <div className="time-list">
        {a.history
          .slice()
          .reverse()
          .map((l, i) => (
            <div key={i}>
              <History size={15} />
              <span>
                {logText(l, t)}
                {l.trace && <small className="trace-key">{l.trace}</small>}
              </span>
              <time>
                {day(l.time, t)} {stamp(l.time)}
              </time>
              {self && l.v && l.type === 'delivered' && (
                <button className="link" onClick={() => view(a, l.v)}>
                  {a.versions[l.v - 1]?.session} · v{l.v}
                </button>
              )}
            </div>
          ))}
      </div>

      {response && (
        <p role="status" className="notice">
          {response}
        </p>
      )}
      {self && a.session && ['stopped', 'revise', 'start'].includes(a.stage) && (
        <button className="menu-line" onClick={() => setAction('new')}>
          <PencilLine size={16} />
          {t('新建会话继续', 'Continue in new session')}
          <ChevronRight size={16} />
        </button>
      )}
    </Modal>
  )
}
export function VersionLink({ d }: { d: Dialog }) {
  const app = useApp(),
    { db, t, who } = app
  const p = taskPair(db, d.id),
    v = p?.task.versions[(d.v || 0) - 1]

  if (!p || !isMember(p.w, who) || !v || !canSeeVersion(db, p.task, who, v))
    return (
      <Modal title={t('不可用', 'Unavailable')}>
        <Blank title={t('无权查看', 'No access')} />
      </Modal>
    )
  return (
    <Modal title={t('版本链接与交付', 'Version link & delivery')}>
      <h3>
        {p.task.id} · {p.task.title} v{v.v}
      </h3>
      <button
        className="btn"
        onClick={() =>
          copyText(localLink(app.space.id, 'work/' + p.w.id + '~' + p.task.id + '~' + v.v, app.org), app)
        }
      >
        <Link size={15} />
        {t('复制内部版本链接', 'Copy internal link')}
      </button>
      <p className="hint">
        {t(
          '链接只在同一浏览器的数据范围内有效，不会授予访问权限。',
          'Links use this browser’s local data. They do not grant access.',
        )}
      </p>
      <HandoverOptions pair={p} v={v} />
    </Modal>
  )
}
