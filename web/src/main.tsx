import type { RuntimeNodeView } from '../../desktop/src/shared/bridge'
import { desktop, DesktopNodeContext } from './DesktopNodePane'
import { organizationOf, selectWorkspaceNode } from './organizations'
import { Blank } from './ui'
import { PageView, Today, WorkPage } from './Work'
import { Library } from './Files'
import { Sessions } from './Sessions'
import { Members } from './OtherPages'
import { Dialogs } from './Dialogs'
import { useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { Check } from 'lucide-react'
import { Provider, useApp } from './app'
import { Sidebar } from './Shell'
import { LockScreen, Theme } from './Settings'
import { Admin } from './Admin'
import { Enterprise } from './Team'
import { Platforms } from './Platforms'
import { Automations } from './Automations'
import { Execution, Panorama } from './Execution'
import { SuperAgentPanel } from './SuperAgentPanel'
import { HomeBar } from './Shell'
import { Messages } from './Chat'
import { Panels } from './Panels'
import './base.css'
import './chat.css'
import './panel.css'
import './dialog.css'
import './pages.css'
import './mobile.css'

import './studio.css'
import './execute.css'
import './themes.css'
function OpenSpaceLink() {
  const { db, targetSpace, enter, t, go, who, org, targetOrg, switchOrganization, temporary } = useApp()
  const next = organizationOf(targetOrg)
  if (targetOrg && targetOrg !== org.id)
    return (
      <PageView title={t('企业链接', 'Organization link')} back={() => go('home')}>
        <Blank
          title={
            next
              ? t('链接指向其他企业', 'Open another organization?')
              : t('此企业不可用', 'Organization unavailable')
          }
          sub={next?.name}
        >
          {next && !temporary && (
            <button className="btn primary" onClick={() => switchOrganization(next, true)}>
              {t('切换企业并查看', 'Switch and open')}
            </button>
          )}
          {temporary && <p>{t('先恢复本机存储后再切换。', 'Restore local storage before switching.')}</p>}
        </Blank>
      </PageView>
    )
  const match = db.studio.spaces.find((s) => s.id === targetSpace && s.members.includes(who) && !s.locked)
  return (
    <PageView title={t('空间链接', 'Workspace link')} back={() => go('home')}>
      <Blank
        title={
          match
            ? t('此链接指向其他空间', 'Open another workspace?')
            : t('该空间不可用或你尚未加入', 'Space unavailable or not joined')
        }
        sub={match?.name}
      >
        {match ? (
          <button className="btn primary" onClick={() => enter(match.id, true)}>
            {t('切换空间并查看', 'Switch and open')}
          </button>
        ) : (
          <button className="btn" onClick={() => go('enterprise')}>
            {t('浏览空间', 'Browse workspaces')}
          </button>
        )}
      </Blank>
    </PageView>
  )
}
function App() {
  const {
    page,
    modal,
    panel,
    show,
    setPanel,
    lang,
    toast,
    narrow,
    chatShown,
    temporary,
    t,
    togglePanel,
    backSearch,
  } = useApp()
  const {
    drawer,
    setDrawer,
    prefs,
    workId,
    accessible,
    who,
    space,
    locked,
    online,
    targetSpace,
    targetOrg,
    org,
  } = useApp()
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (locked || !accessible || e.isComposing || modal || e.defaultPrevented) return
      if (e.key === 'Escape' && drawer) {
        setDrawer(false)
        return
      }
      if (prefs.quick !== false && e.altKey && e.shiftKey && e.code === 'KeyA') {
        e.preventDefault()
        show({ type: 'quick' })
        return
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (backSearch) backSearch()
        else show({ type: 'search' })
        return
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f' && page === 'messages') {
        e.preventDefault()
        togglePanel({ type: 'find' })
        return
      }
      if (e.key === 'Escape' && panel) setPanel(undefined)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [
    locked,
    accessible,
    modal,
    panel,
    page,
    show,
    backSearch,
    setPanel,
    togglePanel,
    drawer,
    setDrawer,
    prefs.quick,
  ])
  if (locked)
    return (
      <>
        <Theme />
        <LockScreen />
      </>
    )
  return (
    <div
      className={[
        'app',
        lang,
        page,
        panel ? 'has-panel' : '',
        narrow && chatShown && page === 'messages' ? 'on-mobile-chat' : '',
      ].join(' ')}
    >
      <Theme />
      <Sidebar />
      {!online && location.protocol !== 'file:' && (
        <div className="offline-flag">{t('离线 · 仅可使用本机已保存数据', 'Offline · local data available')}</div>
      )}
      <div className="main-surface" key={space.id + '-' + who}>
        {(targetOrg && targetOrg !== org.id) || (targetSpace && (targetSpace !== space.id || !accessible)) ? (
          <OpenSpaceLink />
        ) : page === 'enterprise' || (!accessible && page !== 'admin') ? (
          <Enterprise />
        ) : page === 'admin' ? (
          <Admin />
        ) : page === 'home' ? (
          <main
            className="home-page"
            style={{
              display: 'flex',
              flexDirection: 'column',
              height: narrow ? '100dvh' : '100%',
              overflow: 'hidden',
            }}
          >
            {!narrow && <HomeBar />}
            <div style={{ flex: 1, minHeight: 0, padding: 0 }}>
              <SuperAgentPanel />
            </div>
          </main>
        ) : page === 'run' ? (
          <Execution key={workId} />
        ) : page === 'panorama' ? (
          <Panorama />
        ) : page === 'platforms' ? (
          <Platforms />
        ) : page === 'automations' ? (
          <Automations />
        ) : page === 'messages' ? (
          <Messages />
        ) : page === 'today' ? (
          <Today />
        ) : page === 'work' ? (
          <WorkPage />
        ) : page === 'sessions' ? (
          <Sessions />
        ) : page === 'library' ? (
          <Library />
        ) : (
          <Members />
        )}
        {accessible && <Panels />}
      </div>
      <Dialogs />
      {temporary && (
        <div className="temp">
          {t(
            '浏览器存储不可用，关闭页面后可能丢失更改。',
            'Storage unavailable. Changes may be lost on close.',
          )}
        </div>
      )}
      {toast && !modal && (
        <div className="toast" role="status">
          <Check size={16} />
          {toast}
        </div>
      )}
    </div>
  )
}

const root = createRoot(document.getElementById('root')!)
if (import.meta.hot) import.meta.hot.dispose(() => root.unmount())
function mount(nodeId: string, node?: RuntimeNodeView) {
  selectWorkspaceNode(nodeId)
  root.render(
    <DesktopNodeContext.Provider value={node}>
      <Provider key={nodeId}><App /></Provider>
    </DesktopNodeContext.Provider>,
  )
}

if (desktop?.listNodes) {
  let current: string | undefined
  const showNode = (id: string, node?: RuntimeNodeView) => {
    if (current === id) return
    current = id
    mount(id, node)
  }
  const off = desktop.onHostStatus(status => showNode(status.node.id, status.node))
  if (import.meta.hot) import.meta.hot.dispose(off)
  void desktop.getHostStatus().then(status => {
    if (!current) showNode(status.node.id, status.node)
  }).catch(() => {
    if (!current) showNode('disconnected')
  })
} else mount('local')
