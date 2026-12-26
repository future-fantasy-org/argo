import { VersionState } from './Evidence'
import { canSeeVersion, canWork, changedSources, releaseAssignment, occupiedBy } from './policy'
import { useState } from 'react'
import { ArrowRight, Check, ChevronRight, CircleAlert, Info, LockKeyhole, ShieldCheck } from 'lucide-react'
import { useApp } from './app'
import { activeTasks, canApprove, canReview, day, done, latest, person, prerequisite, stamp } from './model'
import type { Pair, Work } from './model'
import { decide, reopen, setWork, start } from './workflow'
import { Avatar, FileButton, Modal, StageIcon, State, Toggle, User } from './ui'

export function Revision({ pair, v }: { pair: Pair; v: number }) {
  const { db, t, who, update, pop, say, close, showChat, page, openTask, show } = useApp()
  const { task, w } = pair
  const [note, setNote] = useState('')
  const version = latest(task)
  const h = task.history
    .slice()
    .reverse()
    .find(
      (entry) =>
        ['returned', 'reopened', 'changed', 'reassigned'].includes(entry.type) && entry.who !== 'argo',
    )
  const [decline, setDecline] = useState(false)
  const starting = task.stage === 'start' || (task.stage === 'stopped' && !v)
  const needsNew = task.newSession && !task.requested
  const occupied = occupiedBy(db, task)
  const canRun = canWork(db, task, who) && !db.studio.paused && !needsNew && !occupied
  const valid =
    task.by === who &&
    task.versions.length === v &&
    (task.stage === 'revise' || starting || task.stage === 'stopped') &&
    canRun
  const submit = () => {
    const ok = update((d) => start(d, task.id, who, v, note.trim()))
    if (!ok) {
      close()
      say(t('状态已变化，请重新打开任务', 'The task changed. Reopen it.'))
      return
    }
    if (page !== 'messages') openTask(task.id)
    else showChat('argo', window.innerWidth >= 1190 ? { type: 'task', id: task.id } : undefined)
    say(
      starting
        ? t('任务已开始', 'Task started')
        : t('修改已提交，正在生成示例稿', 'Changes submitted. Preparing a sample draft…'),
    )
  }
  if (decline)
    return (
      <Modal
        title={t('退回分工', 'Decline assignment')}
        onBack={() => setDecline(false)}
        onClose={() => setDecline(false)}
        footer={
          <>
            <button className="btn" onClick={() => setDecline(false)}>
              {t('取消', 'Cancel')}
            </button>
            <button
              className="btn danger"
              disabled={!note.trim()}
              onClick={() => {
                if (update((d) => releaseAssignment(d, task.id, who, note.trim()))) close()
              }}
            >
              {t('确认退回分工', 'Confirm decline')}
            </button>
          </>
        }
      >
        <label className="form-group">
          {t('退回原因', 'Reason')}
          <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
      </Modal>
    )
  return (
    <Modal
      title={starting ? t('确认开始', 'Confirm and start') : t('确认修改', 'Confirm changes')}
      footer={
        <>
          <button className="btn" onClick={pop}>
            {t('取消', 'Cancel')}
          </button>
          {starting && task.stage === 'start' && w.owner !== who && (
            <button className="btn" onClick={() => setDecline(true)}>
              {t('退回分工', 'Decline assignment')}
            </button>
          )}
          <button className="btn primary" onClick={submit} disabled={!valid}>
            {starting ? t('确认开始', 'Confirm and start') : t('提交修改', 'Submit changes')}
            <ArrowRight size={15} />
          </button>
        </>
      }
    >
      <div className="meta-row">
        {w.id} <span>/</span> {task.id} <span>·</span> {w.title}
      </div>
      <h2 className="doc-title">{task.title}</h2>
      <div className="reading">
        <h4>
          {starting ? t('工作要求', 'Requirements') : t('原稿', 'Original')}
          {version ? '  v' + v : ''}
        </h4>
        <p>
          {version && !canSeeVersion(db, task, who, version)
            ? t('原稿受限', 'Original restricted')
            : version?.text || w.requirement}
        </p>
      </div>
      {!starting && (
        <div className="review-request">
          <div className="flex">
            <Avatar id={h?.who || task.reviewer} size={23} />
            <strong>{person(h?.who || task.reviewer).name}</strong>
            {h?.type === 'changed' || h?.type === 'reassigned'
              ? t('调整了任务', 'updated this task')
              : h?.type === 'reopened'
                ? t('重新打开了任务', 'reopened this task')
                : t('提出了修改意见', 'requested changes')}
          </div>
          <p>{h?.note || version?.note}</p>
        </div>
      )}
      {task.files.length > 0 && (
        <div className="form-group">
          <span>{t('本次使用的资料', 'Sources for this run')}</span>
          <div className="doc-list">
            {task.files.map((f) => (
              <FileButton id={f} key={f} />
            ))}
          </div>
        </div>
      )}
      {!starting && (
        <label className="form-group">
          {t('补充要求（选填）', 'Additional instructions (optional)')}
          <textarea
            value={note}
            maxLength={1500}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder={t('还希望助手调整什么？', 'What else should change?')}
          />
        </label>
      )}
      <div className="detail-bar">
        <span>
          {t('验收人', 'Reviewer')} <User id={task.reviewer} size={20} />
        </span>
        <span>
          {t('交付语言', 'Output')} <b>{task.language === 'zh' ? '简体中文' : 'English'}</b>
        </span>
        {task.session && !task.newSession && (
          <span>
            {t('沿用演示会话', 'Use demo session')} <b>{task.session}</b>
          </span>
        )}
      </div>
      {needsNew && (
        <button className="btn" onClick={() => show({ type: 'resolve', id: task.id, mode: 'new' })}>
          {t('核对新会话范围', 'Review new session scope')}
        </button>
      )}
      {task.requested && (
        <p className="hint">
          {task.session} → {t('新会话 · 旧上下文不会带入', 'New session · no previous context')}
        </p>
      )}
      {occupied && (
        <div className="notice warn">
          {t(
            '原会话正在执行其他任务。不会新建副本。',
            'Another task is using this session. No copy was created.',
          )}
          <button className="link" onClick={() => show({ type: 'session', id: task.id })}>
            {t('核对占用', 'Check session')}
          </button>
        </div>
      )}
      {!canRun && !occupied && (
        <p className="error">
          {db.studio.paused
            ? t('企业已暂停执行', 'Execution paused by admin')
            : !canWork(db, task, who)
              ? t('请先恢复资料访问权限', 'Restore access to the files first')
              : t('当前会话已失效，请先确认新范围', 'Review the new scope first')}
        </p>
      )}
      <div className="callout">
        <Info size={16} />
        <span>
          {valid
            ? t(
                '本地演示会生成一份示例稿，回到原任务和助手私信。不会对外发送。',
                'This local demo adds a sample draft to the same task and assistant chat. Nothing is sent externally.',
              )
            : t('当前任务已变化，请关闭后重新核对。', 'The task changed. Close and reopen to review.')}
        </span>
      </div>
    </Modal>
  )
}
export function Review({ pair, version }: { pair: Pair; version: number }) {
  const { task, w } = pair
  const { t, who, view, pop, show, close, update, say, db } = useApp()
  const [v, setV] = useState(version)
  const [step, setStep] = useState<'read' | 'return' | 'approve'>('read')
  const [compared, setCompared] = useState(0)
  const chosen = task.versions[v - 1]
  const key = 'note/' + who + '/' + task.id + '/' + v
  const note = db.unsent[key] || ''
  const lineKey = key + '/selection'
  const selection = db.unsent[lineKey] || ''
  const [saving, setSaving] = useState(false)
  const ref = prerequisite(w, task)
  const confirmRef = ref && ref.stage === 'approved' ? latest(ref)?.approved : undefined
  const current = v === task.versions.length
  const [retention, setRetention] = useState('')
  const changed = changedSources(db, task, chosen)
  const canRead = canSeeVersion(db, task, who, chosen)
  const canRef = !ref || canSeeVersion(db, ref, who, latest(ref))
  const allowed = canRead && current && canReview(w, task, who)
  const allowedApprove =
    canRead &&
    canRef &&
    (!changed.length || !!retention.trim()) &&
    current &&
    canApprove(w, task, who) &&
    (!ref || (!!compared && compared === confirmRef))
  const actionTitle = task.id + ' v' + v
  if (!canRead)
    return (
      <Modal title={t('交付暂不可见', 'Deliverable unavailable')}>
        <div className="notice warn">
          {t(
            '有依据不可访问，已隐藏正文。恢复权限后请重新核对。',
            'Some sources are restricted. Restore access and review again.',
          )}
        </div>
        {Object.entries(chosen?.sources ?? task.sources ?? {}).map(([id, v]) => (
          <FileButton key={id} id={id} version={v} />
        ))}
      </Modal>
    )
  if (!chosen)
    return (
      <Modal title={t('交付不可用', 'Deliverable unavailable')}>
        <p>{t('请从原任务重新打开。', 'Reopen from the task.')}</p>
      </Modal>
    )
  const submit = (action: 'approve' | 'return') => {
    if (saving) return
    setSaving(true)
    const ok = update((data) => {
      const reason = selection && note.trim() ? '「' + selection + '」 ' + note : note
      if (!decide(data, task.id, who, v, action, reason, compared || undefined, Date.now(), retention))
        return false
      delete data.unsent[key]
      delete data.unsent[lineKey]
    })
    close()
    say(
      !ok
        ? t('该版本或依据已变化，请重新核对。', 'This version or source changed. Check again.')
        : action === 'approve'
          ? t('已验收 ', 'Approved ') + actionTitle
          : t('修改意见已发给', 'Feedback sent to ') + person(task.by).name,
    )
  }
  if (step !== 'read' && (!allowed || (step === 'approve' && !allowedApprove)))
    return (
      <Modal
        title={t('决定需要重新核对', 'Review required')}
        footer={
          <button
            className="btn primary"
            onClick={() => {
              setStep('read')
              setCompared(0)
            }}
          >
            {t('返回核对', 'Back to review')}
          </button>
        }
      >
        <div className="notice warn">
          {t(
            '交付、分工或验收依据已变化。未提交决定，已输入的意见仍在原版本。',
            'Delivery, assignment or references changed. No decision was submitted. Feedback stays on its original version.',
          )}
        </div>
        <VersionState
          task={task}
          version={chosen}
          onLatest={() => {
            setV(task.versions.length)
            setStep('read')
            setCompared(0)
          }}
        />
      </Modal>
    )
  const edited =
    task.versions[v - 2] && canSeeVersion(db, task, who, task.versions[v - 2])
      ? task.versions[v - 2]
      : undefined
  if (step === 'approve')
    return (
      <Modal
        title={t('确认验收', 'Confirm approval')}
        mini
        onBack={() => setStep('read')}
        onClose={() => setStep('read')}
        footer={
          <>
            <button className="btn" onClick={() => setStep('read')}>
              {t('返回核对', 'Go back')}
            </button>
            <button
              className="btn primary"
              disabled={saving || !allowedApprove}
              onClick={() => submit('approve')}
            >
              {t('确认验收 ', 'Approve ')}
              {actionTitle}
            </button>
          </>
        }
      >
        <h2 className="doc-title">
          {task.title} <span className="version">v{v}</span>
        </h2>
        <dl className="confirm-table">
          <dt>{t('经办人', 'Assignee')}</dt>
          <dd>
            <User id={task.by} />
          </dd>
          <dt>{t('验收人', 'Reviewer')}</dt>
          <dd>
            <User id={task.reviewer} />
          </dd>
          {Object.keys(chosen.sources ?? task.sources ?? {}).length > 0 && (
            <>
              <dt>{t('资料', 'Sources')}</dt>
              <dd>
                {Object.keys(chosen.sources ?? task.sources ?? {})
                  .map((id) => {
                    const f = db.docs.find((a) => a.id === id)
                    return f?.name + ' v' + (chosen.sources?.[id] ?? f?.v)
                  })
                  .join('、')}
              </dd>
            </>
          )}
          {ref && (
            <>
              <dt>{t('核对结果', 'Checked')}</dt>
              <dd>
                {ref.id} {ref.title} v{ref.versions.length}
              </dd>
            </>
          )}
          <dt>{t('通过后', 'After approval')}</dt>
          <dd>
            {w.id} · {t('已验收', 'Approved')} {done(w) + 1}/{activeTasks(w).length}
          </dd>
        </dl>
        <div className="callout success">
          <ShieldCheck size={17} />
          {t(
            '仅记录本轮内部验收，不会发送给客户。',
            'Internal approval only. Nothing will be sent to the customer.',
          )}
        </div>
        {!allowedApprove && (
          <p className="error">
            {t(
              '任务或前置依据已变化，请返回重新核对。',
              'The task or its sources changed. Go back to review.',
            )}
          </p>
        )}
      </Modal>
    )
  if (step === 'return')
    return (
      <Modal
        title={t('要求修改', 'Request changes')}
        onBack={() => setStep('read')}
        onClose={pop}
        footer={
          <>
            <button className="btn" onClick={() => setStep('read')}>
              {t('返回核对', 'Go back')}
            </button>
            <button
              className="btn primary"
              disabled={saving || !allowed || !note.trim()}
              onClick={() => submit('return')}
            >
              {t(
                '退回 ' + actionTitle + ' 给' + person(task.by).name,
                'Return ' + actionTitle + ' to ' + person(task.by).name,
              )}
            </button>
          </>
        }
      >
        <div className="meta-row">
          {w.title} / {actionTitle}
        </div>
        <div className="reading">
          <h4>{selection ? t('选中的原句', 'Selected text') : t('交付原文', 'Original draft')}</h4>
          <p>{selection || chosen.text}</p>
          {selection && (
            <button
              className="link"
              onClick={() =>
                update((d) => {
                  delete d.unsent[lineKey]
                })
              }
            >
              {t('改为针对全文', 'Comment on full text')}
            </button>
          )}
        </div>
        <label className="form-group">
          {t('修改意见', 'Feedback')}
          <textarea
            data-first
            rows={4}
            maxLength={2000}
            placeholder={t('请说明需要改什么…', 'What should change?')}
            value={note}
            onChange={(e) =>
              update((d) => {
                d.unsent[key] = e.target.value
              })
            }
          />
        </label>
        <div className="hint">
          {t(
            '意见保存在本机。退回后由经办人确认修改，原稿会保留。',
            'Feedback is saved locally. The assignee confirms revisions and the original draft is kept.',
          )}
        </div>
      </Modal>
    )
  return (
    <Modal
      title={allowed ? t('查看并验收', 'Review') : t('查看交付', 'Deliverable')}
      wide
      footer={
        <>
          {allowed && ref && !!confirmRef && (
            <Toggle
              value={compared === confirmRef}
              onClick={() => setCompared(compared === confirmRef ? 0 : confirmRef)}
            >
              {t(
                '已对照 ' + ref.id + ' v' + ref.versions.length + ' 的核对结果',
                'Checked ' + ref.id + ' v' + ref.versions.length,
              )}
            </Toggle>
          )}
          {allowed ? (
            <>
              <button className="btn" onClick={() => setStep('return')}>
                {t('要求修改', 'Request changes')}
              </button>
              <button className="btn primary" disabled={!allowedApprove} onClick={() => setStep('approve')}>
                <Check size={16} />
                {t('验收通过', 'Approve')}
              </button>
            </>
          ) : (
            <>
              <button className="btn" onClick={pop}>
                {t('关闭', 'Close')}
              </button>
              {current && task.stage === 'review' && task.by === who && (
                <button
                  className="btn primary"
                  onClick={() => show({ type: 'roles', id: task.reviewer, source: task.id })}
                >
                  {t('切换至验收人', 'Switch to reviewer')}
                </button>
              )}
              {current && task.stage === 'revise' && task.by === who && (
                <button className="btn primary" onClick={() => show({ type: 'revise', id: task.id, v })}>
                  {t('确认修改', 'Confirm changes')}
                </button>
              )}
            </>
          )}
        </>
      }
    >
      <div className="meta-row">
        {w.id} / {task.id} · {w.title}{' '}
        {current ? (
          <State stage={task.stage} />
        ) : (
          <span className="version">{t('历史版本', 'Previous version')}</span>
        )}
      </div>
      <div className="doc-heading">
        <h2>{task.title}</h2>
        <select
          aria-label={t('切换版本', 'Version')}
          value={v}
          onChange={(e) => {
            setV(+e.target.value)
            setCompared(0)
          }}
        >
          {task.versions.map((a) => (
            <option value={a.v} key={a.v}>
              v{a.v}
              {a.v === task.versions.length ? t(' · 最新', ' · Latest') : ''}
            </option>
          ))}
        </select>
      </div>
      <div className="sub-info">
        {t('经办', 'By')} <User id={chosen.author ?? task.by} size={20} /> · {t('验收', 'Reviewer')}{' '}
        <User id={task.reviewer} size={20} /> · {day(chosen.created, t)} {stamp(chosen.created)}
      </div>
      <VersionState
        task={task}
        version={chosen}
        onLatest={() => {
          setV(task.versions.length)
          setCompared(0)
        }}
      />
      <div className={'comparison ' + (edited ? 'split' : '')}>
        {edited && (
          <div className="reading former">
            <h4>
              {t('上一稿', 'Previous')} · v{edited.v}
            </h4>
            <p>{edited.text}</p>
          </div>
        )}
        <div className="reading primary-read">
          <h4>
            {t('交付正文', 'Deliverable')} · v{v}
          </h4>
          <p
            onMouseUp={(e) => {
              const s = window.getSelection()
              if (
                allowed &&
                s?.anchorNode &&
                s.focusNode &&
                e.currentTarget.contains(s.anchorNode) &&
                e.currentTarget.contains(s.focusNode) &&
                s.toString().trim()
              ) {
                const quoted = s.toString()
                update((d) => {
                  d.unsent[lineKey] = quoted
                })
              }
            }}
          >
            {chosen.text}
          </p>
        </div>
      </div>
      {edited?.note && (
        <div className="review-request">
          <strong>{t('上一轮修改意见', 'Previous feedback')}</strong>
          <p>{edited.note}</p>
        </div>
      )}
      {chosen.note && (
        <div className="review-request">
          <strong>{t('退回意见', 'Requested changes')}</strong>
          <p>{chosen.note}</p>
        </div>
      )}
      {!!changed.length && (
        <div className="notice warn">
          {t(
            '有更新的资料。请核对引用版本，或要求经办人修改。',
            'Newer sources exist. Check the cited version or request changes.',
          )}
        </div>
      )}
      {!!changed.length && allowed && (
        <label className="form-group">
          {t('继续采用引用版本的原因', 'Reason for using the cited version')}
          <input value={retention} onChange={(e) => setRetention(e.target.value)} />
        </label>
      )}
      {chosen.retained && <p className="hint">{chosen.retained}</p>}
      {Object.keys(chosen.sources ?? task.sources ?? {}).length > 0 && (
        <div className="form-group">
          <span>{t('核对依据', 'Sources')}</span>
          <div className="doc-list">
            {Object.keys(chosen.sources ?? task.sources ?? {}).map((id) => (
              <FileButton key={id} id={id} version={chosen.sources?.[id]} />
            ))}
          </div>
        </div>
      )}
      {ref && current && (
        <div className="reference">
          <button onClick={() => view(ref)} disabled={!latest(ref)}>
            <StageIcon stage={ref.stage} />
            {ref.id} {ref.title} {latest(ref) ? 'v' + ref.versions.length : ''}
            <ChevronRight size={15} />
          </button>
          {latest(ref) && <p>{canRef ? latest(ref)?.text : t('前置资料受限', 'Restricted prerequisite')}</p>}
          {allowed && !confirmRef && (
            <div className="callout warn">
              <CircleAlert size={16} />
              {t(
                '需先验收 ' + ref.id + '。当前可阅读或要求修改。',
                'Approve ' + ref.id + ' first. You can still request changes.',
              )}
            </div>
          )}
        </div>
      )}
      <div className="control-bank">
        <button className="link" onClick={() => show({ type: 'comments', id: task.id, v })}>
          {t('讨论此版本', 'Discuss version')}
        </button>
        <button className="link" onClick={() => show({ type: 'link', id: task.id, v })}>
          {t('版本链接与交付', 'Version link & delivery')}
        </button>
      </div>
      <p className="hint privacy">
        <LockKeyhole size={14} />
        {t('内部交付 · 未对外发送', 'Internal deliverable · Not sent externally')}
      </p>
    </Modal>
  )
}

