import { canSeeVersion } from './policy'
import { Preferences } from './Settings'
import { AdminDetail } from './Admin'
import { Excerpt } from './Excerpt'
import { ChannelDialog } from './Channels'
import { PersonalInput } from './Sessions'
import {
  OrganizationPicker,
  MemberAccess,
  MakeRequest,
  NewSpace,
  RequestDetail,
  ShareWork,
  Onboard,
} from './Team'
import { Comments, EditTask, InspectRun, VersionLink } from './TaskTools'
import { DocumentView, Intake } from './Files'
import { Connector, Tools, WritePreview } from './Platforms'
import type { Platform } from './studio'
import { ScheduleEditor } from './Automations'
import { EditPlan } from './Execution'
import { SaveMethod, PublishTemplate } from './Methods'
import { Quick, Templates } from './Home'
import { Activity } from './Shell'
import { DraftEditor } from './Draft'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  ChevronRight,
  FileText,
  Folder,
  Info,
  MessageCircle,
  Search,
} from 'lucide-react'
import { navTitles, useApp } from './app'
import type { Dialog } from './app'
import {
  canReadDoc,
  channel,
  activeChannels,
  activePeople,
  contactName,
  searchRoom,
  person,
  taskPair,
} from './model'
import { Avatar, Blank, FileIcon, Modal, Section, State, Tabs } from './ui'
import { SearchBox } from './Panels'
import { Closing, Reopening, Review, Revision } from './Actions'

