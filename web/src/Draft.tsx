import { useState } from 'react'
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  FilePlus2,
  Info,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { editingKey, useApp } from './app'
import { bot, canReadDoc, activePeople } from './model'
import type { Dialog } from './app'
import type { Draft } from './model'
import { currentSources, available } from './policy'
import type { Data } from './model'
import { assign, draftTitle, emptyDraft, validate } from './workflow'
import { FileButton, FileIcon, IconButton, Modal, Toggle, User } from './ui'

function scopeOf(db: Data, draft: Draft) {
  const sources = currentSources(
    db,
    draft.rows.flatMap((r) => r.files ?? draft.files),
  )
  return JSON.stringify({ draft, sources })
}
export function DraftEditor({ dialog }: { dialog: Dialog }) {
  const { db, who, update, t, lang, room, pop, close, showChat, showWork, say, go, space } = useApp()
  const [preview, setPreview] = useState(false)
  const [scope, review] = useState('')
  const [conflict, setConflict] = useState(dialog.mode === 'conflict')
  const [more, setMore] = useState(false)
  const [sources, setSources] = useState(false)
  const [error, setError] = useState('')
  const [discard, setDiscard] = useState(false)
  const draft = db.drafts[who]
  if (!draft)
    return (
      <Modal title={t('草稿', 'Draft')}>
        <p>{t('草稿已分配或删除。', 'This draft was assigned or removed.')}</p>
      </Modal>
    )
  const multiple = draft.rows.length > 1
  const unavailable = (id: string) => !available(db, id, who)
  const invalid = draft.rows.some((row) => (row.files ?? draft.files).some(unavailable))
  const changed = preview && (invalid || scopeOf(db, draft) !== scope)
  const set = (patch: Partial<Draft>) => {
    setError('')
    update((data) => {
      if (data.drafts[who]?.id !== draft.id) return false
      data.drafts[who] = { ...draft, ...patch }
    })
  }
  const row = (index: number, patch: Partial<Draft['rows'][number]>) =>
    set({ rows: draft.rows.map((v, i) => (i === index ? { ...v, ...patch } : v)) })
  function remove(index: number) {
    set({
      ...(draft.rows.length === 2
        ? {
            language: draft.rows[1 - index].language ?? draft.language,
            files: draft.rows[1 - index].files ?? draft.files,
            due: draft.rows[1 - index].due ?? draft.due,
          }
        : {}),
      rows: draft.rows
        .filter((_, i) => i !== index)
        .map((a) => ({
          ...a,
          ...(draft.rows.length === 2 ? { language: undefined, files: undefined, due: undefined } : {}),
          reference:
            a.reference === undefined || a.reference === index
              ? undefined
              : a.reference > index
                ? a.reference - 1
                : a.reference,
        })),
    })
  }
  function split() {
    const pieces = draft.requirement
      .split(/(?:[，,。.;；\n]|然后|并且|以及|再| and | then )+/i)
      .map((s) => s.replace(/^(请|帮我|并|再)/, '').trim())
      .filter((s) => s && !s.match(/^(交给|由|给周宁|周宁|让.*验收|不要发送)/))
    const fallback =
      draft.language === 'zh' ? ['资料梳理', '撰写初稿'] : ['Check the sources', 'Prepare the draft']
    const labels = pieces.length >= 2 ? pieces.slice(0, 5) : fallback
    set({
      rows: labels.map((title, i) => ({
        ...draft.rows[0],
        title: (i === 0 && draft.rows[0].title) || title.slice(0, 45),
      })),
    })
  }
  const members = activePeople(db)
  const inactive = draft.rows.some(
    (row) => !members.some((p) => p.id === row.by) || !members.some((p) => p.id === row.reviewer),
  )
  const problem = validate(draft)
  const reasons = {
    empty: t('请填写工作要求。', 'Enter the requirements.'),
    title: t('请给每个任务填写名称。', 'Enter a name for every task.'),
    due: t('请选择未来的截止时间。', 'Choose a future due date.'),
    people: t('经办人和验收人必须不同。', 'Choose a different person as reviewer.'),
    dependency: t('请选择清单中前面的任务作为验收依据。', 'Choose a preceding task to check against.'),
  }
  const confirm = () => {
    const check = validate(draft)
    if (check) {
      setPreview(false)
      setError(reasons[check])
      return
    }
    let created = ''
    const fromChat =
      draft.source === 'chat' || db.messages.some((m) => m.id === draft.source && m.room === bot(who))
    const ok = update((data) => {
      const latest = data.drafts[who]
      if (!latest || scopeOf(data, latest) !== scope) return false
      const w = assign(data, draft, who)
      if (!w) return false
      const composeKey = editingKey(who, room)
      if (draft.source === 'chat' && data.unsent[composeKey] === draft.requirement) {
        delete data.unsent[composeKey]
        delete data.unsent['files/' + composeKey]
      }
      created = w.id
    })
    if (!ok) {
      setError(
        db.studio.paused
          ? t('企业已暂停执行，草稿已保留。', 'Execution is paused. Draft kept.')
          : t('草稿、人员或资料权限已变更，请重新核对。', 'Draft, people or sources changed. Review again.'),
      )
      return
    }
    if (fromChat) showChat('argo', window.innerWidth >= 1190 ? { type: 'tasks' } : undefined)
    else showWork(created)
    say(
      t(
        '已分配 ' + draft.rows.length + ' 个任务',
        draft.rows.length + (multiple ? ' tasks assigned' : ' task assigned'),
      ),
    )
  }
  const cancel = () => {
    pop()
    say(t('草稿已保存在本机', 'Draft saved locally'))
  }
  if (conflict)
    return (
      <Modal
        title={t('已有未分配的草稿', 'An unassigned draft exists')}
        mini
        footer={
          <>
            <button
              className="btn"
              onClick={() => {
                setConflict(false)
              }}
            >
              {t('继续原草稿', 'Resume existing draft')}
            </button>
            <button
              className="btn primary"
              onClick={() => {
                const incoming = JSON.parse(dialog.source!)
                update((data) => {
                  data.drafts[who] = emptyDraft(who, lang, dialog.id, incoming.body, incoming.files, data)
                })
                setConflict(false)
              }}
            >
              {t('替换为新草稿', 'Replace draft')}
            </button>
          </>
        }
      >
        <p>
          {t(
            '替换将覆盖当前草稿，已分配的事项不受影响。',
            'Replacing this draft won’t affect assigned work items.',
          )}
        </p>
        <div className="reading">
          <p>{draftTitle(draft) || t('无标题', 'Untitled')}</p>
        </div>
      </Modal>
    )
  if (discard)
    return (
      <Modal
        title={t('放弃这份草稿？', 'Discard this draft?')}
        mini
        onClose={() => setDiscard(false)}
        footer={
          <>
            <button className="btn" onClick={() => setDiscard(false)}>
              {t('继续编辑', 'Keep editing')}
            </button>
            <button
              className="btn danger"
              onClick={() => {
                update((data) => {
                  delete data.drafts[who]
                })
                close()
              }}
            >
              {t('放弃草稿', 'Discard draft')}
            </button>
          </>
        }
      >
        <p>
          {t(
            '删除本机保存的草稿，已发送的消息会保留。',
            'Remove the saved draft. Sent messages will be kept.',
          )}
        </p>
      </Modal>
    )
  const docs = db.docs.filter((d) => canReadDoc(db, d, who))
  if (preview)
    return (
      <Modal
        title={t('预览分配', multiple ? 'Preview assignments' : 'Preview assignment')}
        wide
        onBack={() => setPreview(false)}
        onClose={() => setPreview(false)}
        footer={
          <>
            <button className="btn" onClick={() => setPreview(false)}>
              {t('返回编辑', 'Edit')}
            </button>
            <button
              className="btn primary"
              disabled={changed || inactive || db.studio.paused}
              onClick={confirm}
            >
              {t('确认分配', multiple ? 'Confirm assignments' : 'Confirm assignment')}
              <Check size={16} />
            </button>
          </>
        }
      >
        {(changed || inactive || db.studio.paused) && (
          <div className="notice warn" role="alert">
            {db.studio.paused
              ? t('企业已暂停执行，草稿已保留。', 'Execution paused. Your draft is saved.')
              : t(
                  '草稿、分工或资料版本已变化。请返回编辑并重新预览。',
                  'Draft, assignment or source revision changed. Edit and preview again.',
                )}
          </div>
        )}
        <div className="meta-row">
          {t('负责人', 'Owner')} <User id={who} size={21} /> · {t('仅参与人可见', 'Participants only')}
        </div>
        <h2 className="doc-title">{draftTitle(draft)}</h2>
        <p className="brief">{draft.requirement}</p>
        {draft.rows.map((v, i) => (
          <div className="draft-preview" key={i}>
            <h4>
              <span>{i + 1}</span>
              {v.title || draftTitle(draft)}
            </h4>
            <div className="sub-info">
              <User id={v.by} />
              {t('经办', 'assignee')} <ArrowRight size={15} />
              <User id={v.reviewer} />
              {t('验收', 'reviewer')}
            </div>
            <small>
              {v.by === who
                ? t('确认后开始', 'Starts on confirmation')
                : t('等待对方确认开始', 'Awaits confirmation')}{' '}
              {' · ' + ((v.language ?? draft.language) === 'zh' ? '简体中文' : 'English')}
              {v.due && ' · ' + v.due.replace('T', ' ')}
              {v.reference !== undefined &&
                t(' · 验收前核对任务 ' + (v.reference + 1), ' · Check task ' + (v.reference + 1) + ' first')}
            </small>
            {v.files && (
              <div className="doc-list">
                {v.files.length ? (
                  v.files.map((f) => <FileButton key={f} id={f} />)
                ) : (
                  <small>{t('不使用共用资料', 'No shared sources')}</small>
                )}
              </div>
            )}
          </div>
        ))}
        <div className="detail-bar">
          <span>
            {multiple ? t('默认交付语言', 'Default output') : t('交付语言', 'Output')} ·{' '}
            {(multiple ? draft.language : (draft.rows[0]?.language ?? draft.language)) === 'zh'
              ? '简体中文'
              : 'English'}
          </span>
          {draft.due && (
            <span>
              {t('截止', 'Due')} · {draft.due.replace('T', ' ')}
            </span>
          )}
        </div>
        <div className="doc-list">
          {draft.files.map((id) => (
            <FileButton key={id} id={id} />
          ))}
        </div>
        <div className="callout">
          <Info size={16} />
          {t(
            '确认后建立 1 个事项、' +
              draft.rows.length +
              ' 个任务。选中的资料对经办人和验收人可见。当前使用本地模拟执行。',
            'Creates 1 work item and ' +
              draft.rows.length +
              ' task(s). Assignees and reviewers can see the selected sources. Runs are simulated locally.',
          )}
        </div>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </Modal>
    )
  return (
    <Modal
      title={t('新建事项', 'New work item')}
      wide
      onClose={cancel}
      footer={
        <>
          <button className="link discard" onClick={() => setDiscard(true)}>
            {t('放弃草稿', 'Discard draft')}
          </button>
          <button className="btn" onClick={cancel}>
            {t('保存草稿', 'Save draft')}
          </button>
          <button
            className="btn primary"
            onClick={() => {
              if (inactive) setError(t('请选择本空间的在职成员。', 'Choose active members of this space.'))
              else if (problem) setError(reasons[problem])
              else if (invalid)
                setError(
                  t('请移除失效资料或重新选择。', 'Remove unavailable sources or choose replacements.'),
                )
              else {
                review(scopeOf(db, draft))
                setPreview(true)
              }
            }}
          >
            {t('预览分配', multiple ? 'Preview assignments' : 'Preview assignment')}
            <ArrowRight size={15} />
          </button>
        </>
      }
    >
      <label className="form-group">
        {t('工作要求', 'Requirements')}
        <textarea
          data-first
          rows={3}
          maxLength={4000}
          placeholder={t(
            '需要完成什么工作？写下要求和交付内容…',
            'What needs to be done? Describe the deliverable…',
          )}
          onChange={(e) => set({ requirement: e.target.value })}
          value={draft.requirement}
        />
      </label>
      {invalid && (
        <div className="notice warn">
          <span>{t('草稿中有不可用的资料。', 'The draft has unavailable files.')}</span>
          <button
            className="link"
            onClick={() =>
              set({
                files: draft.files.filter((id) => !unavailable(id)),
                rows: draft.rows.map((r) => ({ ...r, files: r.files?.filter((id) => !unavailable(id)) })),
              })
            }
          >
            {t('移除失效资料', 'Remove unavailable files')}
          </button>
        </div>
      )}
      {members.length < 2 && (
        <div className="notice warn">
          {t(
            '正式交付需要另一位同事验收。请先邀请成员，或保留这份草稿。',
            'A separate reviewer is required. Invite a member or keep this draft.',
          )}{' '}
          {space.admin === who && (
            <button className="link" onClick={() => go('members')}>
              {t('前往成员', 'Open members')}
            </button>
          )}
        </div>
      )}
      <div className="draft-actions">
        <button className="btn ghost" onClick={() => setSources(!sources)}>
          <FilePlus2 size={16} />
          {t('添加资料', 'Attach sources')}
          {draft.files.length ? ' (' + draft.files.length + ')' : ''}
        </button>
        {!multiple && (
          <button className="btn primary-soft" disabled={!draft.requirement.trim()} onClick={split}>
            <Sparkles size={15} />
            {t('拆分任务', 'Split into tasks')}
          </button>
        )}
        <button
          className="btn ghost"
          onClick={() =>
            set({
              rows: [
                ...draft.rows.map((a, i) => (i === 0 && !a.title ? { ...a, title: draftTitle(draft) } : a)),
                {
                  title: '',
                  by: who,
                  reviewer:
                    draft.rows[0].reviewer === who
                      ? (members.find((p) => p.id !== who)?.id ?? who)
                      : draft.rows[0].reviewer,
                },
              ],
            })
          }
        >
          <Plus size={16} />
          {t('添加任务', 'Add task')}
        </button>
      </div>
      {sources ? (
        <div className="file-picker">
          {docs.map((d) => (
            <Toggle
              key={d.id}
              value={draft.files.includes(d.id)}
              onClick={() =>
                set({
                  files: draft.files.includes(d.id)
                    ? draft.files.filter((a) => a !== d.id)
                    : [...draft.files, d.id],
                })
              }
            >
              <FileIcon kind={d.type} small />
              <span className="cut">{d.name}</span>
              <span className="version">v{d.v}</span>
            </Toggle>
          ))}
        </div>
      ) : (
        <div className="doc-list">
          {draft.files.map((id) => (
            <FileButton id={id} key={id} />
          ))}
        </div>
      )}
      <div className={multiple ? 'edit-list' : ''}>
        {draft.rows.map((a, i) => (
          <div key={i} className="draft-line">
            {multiple && (
              <div className="draft-title">
                <span>{i + 1}</span>
                <input
                  maxLength={90}
                  aria-label={t('任务名称', 'Task name') + ' ' + (i + 1)}
                  placeholder={t('任务名称', 'Task name')}
                  value={a.title}
                  onChange={(e) => row(i, { title: e.target.value })}
                />
                <IconButton label={t('删除任务', 'Remove task') + ' ' + (i + 1)} onClick={() => remove(i)}>
                  <Trash2 size={16} />
                </IconButton>
              </div>
            )}
            <div className="form-row">
              <label className="form-group">
                {t('经办人', 'Assignee')}
                <select
                  value={a.by}
                  onChange={(e) =>
                    row(i, {
                      by: e.target.value,
                      reviewer: a.reviewer === e.target.value ? a.by : a.reviewer,
                    })
                  }
                >
                  {!members.some((p) => p.id === a.by) && (
                    <option disabled value={a.by}>
                      {t('已不可用，请重选', 'Unavailable. Choose another')}
                    </option>
                  )}
                  {members.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {p.id === who ? t('（我）', ' (you)') : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label className="form-group">
                {t('验收人', 'Reviewer')}
                <select value={a.reviewer} onChange={(e) => row(i, { reviewer: e.target.value })}>
                  {!members.some((p) => p.id === a.reviewer) && (
                    <option disabled value={a.reviewer}>
                      {t('已不可用，请重选', 'Unavailable. Choose another')}
                    </option>
                  )}
                  {members.map((p) => (
                    <option key={p.id} value={p.id} disabled={a.by === p.id}>
                      {p.name}
                      {p.id === who ? t('（我）', ' (you)') : ''}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {multiple && (
              <details className="source-override">
                <summary>
                  {t('单独设置资料、语言和截止时间', 'Set task sources, language and deadline')}
                  {a.language && ' · ' + (a.language === 'en' ? 'English' : '简体中文')}
                </summary>
                <label className="form-group">
                  {t('本任务的交付语言', 'Task output language')}
                  <select
                    value={a.language ?? ''}
                    onChange={(e) =>
                      row(i, {
                        language: e.target.value === 'en' ? 'en' : e.target.value === 'zh' ? 'zh' : undefined,
                      })
                    }
                  >
                    <option value="">
                      {t('跟随事项', 'Use default')} · {draft.language === 'zh' ? '简体中文' : 'English'}
                    </option>
                    <option value="zh">简体中文</option>
                    <option value="en">English</option>
                  </select>
                </label>
                <Toggle
                  value={!a.files}
                  onClick={() => row(i, { files: a.files ? undefined : [...draft.files] })}
                >
                  {t('使用共用资料', 'Use shared sources')}
                </Toggle>
                {a.files &&
                  db.docs
                    .filter((f) => canReadDoc(db, f, who))
                    .map((f) => (
                      <Toggle
                        key={f.id}
                        value={!!a.files?.includes(f.id)}
                        onClick={() =>
                          row(i, {
                            files: a.files!.includes(f.id)
                              ? a.files!.filter((x) => x !== f.id)
                              : [...a.files!, f.id],
                          })
                        }
                      >
                        <FileIcon kind={f.type} small />
                        {f.name}
                      </Toggle>
                    ))}
                <label className="form-group">
                  {t('单独截止时间', 'Task deadline')}
                  <input
                    type="datetime-local"
                    value={a.due ?? ''}
                    onChange={(e) => row(i, { due: e.target.value || undefined })}
                  />
                </label>
              </details>
            )}
            {i > 0 && (
              <label className="draft-ref">
                {t('验收前核对', 'Check before approval')}
                <select
                  value={a.reference ?? ''}
                  onChange={(e) => row(i, { reference: e.target.value === '' ? undefined : +e.target.value })}
                >
                  <option value="">{t('无前置要求', 'No prerequisite')}</option>
                  {draft.rows.slice(0, i).map((r, k) => (
                    <option value={k} key={k}>
                      {k + 1} · {r.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        ))}
      </div>
      <div className="form-row">
        <label className="form-group">
          {multiple ? t('默认交付语言', 'Default output language') : t('交付语言', 'Output language')}
          <select
            value={multiple ? draft.language : (draft.rows[0]?.language ?? draft.language)}
            onChange={(e) =>
              set({
                language: e.target.value as 'zh' | 'en',
                ...(!multiple ? { rows: draft.rows.map((r) => ({ ...r, language: undefined })) } : {}),
              })
            }
          >
            <option value="zh">简体中文</option>
            <option value="en">English</option>
          </select>
        </label>
        <label className="form-group">
          {t('截止时间（选填）', 'Due date (optional)')}
          <input type="datetime-local" value={draft.due} onChange={(e) => set({ due: e.target.value })} />
        </label>
      </div>
      <button className="link" onClick={() => setMore(!more)}>
        {more ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        {t('编辑事项标题', 'Edit work item title')}
      </button>
      {more && (
        <label className="form-group">
          {t('事项标题', 'Work item title')}
          <input
            value={draft.title}
            maxLength={80}
            placeholder={draftTitle(draft) || t('默认使用工作要求', 'Defaults to requirements')}
            onChange={(e) => set({ title: e.target.value })}
          />
        </label>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </Modal>
  )
}
