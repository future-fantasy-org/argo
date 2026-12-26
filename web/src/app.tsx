import { resetPreviews } from './previews'
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  activeChannels,
  isChannel,
  activePeople,
  bot,
  isMember,
  pending,
  person,
  roomId,
  translator,
} from './model'
import type { Data, Draft, Job, Lang, Task, Work } from './model'
import { localOrganization, newCleanOrganization, organizationOf, orgKey } from './organizations'
import type { Organization } from './organizations'
import { ensureSpaces, canEnter, currentSpace, switchArea, wakeAll, wakeAt } from './workspaces'
import { normalize, advance, makeRun, hasAdmin, displayRun } from './studio'
import type { Goal, Pref } from './studio'
import { awaitsExecution, activeRequest } from './policy'
import { emptyDraft, tick } from './workflow'
export type Page =
  | 'home'
  | 'run'
  | 'panorama'
  | 'platforms'
  | 'automations'
  | 'admin'
  | 'enterprise'
  | 'today'
  | 'messages'
  | 'work'
  | 'sessions'
  | 'library'
  | 'members'
export type Panel = {
  type: 'task' | 'tasks' | 'inbox' | 'thread' | 'info' | 'find'
  id?: string
  origin?: string
  query?: string
  match?: string
}
export type Dialog = {
  type:
    | 'organization'
    | 'publish'
    | 'method'
    | 'excerpt'
    | 'channel'
    | 'connector'
    | 'tools'
    | 'schedule'
    | 'templates'
    | 'plan'
    | 'quick'
    | 'activity'
    | 'more'
    | 'login'
    | 'intake'
    | 'members'
    | 'request'
    | 'share'
    | 'handoff'
    | 'permission'
    | 'editTask'
    | 'comments'
    | 'newSession'
    | 'link'
    | 'resolve'
    | 'action'
    | 'source'
    | 'join'
    | 'space'
    | 'device'
    | 'audit'
    | 'policy'
    | 'onboard'
    | 'settings'
    | 'roles'
    | 'file'
    | 'draft'
    | 'review'
    | 'revise'
    | 'closeWork'
    | 'reopen'
    | 'newChat'
    | 'reset'
    | 'search'
    | 'profile'
    | 'help'
    | 'session'
  file?: File
  id?: string
  v?: number
  mode?: string
  source?: string
}
const orgLocation = 'argo.organization'
const preference = 'argo.language'

type StorageName = 'localStorage' | 'sessionStorage'
const safeGet = (store: StorageName, k: string) => {
  try {
    return window[store].getItem(k)
  } catch {
    return null
  }
}
const getData = (org: Organization) => {
  const dbKey = orgKey(org, 'argo.workspace.clean.1')
  try {
    const v = JSON.parse(localStorage.getItem(dbKey) || 'null')
    if (v?.schema === 1 && Array.isArray(v?.works)) {
      const migrated = !v.studio
      const data = normalize(v as Data)
      if (org.id !== 'local') ensureSpaces(data)
      switchArea(data, safeGet('sessionStorage', orgKey(org, 'argo.space')) || org.space)
      if (migrated) save('localStorage', dbKey, JSON.stringify(data))
      return data
    }
  } catch {
    /* Fall back to the in-memory workspace. */
  }
}
const save = (store: StorageName, k: string, s: string) => {
  try {
    window[store].setItem(k, s)
    return true
  } catch {
    return false
  }
}
export const navTitles = (t: ReturnType<typeof translator>) => ({
  home: t('工作台', 'Home'),
  run: t('执行详情', 'Run details'),
  panorama: t('执行全景', 'Live runs'),
  platforms: t('平台连接', 'Platforms'),
  automations: t('自动化', 'Automations'),
  admin: t('管理后台', 'Admin'),
  enterprise: t('企业空间', 'Workspaces'),
  today: t('今天', 'Today'),
  messages: t('消息', 'Messages'),
  work: t('事项', 'Work items'),
  sessions: t('会话', 'Sessions'),
  library: t('资料库', 'Library'),
  members: t('成员', 'Members'),
})
const isNarrow = () => window.innerWidth <= 780
export const editingKey = (user: string, room: string, thread?: string) =>
  [user, room, thread || 'home'].join('/')
export const localLink = (space: string, path: string, org: Organization) =>
  location.href.split('#')[0] + '#' + path + '?space=' + encodeURIComponent(space) + '&org=' + org.id