export function Closing({ w, op }: { w: Work; op: 'complete' | 'archive' | 'unarchive' }) {
  const { t, update, who, close, pop, say, showWork } = useApp()
  const label =
    op === 'complete'
      ? t('完成事项', 'Complete work item')
      : op === 'archive'
        ? t('归档', 'Archive')
        : t('取消归档', 'Unarchive')
  return (
    <Modal
      title={label}
      mini
      footer={
        <>
          <button className="btn" onClick={pop}>
            {t('取消', 'Cancel')}
          </button>
          <button
            className="btn primary"
            onClick={() => {
              const ok = update((data) => setWork(data, w.id, who, op))
              close()
              if (ok) {
                showWork(w.id)
                say(t('已更新事项', 'Work item updated'))
              } else say(t('请核对最新进度', 'Check the latest progress'))
            }}
          >
            {label}
          </button>
        </>
      }
    >
      <div className="meta-row">
        {w.id} · {done(w)}/{activeTasks(w).length}
      </div>
      <h2 className="doc-title">{w.title}</h2>
      {activeTasks(w).map((task) => (
        <div key={task.id} className="task-line">
          <StageIcon stage={task.stage} />
          {task.title} <span className="version">v{task.versions.length}</span>
        </div>
      ))}
      <div className="callout">
        <Info size={16} />
        {op === 'complete'
          ? t(
              '将记录这份最终清单，保留全部版本和验收决定。',
              'Save this final list with all versions and decisions.',
            )
          : op === 'archive'
            ? t('归档后可以在「事项 → 已归档」中找到。', 'Find this under Work items → Archived.')
            : t(
                '只恢复到事项列表，不会重新执行任务。',
                'Restore to the work list without running tasks again.',
              )}
      </div>
    </Modal>
  )
}
export function Reopening({ pair }: { pair: Pair }) {
  const { t, update, who, pop, say, close } = useApp()
  const [note, setNote] = useState('')
  const { w, task } = pair
  return (
    <Modal
      title={t('重新打开任务', 'Reopen task')}
      footer={
        <>
          <button className="btn" onClick={pop}>
            {t('取消', 'Cancel')}
          </button>
          <button
            className="btn primary"
            disabled={!note.trim()}
            onClick={() => {
              const ok = update((d) => reopen(d, task.id, who, note))
              close()
              say(
                ok
                  ? t('已重新打开，等待经办人确认', 'Reopened. Waiting for the assignee.')
                  : t('任务状态已变化', 'The task has changed'),
              )
            }}
          >
            {t('重新打开 ', 'Reopen ')}
            {task.id}
          </button>
        </>
      }
    >
      <h2 className="doc-title">{task.title}</h2>
      <p>
        {t(
          '原稿和验收记录保留。经办人确认后才会再次执行。',
          'Existing versions and approvals are kept. The assignee needs to confirm before starting again.',
        )}
      </p>
      {w.tasks.some((a) => a.reference === task.id) && (
        <div className="callout warn">
          <Info size={16} />
          {t('依赖此任务的已验收交付也要重新核对。', 'Approved dependent tasks will need another review.')}
        </div>
      )}
      <label className="form-group">
        {t('重新打开的原因', 'Reason for reopening')}
        <textarea data-first value={note} rows={3} onChange={(e) => setNote(e.target.value)} />
      </label>
    </Modal>
  )
}
