import { SourceHistory } from './Evidence'
import { useState } from 'react'
import {
  Archive,
  ArrowUp,
  ChevronRight,
  Clock3,
  Copy,
  FileSearch,
  History,
  ListChecks,
  LockKeyhole,
  Paperclip,
  Pencil,
  Plus,
  RotateCcw,
  Search,
} from 'lucide-react'
import { useApp } from './app'
import type { Dialog } from './app'
import { canReadDoc, day, stamp, uid } from './model'
import { available, currentSources } from './policy'
import { Avatar, Blank, FileButton, FileIcon, IconButton, Modal, State, Tabs, Toggle } from './ui'
import { SearchBox } from './Panels'
import { PageView } from './Work'
import { copyText } from './Execution'

export function PersonalInput({ d }: { d: Dialog }) {
  const { t, db, who, go, update, pop } = useApp()
  const [text, set] = useState(d.source || '')
  const [files, select] = useState<string[]>(d.mode ? JSON.parse(d.mode) : [])
  const [check, setCheck] = useState(false)
  const [error, setError] = useState('')
  const [versions, freeze] = useState<Record<string, number>>({})
  const input = text.trim()
  const submit = () => {
    if (!check) {
      freeze(currentSources(db, files))
      setCheck(true)
      return
    }
    const id = d.id || uid()
    const ok = update((data) => {
      if (
        data.studio.paused ||
        files.some((f) => !available(data, f, who) || data.docs.find((x) => x.id === f)?.v !== versions[f])
      )
        return false
      let s = data.personal.find((x) => x.by === who && x.id === id)
      if (s?.archived || (d.id && !s)) return false
      if (!s) {
        s = { id, by: who, title: input.slice(0, 40), entries: [] }
        data.personal.unshift(s)
      }
      const details = files.map((f, i) => {
        const doc = data.docs.find((x) => x.id === f)!
        const lines = doc.body
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean)
        const tokens = input.toLowerCase().match(/[a-z\d]{2,}|[\u4e00-\u9fa5]{2}/g) ?? []
        const score = (s: string) => tokens.filter((x) => s.toLowerCase().includes(x)).length
        return (
          '[' +
          (i + 1) +
          '] ' +
          doc.name +
          '\n' +
          lines
            .sort((a, b) => score(b) - score(a))
            .slice(0, 3)
            .join('\n')
            .slice(0, 900)
        )
      })
      const answer = details.length
        ? t('从所选资料中找到这些段落', 'Passages from your sources') + '\n\n' + details.join('\n\n')
        : /延期|青屿|排期|delivery/i.test(input)
          ? t(
              '核对延期时，请确认原定日期、拟调整日期和双方确认方式。添加合同和排期表，可以逐项查阅原文。',
              'Verify original and proposed dates and the confirmation procedure. Add the contract and schedule for source excerpts.',
            )
          : t(
              '这次问答没有附加来源。可以补充资料定位原文，或转入工作台让 Argo 匹配平台。',
              'This local answer has no sources. Add files for excerpts or use the workbench to select platforms.',
            )
      s.entries.push({ text: input, answer, time: Date.now(), files, versions })
      delete data.unsent[who + '/question/' + id]
      if (data.unsent[who + '/goal'] === input) {
        delete data.unsent[who + '/goal']
        delete data.unsent[who + '/sources']
      }
    })
    if (ok) go('sessions', id)
    else {
      setCheck(false)
      setError(
        t('来源、会话或企业策略已变化。请重新核对。', 'Sources, session or policy changed. Check again.'),
      )
    }
  }
  return (
    <Modal
      title={check ? t('确认处理范围', 'Confirm scope') : t('问一问 Argo', 'Ask Argo')}
      onBack={check ? () => setCheck(false) : undefined}
      footer={
        <>
          <button className="btn" onClick={pop}>
            {t('取消', 'Cancel')}
          </button>
          <button
            className="btn primary"
            disabled={!input || db.studio.paused || files.some((f) => !available(db, f, who))}
            onClick={submit}
          >
            {check ? t('确认提问', 'Ask privately') : t('查看处理范围', 'Review scope')}
          </button>
        </>
      }
    >
      {check ? (
        <>
          <div className="snapshot">{text}</div>
          {files.map((f) => (
            <FileButton key={f} id={f} version={versions[f]} />
          ))}
        </>
      ) : (
        <>
          <label className="form-group">
            {t('问题', 'Question')}
            <textarea
              rows={4}
              data-first
              maxLength={4000}
              value={text}
              onChange={(e) => set(e.target.value)}
            />
          </label>
          <div className="choose-sources">
            {db.docs
              .filter((f) => canReadDoc(db, f, who))
              .map((f) => (
                <div className="source-option" key={f.id}>
                  <Toggle
                    value={files.includes(f.id)}
                    onClick={() =>
                      select(files.includes(f.id) ? files.filter((id) => id !== f.id) : [...files, f.id])
                    }
                  >
                    <FileIcon kind={f.type} small />
                    <span>
                      {f.name} · v{f.v}
                    </span>
                  </Toggle>
                </div>
              ))}
          </div>
          {files
            .filter((id) => !available(db, id, who))
            .map((id) => (
              <button key={id} className="link" onClick={() => select(files.filter((f) => f !== id))}>
                {t('移除失效资料', 'Remove unavailable source')}
              </button>
            ))}
        </>
      )}
      <div className="notice">
        <LockKeyhole size={16} />
        {t(
          '仅读取上面的问题和已选文本。示例回答仅保存在本机个人会话，不共享历史。',
          'Only this question and selected text are read. Sample answers stay in your private local session. No transcript is shared.',
        )}
      </div>
      {error && <p className="error">{error}</p>}
      {db.studio.paused && <p className="error">{t('企业已暂停执行', 'Execution paused by admin')}</p>}
    </Modal>
  )
}
export function Sessions() {
  const app = useApp()
  const { t, who, works, workId, db, update, go, show, plan } = app
  const [tab, setTab] = useState(0)
  const [q, setQ] = useState('')
  const [rename, setName] = useState<string>()
  const list = db.personal.filter((v) => v.by === who)
  const selected = list.find((x) => x.id === workId)
  const matches = (s: string) => s.toLowerCase().includes(q.trim().toLowerCase())
  const tasks = works
    .flatMap((w) => w.tasks)
    .filter(
      (a) =>
        a.by === who &&
        a.session &&
        matches(a.title + a.session + a.id + a.history.map((l) => l.note).join(' ')),
    )
  const personal = list.filter(
    (s) =>
      !!s.archived === (tab === 2) &&
      matches(
        s.title +
          s.entries
            .filter((i) => i.files?.every((id) => available(db, id, who, i.versions?.[id])) ?? true)
            .map((i) => i.text + i.answer)
            .join(' '),
      ),
  )
  const key = who + '/question/' + workId
  const text = db.unsent[key] || ''
  const archive = () => {
    update((d) => {
      const x = d.personal.find((a) => a.id === workId && a.by === who)
      if (x) x.archived = !x.archived
    })
    setTab(selected?.archived ? 1 : 2)
    go('sessions')
  }
  const entries = selected?.entries
    .map((a, i) => ({ a, i, valid: a.files?.every((f) => available(db, f, who, a.versions?.[f])) ?? true }))
    .filter((x) => matches(x.a.text + (x.valid ? x.a.answer : '')))
  const ask = () => show({ type: 'newSession', id: workId, source: text })
  return (
    <PageView
      title={selected ? selected.title : t('会话', 'Sessions')}
      back={
        selected
          ? () => {
              go('sessions')
              setTab(selected.archived ? 2 : 1)
              setQ('')
            }
          : undefined
      }
      tools={
        selected ? (
          <>
            <IconButton label={t('重命名', 'Rename')} onClick={() => setName(selected.title)}>
              <Pencil size={16} />
            </IconButton>
            <button className="btn" onClick={archive}>
              {selected.archived ? <RotateCcw size={15} /> : <Archive size={15} />}
              {selected.archived ? t('恢复', 'Restore') : t('归档', 'Archive')}
            </button>
          </>
        ) : (
          <button className="btn primary" onClick={() => show({ type: 'newSession' })}>
            <Plus size={16} />
            {t('新建会话', 'New session')}
          </button>
        )
      }
    >
      {selected ? (
        <div className="personal-detail">
          <div className="line-between wrap">
            <span className="private-note">
              <LockKeyhole size={14} />
              {t('个人问答 · 仅本人可见', 'Personal session · Private')}
            </span>
            <SearchBox value={q} set={setQ} placeholder={t('在会话中搜索', 'Find a turn')} />
          </div>
          {rename !== undefined && (
            <div className="inline-field">
              <input value={rename} maxLength={55} onChange={(e) => setName(e.target.value)} />
              <button
                className="link"
                disabled={!rename.trim()}
                onClick={() => {
                  update((d) => {
                    const s = d.personal.find((x) => x.id === selected.id && x.by === who)
                    if (s) s.title = rename.trim()
                  })
                  setName(undefined)
                }}
              >
                {t('保存', 'Save')}
              </button>
              <button className="link" onClick={() => setName(undefined)}>
                {t('取消', 'Cancel')}
              </button>
            </div>
          )}
          {entries?.map(({ a, i, valid }) => (
            <article key={i} className="turn">
              <div className="line-between">
                <small>
                  #{i + 1} · {day(a.time, t)} {stamp(a.time)}
                </small>
              </div>
              <div className="intention">{a.text}</div>
              <div className="agent-line">
                <img src="./argo.svg" width={24} alt="" /> Argo
              </div>
              {valid ? (
                <>
                  <p>{a.answer}</p>
                  <details className="evidence-check">
                    <summary>
                      {t('工作区资料', 'Workspace files')} · {a.files?.length ?? 0}
                    </summary>
                    <SourceHistory
                      sources={a.versions ?? {}}
                      earlier={selected.entries.slice(0, i).map((x) => x.versions ?? {})}
                    />
                  </details>
                  <div className="control-bank">
                    <IconButton label={t('复制回答', 'Copy answer')} onClick={() => copyText(a.answer, app)}>
                      <Copy size={16} />
                    </IconButton>
                    <button
                      className="btn"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={(e) => {
                        const s = window.getSelection()
                        show({
                          type: 'excerpt',
                          mode: 'turn',
                          id: selected.id,
                          v: i,
                          source:
                            s?.anchorNode &&
                            s?.focusNode &&
                            e.currentTarget.closest('article')?.contains(s.anchorNode) &&
                            e.currentTarget.closest('article')?.contains(s.focusNode)
                              ? s.toString().trim()
                              : '',
                        })
                      }}
                    >
                      <ListChecks size={15} />
                      {t('仅此轮转为事项', 'Share this turn')}
                    </button>
                    <button className="btn" onClick={() => plan({ prompt: a.text, files: a.files })}>
                      <FileSearch size={15} />
                      {t('匹配平台', 'Find platforms')}
                    </button>
                  </div>
                </>
              ) : (
                <p className="error">{t('引用已受限，回答已隐藏。', 'Source restricted. Answer hidden.')}</p>
              )}
            </article>
          ))}
          {!entries?.length && <Blank title={t('未匹配到轮次', 'No matching turns')} />}
          {!selected.archived && (
            <div className="follow-input">
              <IconButton label={t('选择来源', 'Select files')} onClick={ask}>
                <Paperclip size={17} />
              </IconButton>
              <input
                placeholder={t('继续提问…', 'Ask a follow-up…')}
                value={text}
                onChange={(e) =>
                  update((d) => {
                    d.unsent[key] = e.target.value
                  })
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && text.trim() && !e.nativeEvent.isComposing) ask()
                }}
              />
              <button aria-label={t('核对处理范围', 'Check scope')} disabled={!text.trim()} onClick={ask}>
                <ArrowUp size={16} />
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="filters">
            <Tabs
              labels={[t('任务执行', 'Task runs'), t('个人问答', 'Private'), t('归档', 'Archived')]}
              active={tab}
              onChange={setTab}
            />
            <SearchBox
              placeholder={t('搜索标题、会话号或正文', 'Find sessions or text')}
              value={q}
              set={setQ}
            />
          </div>
          {tab === 0 ? (
            <>
              <div className="block-title">
                <h2>{t('我的执行记录', 'My task sessions')}</h2>
                <small>{t('仅经办人可见', 'Assignee only')}</small>
              </div>
              <div className="session-table">
                {tasks.map((a) => (
                  <button key={a.id} onClick={() => show({ type: 'session', id: a.id })}>
                    <div className="flag">
                      <Clock3 size={18} />
                    </div>
                    <div>
                      <strong>{a.title}</strong>
                      <small>
                        {a.session} · {a.id} · {a.versions.length}{' '}
                        {t('份交付', a.versions.length === 1 ? 'delivery' : 'deliveries')}
                      </small>
                    </div>
                    <State stage={a.stage} />
                    <ChevronRight size={17} />
                  </button>
                ))}
              </div>
              {!tasks.length && (
                <Blank
                  title={t('没有可查看的执行记录', 'No matching task sessions')}
                  icon={<History size={24} />}
                />
              )}
              <div className="notice subtle">
                <LockKeyhole size={15} />
                {t(
                  '这里显示本人经办的团队任务。平台调度的过程与结果保存在执行全景。',
                  'Your assigned work appears here. Platform runs and results are in Live runs.',
                )}
                <button className="link" onClick={() => go('panorama')}>
                  {t('打开全景', 'Open runs')}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="dense-list">
                {personal.map((s) => (
                  <button
                    className="menu-line padded"
                    key={s.id}
                    onClick={() => {
                      go('sessions', s.id)
                      setQ('')
                    }}
                  >
                    <Avatar id="argo" size={31} />
                    <span className="work-label">
                      <b className="cut">{s.title}</b>
                      <small>
                        {s.entries.length} {t('轮', s.entries.length === 1 ? 'turn' : 'turns')}
                      </small>
                    </span>
                    <span className="gap-fill" />
                    <ChevronRight size={16} />
                  </button>
                ))}
              </div>
              {!personal.length && (
                <Blank
                  title={t('没有匹配的个人会话', 'No matching personal sessions')}
                  icon={<Search size={24} />}
                />
              )}
            </>
          )}
        </>
      )}
    </PageView>
  )
}
