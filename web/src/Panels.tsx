import { canSeeVersion } from './policy'
import { customChannel, roomMembers, searchRoom } from './model'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  Bell,
  BellOff,
  CalendarDays,
  CheckCheck,
  ChevronRight,
  CircleCheck,
  Clock3,
  Folder,
  ListChecks,
  LockKeyhole,
  MessageSquare,
  MoreHorizontal,
  Pin,
  Search,
  UserRound,
  UserRoundCheck,
  X,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { useApp } from './app'
import { Avatar, Blank, FileButton, FileIcon, IconButton, Section, StageIcon, State, Tabs, User } from './ui'
import {
  bot,
  channel,
  contactName,
  day,
  inChat,
  inThread,
  visibleMessage,
  latest,
  logText,
  person,
  prerequisite,
  shortTime,
  stamp,
  taskPair,
  verbs,
} from './model'
import type { Job, Pair } from './model'
import { Requests } from './Team'
import { ExtraTaskButtons } from './TaskTools'
import { Composer } from './Chat'
import { markConversation, unread } from './model'

export function PanelTitle({
  children,
  back,
  extra,
}: {
  children: ReactNode
  back?: () => void
  extra?: ReactNode
}) {
  const { setPanel, t, panel, backSearch } = useApp()
  const returnToSearch = panel?.origin === 'global' ? backSearch : undefined
  return (
    <div className="panel-title">
      {(returnToSearch || back) && (
        <IconButton
          label={returnToSearch ? t('返回搜索结果', 'Back to results') : t('返回', 'Back')}
          onClick={returnToSearch || back}
        >
          <ArrowLeft size={18} />
        </IconButton>
      )}
      <h2>{children}</h2>
      {extra}
      <IconButton label={t('关闭面板', 'Close panel')} onClick={() => setPanel(undefined)}>
        <X size={19} />
      </IconButton>
    </div>
  )
}
function TaskInfo({ pair }: { pair: Pair }) {
  const { w, task } = pair
  const { t, who, panel, showWork, openTask, act, view, setPanel, openRelated, show } = useApp()
  const [more, setMore] = useState(false)
  const [details, setDetails] = useState(false)
  const active = latest(task)
  const ref = prerequisite(w, task)
  const back =
    panel?.origin === 'thread'
      ? () => setPanel({ type: 'thread', id: task.id })
      : panel?.origin === 'tasks'
        ? () => setPanel({ type: 'tasks' })
        : undefined
  const due = task.due ? new Date(task.due) : null
  return (
    <>
      <PanelTitle
        back={back}
        extra={
          <div className="relative">
            <IconButton label={t('任务操作', 'Task actions')} onClick={() => setMore(!more)}>
              <MoreHorizontal size={19} />
            </IconButton>
            {more && (
              <div className="popover task-menu">
                <button onClick={() => setPanel({ type: 'tasks' })}>
                  <ListChecks size={16} />
                  {t('所有任务', 'All tasks')}
                </button>
                <button onClick={() => openRelated(w, task)}>
                  <MessageSquare size={16} />
                  {t('查看话题', 'View thread')}
                </button>
                {task.by === who && task.session && (
                  <button
                    onClick={() => {
                      setMore(false)
                      show({ type: 'session', id: task.id })
                    }}
                  >
                    <Clock3 size={16} />
                    {t('执行记录', 'Run history')}
                  </button>
                )}
                {task.stage === 'approved' && w.owner === who && !w.archived && (
                  <button
                    onClick={() => {
                      setMore(false)
                      show({ type: 'reopen', id: task.id })
                    }}
                  >
                    <ArrowUpRight size={16} />
                    {t('重新打开', 'Reopen')}
                  </button>
                )}
              </div>
            )}
          </div>
        }
      >
        {t('任务详情', 'Task details')}
      </PanelTitle>
      <div className="panel-body scroll" onClick={() => setMore(false)}>
        <div className="task-banner">
          <div className="task-ref-line">
            <span>{task.id}</span>
            <State stage={task.stage} />
          </div>
          <h2>{task.title}</h2>
        </div>
        <dl className="fields">
          <dt>
            <Folder size={15} />
            {t('所属事项', 'Work item')}
          </dt>
          <dd>
            <button onClick={() => showWork(w.id)}>
              <span className="cut">{w.title}</span>
              <ArrowUpRight size={14} />
            </button>
          </dd>
          <dt>
            <UserRound size={15} />
            {t('经办人', 'Assignee')}
          </dt>
          <dd>
            <button onClick={() => show({ type: 'profile', id: task.by })}>
              <User id={task.by} />
            </button>
          </dd>
          <dt>
            <UserRoundCheck size={15} />
            {t('验收人', 'Reviewer')}
          </dt>
          <dd>
            <button onClick={() => show({ type: 'profile', id: task.reviewer })}>
              <User id={task.reviewer} />
            </button>
          </dd>
          {due && (
            <>
              <dt>
                <CalendarDays size={15} />
                {t('截止时间', 'Due')}
              </dt>
              <dd>
                {day(due.getTime(), t)} {stamp(due.getTime())}
              </dd>
            </>
          )}
        </dl>
        {active && (
          <Section
            title={t('交付内容', 'Deliverable')}
            aside={
              task.versions.length > 1 ? (
                <button className="link" onClick={() => view(task)}>
                  {t('比较版本', 'Compare')}
                </button>
              ) : null
            }
          >
            <button className="deliverable" onClick={() => view(task)}>
              <FileIcon kind="doc" />
              <div>
                <strong className="cut">
                  {task.title} <span className="version">v{active.v}</span>
                </strong>
                <small>
                  {day(active.created, t)} {stamp(active.created)} {t('交付', '')}
                </small>
              </div>
              <ChevronRight size={16} />
            </button>
          </Section>
        )}
        {!!task.files.length && (
          <Section
            title={t('相关资料', 'Sources')}
            aside={<span className="n-files">{task.files.length}</span>}
          >
            <div className="sources">
              {task.files.map((id) => (
                <FileButton key={id} id={id} />
              ))}
            </div>
          </Section>
        )}
        <Section title={t('任务动态', 'Activity')}>
          <div className="timeline">
            {task.history
              .slice()
              .reverse()
              .slice(0, details ? undefined : 4)
              .map((l, i) => (
                <div key={l.time + '-' + i} className={'event ' + (i === 0 ? 'newest' : '')}>
                  <i />
                  <div>
                    <span>{logText(l, t)}</span>
                    <time>{shortTime(l.time, t)}</time>
                  </div>
                </div>
              ))}
          </div>
          {task.history.length > 4 && (
            <button className="link" onClick={() => setDetails(!details)}>
              {details ? t('收起', 'Collapse') : t('查看全部动态', 'All activity')}
            </button>
          )}
        </Section>
        {ref && (
          <Section title={t('验收前需核对', 'Required for approval')}>
            <button className="task-line" onClick={() => openTask(ref.id)}>
              <StageIcon stage={ref.stage} />
              {ref.title}
              <ChevronRight size={15} />
            </button>
          </Section>
        )}
        <ExtraTaskButtons pair={pair} />
        {((task.stage === 'review' && who === task.reviewer) ||
          ((task.stage === 'revise' || task.stage === 'start') && who === task.by)) && (
          <button className="btn primary fill" onClick={() => act(task)}>
            {verbs(t)[task.stage as 'revise' | 'start' | 'review']}
          </button>
        )}
      </div>
    </>
  )
}
export function JobRow({ job }: { job: Job }) {
  const { jobClick, t } = useApp()
  return (
    <button className="job-row" onClick={() => jobClick(job)}>
      <div>
        <small>
          {job.w.id} {job.task ? ' · ' + job.task.id : ''}
        </small>
        <time>{shortTime(job.time, t)}</time>
      </div>
      <strong>
        {job.task?.title || job.w.title}{' '}
        {job.task && latest(job.task) && <span className="version">v{job.task.versions.length}</span>}
      </strong>
      <span>
        {verbs(t)[job.type]} <ChevronRight size={14} />
      </span>
    </button>
  )
}
function InboxPanel() {
  const { t, who, works, db, jobs, showWork, view, showChat, incoming, requests } = useApp()
  const [tab, setTab] = useState(0)
  const notifications = db.messages
    .filter(
      (m) => m.room === bot(who) && visibleMessage(db, who, m) && m.kind && !m.thread && m.kind !== 'suggest',
    )
    .reverse()
  const handled = requests.filter((r) => r.state !== 'waiting' && !incoming.some((x) => x.id === r.id))
  const decisions = works
    .flatMap((w) =>
      w.tasks.flatMap((task) =>
        task.history
          .filter(
            (l) =>
              l.who === who && ['approved', 'returned', 'revised', 'started', 'reopened'].includes(l.type),
          )
          .map((l) => ({ task, l, w })),
      ),
    )
    .sort((a, b) => b.l.time - a.l.time)
  return (
    <>
      <PanelTitle>{t('收件箱', 'Inbox')}</PanelTitle>
      <div className="panel-body scroll">
        <Tabs
          active={tab}
          onChange={setTab}
          labels={[
            t('待处理', 'Action needed') +
              (jobs.length + incoming.length ? ' ' + (jobs.length + incoming.length) : ''),
            t('通知', 'Notices'),
            t('已处理', 'Handled'),
          ]}
        />
        {tab === 0 && incoming.length > 0 && <Requests items={incoming} />}
        {tab === 2 && handled.length > 0 && <Requests items={handled} />}
        {tab === 0 &&
          (!jobs.length && !incoming.length ? (
            <Blank
              title={t('暂无待处理事项', 'All caught up')}
              sub={t('已处理的决定可以在「已处理」查看。', 'Find your decisions under Handled.')}
              icon={<CircleCheck size={26} />}
            />
          ) : (
            jobs.map((job) => <JobRow key={job.task?.id || job.w.id} job={job} />)
          ))}
        {tab === 1 &&
          (notifications.length ? (
            notifications.map((m) => (
              <button className="notice" key={m.id} onClick={() => showChat('argo', undefined, m.id)}>
                <Bell size={16} />
                <div>
                  {m.alt ? t(m.body, m.alt) : m.body}
                  <small>
                    {day(m.time, t)} {stamp(m.time)}
                  </small>
                </div>
              </button>
            ))
          ) : (
            <Blank title={t('暂无通知', 'No notifications')} />
          ))}
        {tab === 2 &&
          (decisions.length
            ? decisions.map(({ task, l, w }, i) => (
                <button key={i} className="notice" onClick={() => (l.v ? view(task, l.v) : showWork(w.id))}>
                  <CheckCheck size={16} />
                  <div>
                    <strong>{task.title}</strong>
                    <p>{logText(l, t)}</p>
                    <small>
                      {day(l.time, t)} {stamp(l.time)}
                    </small>
                  </div>
                </button>
              ))
            : !handled.length && <Blank title={t('还没有已处理的决定', 'No decisions yet')} />)}
      </div>
    </>
  )
}
function TaskPanel() {
  const { t, works, openTask } = useApp()
  const [tab, setTab] = useState(0)
  const [query, setQuery] = useState('')
  const list = works
    .filter((w) => !w.archived && (!tab || !w.completed))
    .flatMap((w) =>
      w.tasks
        .filter(
          (task) =>
            (!tab || task.stage !== 'approved') &&
            (w.title + task.title + task.id).toLowerCase().includes(query.trim().toLowerCase()),
        )
        .map((task) => ({ task, w })),
    )
  return (
    <>
      <PanelTitle>{t('任务', 'Tasks')}</PanelTitle>
      <div className="panel-body scroll">
        <SearchBox value={query} set={setQuery} placeholder={t('搜索任务', 'Find tasks')} />
        <Tabs active={tab} onChange={setTab} labels={[t('全部', 'All'), t('未完成', 'Open')]} />
        {list.map(({ w, task }) => (
          <button key={task.id} className="task-pick" onClick={() => openTask(task.id, 'tasks')}>
            <small>
              {w.title} · {task.id}
            </small>
            <div>
              <StageIcon stage={task.stage} />
              <span className="cut">{task.title}</span>
              <ChevronRight size={16} />
            </div>
          </button>
        ))}
        {!list.length && <Blank title={t('暂无任务', 'No tasks')} />}
      </div>
    </>
  )
}
export function SearchBox({
  value,
  set,
  placeholder,
  auto = false,
}: {
  value: string
  set: (s: string) => void
  placeholder: string
  auto?: boolean
}) {
  const { t } = useApp()
  return (
    <div className="search-bar">
      <Search size={16} />
      <input
        placeholder={placeholder}
        data-first={auto || undefined}
        autoFocus={auto}
        aria-label={placeholder}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
      {!!value && (
        <IconButton label={t('清空', 'Clear')} onClick={() => set('')}>
          <X size={14} />
        </IconButton>
      )}
    </div>
  )
}
function FindPanel() {
  const { t, contact, who, db, showChat, show, panel } = useApp()
  const [q, setQ] = useState(panel?.query ?? '')
  const results = searchRoom(db, who, contact, q)
  return (
    <>
      <PanelTitle>{t('搜索聊天记录', 'Find in chat')}</PanelTitle>
      <div className="panel-body scroll">
        <SearchBox auto placeholder={t('搜索当前对话', 'Search this chat')} value={q} set={setQ} />
        <button className="link more-search" onClick={() => show({ type: 'search', source: q })}>
          {t('全局搜索', 'Search everywhere')} <ArrowUpRight size={14} />
        </button>
        {q && results.length === 0 && <Blank title={t('没有匹配的消息', 'No matches')} />}
        {results.map((m) => (
          <button
            key={m.id}
            className={'notice ' + (panel?.match === m.id ? 'found' : '')}
            onClick={() =>
              showChat(
                contact,
                m.thread
                  ? { type: 'thread', id: m.thread, query: q, match: m.id }
                  : { type: 'find', query: q, match: m.id },
                m.thread || m.id,
              )
            }
          >
            <Avatar id={m.author} size={26} />
            <div>
              {m.alt ? t(m.body, m.alt) : m.body}
              <small>
                {m.thread ? t('话题 · ', 'Thread · ') : ''}
                {stamp(m.time)}
              </small>
            </div>
          </button>
        ))}
      </div>
    </>
  )
}
function InfoPanel() {
  const { room, t, contact, db, who, show, update, setPanel } = useApp()
  const ids = Array.from(new Set(inChat(db, who, contact).flatMap((m) => m.files || [])))
  const muted = db.mute[who + ':' + room],
    pinned = db.pins[who + room]
  const hasUnread = unread(db, who, contact).length > 0
  return (
    <>
      <PanelTitle>{t('聊天资料', 'Chat details')}</PanelTitle>
      <div className="panel-body scroll">
        <div className="profile">
          <Avatar id={contact} size={60} />
          <h3>{contactName(contact, t, db)}</h3>
          <p>
            {contact === 'argo'
              ? t('帮你分配任务、跟进进度', 'Helps you assign and track tasks.')
              : channel(contact, db)
                ? channel(contact, db)?.detail || t('仅受邀成员可见', 'Invite only')
                : t(person(contact)?.role ?? '', person(contact)?.title ?? '')}
          </p>
        </div>
        {contact !== 'argo' && (
          <button
            className="menu-line"
            onClick={() =>
              update((data) => {
                data.pins[who + room] = !pinned
              })
            }
          >
            <Pin size={16} />
            {pinned ? t('取消置顶', 'Unpin') : t('置顶聊天', 'Pin chat')}
          </button>
        )}
        {db.messages.some((m) => m.room === room && visibleMessage(db, who, m) && m.author !== who) && (
          <button
            className="menu-line"
            onClick={() => update((data) => markConversation(data, who, room, hasUnread))}
          >
            {hasUnread ? <CheckCheck size={16} /> : <MessageSquare size={16} />}
            {hasUnread ? t('标为已读', 'Mark as read') : t('标为未读', 'Mark as unread')}
          </button>
        )}
        <button
          className="menu-line"
          onClick={() =>
            update((data) => {
              data.mute[who + ':' + room] = !muted
            })
          }
        >
          {muted ? <Bell size={16} /> : <BellOff size={16} />}
          {muted ? t('取消静音', 'Unmute') : t('静音', 'Mute')}
        </button>
        <button className="menu-line" onClick={() => setPanel({ type: 'find' })}>
          <Search size={16} />
          {t('搜索聊天记录', 'Find in chat')}
        </button>
        {contact === 'argo' && (
          <button className="menu-line" onClick={() => setPanel({ type: 'tasks' })}>
            <ListChecks size={16} />
            {t('查看全部任务', 'All tasks')}
          </button>
        )}
        {!!ids.length && (
          <Section title={t('聊天文件', 'Shared files')}>
            {ids.map((id) => (
              <FileButton key={id} id={id} detail />
            ))}
          </Section>
        )}
        {channel(contact, db) && (
          <Section title={t('频道成员', 'Members')}>
            {customChannel(db, contact) && (
              <button className="link" onClick={() => show({ type: 'channel', id: contact })}>
                {t('管理频道', 'Manage channel')}
              </button>
            )}
            {roomMembers(db, contact).map((p) => (
              <button className="menu-line" key={p.id} onClick={() => show({ type: 'profile', id: p.id })}>
                <User id={p.id} />
              </button>
            ))}
          </Section>
        )}
        {contact === 'argo' && (
          <p className="hint demo-note">
            <LockKeyhole size={13} />
            {t(
              '本地演示 · 仅使用示例回复，未连接企业服务。',
              'Local demo · Sample replies only. Enterprise services are offline.',
            )}
          </p>
        )}
      </div>
    </>
  )
}
function ThreadPanel({ id }: { id: string }) {
  const { room, db, t, who, view, openTask, update, panel, setPanel, show } = useApp()
  const visible = useApp().works
  const found = taskPair(db, id)
  const pair = found && visible.includes(found.w) ? found : undefined
  const root = db.messages.find((m) => m.id === id && m.room === room && visibleMessage(db, who, m))
  const list = pair || root ? inThread(db, room, id, who) : []
  const ref = useRef<HTMLDivElement>(null)
  const events = [
    ...list.map((m) => ({
      time: m.time,
      node: (
        <div key={m.id} className={'thread-msg ' + (m.id === panel?.match ? 'found' : '')}>
          <User id={m.author} />
          <time>{stamp(m.time)}</time>
          <p>{m.body}</p>
          {m.files?.map((f) => (
            <FileButton id={f} key={f} compact />
          ))}
        </div>
      ),
    })),
    ...(pair?.task.versions.map((v) => ({
      time: v.created,
      node: (
        <button key={v.v} className="thread-msg thread-file" onClick={() => view(pair.task, v.v)}>
          <User id="argo" />
          <time>{stamp(v.created)}</time>
          <strong>
            {pair.task.title} v{v.v}
          </strong>
          <p>
            {canSeeVersion(db, pair.task, who, v)
              ? v.text
              : t('依据受限，正文已隐藏', 'Content hidden due to restricted sources')}
          </p>
          <span className="link">
            {t('查看交付', 'View deliverable')}
            <ChevronRight size={13} />
          </span>
        </button>
      ),
    })) || []),
  ].sort((a, b) => a.time - b.time)
  useEffect(() => {
    const el = ref.current
    if (el) {
      const focus = el.querySelector('.found')
      if (focus) focus.scrollIntoView({ block: 'center' })
      else el.scrollTop = el.scrollHeight
    }
    update((d) => {
      let seen = false
      for (const m of d.messages)
        if (
          m.room === room &&
          visibleMessage(d, who, m) &&
          (m.thread === id || (m.task === id && m.kind === 'delivery')) &&
          !m.read.includes(who)
        ) {
          m.read.push(who)
          seen = true
        }
      return seen
    })
  }, [room, id, events.length, who, update])
  return (
    <>
      <PanelTitle
        back={
          panel?.query
            ? () =>
                panel.origin === 'global'
                  ? show({ type: 'search', source: panel.query, id: panel.match })
                  : setPanel({ type: 'find', query: panel.query, match: panel.match })
            : undefined
        }
      >
        {t('话题', 'Thread')}
      </PanelTitle>
      <div className="thread-top">
        {pair ? (
          <button onClick={() => openTask(id, 'thread')}>
            <StageIcon stage={pair.task.stage} />
            {id} {pair.task.title}
            <ChevronRight size={16} />
          </button>
        ) : (
          root && (
            <div>
              <User id={root.author} />
              <p>{root.body}</p>
            </div>
          )
        )}
        <small>
          {events.length}
          {t(' 条回复', events.length === 1 ? ' reply' : ' replies')}
        </small>
      </div>
      <div className="panel-body scroll" ref={ref}>
        {events.map((e) => e.node)}
        {!events.length && <Blank title={t('暂无回复', 'No replies')} />}
      </div>
      {(pair || root) && <Composer key={room + id} thread={id} />}
    </>
  )
}
export function Panels() {
  const { t, panel, db, setPanel, works } = useApp()
  if (!panel) return null
  const found = taskPair(db, panel.id)
  const pair = found && works.includes(found.w) ? found : undefined
  return (
    <>
      <button
        aria-label={t('关闭侧栏', 'Dismiss panel')}
        className="panel-overlay"
        onClick={() => setPanel(undefined)}
      />
      <aside key={panel.type + panel.id} className="panel">
        {panel.type === 'task' && pair ? (
          <TaskInfo pair={pair} />
        ) : panel.type === 'inbox' ? (
          <InboxPanel />
        ) : panel.type === 'thread' && panel.id ? (
          <ThreadPanel id={panel.id} />
        ) : panel.type === 'find' ? (
          <FindPanel />
        ) : panel.type === 'info' ? (
          <InfoPanel />
        ) : (
          <TaskPanel />
        )}
      </aside>
    </>
  )
}