function Profile({ id }: { id: string }) {
  const { t, who, showChat, pop, space, db, org } = useApp()
  const p = person(id)
  return (
    <Modal
      mini
      title={t('成员资料', 'Profile')}
      footer={
        <>
          <button className="btn" onClick={pop}>
            {t('关闭', 'Close')}
          </button>
          {who !== id && !db.studio.disabled.includes(id) && space.members.includes(id) && (
            <button className="btn primary" onClick={() => showChat(id)}>
              <MessageCircle size={16} />
              {t('发消息', 'Message')}
            </button>
          )}
        </>
      }
    >
      <div className="profile">
        <Avatar id={id} size={72} />
        <h2>{p.name}</h2>
        <p>
          {t(p.team, p.dept)} · {t(p.role, p.title)}
        </p>
      </div>
      <dl className="confirm-table">
        <dt>{t('企业', 'Organization')}</dt>
        <dd>{org.name}</dd>
        <dt>{t('项目空间', 'Workspace')}</dt>
        <dd>{space.name}</dd>
      </dl>
    </Modal>
  )
}
function Finder({
  local = false,
  initial = '',
  focus,
}: {
  local?: boolean
  initial?: string
  focus?: string
}) {
  const { t, who, db, showChat, show, works, showWork, openTask, go, runs, admin, rememberSearch } = useApp()
  const [value, setValue] = useState(initial)
  const [filter, setFilter] = useState(0)
  const results = useRef<HTMLDivElement>(null)
  const open = (id: string, action: () => void) => {
    action()
    if (!local) rememberSearch({ type: 'search', source: value, id })
  }
  useEffect(() => {
    if (focus)
      results.current
        ?.querySelector<HTMLElement>('[data-hit="' + CSS.escape(focus) + '"]')
        ?.scrollIntoView({ block: 'center' })
  }, [focus])
  const q = value.trim().toLowerCase()
  const matched = (s: string) => s.toLowerCase().includes(q)
  const contacts = [
    'argo',
    ...activePeople(db)
      .filter((p) => p.id !== who)
      .map((p) => p.id),
    ...activeChannels(db, who).map((c) => c.id),
  ]
  const rows = contacts.filter(
    (id) =>
      matched(contactName(id, t, db) + id) &&
      (filter === 0 || (filter === 1 && !channel(id, db)) || (filter === 2 && channel(id, db))),
  )
  const work = works.filter((w) => matched(w.title + w.id))
  const versions = (!local && q ? works : []).flatMap((w) =>
    w.tasks.flatMap((task) => {
      const results = task.versions
        .filter(
          (v) =>
            canSeeVersion(db, task, who, v) &&
            matched([w.id, task.id, 'v' + v.v, task.title, v.text, v.note].join(' ')),
        )
        .reverse()
      return results.length ? [{ w, task, results }] : []
    }),
  )
  const tasks = works
    .flatMap((w) => w.tasks)
    .filter((a) => matched(a.title + a.id) && !versions.some((m) => m.task === a))
  const actions = Object.entries(navTitles(t)).filter(
    ([id, label]) => id !== 'run' && (id !== 'admin' || admin) && matched(label + id),
  )
  const sessions = db.personal.filter(
    (s) =>
      s.by === who &&
      matched(
        s.title +
          s.entries
            .map(
              (a) =>
                a.text +
                (a.files?.some(
                  (id) => !db.docs.some((f) => f.id === id && canReadDoc(db, f, who, a.versions?.[id])),
                )
                  ? ''
                  : a.answer),
            )
            .join(' '),
      ),
  )
  const recent = runs.filter((r) => matched(r.prompt + r.title + r.id + r.tools.join(' ') + (r.output || '')))
  const files = db.docs.filter((d) => matched(d.name + d.body) && canReadDoc(db, d, who))
  const lines = contacts.flatMap((id) =>
    searchRoom(db, who, id, q)
      .filter((m) => m.body && (matched(m.body) || matched(m.alt || '')))
      .map((m) => ({ m, id })),
  )
  return (
    <Modal title={local ? t('新建对话', 'New chat') : t('全局搜索', 'Search everywhere')}>
      <SearchBox
        auto
        value={value}
        set={setValue}
        placeholder={
          local
            ? t('查找同事或频道', 'Find people or channels')
            : t('搜索任务、会话、资料、消息和功能', 'Find tasks, sessions, files or commands')
        }
      />
      {local && (
        <Tabs
          labels={[t('全部', 'All'), t('私信', 'DMs'), t('频道', 'Channels')]}
          active={filter}
          onChange={setFilter}
        />
      )}
      <div ref={results} className="search-results">
        {local && db.studio.rules.channels && filter !== 1 && (
          <button className="menu-line new-channel" onClick={() => show({ type: 'channel' })}>
            <ArrowRight size={15} />
            {t('新建受邀频道', 'Create private channel')}
          </button>
        )}
        {!local && !!actions.length && (
          <Section title={t('快捷操作', 'Shortcuts')}>
            <div className="control-bank">
              {actions.map(([id, name]) => (
                <button
                  key={id}
                  className="source-chip"
                  onClick={() => go(id as keyof ReturnType<typeof navTitles>)}
                >
                  {name}
                </button>
              ))}
            </div>
          </Section>
        )}
        {!local && !!recent.length && (
          <Section title={t('平台调度', 'Runs')}>
            {recent.slice(0, q ? 40 : 3).map((r) => (
              <button
                className={'menu-line ' + (focus === r.id ? 'found' : '')}
                key={r.id}
                data-hit={r.id}
                onClick={() => open(r.id, () => go('run', r.id))}
              >
                <FileText size={16} />
                {r.title}
              </button>
            ))}
          </Section>
        )}
        {!local && !!sessions.length && (
          <Section title={t('个人问答', 'Private sessions')}>
            {sessions.map((r) => (
              <button
                className={'menu-line ' + (focus === r.id ? 'found' : '')}
                key={r.id}
                data-hit={r.id}
                onClick={() => open(r.id, () => go('sessions', r.id))}
              >
                <MessageCircle size={16} />
                {r.title}
              </button>
            ))}
          </Section>
        )}
        {!local && (work.length > 0 || tasks.length > 0) && (
          <Section title={t('事项与任务', 'Work items and tasks')}>
            {work.map((w) => (
              <button
                key={w.id}
                className={'menu-line ' + (focus === w.id ? 'found' : '')}
                data-hit={w.id}
                onClick={() => open(w.id, () => showWork(w.id))}
              >
                <Folder size={17} />
                {w.id} · {w.title}
              </button>
            ))}
            {tasks.map((a) => (
              <button
                className={'menu-line ' + (focus === a.id ? 'found' : '')}
                key={a.id}
                data-hit={a.id}
                onClick={() => open(a.id, () => openTask(a.id, 'global'))}
              >
                <FileText size={17} />
                {a.id} · {a.title}
                <State stage={a.stage} />
              </button>
            ))}
          </Section>
        )}
        {versions.length > 0 && (
          <Section title={t('交付版本', 'Delivery versions')}>
            {versions.map(({ w, task, results }) => (
              <details key={task.id} className="hit-group">
                <summary>
                  <span className="cut">
                    {w.id} · {task.id} {task.title}
                  </span>
                  <span className="version">{results.length}</span>
                </summary>
                <button className="link" onClick={() => open(task.id, () => openTask(task.id, 'global'))}>
                  {t('查看任务', 'View task')}
                  <ChevronRight size={14} />
                </button>
                {results.map((v) => (
                  <button
                    className="menu-line"
                    data-hit={task.id + '-' + v.v}
                    key={v.v}
                    onClick={() => show({ type: 'review', id: task.id, v: v.v })}
                  >
                    <span className="version">v{v.v}</span>
                    <span className="cut">
                      {v.text.split(/\n|。/).find((s) => matched(s)) || v.text.split('\n')[0]}
                    </span>
                    <small>
                      {v.v !== task.versions.length
                        ? t('历史稿', 'Previous')
                        : v.approved
                          ? t('已验收', 'Approved')
                          : t('当前稿', 'Current')}
                    </small>
                  </button>
                ))}
              </details>
            ))}
          </Section>
        )}
        {!!rows.length && (
          <Section title={t('联系人与频道', 'People and channels')}>
            {rows.map((id) => (
              <button key={id} className="team-row" onClick={() => showChat(id)}>
                <Avatar id={id} size={33} />
                <div>
                  <strong>{contactName(id, t, db)}</strong>
                </div>
                <ChevronRight size={15} />
              </button>
            ))}
          </Section>
        )}
        {!local && !!files.length && (
          <Section title={t('资料库', 'Library')}>
            {files.map((f) => (
              <button
                key={f.id}
                className="menu-line"
                onClick={() => show({ type: 'file', id: f.id, source: !matched(f.name) ? value : '' })}
              >
                <FileIcon kind={f.type} small />
                {f.name}
              </button>
            ))}
          </Section>
        )}
        {!local && q && lines.length > 0 && (
          <Section title={t('消息', 'Messages')}>
            {lines.map(({ m, id }) => (
              <button
                key={m.id}
                className={'menu-line ' + (focus === m.id ? 'found' : '')}
                data-hit={m.id}
                onClick={() =>
                  open(m.id, () =>
                    showChat(
                      id,
                      m.thread
                        ? { type: 'thread', id: m.thread, origin: 'global', query: value, match: m.id }
                        : { type: 'find', origin: 'global', query: value, match: m.id },
                      m.thread || m.id,
                    ),
                  )
                }
              >
                <Avatar id={id} size={27} />
                <span className="cut">
                  {m.thread ? t('话题 · ', 'Thread · ') : ''}
                  {m.alt ? t(m.body, m.alt) : m.body}
                </span>
              </button>
            ))}
          </Section>
        )}
        {!rows.length &&
          (local ||
            (!work.length &&
              !tasks.length &&
              !versions.length &&
              !files.length &&
              !lines.length &&
              !actions.length &&
              !recent.length &&
              !sessions.length)) && (
            <Blank title={t('没有匹配结果', 'No results')} icon={<Search size={25} />} />
          )}
      </div>
    </Modal>
  )
}
function Help() {
  const { t, pop, show } = useApp()
  return (
    <Modal
      title={t('关于 Argo', 'About Argo')}
      footer={
        <>
          <button className="btn" onClick={pop}>
            {t('关闭', 'Close')}
          </button>
          <button className="btn primary" onClick={() => show({ type: 'settings', mode: 'runtime' })}>
            {t('配置 DSH 运行时', 'Configure DSH runtime')}
            <ArrowRight size={16} />
          </button>
        </>
      }
    >
      <div className="flex about">
        <img src="./argo.svg" width="45" alt="" />
        <div>
          <h2>Argo</h2>
          <p>{t('跨端 Super Agent 工作台', 'Cross-platform Super Agent workspace')}</p>
        </div>
      </div>
      <ol className="walk">
        <li>
          {t(
            '在「设置 → DSH 运行时与模型」中配置模型接口与密钥，即可在工作台直接发起任务。',
            'Configure your model endpoint and key in Settings → DSH Runtime & Model to run tasks.',
          )}
        </li>
        <li>
          {t(
            '在工作台 Main chat 或新建 Side chat 中输入任务，执行过程中的文件交付会在右侧画布预览。',
            'Start tasks in Main chat or a new Side chat; delivered files open in the right-hand canvas.',
          )}
        </li>
        <li>
          {t(
            '点击顶部星舟打开航海图，在航程与船舱中核对步骤、交付物并完成签收。',
            'Click the top Starboat button to open the Nautical Chart, inspect steps and files, and sign off.',
          )}
        </li>
      </ol>
      <p className="callout">
        <Info size={16} />
        {t(
          '本地数据仅保存在此浏览器中；连接本机或企业 DSH 运行时即可执行真实任务并落盘交付物。',
          'Local state is stored in this browser. Connect a local or enterprise DSH runtime to execute tasks and produce deliverables.',
        )}
      </p>
    </Modal>
  )
}
function DialogView({ d }: { d: Dialog }) {
  const { db, t, reset, pop, works } = useApp()
  const found = taskPair(db, d.id)
  const pair = found && works.some((w) => w.id === found.w.id) ? found : undefined
  const w = works.find((a) => a.id === d.id)
  switch (d.type) {
    case 'device':
    case 'audit':
    case 'policy':
      return <AdminDetail d={d} />
    case 'excerpt':
      return <Excerpt d={d} />
    case 'channel':
      return <ChannelDialog id={d.id} />
    case 'newSession':
      return <PersonalInput d={d} />
    case 'organization':
      return <OrganizationPicker />
    case 'space':
      return <NewSpace />
    case 'members':
      return <MemberAccess id={d.id!} />
    case 'join':
    case 'handoff':
    case 'permission':
    case 'source':
      return <MakeRequest d={d} />
    case 'request':
      return <RequestDetail id={d.id!} />
    case 'share':
      return <ShareWork id={d.id!} />
    case 'onboard':
      return <Onboard />
    case 'schedule':
      return <ScheduleEditor d={d} />
    case 'tools':
      return <Tools />
    case 'connector':
      return <Connector id={d.id as Platform} />
    case 'action':
      return <WritePreview id={d.id!} />
    case 'plan':
      return <EditPlan id={d.id!} />
    case 'publish':
      return <PublishTemplate id={d.id!} />
    case 'method':
      return <SaveMethod d={d} />
    case 'templates':
      return <Templates />
    case 'activity':
      return <Activity />
    case 'quick':
      return <Quick />
    case 'draft':
      return <DraftEditor dialog={d} />
    case 'settings':
      return <Preferences start={d.mode} />
    case 'help':
      return <Help />
    case 'search':
      return <Finder initial={d.source} focus={d.id} />
    case 'newChat':
      return <Finder local />
    case 'file':
      return <DocumentView dialog={d} />
    case 'intake':
      return <Intake dialog={d} />
    case 'profile':
      return <Profile id={d.id!} />
    case 'review':
      if (pair) return <Review pair={pair} version={d.v ?? pair.task.versions.length} />
      break
    case 'revise':
      if (pair) return <Revision pair={pair} v={d.v ?? 0} />
      break
    case 'session':
    case 'resolve':
      return <InspectRun d={d} />
    case 'link':
      return <VersionLink d={d} />
    case 'comments':
      return <Comments d={d} />
    case 'editTask':
      return <EditTask d={d} />
    case 'reopen':
      if (pair) return <Reopening pair={pair} />
      break
    case 'closeWork':
      if (w)
        return (
          <Closing
            w={w}
            op={d.mode === 'archive' ? 'archive' : d.mode === 'unarchive' ? 'unarchive' : 'complete'}
          />
        )
      break
    case 'reset':
      return (
        <Modal
          title={t('清空本地工作空间？', 'Clear local workspace?')}
          mini
          footer={
            <>
              <button className="btn" onClick={pop}>
                {t('取消', 'Cancel')}
              </button>
              <button className="btn danger" onClick={reset}>
                {t('确认清空', 'Clear workspace')}
              </button>
            </>
          }
        >
          <p>
            {t(
              '会移除当前工作空间中保存的消息、草稿与任务记录。此操作无法撤销。',
              'This removes saved messages, drafts, and tasks in this workspace. This cannot be undone.',
            )}
          </p>
        </Modal>
      )
  }
  return (
    <Modal title="Argo">
      <Blank title={t('当前内容已不可用', 'Content no longer available')} />
    </Modal>
  )
}
export function Dialogs() {
  const { dialogs } = useApp()
  return (
    <>
      {dialogs.map((d, i) => (
        <DialogView d={d} key={i + ':' + d.type + '-' + d.id} />
      ))}
    </>
  )
}
