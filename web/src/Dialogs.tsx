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
  Check,
  ChevronRight,
  FileText,
  Folder,
  Info,
  MessageCircle,
  RotateCcw,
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
  people,
  person,
  taskPair,
} from './model'
import { Avatar, Blank, FileIcon, Modal, Section, State, Tabs } from './ui'
import { SearchBox } from './Panels'
import { Closing, Reopening, Review, Revision } from './Actions'

function Roles({ target, source }: { target?: string; source?: string }) {
  const { who, t, switchTo, works, pop, show, db } = useApp()
  const involved = new Set(works.flatMap((w) => [w.owner, ...w.tasks.flatMap((a) => [a.by, a.reviewer])]))
  const order = people
    .filter((p) => involved.has(p.id) || ['lin', 'zhou', who, target].includes(p.id))
    .sort((a, b) => Number(b.id === target) - Number(a.id === target))
  const [all, setAll] = useState(false)
  return (
    <Modal
      title={t('切换演示身份', 'Switch demo profile')}
      mini
      footer={
        <>
          <button className="btn ghost" onClick={() => show({ type: 'settings' })}>
            {t('个人设置', 'Settings')}
          </button>
          <button className="btn" onClick={pop}>
            {t('取消', 'Cancel')}
          </button>
        </>
      }
    >
      <p className="hint">
        {t(
          '两位同事共享事项，各自查看自己的助手私信和待办。',
          'Teammates share work items. Each has their own assistant chat and requests.',
        )}
      </p>
      <div className="role-list">
        {(all ? people : order).map((p) => (
          <button
            key={p.id}
            disabled={db.studio.disabled.includes(p.id)}
            className={'team-row ' + (p.id === who ? 'selected' : '')}
            onClick={() => {
              if (p.id === who) pop()
              else
                switchTo(
                  p.id,
                  p.id === target && source && window.innerWidth >= 1190 ? { type: 'inbox' } : undefined,
                )
            }}
          >
            <Avatar id={p.id} size={41} />
            <div>
              <strong>{p.name}</strong>
              <small>
                {p.id === 'lin'
                  ? t('负责人 · 经办人', 'Owner · Assignee')
                  : p.id === 'zhou'
                    ? t('验收人', 'Reviewer')
                    : t(p.role, p.title)}
                {db.studio.disabled.includes(p.id) ? t(' · 已停用', ' · Disabled') : ''}
              </small>
            </div>
            {p.id === who ? <Check className="accent" size={18} /> : <ArrowRight size={17} />}
          </button>
        ))}
      </div>
      {!all && order.length < people.length && (
        <button className="link" onClick={() => setAll(true)}>
          {t('其他成员', 'Other members')}
          <ChevronRight size={14} />
        </button>
      )}
      <p className="callout">
        <Info size={15} />
        {t(
          '仅切换本地示例视角，不会改变任务或发送消息。',
          'This changes your local view only. No task changes or messages will be sent.',
        )}
      </p>
    </Modal>
  )
}
function Profile({ id }: { id: string }) {
  const { t, who, showChat, pop, show, space, db, org } = useApp()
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
      {who !== id && (
        <button className="link" onClick={() => show({ type: 'roles', id })}>
          {t('以该成员身份体验', 'Try this profile')}
          <ChevronRight size={14} />
        </button>
      )}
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
  const { t, pop, show, switchTo } = useApp()
  return (
    <Modal
      title={t('关于 Argo', 'About Argo')}
      footer={
        <>
          <button className="btn" onClick={pop}>
            {t('关闭', 'Close')}
          </button>
          <button className="btn primary" onClick={() => switchTo('lin', { type: 'task', id: 'T-2' })}>
            {t('查看示例任务', 'View sample task')}
            <ArrowRight size={16} />
          </button>
        </>
      }
    >
      <div className="flex about">
        <img src="./argo.svg" width="45" alt="" />
        <div>
          <h2>Argo</h2>
          <p>{t('企业助手 · Web 交互预览', 'Enterprise assistant · Web preview')}</p>
        </div>
      </div>
      <ol className="walk">
        <li>
          {t(
            '从工作台选择「生成周报」，点击箭头，确认使用的平台和资料，再执行。',
            'Pick Weekly report on Home, review the plan, then run it.',
          )}
        </li>
        <li>
          {t(
            '在执行全景查看来源与结果。可继续处理、存入资料库或转为事项。',
            'Review sources and results in Live runs. Continue, save to Library or create a work item.',
          )}
        </li>
        <li>
          {t(
            '在林澄的助手私信中点「确认修改」，核对意见后提交。',
            'As 林澄, review the feedback in the assistant chat and submit the revision.',
          )}
        </li>
        <li>
          {t(
            '收到 v2 后切换到周宁，在助手私信中打开新稿，对照 T-1，确认验收。',
            'Switch to 周宁 when v2 arrives. Compare it with T-1, then approve or request changes.',
          )}
        </li>
        <li>
          {t(
            '切回林澄，完成事项。也可以在事项页新建工作。',
            'Switch back to 林澄 to complete the work item. Start another one in Work items.',
          )}
        </li>
      </ol>
      <p className="callout">
        <Info size={16} />
        {t(
          '数据只保存在此浏览器。使用虚构人员与资料，助手回复和执行为本地模拟。请勿输入企业敏感数据。',
          'Stored in this browser only. People, documents and assistant runs are simulated. Do not enter sensitive information.',
        )}
      </p>
      <button className="link" onClick={() => show({ type: 'reset' })}>
        <RotateCcw size={14} />
        {t('重置演示', 'Reset demo')}
      </button>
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
    case 'roles':
      return <Roles target={d.id} source={d.source} />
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
          title={t('重置演示数据？', 'Reset demo data?')}
          mini
          footer={
            <>
              <button className="btn" onClick={pop}>
                {t('取消', 'Cancel')}
              </button>
              <button className="btn danger" onClick={reset}>
                {t('重置演示', 'Reset demo')}
              </button>
            </>
          }
        >
          <p>
            {t(
              '会移除当前企业所有演示身份新增的消息、草稿和任务，恢复该企业的初始状态。此操作无法撤销。',
              'This resets messages, drafts and tasks for all demo profiles in this organization. This cannot be undone.',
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
