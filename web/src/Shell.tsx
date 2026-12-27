import { useEffect, useState } from 'react'
import {
  Blocks,
  BookOpen,
  Building2,
  CalendarDays,
  ChevronDown,
  CircleHelp,
  Clock3,
  Command,
  FolderClosed,
  House,
  Inbox,
  Languages,
  LayoutGrid,
  Menu,
  MessageSquare,
  Moon,
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  SquareCheckBig,
  Sun,
  UsersRound,
  X,
  Zap,
  ListTodo,
  Dot,
  ArrowUpRight,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useApp, navTitles } from './app'
import type { Page } from './app'
import { unread, person } from './model'
import { Avatar, IconButton, Modal, Section, Blank } from './ui'
import { JobRow } from './Panels'
import { RunPill } from './Marks'
import { moveRun } from './studio'
import { probeDshHealth, type DshHealth } from './dshRuntime'

const mac = /Mac|iPhone|iPad/.test(navigator.platform)
export function Sidebar() {
  const {
    accessible,
    attentionCount,
    t,
    who,
    go,
    page,
    workId,
    show,
    runs,
    db,
    drawer,
    setDrawer,
    admin,
    collapse,
    collapsed,
    narrow,
    lang,
    changeLang,
    prefs,
    setPrefs,
  } = useApp()
  const labels = navTitles(t)
  // Align primary navigation order with macOS benchmark (no standalone panorama/live-runs item)
  const main: [Page, LucideIcon, number?][] = [
    ['home', House],
    ['work', SquareCheckBig],
    ['sessions', Clock3],
    ['automations', Zap],
    ['platforms', Blocks],
    ['library', FolderClosed],
    ['messages', MessageSquare, unread(db, who).length],
    ['members', UsersRound],
  ]
  const top = accessible
    ? runs
        .filter((r) => !r.archived)
        .filter(
          (r, i, all) =>
            r.id === workId || !all.some((x, j) => x.title === r.title && (x.id === workId || j < i)),
        )
        .slice(0, 5)
    : []
  const small = !narrow && (collapsed || page === 'messages' || window.innerWidth <= 1010)
  const newGoal = () => {
    if (!accessible) {
      go('enterprise')
      return
    }
    show({ type: 'quick' })
  }
  useEffect(() => {
    if (drawer) document.querySelector<HTMLButtonElement>('.sidebar-close')?.focus()
  }, [drawer])
  return (
    <>
      {drawer && (
        <button
          className="side-mask"
          aria-label={t('收起导航', 'Close navigation')}
          onClick={() => setDrawer(false)}
        />
      )}
      <nav
        className={'rail agent-side ' + (drawer ? 'open ' : '') + (small ? 'slim ' : '')}
        aria-label={t('主导航', 'Main navigation')}
      >
        <div className="brand-line">
          <button className="logo-type" title="Argo" onClick={() => go('home')}>
            <img src="./argo.svg" alt="" />
            <strong>Argo</strong>
          </button>
          {!small && (
            <IconButton
              className="sidebar-close"
              label={t('收起侧栏', 'Collapse sidebar')}
              onClick={() => (narrow ? setDrawer(false) : collapse())}
            >
              {narrow ? <X size={18} /> : <PanelLeftClose size={17} />}
            </IconButton>
          )}
        </div>
        {small && page !== 'messages' && window.innerWidth > 1010 && (
          <IconButton label={t('展开侧栏', 'Expand sidebar')} onClick={collapse}>
            <PanelLeftOpen size={18} />
          </IconButton>
        )}
        <button
          className="create-goal"
          aria-label={t('新建任务', 'New task')}
          title={t('新建任务', 'New task')}
          onClick={newGoal}
        >
          <Plus size={18} />
          <span>{t('新建任务', 'New task')}</span>
          <kbd>{mac ? '⌥ ⇧ A' : 'Alt ⇧ A'}</kbd>
        </button>
        <div className="nav-scroll scroll">
          <div className="nav-main">
            {(accessible ? main : [['enterprise', Building2] as [Page, LucideIcon, number?]]).map(
              ([id, Icon, count], i) => (
                <div key={id}>
                  {i === 4 && <div className="side-rule" />}
                  <button
                    className={'nav-item ' + (page === id ? 'current' : '')}
                    title={labels[id]}
                    aria-label={labels[id]}
                    aria-current={page === id ? 'page' : undefined}
                    onClick={() => go(id)}
                  >
                    <Icon size={18} />
                    <span>{labels[id]}</span>
                    {!!count && <em className={id === 'messages' ? 'dot' : 'number'}>{count}</em>}
                  </button>
                </div>
              ),
            )}
          </div>
          {!small && top.length > 0 && (
            <div className="recent-nav">
              <div className="side-rule" />
              <div className="recent-label">
                {t('最近任务', 'Recent tasks')}
                <button
                  title={t('查看全部', 'View all')}
                  onClick={() => go('home')}
                  aria-label={t('查看全部', 'View all')}
                >
                  <ArrowUpRight size={14} />
                </button>
              </div>
              {top.map((r) => (
                <button
                  key={r.id}
                  className={'recent-link ' + (page === 'run' && r.id === workId ? 'selected' : '')}
                  onClick={() => go('run', r.id)}
                  title={r.title}
                >
                  <Dot size={16} className={r.status} />
                  <span className="cut">{r.title}</span>
                </button>
              ))}
              {!top.length && <small>{t('还没有运行记录', 'No recent runs')}</small>}
            </div>
          )}
        </div>
        <div className="side-account">
          <div className="side-actions">
            <IconButton label={t('个人设置', 'Settings')} onClick={() => show({ type: 'settings' })}>
              <Settings2 size={17} />
            </IconButton>
            <IconButton
              label={prefs.theme === 'night' ? t('切换为明亮模式', 'Switch to Light') : t('切换为夜间模式', 'Switch to Dark')}
              onClick={() => setPrefs({ theme: prefs.theme === 'night' ? 'day' : 'night' })}
            >
              {prefs.theme === 'night' ? <Sun size={17} /> : <Moon size={17} />}
            </IconButton>
            <IconButton
              label={t('切换到 English', '切换到简体中文')}
              onClick={() => changeLang(lang === 'en' ? 'zh' : 'en')}
            >
              <Languages size={18} />
            </IconButton>
            {admin && (
              <IconButton label={labels.admin} onClick={() => go('admin')}>
                <ShieldCheck size={17} />
              </IconButton>
            )}
            <IconButton label={t('帮助', 'Help')} onClick={() => show({ type: 'help' })}>
              <CircleHelp size={17} />
            </IconButton>
          </div>
          <button
            className="actor"
            title={t('个人设置', 'Settings')}
            aria-label={t('个人设置', 'Settings')}
            onClick={() => show({ type: 'settings' })}
          >
            <Avatar id={who} size={32} online />
            <span>
              <b>{person(who).name}</b>
              <small>{t(person(who).role, person(who).title)}</small>
            </span>
          </button>
        </div>
      </nav>
      {narrow && page !== 'home' && (
        <div className="narrow-top">
          <IconButton label={t('展开导航', 'Open navigation')} onClick={() => setDrawer(true)}>
            <Menu size={20} />
          </IconButton>
          <button onClick={() => go('home')} className="logo-type">
            <img src="./argo.svg" alt="" />
            <strong>Argo</strong>
          </button>
          <div className="flex">
            {accessible && (
              <>
                <IconButton
                  label={t('全局搜索', 'Search everywhere')}
                  onClick={() => show({ type: 'search' })}
                >
                  <Search size={18} />
                </IconButton>
                <IconButton
                  className="attention"
                  label={t('我的待办', 'My requests')}
                  onClick={() => show({ type: 'activity' })}
                >
                  <Inbox size={19} />
                  {attentionCount > 0 && <i />}
                </IconButton>
              </>
            )}
            <button
              aria-label={t('当前身份', 'Current profile')}
              onClick={() => show({ type: 'roles' })}
            >
              <Avatar id={who} size={27} />
            </button>
          </div>
        </div>
      )}
    </>
  )
}
export function HomeBar() {
  const { t, go, show, narrow, attentionCount, space, org } = useApp()
  const [dshHealth, setDshHealth] = useState<DshHealth | null>(null)

  useEffect(() => {
    let alive = true
    const check = () => {
      void probeDshHealth().then((h) => {
        if (alive) setDshHealth(h)
      })
    }
    check()
    const timer = window.setInterval(check, 15000)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [])

  const shortModel = dshHealth?.defaultModel?.split('/').pop() || 'DSH'

  return (
    <header className="home-bar">
      <button onClick={() => go('enterprise')} className="org-path">
        {!narrow && (
          <>
            <Building2 size={16} />
            {org.name}
            <span>/</span>
          </>
        )}
        {space.name}
        <ChevronDown size={13} />
      </button>
      <div className="top-actions">
        <button
          className="is-local"
          onClick={() => show({ type: 'settings', mode: 'runtime' })}
          title={
            dshHealth?.ok
              ? `DSH ${dshHealth.dshVersion ?? ''} · ${dshHealth.defaultModel ?? ''}`
              : t('点击配置 DSH 运行时与模型', 'Configure DSH runtime and model')
          }
        >
          <span style={{ background: dshHealth?.ok ? '#16a34a' : '#d97706' }} />
          {dshHealth?.ok
            ? `DSH Super-Agent · ${shortModel}`
            : t('DSH 未连接', 'DSH Offline')}
        </button>
        {!narrow && (
          <>
            <button className="header-find" onClick={() => show({ type: 'search' })}>
              <Search size={16} />
              {t('搜索', 'Search')}
              <kbd>{mac ? <Command size={11} /> : 'Ctrl '}K</kbd>
            </button>
            <IconButton label={t('今天', 'Today')} onClick={() => go('today')}>
              <CalendarDays size={18} />
            </IconButton>
            <IconButton
              className="attention"
              label={t('我的待办', 'My requests')}
              onClick={() => show({ type: 'activity' })}
            >
              <Inbox size={19} />
              {attentionCount > 0 && <i />}
            </IconButton>
          </>
        )}
      </div>
    </header>
  )
}
export function Activity() {
  const { t, jobs, incoming, who, go, showChat, show, runs, update } = useApp()
  return (
    <Modal
      title={t('我的待办', 'My requests')}
      footer={
        <>
          <button className="btn" onClick={() => go('today')}>
            <CalendarDays size={15} />
            {t('今天', 'Today')}
          </button>
          <button className="btn primary-soft" onClick={() => showChat('argo', { type: 'inbox' })}>
            <Inbox size={16} />
            {t('助手收件箱', 'Assistant inbox')}
          </button>
        </>
      }
    >
      <div className="stack-list">
        {jobs.map((j) => (
          <JobRow key={j.task?.id ?? j.w.id} job={j} />
        ))}
        {incoming.map((x) => (
          <button key={x.id} className="menu-line" onClick={() => show({ type: 'request', id: x.id })}>
            <ListTodo size={17} />
            {x.note || x.target}
          </button>
        ))}
        {runs
          .filter((r) => ['plan', 'blocked', 'paused'].includes(r.status) && !r.archived)
          .map((r) => (
            <button key={r.id} className="menu-line" onClick={() => go('run', r.id)}>
              <PanelLeft size={16} />
              {r.title}
              <RunPill s={r.status} />
            </button>
          ))}
      </div>
      {!jobs.length &&
        !incoming.length &&
        !runs.some((r) => ['plan', 'blocked', 'paused'].includes(r.status) && !r.archived) && (
          <Blank title={t('待办都处理完了', 'You’re all caught up')} />
        )}
      <Section title={t('最近完成', 'Recently completed')}>
        {runs
          .filter((r) => r.status === 'done' && !r.archived)
          .slice(0, 4)
          .map((r) => (
            <div className="result-line" key={r.id}>
              <button className="menu-line" onClick={() => go('run', r.id)}>
                <BookOpen size={16} />
                <span className="cut">{r.title}</span>
              </button>
              <button className="link" onClick={() => update((d) => moveRun(d, r.id, who, 'pin'))}>
                {r.pinned ? t('取消固定', 'Unpin') : t('固定', 'Pin')}
              </button>
            </div>
          ))}
      </Section>
    </Modal>
  )
}
export const appIcons = [LayoutGrid, Clock3, Blocks]
