import { useEffect, useState, useMemo } from 'react'
import { previewKey, lineStarts, holdPreview } from './previews'
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  Download,
  FolderClosed,
  History,
  Import,
  Link,
  LockKeyhole,
  RotateCcw,
  Shield,
  Star,
  Trash2,
  Upload,
} from 'lucide-react'
import { localLink, useApp } from './app'
import type { Dialog } from './app'
import { canReadDoc, day, person, stamp, uid } from './model'
import type { FileRef } from './model'
import { canSeeVersion, fileAt, updateSource } from './policy'
import { event } from './studio'
import { Blank, FileIcon, IconButton, Modal, Section, Tabs, Toggle, State } from './ui'
import { groupList, personalGroups, PinnedFile, PinnedRow, fixedFiles, Organize } from './Collections'
import { PageView } from './Work'
import { SearchBox } from './Panels'
import { copyText, download } from './Execution'
export function Library() {
  const { db, who, works, t, show, update, view, workId } = useApp()
  const [tab, setTab] = useState(0),
    [query, setQuery] = useState(''),
    [history, setHistory] = useState(false),
    [group, setGroup] = useState(''),
    [kind, setKind] = useState('')
  useEffect(() => {
    if (workId) {
      const [id, v] = workId.split('~')
      show({ type: 'file', id, v: v ? Number(v) : undefined })
    }
  }, [workId, show])
  const key = who + '/star/'
  const matches = (s: string) => s.toLowerCase().includes(query.trim().toLowerCase())
  const groups = groupList(db, who)
  const pinned =
    tab !== 3
      ? []
      : fixedFiles(db, who).filter(
          ({ file: f }) =>
            (!group || personalGroups(f, who).includes(group)) &&
            (!kind || kind === f.type) &&
            matches(f.name + ' ' + f.body),
        )
  useEffect(() => {
    if (group && !groups.includes(group)) setGroup('')
  }, [group, groups])
  const docs = db.docs
    .filter(
      (f) =>
        (tab === 4 ? f.removed && (f.owner ?? 'lin') === who : canReadDoc(db, f, who)) &&
        (!group || personalGroups(f, who).includes(group)) &&
        (!kind || f.type === kind) &&
        (tab !== 3 || db.pins[key + f.id]) &&
        matches(f.name + ' ' + f.body + ' ' + personalGroups(f, who).join(' ')),
    )
    .sort((a, b) => Number(!!db.pins[key + b.id]) - Number(!!db.pins[key + a.id]))
  const items = works
    .flatMap((w) =>
      w.tasks.flatMap((a) =>
        a.versions
          .filter(
            (v) =>
              (history || a.versions.length === v.v) &&
              canSeeVersion(db, a, who, v) &&
              matches(a.title + ' ' + a.id + ' ' + v.text + ' ' + w.title),
          )
          .map((v) => ({ a, v, w })),
      ),
    )
    .sort((a, b) => b.v.created - a.v.created)
  const star = (id: string) =>
    update((d) => {
      d.pins[key + id] = !d.pins[key + id]
    })
  const unavailable = db.docs.filter(
    (f) => (f.restricted?.includes(who) || (f.versionAccess?.[who] && !canReadDoc(db, f, who))) && !f.removed,
  )
  return (
    <PageView
      title={t('资料库', 'Library')}
      tools={
        <button className="btn primary" onClick={() => show({ type: 'intake' })}>
          <Upload size={16} />
          {t('导入资料', 'Import files')}
        </button>
      }
    >
      <div className="filters">
        <Tabs
          active={tab}
          onChange={setTab}
          labels={[
            t('全部', 'All'),
            t('项目资料', 'Sources'),
            t('交付', 'Deliverables'),
            t('收藏', 'Starred'),
            t('回收站', 'Trash'),
          ]}
        />
        <SearchBox
          value={query}
          set={setQuery}
          placeholder={t('查找文件名、正文或任务', 'Find names, text or a task')}
        />
      </div>
      {workId && (
        <button
          className="btn"
          onClick={() =>
            show({ type: 'file', id: workId.split('~')[0], v: Number(workId.split('~')[1]) || undefined })
          }
        >
          <Link size={15} />
          {t('打开链接中的版本', 'Open linked version')}
        </button>
      )}
      {tab !== 2 && (
        <>
          <div className="block-title wrap">
            <h2>
              {tab === 4
                ? t('已移除', 'Removed')
                : tab === 3
                  ? t('我的收藏', 'My favorites')
                  : t('资料与快照', 'Sources & snapshots')}{' '}
              <small>{docs.length + pinned.length}</small>
            </h2>
            <div className="control-bank">
              <select
                aria-label={t('按分组筛选', 'Filter by group')}
                value={group}
                onChange={(e) => setGroup(e.target.value)}
              >
                <option value="">{t('全部分组', 'All groups')}</option>
                {groups.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
              <select
                aria-label={t('文件类型', 'File type')}
                value={kind}
                onChange={(e) => setKind(e.target.value)}
              >
                <option value="">{t('全部类型', 'All types')}</option>
                <option value="pdf">PDF</option>
                <option value="sheet">{t('表格', 'Tables')}</option>
                <option value="doc">{t('文档', 'Documents')}</option>
                <option value="text">{t('文本', 'Text')}</option>
              </select>
            </div>
          </div>
          <div className="dense-list">
            {pinned.map((x) => (
              <PinnedRow key={x.key} file={x.file} latest={x.latest} />
            ))}
            {docs.map((f) => (
              <div className="run-row-item" key={f.id}>
                <button className="run-group" onClick={() => show({ type: 'file', id: f.id })}>
                  <FileIcon kind={f.type} />
                  <span className="work-label">
                    <b className="cut">
                      {f.name} <span className="version">v{f.v}</span>
                    </b>
                    <small className="cut">
                      {query && f.body.includes(query)
                        ? f.body.split('\n').find((l) => l.includes(query))
                        : (personalGroups(f, who).join(' / ') || t('未分组', 'Ungrouped')) +
                          ' · ' +
                          f.size +
                          ' · ' +
                          (f.owner ? person(f.owner).name : t('项目共享', 'Project'))}
                    </small>
                  </span>
                  <small className="doc-usage">
                    {works.filter((w) => w.tasks.some((a) => a.files.includes(f.id))).length}{' '}
                    {t('个关联事项', 'work items')}
                  </small>
                </button>
                {tab !== 4 ? (
                  <IconButton
                    label={db.pins[key + f.id] ? t('取消收藏', 'Unstar') : t('收藏', 'Star')}
                    onClick={() => star(f.id)}
                  >
                    <Star
                      size={16}
                      className={db.pins[key + f.id] ? 'orange' : ''}
                      fill={db.pins[key + f.id] ? 'currentColor' : 'none'}
                    />
                  </IconButton>
                ) : (
                  <button
                    className="link"
                    onClick={() =>
                      update((d) => {
                        const x = d.docs.find((x) => x.id === f.id)
                        if (x && (x.owner ?? 'lin') === who) {
                          x.removed = false
                          event(d, who, '恢复资料', 'Restored source', x.id)
                        }
                      })
                    }
                  >
                    <RotateCcw size={14} />
                    {t('恢复', 'Restore')}
                  </button>
                )}
                <IconButton
                  label={t('资料详情', 'File details')}
                  onClick={() => show({ type: 'file', id: f.id })}
                >
                  <ChevronRight size={16} />
                </IconButton>
              </div>
            ))}
          </div>
          {!docs.length && !pinned.length && (
            <Blank
              title={
                tab === 4 ? t('回收站为空', 'Trash is empty') : t('暂无符合条件的资料', 'No matching sources')
              }
              sub={t('检查筛选条件，或导入一份文本。', 'Check filters or import a file.')}
            />
          )}
          {tab === 0 && unavailable.length > 0 && (
            <Section title={t('需要访问权限', 'Access needed')}>
              {unavailable.map((f, i) => (
                <button
                  key={f.id}
                  className="menu-line"
                  onClick={() => show({ type: 'permission', id: f.id })}
                >
                  <LockKeyhole size={15} />
                  {t('受限资料', 'Restricted source')} {i + 1}
                  <span className="gap-fill" />
                  {t('申请访问', 'Request access')}
                </button>
              ))}
            </Section>
          )}
        </>
      )}
      {(tab === 0 || tab === 2) && (
        <>
          <div className="block-title wrap">
            <h2>
              {t('任务交付', 'Deliverables')} <small>{items.length}</small>
            </h2>
            <button className={'btn ' + (history ? 'primary-soft' : '')} onClick={() => setHistory(!history)}>
              {history ? <Check size={15} /> : <History size={15} />}
              {t('包含历史版本', 'Include history')}
            </button>
          </div>
          <div className="library-table">
            {items.map(({ a, w, v }) => (
              <button className="deliverable" key={a.id + v.v} onClick={() => view(a, v.v)}>
                <FileIcon kind="doc" />
                <div>
                  <strong className="cut">
                    {a.title} <span className="version">v{v.v}</span>
                  </strong>
                  <small className="cut">
                    {w.title} · {a.id} · {person(v.author || a.by).name}
                  </small>
                </div>
                <small>
                  {day(v.created, t)} {stamp(v.created)}
                </small>
                {v.v === a.versions.length ? (
                  <State stage={a.stage} />
                ) : (
                  <small>{t('历史版本', 'Previous')}</small>
                )}
                <ChevronRight size={17} />
              </button>
            ))}
          </div>
          {!items.length && <Blank title={t('没有匹配的交付', 'No matching deliverables')} />}
        </>
      )}
    </PageView>
  )
}
export function Intake({ dialog }: { dialog: Dialog }) {
  const { t, db, who, pop, update, show } = useApp()
  const f = db.docs.find((f) => f.id === dialog.id && (f.owner ?? 'lin') === who)
  const [name, setName] = useState(f?.name ?? '')
  const [text, setText] = useState('')
  const [fileName, setFileName] = useState('')
  const [base] = useState(f?.v)
  const [error, setError] = useState('')
  const [phase, setPhase] = useState(0)
  const [agreed, setAgree] = useState(false)
  const [project, setProject] = useState(false)
  const oversized = new TextEncoder().encode(text).length > 64000
  const valid = !oversized && text.trim() && name.trim() && !text.includes('\u0000') && text !== f?.body
  const submit = () => {
    const id = f?.id || uid()
    const ok = update((d) => {
      if (f) return updateSource(d, who, id, base!, text)
      const file: FileRef = {
        id,
        v: 1,
        name: name.trim(),
        type: 'text',
        body: text,
        size: new TextEncoder().encode(text).length + ' B',
        owner: who,
        origin: fileName,
        created: Date.now(),
      }
      if (project) file.readers = d.studio.spaces.find((s) => s.id === d.studio.active)?.members.slice()
      d.docs.unshift(file)
      if (dialog.mode === 'goal') {
        const key = who + '/sources',
          config = JSON.parse(d.unsent[key] || '{}')
        config.files = [...(config.files ?? []), id]
        d.unsent[key] = JSON.stringify(config)
      }
      event(d, who, '导入快照', 'Imported snapshot', id)
    })
    if (ok) {
      pop()
      if (!f && dialog.mode !== 'goal') show({ type: 'file', id })
    } else setError(t('版本或权限已变化，请关闭后重新检查。', 'Version or access changed. Close and review.'))
  }
  const read = async (file?: File) => {
    if (!file) return
    setError('')
    setText('')
    setFileName('')
    if (!f) setName('')
    if (file.size > 64000 || !/[.](txt|md|csv|json)$/i.test(file.name)) {
      setError(
        t('可导入 64 KB 以内的 TXT、Markdown、CSV 或 JSON。', 'Use TXT, Markdown, CSV or JSON up to 64 KB.'),
      )
      return
    }
    setPhase(1)
    try {
      const body = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      if (!body.trim() || body.includes('\u0000')) throw Error()
      if (!f) setName(file.name.slice(0, 110))
      setFileName(file.name)
      setText(body)
    } catch {
      setError(t('未提取到有效文本。请重新选择 UTF-8 文件。', 'No valid text. Choose a UTF-8 file.'))
    } finally {
      setPhase(0)
    }
  }
  useEffect(() => {
    if (dialog.file) void read(dialog.file)
  }, [dialog.file])
  return (
    <Modal
      title={
        phase === 2
          ? t('确认导入范围', 'Confirm import scope')
          : f
            ? t('检查来源变化', 'Check for changes')
            : t('导入资料', 'Import files')
      }
      onBack={phase === 2 ? () => setPhase(0) : undefined}
      footer={
        <>
          <button className="btn" onClick={pop}>
            {t('取消', 'Cancel')}
          </button>
          <button
            className="btn primary"
            disabled={!valid || phase === 1 || (phase === 2 && !agreed)}
            onClick={() => (phase === 2 ? submit() : setPhase(2))}
          >
            {phase === 2
              ? f
                ? t('确认更新', 'Update')
                : t('确认导入', 'Import')
              : t('预览导入', 'Preview import')}
          </button>
        </>
      }
    >
      {phase === 2 ? (
        <>
          <h3>
            {name} · v{(base || 0) + 1}
          </h3>
          {f && (
            <>
              <small>{t('原版本', 'Previous')}</small>
              <div className="snapshot">{f.body}</div>
            </>
          )}
          <div className="snapshot">{text}</div>
          {!f && (
            <Toggle
              value={project}
              onClick={() => {
                setProject(!project)
                setAgree(false)
              }}
            >
              {t('允许当前项目成员查看', 'Share with current project members')}
            </Toggle>
          )}
          <Toggle value={agreed} onClick={() => setAgree(!agreed)}>
            {f
              ? t(
                  '保留旧版本，新版本供下次运行使用。',
                  'Keep previous versions. Use the update for future runs.',
                )
              : t(
                  '确认保存这份文本快照，不持续读取原文件。',
                  'Save this snapshot without continuous file access.',
                )}
          </Toggle>
        </>
      ) : (
        <>
          <label className="file-drop">
            <Import size={24} />
            <b>{phase === 1 ? t('提取正文中…', 'Extracting…') : t('从本机选择文件', 'Choose a file')}</b>
            <small>TXT · MD · CSV · JSON ≤ 64 KB</small>
            <input
              disabled={phase === 1}
              type="file"
              accept=".txt,.md,.csv,.json"
              onChange={(e) => {
                read(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </label>
          <label className="form-group">
            {t('文件名', 'Name')}
            <input
              maxLength={110}
              disabled={!!f}
              placeholder="notes.md"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="form-group">
            {t('正文', 'Text')}
            <textarea
              rows={6}
              value={text}
              maxLength={64000}
              placeholder={t('或直接粘贴非敏感文本…', 'Or paste non-sensitive text…')}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          {oversized && (
            <p className="error">
              {t('正文超过 64 KB，请缩短后再导入。', 'Text exceeds 64 KB. Shorten it before import.')}
            </p>
          )}
          {text.includes('\u0000') && (
            <p className="error">{t('不支持二进制内容。', 'Binary content is not supported.')}</p>
          )}
          {f && text === f.body && (
            <p className="hint">{t('与当前版本一致，无需更新。', 'No changes detected.')}</p>
          )}
          {!f && db.docs.some((a) => a.name === name && canReadDoc(db, a, who)) && (
            <p className="hint">
              {t('同名资料将作为独立快照保存。', 'A new snapshot will be created without replacing files.')}
            </p>
          )}
        </>
      )}
      {error && <p className="error">{error}</p>}
    </Modal>
  )
}

export function DocumentView({ dialog }: { dialog: Dialog }) {
  const app = useApp()
  const { db, t, who, pop, works, show, showWork, update, plan } = app
  const [tab, setTab] = useState(0),
    [q, setQ] = useState(dialog.source ?? ''),
    [v, setV] = useState<number | undefined>(dialog.v)
  const [remove, setRemove] = useState(false)
  const file = db.docs.find((f) => f.id === dialog.id)
  const manager = (file?.owner ?? 'lin') === who
  if (!file || !canReadDoc(db, file, who, v))
    return (
      <Modal title={t('资料不可用', 'File unavailable')}>
        <Blank
          title={
            file?.removed ? t('此资料已移除', 'This file was removed') : t('你没有访问权限', 'Access needed')
          }
          icon={<LockKeyhole size={24} />}
        >
          {file && !file.removed && (
            <button className="btn" onClick={() => show({ type: 'permission', id: file.id, v })}>
              {t('申请访问', 'Request access')}
            </button>
          )}
          {manager && file?.removed && (
            <button
              className="btn"
              onClick={() =>
                update((d) => {
                  const x = d.docs.find((f) => f.id === file.id)
                  if (x) x.removed = false
                })
              }
            >
              <RotateCcw size={15} />
              {t('恢复资料', 'Restore file')}
            </button>
          )}
        </Blank>
      </Modal>
    )
  const { id } = file,
    f = fileAt(file, v)
  const used = works.filter((w) =>
    w.tasks.some((a) => a.files.includes(id) || a.versions.some((v) => v.sources?.[id])),
  )
  const link = localLink(app.space.id, 'library/' + id + '~' + (v || file.v), app.org)
  if (!f)
    return (
      <Modal title={t('历史版本不可用', 'Version unavailable')}>
        <button className="link" onClick={() => setV(file.v)}>
          {t('打开当前版本', 'Open current version')}
        </button>
      </Modal>
    )
  if (remove)
    return (
      <Modal
        mini
        title={t('移到回收站？', 'Move to trash?')}
        onBack={() => setRemove(false)}
        onClose={() => setRemove(false)}
        footer={
          <>
            <button className="btn" onClick={() => setRemove(false)}>
              {t('取消', 'Cancel')}
            </button>
            <button
              className="btn danger"
              onClick={() => {
                update((d) => {
                  const x = d.docs.find((x) => x.id === id)
                  if (!x || (x.owner ?? 'lin') !== who) return false
                  x.removed = true
                  event(d, who, '移除资料', 'Moved to trash', id)
                })
                pop()
              }}
            >
              {t('移到回收站', 'Move to trash')}
            </button>
          </>
        }
      >
        <p>{file.name}</p>
        <p className="hint">
          {t(
            '引用该资料的任务将无法继续处理或验收。可以在资料库的回收站恢复。',
            'Tasks using this file will be blocked until it is restored from Trash.',
          )}
        </p>
        {used.map((w) => (
          <p key={w.id}>{w.title}</p>
        ))}
        {db.studio.schedules
          .filter((s) => s.owner === who && s.enabled && s.files?.includes(id))
          .map((s) => (
            <p key={s.id}>
              {t('将暂停计划', 'Will pause')} · {s.title}
            </p>
          ))}
      </Modal>
    )
  return (
    <Modal
      title={t('资料详情', 'File details')}
      wide
      footer={
        <>
          <button className="btn" onClick={() => download(f.name + '.txt', f.body)}>
            <Download size={15} />
            {t('导出文本', 'Text')}
          </button>
          <button className="btn" onClick={() => copyText(link, app)}>
            <Link size={15} />
            {t('复制内部链接', 'Copy link')}
          </button>
          <button
            className="btn primary"
            disabled={f.v !== file.v}
            onClick={() =>
              plan({
                prompt: t('梳理这份资料中的重点和待确认项。', 'Summarize the key points and open questions.'),
                files: [f.id],
                tools: [],
                title: f.name + ' · ' + t('摘要', 'Brief'),
              })
            }
          >
            {t('交给 Argo', 'Use with Argo')}
            <ArrowRight size={14} />
          </button>
        </>
      }
    >
      <div className="file-heading">
        <FileIcon kind={f.type} />
        <h2>{file.name}</h2>
        <span className="version">v{f.v}</span>
      </div>
      <div className="line-between wrap">
        <Tabs
          active={tab}
          onChange={setTab}
          labels={[t('正文', 'Text'), t('版本', 'Versions'), t('使用记录', 'Usage'), t('管理', 'Manage')]}
        />
        <PinnedFile file={f} />
      </div>
      {tab === 0 && (
        <>
          {f.v !== file.v && (
            <div className="notice">
              {t('这是引用时的版本。', 'This is the cited version.')}
              <button className="link" onClick={() => setTab(1)}>
                {t('查看最新', 'Latest')} v{file.v}
              </button>
            </div>
          )}
          <SearchBox placeholder={t('在正文中定位', 'Find in text')} value={q} set={setQ} />
          <TextPreview
            key={f.v + '-' + q}
            id={id}
            version={f.v}
            body={f.body}
            query={q}
            sheet={file.type === 'sheet'}
          />
          <p className="private-note">
            <LockKeyhole size={15} />
            {t(
              '内部链接仅定位到这一版本，收件人仍需访问权限。',
              'Links identify the exact local version. Access is still required.',
            )}
          </p>
        </>
      )}
      {tab === 1 && (
        <>
          {[file, ...(file.versions ?? [])]
            .filter((version) => canReadDoc(db, file, who, version.v))
            .map((version) => (
              <button
                key={version.v}
                className="menu-line"
                onClick={() => {
                  setV(version.v)
                  setTab(0)
                }}
              >
                <History size={16} />v{version.v} {file.v === version.v ? t(' · 最新', ' · Latest') : ''}
                <small>{version.size}</small>
                <span className="gap-fill" />
                {version.v === f.v && <Check size={15} />}
                <ChevronRight size={16} />
              </button>
            ))}
          {file.versions?.length &&
          canReadDoc(db, file, who, file.versions[0].v) &&
          canReadDoc(db, file, who, file.v) ? (
            <div className="comparison split">
              <div className="reading">
                <h4>v{file.versions[0].v}</h4>
                <p>{file.versions[0].body}</p>
              </div>
              <div className="reading primary-read">
                <h4>v{file.v}</h4>
                <p>{file.body}</p>
              </div>
            </div>
          ) : null}
          {manager && (
            <button className="btn" onClick={() => show({ type: 'intake', id })}>
              <Upload size={15} />
              {t('检查来源变化', 'Check for changes')}
            </button>
          )}
        </>
      )}
      {tab === 2 && (
        <>
          {used.map((w) => (
            <div key={w.id}>
              <button className="menu-line" onClick={() => showWork(w.id)}>
                <FolderClosed size={16} />
                {w.id} · {w.title}
                <ArrowUpRight size={14} />
              </button>
              {w.tasks
                .filter((a) => a.files.includes(id))
                .map((a) => (
                  <p className="hint" key={a.id}>
                    {a.title} ·{' '}
                    {a.versions
                      .map((v) => 'v' + v.v + ' → ' + t('资料', 'Source') + ' v' + (v.sources?.[id] || '–'))
                      .join(' / ')}
                  </p>
                ))}
            </div>
          ))}
          {db.studio.runs
            .filter((r) => r.who === who && r.files.includes(id))
            .map((r) => (
              <button className="menu-line" key={r.id} onClick={() => app.go('run', r.id)}>
                {r.title}
                <ArrowUpRight size={14} />
              </button>
            ))}
          {!used.length && (
            <p className="hint">{t('当前没有可见的关联事项。', 'No linked work items visible.')}</p>
          )}
        </>
      )}
      {tab === 3 && (
        <>
          <dl className="confirm-table">
            <dt>{t('负责人', 'Owner')}</dt>
            <dd>{person(file.owner ?? 'lin').name}</dd>
            <dt>{t('分组', 'Group')}</dt>
            <dd>{personalGroups(file, who).join(' / ') || t('未分组', 'None')}</dd>
            <dt>{t('本机来源', 'Local source')}</dt>
            <dd>{file.origin || t('站内文本快照', 'Workspace snapshot')}</dd>
          </dl>
          <Organize file={f} />
          {manager && (
            <>
              <button className="menu-line" onClick={() => show({ type: 'handoff', id, mode: 'file' })}>
                <ArrowRight size={16} />
                {t('移交资料', 'Transfer ownership')}
              </button>
            </>
          )}
          <button className="menu-line" onClick={() => show({ type: 'permission', id, v: f.v })}>
            <Shield size={16} />
            {t('访问权限', 'Access')}
          </button>
          {manager && (
            <button className="menu-line danger-link" onClick={() => setRemove(true)}>
              <Trash2 size={16} />
              {t('移到回收站', 'Move to trash')}
            </button>
          )}
        </>
      )}
    </Modal>
  )
}

function TextPreview({
  id,
  version,
  body,
  query,
  sheet,
}: {
  id: string
  version: number
  body: string
  query: string
  sheet: boolean
}) {
  const { org, space, who, t } = useApp()
  const key = previewKey(org.id, who, space.id, id, version)
  const starts = useMemo(() => lineStarts(key, body), [key, body])
  useEffect(() => holdPreview(key, org.id, who, starts), [key, org.id, who, starts])
  const [limit, more] = useState(120)
  const q = query.trim()
  const find = q ? new RegExp('(' + q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'iu') : null
  const rows: string[] = []
  for (let i = 0; i < starts.length && rows.length <= limit; i++) {
    const line = body.slice(starts[i], i + 1 < starts.length ? starts[i + 1] - 1 : body.length)
    if (!find || find.test(line)) rows.push(line)
  }
  const shown = rows.slice(0, limit)
  const tabular = sheet && !find && shown.some((l) => l.includes('\t'))
  return (
    <div className="paper">
      {tabular ? (
        <>
          {!shown[0]?.includes('\t') && <h3>{shown[0]}</h3>}
          <table>
            <tbody>
              {shown
                .filter((l) => l.includes('\t'))
                .map((l, i) => (
                  <tr key={i}>
                    {l.split('\t').map((v, n) => (
                      <td key={n}>{v}</td>
                    ))}
                  </tr>
                ))}
            </tbody>
          </table>
          {shown
            .slice(1)
            .filter((l) => !l.includes('\t'))
            .map((l, i) => (
              <p key={i}>{l}</p>
            ))}
        </>
      ) : shown.length ? (
        shown.map((line, i) => (
          <p key={i}>
            {find ? line.split(find).map((s, n) => (n % 2 ? <mark key={n}>{s}</mark> : s)) : line}
          </p>
        ))
      ) : (
        <Blank title={t('没有匹配段落', 'No matching passage')} />
      )}
      {rows.length > limit && (
        <button className="link" onClick={() => more((n) => n + 120)}>
          {t('显示更多段落', 'Show more passages')}
        </button>
      )}
    </div>
  )
}