function route() {
  const [path, query] = window.location.hash.slice(1).split('?')
  const [p, key] = path.split('/')
  const params = new URLSearchParams(query)
  return {
    spaceId: params.get('space'),
    organization: params.get('org') || (params.get('space') === 'qingyu' ? 'yuanfan' : null),
    page: Object.hasOwn(navTitles(translator('zh')), p) ? (p as Page) : ('home' as Page),
    key,
  }
}
function useController(org: Organization, switchOrganization: (o: Organization, follow?: boolean) => void) {
  const dbKey = orgKey(org, 'argo.workspace.clean.1')
  const actorKey = orgKey(org, 'argo.identity')
  const spaceKey = orgKey(org, 'argo.space')
  const lockKey = orgKey(org, 'argo.locked')
  const [targetOrg, setTargetOrg] = useState(() => route().organization)
  const [db, setData] = useState<Data>(() => getData(org) || newCleanOrganization(org))
  const [temporary, setTemporary] = useState(false)
  const state = useRef(db)
  const [lang, setLang] = useState<Lang>(() => {
    const value = safeGet('localStorage', preference)
    return value === 'en' || ((!value || value === 'system') && !navigator.language.startsWith('zh'))
      ? 'en'
      : 'zh'
  })
  useEffect(() => {
    const syncLang = () => {
      const pref = safeGet('localStorage', preference)
      if (!pref || pref === 'system') setLang(navigator.language.startsWith('zh') ? 'zh' : 'en')
    }
    window.addEventListener('languagechange', syncLang)
    return () => window.removeEventListener('languagechange', syncLang)
  }, [])
  const t = translator(lang)
  const [who, setIdentity] = useState(() => {
    if (org.id === 'local') return 'owner'
    return person(safeGet('sessionStorage', actorKey) || 'lin')?.id || 'lin'
  })
  const [page, setPage] = useState<Page>(() =>
    window.location.hash ? route().page : db.studio.prefs[who]?.home === 'today' ? 'today' : 'home',
  )
  const [drawer, setDrawer] = useState(false)
  const [collapsed, setCollapsed] = useState(() => safeGet('localStorage', 'argo.compact') === 'true')
  const collapse = () => {
    save('localStorage', 'argo.compact', String(!collapsed))
    setCollapsed(!collapsed)
  }
  const [locked, setLocked] = useState(() => safeGet('sessionStorage', lockKey) === 'true')
  const lock = (value: boolean) => {
    save('sessionStorage', lockKey, String(value))
    setLocked(value)
  }
  const [online, setOnline] = useState(navigator.onLine)
  const [contact, setContact] = useState('argo')
  const [targetSpace, target] = useState(() => route().spaceId)
  const [workId, setWorkId] = useState<string | undefined>(() => route().key)
  const [chatShown, setChatShown] = useState(true)
  const [narrow, setNarrow] = useState(isNarrow)
  const [panel, setPanel] = useState<Panel | undefined>(() => {
    if (page !== 'messages' || window.innerWidth < 1190) return
    const first = pending(db, who)[0]
    if (first?.task && first.type === 'revise') return { type: 'task', id: first.task.id }
    if (first || who !== 'lin') return { type: 'inbox' }
    return { type: 'task', id: 'T-2' }
  })
  const [searchReturn, rememberSearch] = useState<Dialog>()
  const [dialogs, setDialogs] = useState<Dialog[]>([])
  const [toast, setToast] = useState('')
  const [jump, setJump] = useState<{ id: string; at: number }>()
  const timer = useRef(0)
  const say = useCallback((message: string) => {
    window.clearTimeout(timer.current)
    setToast(message)
    timer.current = window.setTimeout(() => setToast(''), 2950)
  }, [])
  const offlineOnly = useRef(false)
  const update = useCallback((fn: (data: Data) => unknown) => {
    // Recheck a newer decision from another tab before writing an older view.
    const next = (!offlineOnly.current && getData(org)) || structuredClone(state.current)
    const res = fn(next)
    if (res === false) return false
    if (next.works.some((w) => w.tasks.some((a) => a.stage === 'run'))) tick(next)
    if (
      next.studio.runs.some((r) => ['running', 'queue', 'paused'].includes(r.status)) ||
      next.studio.schedules.some((s) => s.enabled)
    )
      advance(next)
    state.current = next
    setData(next)
    offlineOnly.current = !save('localStorage', dbKey, JSON.stringify(next))
    setTemporary(offlineOnly.current)
    return true
  }, [])
  useEffect(() => {
    if (!getData(org)) setTemporary(!save('localStorage', dbKey, JSON.stringify(state.current)))
    const sync = (e: StorageEvent) => {
      if (e.key === dbKey && !offlineOnly.current) {
        const value = getData(org)
        if (value) {
          state.current = value
          setData(value)
        }
      }
    }
    const resize = () => {
      setNarrow(isNarrow())
      if (!isNarrow()) setDrawer(false)
    }
    const listen = () => {
      rememberSearch(undefined)
      const loc = route()
      setTargetOrg(loc.organization)
      target(loc.spaceId)
      setPage(loc.page)
      setWorkId(loc.key)
      setPanel(undefined)
      setDialogs([])
      setDrawer(false)
      setChatShown(!isNarrow())
    }
    const net = () => setOnline(navigator.onLine)
    window.addEventListener('hashchange', listen)
    window.addEventListener('online', net)
    window.addEventListener('offline', net)
    window.addEventListener('storage', sync)
    window.addEventListener('resize', resize)
    return () => {
      window.removeEventListener('hashchange', listen)
      window.removeEventListener('online', net)
      window.removeEventListener('offline', net)
      window.removeEventListener('storage', sync)
      window.removeEventListener('resize', resize)
    }
  }, [])
  const nextTime = wakeAt(db)
  useEffect(() => {
    if (!Number.isFinite(nextTime)) return
    const timer = window.setTimeout(
      () => update(wakeAll),
      Math.min(2147483647, Math.max(10, nextTime - Date.now() + 10)),
    )
    return () => clearTimeout(timer)
  }, [nextTime, update])
  useEffect(() => {
    document.title = navTitles(translator(lang))[page] + ' · Argo'
    document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN'
  }, [lang, page])
  const space = currentSpace(db)
  const accessible = canEnter(db, who)
  const requests = db.studio.requests.filter(
    (r) =>
      (r.owner === who || r.to === who) &&
      (['invite', 'join'].includes(r.kind) || (accessible && (!r.space || r.space === space.id))),
  )
  // A pending invitation or one-time approval can expire even while the page is idle.
  const [, refreshRequests] = useState(0)
  const nextExpiry = Math.min(...requests.map((r) => r.expires ?? Infinity).filter((t) => t > Date.now()))
  useEffect(() => {
    if (!Number.isFinite(nextExpiry)) return
    const timer = window.setTimeout(
      () => refreshRequests((n) => n + 1),
      Math.max(10, nextExpiry - Date.now() + 10),
    )
    return () => clearTimeout(timer)
  }, [nextExpiry])
  const incoming = requests.filter(
    (r) =>
      (r.to === who && r.state === 'waiting' && activeRequest(r)) || (r.owner === who && awaitsExecution(r)),
  )
  const prefs: Pref = db.studio.prefs[who] ?? {}
  const setPrefs = (patch: Pref) =>
    update((d) => {
      d.studio.prefs[who] = { ...d.studio.prefs[who], ...patch }
    })
  const runs = accessible
    ? db.studio.runs
        .filter((r) => r.who === who)
        .map((r) => displayRun(db, r))
        .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.at - a.at)
    : []
  const attentionRuns = runs.filter((r) => !r.archived && ['plan', 'blocked', 'paused'].includes(r.status))
  const admin = hasAdmin(db, who)
  const lastCompleted = useRef<string | undefined>(undefined)
  const recent = runs.filter((r) => r.status === 'done' && !r.archived).sort((a, b) => b.at - a.at)[0]
  useEffect(() => {
    if (
      lastCompleted.current &&
      recent &&
      recent.id !== lastCompleted.current &&
      Date.now() - recent.at < 5000 &&
      prefs.notify !== false &&
      !prefs.quiet &&
      page !== 'run' &&
      !locked
    )
      say(
        prefs.privacy === false
          ? recent.title + ' · ' + t('已完成', 'Completed')
          : t('一项调度已完成，可在执行全景查看。', 'A run completed. View it in Live runs.'),
      )
    lastCompleted.current = recent?.id || '-'
  }, [recent?.id, who, space.id])
  useEffect(() => {
    if (locked) {
      rememberSearch(undefined)
      setDialogs([])
      setPanel(undefined)
      setDrawer(false)
    }
  }, [locked])
  useEffect(() => {
    if (!accessible || db.studio.devices.includes(who) || db.studio.disabled.includes(who)) {
      rememberSearch(undefined)
      setDialogs([])
      setPanel(undefined)
      setDrawer(false)
    }
  }, [accessible, who, db.studio.devices.includes(who), db.studio.disabled.includes(who)])
  const jobs = accessible ? pending(db, who) : []
  const attentionCount = attentionRuns.length + jobs.length + incoming.length
  const contactAllowed =
    contact === 'argo' ||
    (isChannel(contact)
      ? activeChannels(db, who).some((c) => c.id === contact)
      : activePeople(db).some((p) => p.id === contact))
  useEffect(() => {
    if (!contactAllowed) {
      setContact('argo')
      setPanel(undefined)
      setChatShown(!isNarrow())
    }
  }, [contactAllowed])
  const room = roomId(who, contact)
  const works = accessible ? db.works.filter((w) => isMember(w, who)) : []
  const modal = dialogs.at(-1)
  const show = useCallback((d: Dialog) => setDialogs((list) => [...list, d]), [])
  const pop = useCallback(() => setDialogs((list) => list.slice(0, -1)), [])
  const close = () => setDialogs([])
  const backSearch = searchReturn
    ? () => {
        show(searchReturn)
        rememberSearch(undefined)
      }
    : undefined
  const togglePanel = (v: Panel) =>
    setPanel((old) => (old?.type === v.type && old.id === v.id ? undefined : v))
  const navigate = (next: Page, selected?: string) => {
    rememberSearch(undefined)
    const scoped = !!selected && ['work', 'library', 'run', 'sessions', 'automations'].includes(next)
    const areaId = scoped ? currentSpace(state.current).id : null
    target(areaId)
    setTargetOrg(null)
    const hash =
      '#' +
      next +
      (selected ? '/' + selected : '') +
      (areaId ? '?space=' + encodeURIComponent(areaId) + '&org=' + org.id : '')
    if (window.location.hash !== hash)
      try {
        window.history.pushState(null, '', hash)
      } catch {
        /* A sandboxed offline preview may disallow history. */
      }
    setPage(next)
    setWorkId(selected)
    setDrawer(false)
  }
  const showChat = (id: string, nextPanel?: Panel, messageId?: string) => {
    close()
    navigate('messages')
    setContact(id)
    setChatShown(true)
    setPanel(nextPanel)
    setJump(messageId ? { id: messageId, at: Date.now() } : undefined)
  }
  const go = (next: Page, selected?: string) => {
    close()
    setPanel(undefined)
    navigate(next, selected)
    if (next === 'messages') setChatShown(!isNarrow())
  }
  const enter = (id: string, resumeLink = false) => {
    const s = db.studio.spaces.find((x) => x.id === id)
    if (!s || !s.members.includes(who) || s.locked) return
    update((d) => {
      switchArea(d, id)
    })
    save('sessionStorage', spaceKey, id)
    setContact('argo')
    if (resumeLink) go(page, workId)
    else go('home')
  }
  const plan = (goal: Omit<Goal, 'who' | 'lang'> & { lang?: Lang }, fromHome = false) => {
    if (!goal.prompt.trim()) return
    const r = makeRun({ who, lang, ...goal })
    update((d) => {
      d.studio.runs.unshift(r)
      if (fromHome) {
        delete d.unsent[who + '/goal']
        delete d.unsent[who + '/sources']
      }
    })
    go('run', r.id)
  }
  const showWork = (id: string) => go('work', id)
  const switchTo = (user: string, nextPanel?: Panel) => {
    save('sessionStorage', actorKey, user)
    setIdentity(user)
    if (!canEnter(db, user)) {
      setContact('argo')
      go('enterprise')
      return
    }
    showChat('argo', nextPanel ?? (window.innerWidth >= 1190 ? { type: 'inbox' } : undefined))
  }
  const changeLang = (value: Lang, system = false) => {
    save('localStorage', preference, system ? 'system' : value)
    if (!system && prefs.lang === 'system') setPrefs({ lang: value })
    setLang(value)
  }
  const reset = () => {
    resetPreviews(org.id)
    update((data) => {
      delete data.areas
      Object.assign(data, newCleanOrganization(org))
    })
    save('sessionStorage', spaceKey, org.space)
    lock(false)
    save('sessionStorage', actorKey, 'lin')
    setIdentity('lin')
    go('home')
    say(t('示例已重置', 'Sample restored'))
  }
  const openTask = (id: string, origin?: string) => {
    close()
    setPanel({ type: 'task', id, origin })
  }
  const view = (task: Task, v?: number) => show({ type: 'review', id: task.id, v: v ?? task.versions.length })
  const act = (task: Task) => {
    if ((task.stage === 'revise' || task.stage === 'start') && task.by === who)
      show({ type: 'revise', id: task.id, v: task.versions.length })
    else if (task.versions.length) view(task)
    else openTask(task.id)
  }
  const jobClick = (job: Job) => {
    if (job.type === 'reassign' && job.task) show({ type: 'editTask', id: job.task.id, source: job.w.id })
    else if (job.type === 'retry' && job.task)
      show({ type: 'revise', id: job.task.id, v: job.task.versions.length })
    else if (job.task) act(job.task)
    else show({ type: 'closeWork', id: job.w.id })
  }
  const draft = (source = 'work', body = '', files: string[] = []) => {
    const saveNew = (d: Draft) =>
      update((data) => {
        data.drafts[who] = d
      })
    if (!state.current.drafts[who]) saveNew(emptyDraft(who, lang, source, body, files, state.current))
    else if (
      body &&
      (state.current.drafts[who].source !== source ||
        body !== state.current.drafts[who].requirement ||
        JSON.stringify(files) !== JSON.stringify(state.current.drafts[who].files))
    ) {
      show({ type: 'draft', mode: 'conflict', id: source, source: JSON.stringify({ body, files }) })
      return
    }
    show({ type: 'draft' })
  }
  const openRelated = (w: Work, task: Task) => {
    const existing =
      state.current.messages.find((m) => m.room === bot(who) && m.work === w.id && m.kind === 'card') ||
      state.current.messages.find((m) => m.room === bot(who) && m.task === task.id)
    showChat('argo', { type: 'thread', id: task.id }, existing?.id)
  }
  return {
    db,
    space,
    org,
    targetOrg,
    switchOrganization,
    targetSpace,
    accessible,
    requests,
    incoming,
    rememberSearch,
    backSearch,
    attentionRuns,
    attentionCount,
    enter,
    prefs,
    setPrefs,
    admin,
    runs,
    plan,
    drawer,
    setDrawer,
    collapsed,
    collapse,
    online,
    locked: locked || db.studio.disabled.includes(who) || db.studio.devices.includes(who),
    lock,
    lang,
    who,
    page,
    contact,
    room,
    narrow,
    workId,
    works,
    jobs,
    modal,
    dialogs,
    toast,
    t,
    temporary,
    chatShown,
    panel,
    jump,
    update,
    changeLang,
    switchTo,
    reset,
    go,
    show,
    close,
    pop,
    say,
    showChat,
    showWork,
    view,
    act,
    jobClick,
    draft,
    openRelated,
    setPanel,
    togglePanel,
    setChatShown,
    openTask,
  }
}
export type Controller = ReturnType<typeof useController>
const Store = createContext<Controller | null>(null)
export const useApp = () => useContext(Store)!
function WorkspaceProvider({
  org,
  switchOrganization,
  children,
}: {
  org: Organization
  switchOrganization: (o: Organization, follow?: boolean) => void
  children: ReactNode
}) {
  const app = useController(org, switchOrganization)
  return <Store.Provider value={app}>{children}</Store.Provider>
}
export function Provider({ children }: { children: ReactNode }) {
  const [org, setOrg] = useState<Organization>(
    () => organizationOf(safeGet('sessionStorage', orgLocation)) ?? localOrganization,
  )
  const switchOrganization = (next: Organization, follow = false) => {
    if (!follow)
      try {
        window.history.pushState(null, '', '#home')
      } catch {
        location.hash = 'home'
      }
    save('sessionStorage', orgLocation, next.id)
    setOrg(next)
  }
  return (
    <WorkspaceProvider key={org.id} org={org} switchOrganization={switchOrganization}>
      {children}
    </WorkspaceProvider>
  )
}
