import { useState } from 'react'
import { ArrowRight, LayoutTemplate, LockKeyhole } from 'lucide-react'
import { useApp } from './app'
import type { Dialog } from './app'
import { activeTasks, latest, uid } from './model'
import type { Method } from './studio'
import { event, readableRun } from './studio'
import { canSeeVersion, submitTemplate, withdrawTemplate, answer } from './policy'
import { canUseMethod, methodReviewer, published, latestSubmission, validSubmission } from './publishing'
import type { Request } from './studio'
import { User } from './ui'
import { emptyDraft } from './workflow'
import { Blank, Modal, Section, Toggle } from './ui'
import { Marks } from './Marks'
import { formatNames, outputFormat } from './report'

export function SaveMethod({ d }: { d: Dialog }) {
  const { t, db, who, works, update, pop, say } = useApp()
  const w =
    d.mode === 'work'
      ? works.find((w) => w.id === d.id && w.owner === who && w.completed && !w.archived)
      : undefined
  const run = d.mode === 'run' ? db.studio.runs.find((x) => x.id === d.id && x.who === who) : undefined
  const tasks = w ? activeTasks(w) : []
  const [rows, setRows] = useState<Method['tasks']>(() =>
    !w
      ? undefined
      : tasks.map((task, i) => {
          const ref = tasks.findIndex((a) => a.id === task.reference)
          return {
            title: t('任务', 'Task ') + (i + 1),
            language: task.language,
            reference: ref >= 0 ? ref : undefined,
          }
        }),
  )
  const [name, setName] = useState('')
  const [prompt, setPrompt] = useState('')
  const [preview, setPreview] = useState(false)
  const [consent, check] = useState(false)
  const [error, flag] = useState('')
  const [version] = useState(() => w?.completed)
  const [runSignature] = useState(() => JSON.stringify([run?.tools, run?.lang, run?.format]))
  const allowed = w
    ? w.completed === version && tasks.every((a) => canSeeVersion(db, a, who, latest(a)))
    : run && readableRun(db, run) && !run.archived
  if (!allowed)
    return (
      <Modal title={t('工作模板', 'Work template')}>
        <Blank title={t('原工作或资料权限已变化', 'Original work or access changed')} />
      </Modal>
    )
  const format = run && outputFormat(run)
  const exists = db.studio.templates.some(
    (v) => v.by === who && v.name.toLowerCase() === name.trim().toLowerCase(),
  )
  const valid = !!name.trim() && !!prompt.trim() && !exists && !rows?.some((x) => !x.title.trim())
  const save = () => {
    if (!preview) {
      setPreview(true)
      check(false)
      return
    }
    if (!valid || !consent) return
    const ok = update((data) => {
      const item = data.works.find(
        (x) => x.id === w?.id && x.owner === who && x.completed === version && !x.archived,
      )
      const current = data.studio.runs.find((r) => r.id === run?.id && r.who === who && !r.archived)
      if (w && (!item || activeTasks(item).some((a) => !canSeeVersion(data, a, who, latest(a))))) return false
      if (
        run &&
        (!current ||
          !readableRun(data, current) ||
          JSON.stringify([current.tools, current.lang, current.format]) !== runSignature)
      )
        return false
      if (
        data.studio.templates.some((m) => m.by === who && m.name.toLowerCase() === name.trim().toLowerCase())
      )
        return false
      const id = uid()
      data.studio.templates.unshift({
        id,
        name: name.trim(),
        by: who,
        prompt: prompt.trim(),
        tasks: rows,
        tools: current?.tools ?? [],
        lang: current?.lang,
        format,
      })
      event(data, who, '保存个人模板', 'Saved personal template', id)
    })
    if (ok) {
      pop()
      say(t('已存入我的模板', 'Saved to your templates'))
    } else flag(t('来源或名称已变化，请重新核对。', 'Source or name changed. Check again.'))
  }
  return (
    <Modal
      title={preview ? t('预览模板', 'Preview template') : t('保存为工作模板', 'Save work template')}
      onBack={preview ? () => setPreview(false) : undefined}
      footer={
        <>
          <button className="btn" onClick={() => (preview ? setPreview(false) : pop())}>
            {preview ? t('返回编辑', 'Edit') : t('取消', 'Cancel')}
          </button>
          <button className="btn primary" disabled={!valid || (preview && !consent)} onClick={save}>
            {preview ? t('保存模板', 'Save template') : t('预览模板', 'Preview template')}
          </button>
        </>
      }
    >
      <div className="notice">
        <LockKeyhole size={16} />
        {t(
          '仅自己可用。默认移除原文、人员、日期、资料、授权和执行记录。',
          'Private to you. Excludes original content, people, dates, files, permissions and run history by default.',
        )}
      </div>
      {preview ? (
        <>
          <h3>{name}</h3>
          <p>{prompt}</p>
        </>
      ) : (
        <>
          <label className="form-group">
            {t('模板名称', 'Template name')}
            <input data-first maxLength={48} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="form-group">
            {t('通用工作要求', 'Reusable brief')}
            <textarea
              rows={3}
              value={prompt}
              placeholder={t(
                '例如，整理进展并标出需要复核的风险。',
                'Summarize progress and flag risks for review.',
              )}
              onChange={(e) => setPrompt(e.target.value)}
              maxLength={1200}
            />
          </label>
        </>
      )}
      {run && format && (
        <div className="line-between wrap">
          <span>{formatNames(t)[format]}</span>
          <Marks ids={run.tools} size={18} />
        </div>
      )}
      {rows && (
        <Section title={t('任务与验收顺序', 'Tasks and review order')}>
          {rows.map((row, i) => (
            <div key={i} className="form-group">
              {preview ? (
                <b>{row.title}</b>
              ) : (
                <input
                  aria-label={t('模板任务', 'Task ') + (i + 1)}
                  value={row.title}
                  maxLength={90}
                  onChange={(e) =>
                    setRows(rows.map((a, k) => (i === k ? { ...a, title: e.target.value } : a)))
                  }
                />
              )}
              <small>
                {row.language === 'en' ? 'English' : '简体中文'}{' '}
                {row.reference !== undefined
                  ? t(' · 验收前核对任务 ', ' · Check task ') + (row.reference + 1)
                  : ''}
              </small>
            </div>
          ))}
        </Section>
      )}
      {preview && (
        <Toggle value={consent} onClick={() => check(!consent)}>
          {t(
            '已核对模板，不含具体客户、路径、账号或业务原文。',
            'I removed names, paths, account data and original business content.',
          )}
        </Toggle>
      )}
      {exists && <p className="error">{t('已有同名模板。', 'Template name already exists.')}</p>}
      {error && <p className="error">{error}</p>}
    </Modal>
  )
}
export function TeamMethod({ method: m }: { method: Method }) {
  const { t, who, db, show, update, lang } = useApp()
  const [confirm, set] = useState(false)
  const use = () => {
    if (db.drafts[who] && !confirm) {
      set(true)
      return
    }
    const ok = update((d) => {
      const method = d.studio.templates.find((x) => x.id === m.id && canUseMethod(d, x, who))
      if (!method?.tasks?.length || d.drafts[who]?.id !== db.drafts[who]?.id) return false
      const draft = emptyDraft(who, lang, 'method', method.prompt, [], d)
      draft.language = method.tasks[0].language
      draft.rows = method.tasks.map((row) => ({ ...draft.rows[0], ...row }))
      d.drafts[who] = draft
    })
    if (ok) {
      set(false)
      show({ type: 'draft' })
    }
  }
  return (
    <div className="preset">
      <div className="line-between">
        <LayoutTemplate size={18} />
        <small>{t('事项模板', 'Work template')}</small>
      </div>
      <h3>{m.name}</h3>
      <p>{m.prompt}</p>
      {m.tasks?.map((a, i) => (
        <small key={i}>
          {i + 1} · {a.title} {a.language === 'en' ? 'English' : '简体中文'}
        </small>
      ))}
      {confirm ? (
        <>
          <p>{t('已有私人草稿，是否替换？', 'Replace the existing personal draft?')}</p>
          <div className="line-between">
            <button className="link" onClick={() => set(false)}>
              {t('取消', 'Cancel')}
            </button>
            <button className="link" onClick={use}>
              {t('替换为新草稿', 'Replace draft')}
            </button>
          </div>
        </>
      ) : (
        <div className="line-between">
          <button className="link" onClick={use}>
            {t('用此模板', 'Use template')}
            <ArrowRight size={14} />
          </button>
        </div>
      )}
      <MethodAccess method={m} />
    </div>
  )
}

