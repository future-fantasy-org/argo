import { TaskDisplay, TaskBoard, ExtraTaskButtons } from './TaskTools'
import { useEffect, useState } from 'react'
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  FilePenLine,
  FileText,
  Flag,
  FolderOpen,
  MessageCircle,
  Plus,
  RotateCcw,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { useApp } from './app'
import { activeTasks, canReadDoc, day, done, latest, logText, person, ready, stamp, verbs } from './model'
import type { Work } from './model'
import {
  Blank,
  FileButton,
  FileIcon,
  IconButton,
  Section,
  StageIcon,
  State,
  Tabs,
  User,
  WorkState,
} from './ui'
import { Requests } from './Team'
import { RunPill } from './Marks'
import { JobRow, SearchBox } from './Panels'
import { draftTitle } from './workflow'

export function PageView({
  title,
  children,
  tools,
  back,
}: {
  title: string
  children: ReactNode
  tools?: ReactNode
  back?: () => void
}) {
  const { t, backSearch } = useApp()
  return (
    <main className="workspace">
      <header className="page-head">
        {(backSearch || back) && (
          <IconButton
            label={backSearch ? t('返回搜索结果', 'Back to results') : t('返回', 'Back')}
            onClick={backSearch || back}
          >
            <ArrowLeft size={20} />
          </IconButton>
        )}
        <h1 className="cut">{title}</h1>
        <div className="head-tools">{tools}</div>
      </header>
      <div className="workspace-scroll scroll">
        <div className="page-inner">{children}</div>
      </div>
    </main>
  )
}
function NewWork() {
  const { t, draft, db, who } = useApp()
  return (
    <button className="btn primary" onClick={() => draft()}>
      {db.drafts[who] ? (
        <>
          <FilePenLine size={16} />
          {t('继续草稿', 'Resume draft')}
        </>
      ) : (
        <>
          <Plus size={17} />
          {t('新建事项', 'New work item')}
        </>
      )}
    </button>
  )
}
function Progress({ work }: { work: Work }) {
  return (
    <div className="progress">
      <span className="track">
        <i style={{ width: (done(work) / activeTasks(work).length) * 100 + '%' }} />
      </span>
      {done(work)}/{activeTasks(work).length}
    </div>
  )
}
function Recent({ work }: { work: Work }) {
  const { showWork, t } = useApp()
  return (
    <button onClick={() => showWork(work.id)} className="recent-work">
      <div className="recent-name">
        <span className="flag">
          <Flag size={19} />
        </span>
        <div className="cut">
          <strong className="cut">{work.title}</strong>
          <small>
            {work.id} · {t('负责人', 'Owner')} {person(work.owner).name}
          </small>
        </div>
      </div>
      <Progress work={work} />
      <WorkState w={work} />
      <ChevronRight size={17} />
    </button>
  )
}
export function Today() {
  const { t, who, jobs, go, showChat, works, db, act, show, incoming, attentionCount, attentionRuns, runs } =
    useApp()
  const live = runs.filter((r) => r.status === 'running' || r.status === 'queue')
  const current = new Date()
  const running = works.flatMap((w) => w.tasks).filter((a) => a.stage === 'run')
  const hour = current.getHours()
  const date = current.toLocaleDateString(t('zh-CN', 'en-US'), {
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  })
  const greeting =
    hour < 6
      ? t('夜深了', 'Hello')
      : hour < 12
        ? t('早上好', 'Good morning')
        : hour < 18
          ? t('下午好', 'Good afternoon')
          : t('晚上好', 'Good evening')
  const active = works.filter((w) => !w.archived)
  return (
    <PageView
      title={t('今天', 'Today')}
      tools={
        <>
          <button className="btn" onClick={() => showChat('argo')}>
            <MessageCircle size={16} />
            Argo {t('助手', 'Assistant')}
          </button>
          <NewWork />
        </>
      }
    >
      <div className="today-hero">
        <span>{date}</span>
        <h1>
          {greeting}
          {t('，', ', ')}
          {person(who).name}
        </h1>
        <p>
          {t(
            '你有 ' + attentionCount + ' 项待处理，' + (running.length + live.length) + ' 个任务正在执行。',
            attentionCount +
              ' action' +
              (attentionCount === 1 ? '' : 's') +
              ' needed · ' +
              (running.length + live.length) +
              ' running',
          )}
        </p>
      </div>
      <div className="today-grid">
        <div>
          <div className="block-title">
            <h2>
              {t('等我处理', 'Action needed')} <small>{attentionCount}</small>
            </h2>
            <button className="link" onClick={() => showChat('argo', { type: 'inbox' })}>
              {t('收件箱', 'Inbox')}
              <ChevronRight size={15} />
            </button>
          </div>
          <div className="box job-box">
            {incoming.length > 0 && <Requests items={incoming} />}
            {attentionRuns.map((r) => (
              <button key={r.id} className="task-line" onClick={() => go('run', r.id)}>
                <span className="cut">{r.title}</span>
                <RunPill s={r.status} />
                <ChevronRight size={16} />
              </button>
            ))}
            {jobs.map((a) => (
              <JobRow key={a.task?.id || a.w.id} job={a} />
            ))}
            {!attentionCount && (
              <Blank
                title={t('待处理已清空', 'All caught up')}
                icon={<CheckCircle2 size={27} />}
                sub={t('有新交付时，会在这里提醒你。', 'New requests will appear here.')}
              />
            )}
          </div>
          {running.length + live.length > 0 && (
            <>
              <div className="block-title">
                <h2>{t('执行中', 'Running')}</h2>
              </div>
              <div className="box">
                {live.map((r) => (
                  <button key={r.id} className="task-line" onClick={() => go('run', r.id)}>
                    <span className="cut">{r.title}</span>
                    <RunPill s={r.status} />
                    <ChevronRight size={16} />
                  </button>
                ))}
                {running.map((a) => (
                  <button key={a.id} className="task-line" onClick={() => act(a)}>
                    <StageIcon stage={a.stage} />
                    {a.title}
                    <ChevronRight size={16} />
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="block-title">
            <h2>{t('我参与的事项', 'My work items')}</h2>
            <button className="link" onClick={() => go('work')}>
              {t('查看全部', 'See all')}
              <ChevronRight size={15} />
            </button>
          </div>
          <div className="box">
            {active.slice(0, 5).map((w) => (
              <Recent key={w.id} work={w} />
            ))}
            {!active.length && (
              <Blank title={t('还没有事项', 'No work items yet')}>
                <NewWork />
              </Blank>
            )}
          </div>
        </div>
        <div>
          <div className="block-title">
            <h2>{t('最近资料', 'Recent files')}</h2>
            <button className="link" onClick={() => go('library')}>
              {t('资料库', 'Library')}
              <ChevronRight size={15} />
            </button>
          </div>
          <div className="box recent-files">
            {db.docs
              .filter((doc) => canReadDoc(db, doc, who))
              .slice(0, 3)
              .map((d) => (
                <FileButton key={d.id} id={d.id} detail />
              ))}
          </div>
          <div className="block-title">
            <h2>{t('执行会话', 'Task sessions')}</h2>
          </div>
          <div className="box">
            {active
              .flatMap((w) => w.tasks)
              .filter((a) => a.by === who && a.session)
              .slice(0, 4)
              .map((a) => (
                <button
                  className="recent-session"
                  key={a.id}
                  onClick={() => show({ type: 'session', id: a.id })}
                >
                  <Clock3 size={17} />
                  <span className="cut">{a.title}</span>
                  <small>{a.session}</small>
                </button>
              ))}
            <button className="recent-session link" onClick={() => go('sessions')}>
              {t('打开会话', 'Open sessions')}
              <ArrowRight size={14} />
            </button>
          </div>
        </div>
      </div>
    </PageView>
  )
}

function WorkList() {
  const { t, works, db, who, update, say, show } = useApp()
  const [saving, setSaving] = useState(false)
  const [name, setName] = useState('')
  const views = db.studio.views[who] ?? []
  const [filter, setFilter] = useState(0)
  const [role, setRole] = useState('')
  const [q, setQ] = useState('')
  const rows = works.filter((w) => {
    const ok =
      filter === 3
        ? w.archived
        : !w.archived && (filter === 0 || (filter === 1 ? !w.completed : !!w.completed))
    const scope =
      !role ||
      (role === 'owner' && w.owner === who) ||
      (role === 'by' && w.tasks.some((a) => a.by === who)) ||
      (role === 'review' && w.tasks.some((a) => a.reviewer === who))
    return (
      ok &&
      scope &&
      (w.id + w.title + w.tasks.map((a) => a.title + a.id).join(' '))
        .toLowerCase()
        .includes(q.trim().toLowerCase())
    )
  })
  const draft = db.drafts[who]
  return (
    <PageView
      title={t('事项', 'Work items')}
      tools={
        <>
          <button className="btn" onClick={() => show({ type: 'templates' })}>
            {t('工作模板', 'Templates')}
          </button>
          <NewWork />
        </>
      }
    >
      {draft && (
        <div className="saved-banner">
          <FilePenLine size={18} />
          <div>
            <small>{t('已保存的草稿', 'Saved draft')}</small>
            <strong>{draftTitle(draft) || t('未命名事项', 'Untitled')}</strong>
          </div>
          <NewWork />
        </div>
      )}
      <div className="filters">
        <Tabs
          labels={[t('全部', 'All'), t('未完成', 'Open'), t('已完成', 'Completed'), t('已归档', 'Archived')]}
          active={filter}
          onChange={setFilter}
        />
        <select
          value={role}
          aria-label={t('按角色筛选', 'Filter by role')}
          onChange={(e) => setRole(e.target.value)}
        >
          <option value="">{t('全部角色', 'All roles')}</option>
          <option value="owner">{t('我负责', 'I own')}</option>
          <option value="by">{t('我经办', 'Assigned to me')}</option>
          <option value="review">{t('我验收', 'I review')}</option>
        </select>
        <SearchBox placeholder={t('搜索事项或任务', 'Search work items or tasks')} value={q} set={setQ} />
      </div>
      <div className="control-bank private-filters">
        {views.map((v) => (
          <span className="source-chip" key={v.name}>
            <button
              className="cut"
              onClick={() => {
                setFilter(v.filter)
                setRole(v.role)
                setQ(v.q)
              }}
            >
              {v.name}
            </button>
            <button
              aria-label={t('移除视角', 'Remove view') + ' ' + v.name}
              onClick={() =>
                update((d) => {
                  d.studio.views[who] = views.filter((row) => row.name !== v.name)
                })
              }
            >
              ×
            </button>
          </span>
        ))}
        {saving ? (
          <div className="inline-field">
            <input
              maxLength={32}
              placeholder={t('私有视角名称', 'Private view name')}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <button
              className="link"
              disabled={!name.trim()}
              onClick={() => {
                update((d) => {
                  d.studio.views[who] = [
                    ...views.filter((v) => v.name !== name.trim()),
                    { name: name.trim(), q, filter, role },
                  ]
                })
                setName('')
                setSaving(false)
                say(t('已保存当前筛选', 'Saved filters'))
              }}
            >
              {t('保存', 'Save')}
            </button>
            <button className="link" onClick={() => setSaving(false)}>
              {t('取消', 'Cancel')}
            </button>
          </div>
        ) : (
          <button className="link" onClick={() => setSaving(true)}>
            <Plus size={14} />
            {t('保存私有视角', 'Save private view')}
          </button>
        )}
      </div>
      {rows.length > 0 ? (
        <div className="work-table">
          <div className="table-h">
            <span>{t('事项名称', 'Work item')}</span>
            <span>{t('验收进度', 'Approved')}</span>
            <span>{t('状态', 'Status')}</span>
          </div>
          {rows.map((w) => (
            <Recent work={w} key={w.id} />
          ))}
        </div>
      ) : (
        <Blank
          title={t('暂无匹配的事项', 'No matching work items')}
          sub={t('调整筛选条件，或创建一个新事项。', 'Change the filters or create a work item.')}
          icon={<FolderOpen size={30} />}
        />
      )}
    </PageView>
  )
}
function WorkDetail({ w }: { w: Work }) {
  const { t, who, go, openTask, openRelated, act, view, show } = useApp()
  const [tab, setTab] = useState(0)
  const [board, setBoard] = useState(false)
  const logs = w.tasks.flatMap((a) => a.history.map((l) => ({ a, l }))).sort((x, y) => y.l.time - x.l.time)
  const files = Array.from(new Set(w.tasks.flatMap((a) => a.files)))
  return (
    <PageView
      back={() => go('work')}
      title={w.id + ' · ' + w.title}
      tools={
        w.owner === who && ready(w) ? (
          w.completed ? (
            <>
              {!w.archived && (
                <button className="btn" onClick={() => show({ type: 'method', id: w.id, mode: 'work' })}>
                  {t('保存为工作模板', 'Save template')}
                </button>
              )}
              <button
                className="btn"
                onClick={() =>
                  show({ type: 'closeWork', id: w.id, mode: w.archived ? 'unarchive' : 'archive' })
                }
              >
                {w.archived ? (
                  <>
                    <ArchiveRestore size={16} />
                    {t('取消归档', 'Unarchive')}
                  </>
                ) : (
                  <>
                    <Archive size={16} />
                    {t('归档', 'Archive')}
                  </>
                )}
              </button>
            </>
          ) : (
            <button className="btn primary" onClick={() => show({ type: 'closeWork', id: w.id })}>
              <Check size={17} />
              {t('完成事项', 'Complete work item')}
            </button>
          )
        ) : null
      }
    >
      <div className="work-summary">
        <div className="flex">
          <Flag size={17} />
          {w.id}
          <WorkState w={w} />
        </div>
        <h1>{w.title}</h1>
        <div className="sub-info">
          {t('负责人', 'Owner')}
          <User id={w.owner} size={21} /> · {day(w.created, t)} {stamp(w.created)} · {t('已验收', 'Approved')}{' '}
          <Progress work={w} />
        </div>
      </div>
      <Tabs
        active={tab}
        onChange={setTab}
        labels={[
          t('概览', 'Overview'),
          t('任务', 'Tasks') + ' ' + w.tasks.length,
          t('交付', 'Deliverables'),
          t('动态', 'Activity'),
        ]}
      />
      {!tab && (
        <div className="work-brief">
          <h3>{t('工作要求', 'Requirements')}</h3>
          <p>{w.requirement}</p>
        </div>
      )}
      {tab <= 1 && <TaskDisplay w={w} board={board} set={setBoard} />}
      {tab <= 1 && board && <TaskBoard w={w} />}
      {tab <= 1 && !board && (
        <div className="detail-list">
          {w.tasks.map((a) => {
            const next =
              a.stage === 'review' && a.reviewer === who
                ? 'review'
                : a.by === who && (a.stage === 'revise' || a.stage === 'start')
                  ? a.stage
                  : null
            return (
              <div className="detail-task" key={a.id}>
                <div className="task-title">
                  <StageIcon stage={a.stage} size={19} />
                  <small>{a.id}</small>
                  <button onClick={() => openTask(a.id)}>
                    {a.title}
                    <ChevronRight size={16} />
                  </button>
                  <State stage={a.stage} />
                </div>
                <div className="sub-info">
                  {t('经办', 'Assignee')} <User id={a.by} size={21} />
                  <ArrowRight size={14} />
                  {t('验收', 'Reviewer')} <User id={a.reviewer} size={21} />
                  {a.reference && (
                    <span>
                      · {t('验收前核对 ', 'Check ')}
                      {a.reference}
                    </span>
                  )}
                </div>
                <div className="actions">
                  {next && (
                    <button className="btn primary-soft" onClick={() => act(a)}>
                      {verbs(t)[next]}
                    </button>
                  )}
                  {latest(a) && next !== 'review' && (
                    <button className="btn" onClick={() => view(a)}>
                      <FileText size={15} />
                      {t('查看交付', 'View deliverable')} v{a.versions.length}
                    </button>
                  )}
                  <button className="btn ghost" onClick={() => openRelated(w, a)}>
                    <MessageCircle size={15} />
                    {t('话题', 'Thread')}
                  </button>
                  <ExtraTaskButtons pair={{ w, task: a }} />
                  {a.stage === 'approved' && !w.archived && who === w.owner && (
                    <button className="btn ghost" onClick={() => show({ type: 'reopen', id: a.id })}>
                      <RotateCcw size={15} />
                      {t('重新打开', 'Reopen')}
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
      {!tab && files.length > 0 && (
        <Section title={t('相关资料', 'Sources')}>
          <div className="doc-list">
            {files.map((id) => (
              <FileButton detail id={id} key={id} />
            ))}
          </div>
        </Section>
      )}
      {tab === 2 && (
        <div className="detail-list">
          {w.tasks.flatMap((a) =>
            a.versions
              .slice()
              .reverse()
              .map((v) => (
                <button className="deliverable" key={a.id + '-' + v.v} onClick={() => view(a, v.v)}>
                  <FileIcon kind="doc" />
                  <div>
                    <strong>
                      {a.id} · {a.title} <span className="version">v{v.v}</span>
                    </strong>
                    <small>
                      {day(v.created, t)} {stamp(v.created)} · {person(a.by).name}
                    </small>
                  </div>
                  {latest(a) === v ? <State stage={a.stage} /> : <small>{t('历史版本', 'Previous')}</small>}
                  <ChevronRight size={17} />
                </button>
              )),
          )}
          {!w.tasks.some((a) => a.versions.length) && <Blank title={t('尚无交付', 'No deliverables yet')} />}
        </div>
      )}
      {tab === 3 && (
        <div className="run-list">
          {logs.map(({ a, l }, i) => (
            <div key={i} className="run-row">
              <Clock3 size={16} />
              <div>
                <b>
                  {a.title} · {logText(l, t)}
                </b>
                <small>
                  {day(l.time, t)} {stamp(l.time)}
                </small>
                {l.note && <p>{l.note}</p>}
              </div>
              <button className="link" onClick={() => openTask(a.id)}>
                {t('查看任务', 'View task')}
              </button>
            </div>
          ))}
        </div>
      )}
    </PageView>
  )
}
export function WorkPage() {
  const { works, workId, t, go, show } = useApp()
  const [key, id, version] = workId?.split('~') ?? []
  const w = works.find((a) => a.id === key)
  useEffect(() => {
    if (w?.tasks.some((a) => a.id === id) && version) show({ type: 'review', id, v: Number(version) })
  }, [id, version, key, show])
  return w ? (
    <WorkDetail w={w} key={w.id} />
  ) : workId ? (
    <PageView title={t('事项', 'Work items')} back={() => go('work')}>
      <Blank title={t('事项不存在或已无权访问', 'Work item unavailable')} />
    </PageView>
  ) : (
    <WorkList />
  )
}