export function MethodAccess({ method: m }: { method: Method }) {
  const { t, who, db, show, update } = useApp()
  const [remove, confirm] = useState(false)
  const r = latestSubmission(db, m)
  const accepted = published(db, m, who)
  const mine = m.by === who
  const open =
    !!r && ((r.state === 'waiting' && (!r.expires || r.expires > Date.now())) || r.state === 'accepted')
  const destroy = () =>
    update((d) => {
      const latest = latestSubmission(d, m)
      if (!mine || open || latest?.id !== r?.id) return false
      d.studio.templates = d.studio.templates.filter((x) => x.id !== m.id || x.by !== who)
    })
  if (remove)
    return (
      <>
        <p>{t('移除私人模板？已有任务不受影响。', 'Remove your template? Existing tasks will be kept.')}</p>
        <div className="line-between">
          <button className="link" onClick={() => confirm(false)}>
            {t('取消', 'Cancel')}
          </button>
          <button className="link" onClick={destroy}>
            {t('确认移除', 'Remove template')}
          </button>
        </div>
      </>
    )
  return (
    <div className="method-access">
      <small>
        {accepted
          ? t('空间可用', 'Published') + ' · v' + accepted.sourceVersion
          : open
            ? r.state === 'waiting'
              ? t('待审核', 'In review')
              : t('暂不可用', 'Unavailable')
            : r?.state === 'declined'
              ? t('已退回 · 仅自己', 'Returned · Private')
              : r?.state === 'withdrawn'
                ? t('已撤回 · 仅自己', 'Withdrawn · Private')
                : r
                  ? t('申请过期 · 仅自己', 'Expired · Private')
                  : t('仅自己', 'Private')}
      </small>
      <div className="line-between wrap">
        {mine &&
          (open ? (
            <button className="link" onClick={() => show({ type: 'request', id: r.id })}>
              {accepted ? t('管理发布', 'Manage') : t('查看申请', 'View request')}
            </button>
          ) : (
            <button className="link" onClick={() => show({ type: 'publish', id: m.id })}>
              {r ? t('重新申请', 'Resubmit') : t('申请发布', 'Request publication')}
            </button>
          ))}
        {accepted && !m.tasks && (
          <button
            className="link"
            onClick={() =>
              show({
                type: 'schedule',
                source: JSON.stringify({ ...m, title: m.name, approvalId: accepted.id }),
              })
            }
          >
            {t('定时执行', 'Schedule')}
          </button>
        )}
        {!accepted && mine && !m.tasks && <small>{t('发布后可定时执行', 'Publish to schedule')}</small>}
        {mine && !open && (
          <button className="link muted" onClick={() => confirm(true)}>
            {t('移除', 'Remove')}
          </button>
        )}
      </div>
    </div>
  )
}
export function PublishTemplate({ id }: { id: string }) {
  const { who, t, db, show, space, update, pop } = useApp()
  const [copy, setCopy] = useState(() => db.studio.templates.find((x) => x.by === who && x.id === id))
  const [previous] = useState(() => copy && latestSubmission(db, copy))
  const [note, setNote] = useState(previous?.detail ?? '')
  const [consent, check] = useState(false)
  const [error, fail] = useState('')
  const reviewer = methodReviewer(db, who)
  if (!copy)
    return (
      <Modal title={t('发布模板', 'Publish template')}>
        <Blank title={t('模板不可用', 'Template unavailable')} />
      </Modal>
    )
  const patch = (x: Partial<Method>) => {
    setCopy({ ...copy, ...x })
    check(false)
  }
  const submit = () => {
    let key: string | undefined
    const ok = update((d) => {
      key = submitTemplate(d, who, copy, note, previous?.id)
      return !!key
    })
    if (ok && key) {
      pop()
      show({ type: 'request', id: key })
    } else
      fail(
        t('请核对名称是否重复、版本和审核人是否仍然可用。', 'Check the name, current version and reviewer.'),
      )
  }
  return (
    <Modal
      title={t('申请发布模板', 'Request publication') + ' · v' + ((previous?.sourceVersion ?? 0) + 1)}
      footer={
        <>
          <button className="btn" onClick={pop}>
            {t('取消', 'Cancel')}
          </button>
          <button
            className="btn primary"
            disabled={
              !consent ||
              !reviewer ||
              !note.trim() ||
              !copy.name.trim() ||
              !copy.prompt.trim() ||
              copy.tasks?.some((a) => !a.title.trim())
            }
            onClick={submit}
          >
            {t('提交审核', 'Submit for review')}
          </button>
        </>
      }
    >
      <div className="line-between">
        <strong>{space.name}</strong>
        {reviewer ? (
          <User id={reviewer} />
        ) : (
          <p className="error">{t('缺少独立审核人', 'No independent reviewer')}</p>
        )}
      </div>
      <p className="hint">
        {t(
          '提交会更新私人模板。批准后，本空间成员可复用下列内容。不会共享原事项、文件、会话或授权。',
          'Submitting updates your template. Members can reuse the fields below after approval. Original work, files, sessions and grants stay private.',
        )}
      </p>
      <label className="form-group">
        {t('模板名称', 'Template name')}
        <input
          data-first
          maxLength={48}
          value={copy.name}
          onChange={(e) => patch({ name: e.target.value })}
        />
      </label>
      <label className="form-group">
        {t('通用工作要求', 'Reusable brief')}
        <textarea
          rows={3}
          maxLength={1200}
          value={copy.prompt}
          onChange={(e) => patch({ prompt: e.target.value })}
        />
      </label>
      {copy.tasks?.map((row, i) => (
        <label className="form-group" key={i}>
          {t('任务 ', 'Task ')}
          {i + 1} · {row.language === 'en' ? 'English' : '简体中文'}
          {row.reference !== undefined && t(' · 核对任务 ', ' · Check task ') + (row.reference + 1)}
          <input
            value={row.title}
            maxLength={80}
            onChange={(e) =>
              patch({ tasks: copy.tasks!.map((a, n) => (i === n ? { ...a, title: e.target.value } : a)) })
            }
          />
        </label>
      ))}
      {!copy.tasks && <MethodOutput m={copy} />}
      <label className="form-group">
        {t('发布用途', 'Purpose')}
        <input
          value={note}
          maxLength={180}
          onChange={(e) => {
            setNote(e.target.value)
            check(false)
          }}
        />
      </label>
      <Toggle value={consent} onClick={() => check(!consent)}>
        {t('已核对上述内容，可在此空间复用。', 'I verified that these fields are safe for this workspace.')}
      </Toggle>
      {error && <p className="error">{error}</p>}
    </Modal>
  )
}
function MethodOutput({ m }: { m: Method }) {
  const { t } = useApp()
  return (
    <div className="line-between wrap">
      <small>
        {m.lang === 'en' ? 'English' : '简体中文'} ·{' '}
        {m.format ? formatNames(t)[m.format] : t('默认格式', 'Default format')}
      </small>
      <Marks ids={m.tools} size={18} />
    </div>
  )
}
export function TemplateDecision({ r }: { r: Request }) {
  const { t, who, db, space, pop, update, show } = useApp()
  const [confirm, setConfirm] = useState(false)
  const [error, fail] = useState('')
  const pending = r.state === 'waiting' && (!r.expires || r.expires > Date.now())
  const reviewer = r.to === who
  const m = r.method
  const decide = (action: 'accepted' | 'withdrawn' | 'declined' | 'revoke') => {
    if (!update((d) => (action === 'revoke' ? withdrawTemplate(d, r.id, who) : answer(d, r.id, who, action))))
      fail(t('此版本或审核权限已变化。', 'Version or reviewer changed.'))
    setConfirm(false)
  }
  const valid = validSubmission(db, r)
  const original = db.studio.templates.find((x) => x.id === r.target && x.by === r.owner)
  const status = pending
    ? t('待审核', 'In review')
    : r.state === 'accepted'
      ? valid
        ? t('空间可用', 'Published')
        : t('暂不可用', 'Unavailable')
      : r.state === 'declined'
        ? t('已退回清理', 'Returned')
        : r.state === 'withdrawn'
          ? t('已撤回', 'Withdrawn')
          : t('已过期', 'Expired')
  return (
    <Modal
      title={t('模板审核', 'Template review') + ' · ' + status}
      footer={
        <>
          <button className="btn" onClick={confirm ? () => setConfirm(false) : pop}>
            {confirm ? t('取消', 'Cancel') : t('关闭', 'Close')}
          </button>
          {pending &&
            (reviewer ? (
              <>
                <button className="btn" onClick={() => decide('declined')}>
                  {t('退回清理', 'Return for changes')}
                </button>
                <button
                  className="btn primary"
                  disabled={!valid || methodReviewer(db, r.owner) !== who}
                  onClick={() => decide('accepted')}
                >
                  {t('批准本版', 'Approve version')}
                </button>
              </>
            ) : (
              <button className="btn" onClick={() => decide('withdrawn')}>
                {t('撤回申请', 'Withdraw request')}
              </button>
            ))}
          {r.state === 'accepted' && (
            <button className="btn" onClick={() => (confirm ? decide('revoke') : setConfirm(true))}>
              {confirm ? t('确认撤回', 'Confirm withdrawal') : t('撤回发布', 'Unpublish')}
            </button>
          )}
          {!pending &&
            r.state !== 'accepted' &&
            !reviewer &&
            original &&
            latestSubmission(db, original)?.id === r.id && (
              <button className="btn primary" onClick={() => show({ type: 'publish', id: r.target })}>
                {t('重新申请', 'Resubmit')}
              </button>
            )}
        </>
      }
    >
      <div className="line-between wrap">
        <User id={r.owner} />
        <ArrowRight size={15} />
        <User id={r.to} />
      </div>
      <h3>{r.note}</h3>
      <small>
        {space.name} · {r.detail}
      </small>
      {m && (
        <Section title={t('成员可复用的内容', 'Shared fields')}>
          <p className="reading">{m.prompt}</p>
          {m.tasks ? (
            m.tasks.map((a, i) => (
              <p key={i}>
                {i + 1} · {a.title} · {a.language === 'en' ? 'English' : '简体中文'}
                {a.reference !== undefined && t(' · 核对任务 ', ' · Check task ') + (a.reference + 1)}
              </p>
            ))
          ) : (
            <MethodOutput m={m} />
          )}
        </Section>
      )}
      <div className="notice">
        {confirm
          ? t(
              '撤回会暂停使用本版的计划，已运行的任务和已有草稿保留。',
              'Schedules using this version will pause. Existing runs and drafts will be kept.',
            )
          : t(
              '审批仅适用于本空间和此版本。使用时需自行选择资料、人员与授权。',
              'Approval covers this version in this workspace only. Each user supplies their own files, people and permissions.',
            )}
      </div>
      {error && <p className="error">{error}</p>}
    </Modal>
  )
}
