import { useEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  ArrowUpRight,
  ArrowRight,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronRight,
  Check,
  CircleDashed,
  FileSearch,
  FileText,
  Globe,
  Layers3,
  ListChecks,
  Mail,
  MoreHorizontal,
  Network,
  Paperclip,
  Plus,
  Radio,
  ScrollText,
  SlidersHorizontal,
  Sparkles,
  X,
  Zap,
  MessagesSquare,
} from 'lucide-react'
import { useApp } from './app'
import type { Platform, Run } from './studio'
import { connections, platforms, planSources, recipes, sourceInfo, userAccess } from './studio'
import { person, shortTime, canReadDoc, stamp, day, verbs } from './model'
import { Blank, FileIcon, IconButton, Modal, Toggle } from './ui'
import { Horizon, Mark, Marks, RunPill } from './Marks'
import { typeName } from './Team'
import { TeamMethod, MethodAccess } from './Methods'
import { canUseMethod } from './publishing'
import { HomeBar } from './Shell'
export const recipeIcons = [ChartNoAxesCombined, CalendarDays, Mail, ListChecks, Layers3, FileSearch]
export function GoalForm({ quick = false }: { quick?: boolean }) {
  const { t, plan, prefs, lang, who, db, update, show, go, draft, say } = useApp()
  const key = who + '/goal',
    sourceKey = who + '/sources'
  const prompt = db.unsent[key] ?? ''
  const set = (p: string) =>
    update((d) => {
      d.unsent[key] = p
    })
  const cfg: { mode?: 'auto' | 'ask' | 'team'; tools?: Platform[]; files?: string[] } = JSON.parse(
    db.unsent[sourceKey] || '{}',
  )
  const { mode = 'auto', tools, files = [] } = cfg
  const configure = (patch: typeof cfg) =>
    update((d) => {
      d.unsent[sourceKey] = JSON.stringify({ ...cfg, ...patch })
    })
  const [menu, setMenu] = useState<'platform' | 'file' | 'mode'>()
  const ref = useRef<HTMLTextAreaElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [search, filter] = useState('')
  const [drag, dragging] = useState(false)
  const [highlight, point] = useState(0)
  const addLocal = (incoming: FileList) => {
    setMenu(undefined)
    dragging(false)
    if (incoming.length !== 1) {
      say(t('请每次添加一份文件。', 'Add one file at a time.'))
      return
    }
    show({ type: 'intake', mode: 'goal', file: incoming[0] })
  }
  const info = sourceInfo(t),
    connected = connections(db, who)
  const suggested = tools === undefined && mode === 'auto' ? planSources(prompt) : []
  const chosenTools = tools ?? suggested
  const fileList = db.docs.filter((f) => canReadDoc(db, f, who))
  const q = search.toLocaleLowerCase().trim()
  const targets = platforms.filter((p) =>
    (p + ' ' + info[p].name + ' ' + info[p].area + ' ' + info[p].scope).toLocaleLowerCase().includes(q),
  )
  const found = fileList.filter((f) => f.name.toLocaleLowerCase().includes(q))
  const reset = () => {
    update((d) => {
      delete d.unsent[key]
      delete d.unsent[sourceKey]
    })
    ref.current?.focus()
  }
  const modes = [
    {
      id: 'auto',
      icon: Network,
      label: t('自动调度', 'Orchestrate'),
      hint: t('先检查跨平台执行计划', 'Review a cross-platform plan first'),
    },
    {
      id: 'ask',
      icon: MessagesSquare,
      label: t('问一问', 'Ask Argo'),
      hint: t('使用资料回答，保留在个人会话', 'Ask privately with selected context'),
    },
    {
      id: 'team',
      icon: ListChecks,
      label: t('分配任务', 'Assign'),
      hint: t('起草可交给同事验收的事项', 'Create a work item for review'),
    },
  ] as const
  const selected = modes.find((m) => m.id === mode) ?? modes[0]
  const submit = () => {
    if (!prompt.trim()) return
    if (mode === 'team') {
      draft('home', prompt.trim(), files)
      return
    }
    if (mode === 'ask') {
      show({ type: 'newSession', source: prompt.trim(), mode: JSON.stringify(files) })
      return
    }
    plan({ prompt, lang, tools, files }, true)
  }
  const insert = (i: number) => {
    const r = recipes(t)[i]
    set(r.prompt)
    configure({ mode: 'auto', tools: r.tools })
    setMenu(undefined)
    requestAnimationFrame(() => ref.current?.focus())
  }
  useEffect(() => {
    filter('')
    point(0)
    if (!menu) return
    function outside(e: Event) {
      if (!box.current?.contains(e.target as Node)) setMenu(undefined)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing) {
        e.preventDefault()
        setMenu(undefined)
        ref.current?.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', key)
    }
  }, [menu])
  useEffect(() => {
    if (!menu) return
    box.current
      ?.querySelectorAll('.picker-options .toggle-line')
      .forEach((x, i) => x.classList.toggle('key-choice', i === highlight))
  }, [highlight, q, menu, found.length])
  const option = (p: Platform) => {
    const list = chosenTools
    const result = list.includes(p) ? list.filter((x) => x !== p) : [...list, p]
    configure({ tools: result })
  }
  return (
    <>
      <div
        ref={box}
        className={'goal-box ' + (prompt.trim() ? 'filled' : '') + (drag ? ' dropping' : '')}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault()
            e.dataTransfer.dropEffect = 'copy'
            dragging(true)
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) dragging(false)
        }}
        onDrop={(e) => {
          if (e.dataTransfer.files.length) {
            e.preventDefault()
            addLocal(e.dataTransfer.files)
          }
        }}
        onPaste={(e) => {
          if (e.clipboardData.files.length) {
            e.preventDefault()
            addLocal(e.clipboardData.files)
          }
        }}
      >
        {drag && (
          <div className="drop-scope">
            <Paperclip size={19} />
            <strong>{t('松开后预览文件', 'Drop to preview')}</strong>
            <small>TXT · MD · CSV · JSON ≤ 64 KB</small>
          </div>
        )}
        <textarea
          data-first
          className="goal-input"
          ref={ref}
          maxLength={4000}
          value={prompt}
          rows={2}
          aria-label={t('工作要求', 'Your brief')}
          placeholder={
            mode === 'team'
              ? t('描述需要交付和验收的工作…', 'Describe what needs to be delivered and reviewed…')
              : mode === 'ask'
                ? t('向 Argo 提问…', 'Ask Argo…')
                : t(
                    '把任务交给 Argo，输入 @ 指定平台或添加资料…',
                    'Give Argo a task. Type @ to select platforms or add files…',
                  )
          }
          onChange={(e) => {
            const v = e.target.value
            if (
              /(?:^|[\s，。、：\p{Script=Han}])@$/u.test(v) &&
              mode === 'auto' &&
              !(e.nativeEvent as InputEvent).isComposing
            ) {
              set(v.slice(0, -1))
              setMenu('platform')
              requestAnimationFrame(() =>
                box.current?.querySelector<HTMLInputElement>('.picker-find')?.focus(),
              )
            } else set(v)
          }}
          onKeyDown={(e) => {
            if (
              e.key === 'Enter' &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing &&
              (!prefs.enter || e.ctrlKey || e.metaKey)
            ) {
              e.preventDefault()
              submit()
            }
          }}
        />
        {(files.length > 0 || (mode === 'auto' && (tools !== undefined || suggested.length > 0))) && (
          <div className="source-tags">
            {!!suggested.length && <small className="source-hint">{t('建议读取', 'Suggested')}</small>}
            {mode === 'auto' &&
              chosenTools.map((id) => (
                <button key={id} title={t('移除 ', 'Remove ') + info[id].name} onClick={() => option(id)}>
                  <Mark id={id} size={16} />
                  {info[id].name}
                  {!connected.includes(id) && <span className="orange">{t('未连接', 'Disconnected')}</span>}
                  <X size={13} />
                </button>
              ))}
            {mode === 'auto' && tools?.length === 0 && (
              <button onClick={() => configure({ tools: undefined })}>
                {t('不使用平台', 'No platforms')}
                <X size={13} />
              </button>
            )}
            {files.map((id) => (
              <button key={id} onClick={() => configure({ files: files.filter((f) => f !== id) })}>
                <Paperclip size={13} />
                <span className="cut">
                  {fileList.find((f) => f.id === id)?.name ?? t('资料已失效', 'Source unavailable')}
                </span>
                <X size={13} />
              </button>
            ))}
          </div>
        )}
        <div className="goal-bottom">
          <IconButton
            label={t('添加资料', 'Add sources')}
            className="goal-plus"
            onClick={() => setMenu(menu === 'file' ? undefined : 'file')}
          >
            <Plus size={20} />
          </IconButton>
          <button className="mode-select" onClick={() => setMenu(menu === 'mode' ? undefined : 'mode')}>
            <selected.icon size={17} />
            {selected.label}
            <ChevronDown size={14} />
          </button>
          <div className="gap-fill" />
          {mode === 'auto' && (
            <button
              className="platform-picker"
              title={t('选择平台', 'Choose platforms')}
              aria-label={t('选择平台', 'Choose platforms')}
              onClick={() => setMenu(menu === 'platform' ? undefined : 'platform')}
            >
              {connected.length && tools?.length !== 0 ? (
                <Marks ids={chosenTools.length ? chosenTools : connected} limit={3} size={19} stack />
              ) : (
                <Globe size={16} />
              )}
              <ChevronDown size={14} />
            </button>
          )}
          {prompt && (
            <IconButton label={t('清空输入', 'Clear brief')} onClick={reset}>
              <X size={15} />
            </IconButton>
          )}
          <button
            className="goal-send"
            disabled={!prompt.trim()}
            onClick={submit}
            title={t('继续', 'Continue')}
            aria-label={t('继续', 'Continue')}
          >
            <ArrowUp size={21} strokeWidth={2.4} />
          </button>
        </div>
        {menu && (
          <div className={'picker ' + menu + (quick ? ' in-quick' : '')}>
            <div className="picker-head">
              <b>
                {menu === 'file'
                  ? t('添加资料', 'Add sources')
                  : menu === 'mode'
                    ? t('工作方式', 'Choose a mode')
                    : t('选择平台', 'Choose platforms')}
              </b>
              <IconButton
                label={t('完成选择', 'Done')}
                onClick={() => {
                  setMenu(undefined)
                  ref.current?.focus()
                }}
              >
                <Check size={16} />
              </IconButton>
            </div>
            {menu !== 'mode' && (
              <input
                className="picker-find"
                type="search"
                maxLength={100}
                value={search}
                aria-label={
                  menu === 'platform' ? t('搜索平台', 'Search platforms') : t('搜索资料', 'Search files')
                }
                placeholder={
                  menu === 'platform' ? t('搜索平台…', 'Search platforms…') : t('搜索资料…', 'Search files…')
                }
                onChange={(e) => {
                  filter(e.target.value)
                  point(0)
                  box.current?.querySelector('.picker-options')?.scrollTo(0, 0)
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return
                  const options = box.current?.querySelectorAll<HTMLButtonElement>(
                    '.picker-options .toggle-line',
                  )
                  if (!options?.length) return
                  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    e.preventDefault()
                    const pos = (highlight + (e.key === 'ArrowUp' ? -1 : 1) + options.length) % options.length
                    point(pos)
                    options[pos]?.scrollIntoView({ block: 'nearest' })
                  }
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    options[highlight]?.click()
                    setMenu(undefined)
                    ref.current?.focus()
                  }
                }}
              />
            )}
            <div className="picker-options scroll">
              {menu !== 'mode' && !(menu === 'file' ? found : targets).length && (
                <p className="picker-none">
                  {q ? t('没有匹配结果', 'No matches') : t('请从本机添加一份文本', 'Add a local text file')}
                </p>
              )}
              {menu === 'file' ? (
                found.map((f) => (
                  <Toggle
                    key={f.id}
                    value={files.includes(f.id)}
                    onClick={() =>
                      configure({
                        files: files.includes(f.id) ? files.filter((v) => v !== f.id) : [...files, f.id],
                      })
                    }
                  >
                    <FileIcon kind={f.type} small />
                    <span className="cut">{f.name}</span>
                  </Toggle>
                ))
              ) : menu === 'mode' ? (
                modes.map((m) => (
                  <button
                    className="tool-choice"
                    key={m.id}
                    onClick={() => {
                      configure({ mode: m.id })
                      setMenu(undefined)
                      ref.current?.focus()
                    }}
                  >
                    <m.icon size={18} />
                    <span>
                      <b>{m.label}</b>
                      <small>{m.hint}</small>
                    </span>
                    {m.id === mode && <Check size={15} />}
                  </button>
                ))
              ) : (
                <>
                  {!q && (
                    <Toggle value={!tools} onClick={() => configure({ tools: undefined })}>
                      <Sparkles size={17} />
                      {t('由 Argo 选择', 'Let Argo choose')}
                    </Toggle>
                  )}
                  {targets.map((p) => (
                    <Toggle key={p} value={chosenTools.includes(p)} onClick={() => option(p)}>
                      <Mark id={p} size={18} />
                      {info[p].name}
                      <small>{userAccess(db, who, p).enabled ? '' : t('未连接', 'Disconnected')}</small>
                    </Toggle>
                  ))}
                </>
              )}
            </div>
            {menu !== 'mode' && (
              <button
                className="picker-foot"
                onClick={() => {
                  setMenu(undefined)
                  if (menu === 'platform') go('platforms')
                  else show({ type: 'intake', mode: 'goal' })
                }}
              >
                {menu === 'platform'
                  ? t('管理平台连接', 'Manage connections')
                  : t('从本机添加', 'Add local files')}
                <ArrowUpRight size={14} />
              </button>
            )}
          </div>
        )}
      </div>
      {!quick && (
        <div className="prompts">
          {recipes(t)
            .slice(0, 4)
            .map((r, i) => {
              const Icon = recipeIcons[i]
              return (
                <button title={r.prompt} key={r.title} onClick={() => insert(i)}>
                  <Icon size={16} />
                  {r.short}
                </button>
              )
            })}
          <button aria-label={t('更多模板', 'More templates')} onClick={() => show({ type: 'templates' })}>
            <MoreHorizontal size={17} />
          </button>
        </div>
      )}
    </>
  )
}
export function Quick() {
  const { t } = useApp()
  return (
    <Modal title={t('快速交给 Argo', 'Quick task')} wide>
      <div className="quick-goal">
        <GoalForm quick />
      </div>
    </Modal>
  )
}
export function Templates() {
  const { t, db, who, plan, show } = useApp()
  return (
    <Modal title={t('工作模板', 'Task templates')} wide>
      <div className="preset-grid">
        {db.studio.templates
          .filter((x) => canUseMethod(db, x, who) && x.tasks)
          .map((method) => (
            <TeamMethod key={method.id} method={method} />
          ))}
        {[
          ...db.studio.templates
            .filter((x) => canUseMethod(db, x, who) && !x.tasks)
            .map((x) => ({ ...x, title: x.name })),
          ...recipes(t),
        ].map((r, i) => {
          const Icon = 'id' in r ? Zap : recipeIcons[recipes(t).findIndex((x) => x.title === r.title)] || Zap
          return (
            <div className="preset" key={i}>
              <div className="line-between">
                <Icon size={19} />
                <Marks ids={r.tools} size={17} />
              </div>
              <h3>{r.title}</h3>
              <p>{r.prompt}</p>
              <div className="line-between">
                <button
                  className="link"
                  onClick={() =>
                    plan({
                      title: r.title,
                      prompt: r.prompt,
                      tools: r.tools,
                      ...('id' in r
                        ? { format: r.format, focus: r.focus, ...(r.lang ? { lang: r.lang } : {}) }
                        : {}),
                    })
                  }
                >
                  {t('查看计划', 'Plan')}
                  <ArrowRight size={14} />
                </button>
                {!('id' in r) && (
                  <button
                    className="link muted"
                    onClick={() => show({ type: 'schedule', source: JSON.stringify(r) })}
                  >
                    {t('定时执行', 'Schedule')}
                  </button>
                )}
              </div>
              {'id' in r && <MethodAccess method={r} />}
            </div>
          )
        })}
      </div>
    </Modal>
  )
}
export function RunGlyph({ r }: { r: Run }) {
  const i = r.recipe
  const Icon = i != null ? recipeIcons[i] || ScrollText : ScrollText
  return (
    <span className={'run-glyph color-' + (i ?? 'doc')}>
      <Icon size={19} />
    </span>
  )
}
export function Home() {
  const { t, who, go, runs, jobs, works, db, jobClick, showWork, show, incoming, attentionCount } = useApp()
  const [all, expand] = useState(false)
  const [tab, setTab] = useState(0)
  const [filter, setFilter] = useState('all')
  const [menu, setMenu] = useState(false)
  const hour = new Date().getHours()
  const greeting =
    hour < 6
      ? t('夜深了', 'Good evening')
      : hour < 12
        ? t('早上好', 'Good morning')
        : hour < 18
          ? t('下午好', 'Good afternoon')
          : t('晚上好', 'Good evening')
  const user = person(who)
  const live = runs.filter((r) => !r.archived)
  const shown = live
    .filter((r) => tab !== 1 || ['paused', 'blocked', 'plan'].includes(r.status))
    .filter(
      (r) =>
        filter === 'all' ||
        (filter === 'active'
          ? ['running', 'queue', 'paused', 'blocked'].includes(r.status)
          : r.status === filter),
    )
  const tasks = works.filter((w) => !w.archived && (!w.completed || tab === 0))
  const pendingCount = attentionCount
  const list = tasks.flatMap((w) => {
    const actions = jobs.filter((j) => j.w.id === w.id)
    if (
      filter !== 'all' &&
      !(filter === 'done' && w.completed) &&
      !(filter === 'active' && !w.completed) &&
      !(filter === 'stopped' && w.tasks.some((a) => a.stage === 'stopped'))
    )
      return []
    return (tab === 1 ? actions : [actions[0]]).map((job) => {
      const a = job?.task || w.tasks[0]
      const time = job?.time || w.completed || Math.max(...w.tasks.map((a) => a.history.at(-1)!.time))
      return {
        id: w.id,
        priority: job ? 1 : 0,
        time,
        node: (
          <button
            key={w.id + '-' + a.id}
            className="home-row"
            onClick={() => (job ? jobClick(job) : showWork(w.id))}
          >
            <span className="run-glyph color-5">
              <FileText size={19} />
            </span>
            <span className="work-label">
              <b className="cut">{w.title}</b>
              <small className="cut">
                {job?.type === 'revise'
                  ? person(a.reviewer).name + t(' 提出了修改意见', ' requested changes')
                  : a.title}
              </small>
            </span>
            <span className="row-context">
              <span className="subtle-tag">
                {w.id}
                {tab === 1 && job?.task ? ' · ' + a.id : ''}
              </span>
            </span>
            <span className={'run-pill ' + (job ? 'plan' : w.completed ? 'done' : '')}>
              <CircleDashed size={14} />
              {job ? verbs(t)[job.type] : w.completed ? t('已完成', 'Completed') : t('跟进中', 'Tracking')}
            </span>
            <time>{shortTime(time, t)}</time>
            <ChevronRight className="row-arrow" size={15} />
          </button>
        ),
      }
    })
  })
  const approvals =
    filter !== 'all'
      ? []
      : incoming.map((req) => ({
          id: req.id,
          priority: 1,
          time: req.time,
          node: (
            <button className="home-row" key={req.id} onClick={() => show({ type: 'request', id: req.id })}>
              <span className="run-glyph color-3">
                <ListChecks size={19} />
              </span>
              <span className="work-label">
                <b className="cut">
                  {typeName(req.kind, t)} · {person(req.owner).name}
                </b>
                <small className="cut">{req.note}</small>
              </span>
              <span className="row-context" />
              <span className="run-pill plan">
                <CircleDashed size={14} />
                {t('查看申请', 'View request')}
              </span>
              <time>{shortTime(req.time, t)}</time>
              <ChevronRight className="row-arrow" size={15} />
            </button>
          ),
        }))
  const rows = [
    ...approvals,
    ...list,
    ...shown.map((r) => ({
      id: r.id,
      priority: r.pinned ? 3 : r.status === 'done' || r.status === 'stopped' ? 0 : 2,
      time: r.at,
      node: (
        <button key={r.id} className="home-row" onClick={() => go('run', r.id)}>
          <RunGlyph r={r} />
          <span className="work-label">
            <b className="cut">{r.title}</b>
            <small className="cut">
              {r.output
                ?.split('\n')
                .find((x) => x.startsWith('•'))
                ?.slice(2)
                .replace(/\s*\[\d+\]$/, '') || r.prompt}
            </small>
          </span>
          <span className="row-context">
            {r.tools.length ? (
              <Marks ids={r.tools} size={17} limit={3} />
            ) : (
              <small>{t('本地', 'Local')}</small>
            )}
          </span>
          <RunPill s={r.status} />
          <time title={day(r.at, t) + ' ' + stamp(r.at)}>{shortTime(r.at, t)}</time>
          <ChevronRight className="row-arrow" size={15} />
        </button>
      ),
    })),
  ].sort((a, b) => b.priority - a.priority || b.time - a.time)
  return (
    <main className="home-page scroll">
      <HomeBar />
      <div className="home-body">
        <div className="welcome">
          <Horizon />
          <div className="greeting">
            <h1>
              {greeting}
              {t('，', ', ')}
              {user.name}
            </h1>
            <p>{t('今天想让 Argo 帮你完成什么？', 'What would you like Argo to do?')}</p>
          </div>
        </div>
        <GoalForm />
        <div className="recents">
          <div className="recents-head">
            <button
              className={!tab ? 'selected' : ''}
              onClick={() => {
                setTab(0)
                expand(false)
                setMenu(false)
                setFilter('all')
              }}
            >
              {t('最近任务', 'Recent tasks')}
            </button>
            <button
              className={tab === 1 ? 'selected' : ''}
              onClick={() => {
                setTab(1)
                expand(false)
                setMenu(false)
                setFilter('all')
              }}
            >
              {t('待我处理', 'Needs attention')}
              {pendingCount > 0 && <em>{pendingCount}</em>}
            </button>
            <div className="gap-fill" />
            {db.drafts[who] && (
              <button className="link" onClick={() => show({ type: 'draft' })}>
                {t('草稿', 'Draft')}
              </button>
            )}
            {!tab && (
              <div className="relative">
                <IconButton
                  className={filter !== 'all' ? 'accent' : ''}
                  label={t('筛选', 'Filter')}
                  onClick={() => setMenu(!menu)}
                >
                  <SlidersHorizontal size={16} />
                </IconButton>
                {menu && (
                  <div className="popover home-filter">
                    {[
                      ['all', t('全部', 'All')],
                      ['active', t('进行中', 'Active')],
                      ['done', t('已完成', 'Completed')],
                      ['stopped', t('已停止', 'Stopped')],
                    ].map(([id, name]) => (
                      <button
                        key={id}
                        onClick={() => {
                          setFilter(id)
                          setMenu(false)
                        }}
                      >
                        {name}
                        {id === filter && <Check size={14} />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <button className="open-all" onClick={() => go('panorama')}>
              <Radio size={16} />
              {t('执行全景', 'Live runs')}
              <ArrowUpRight size={13} />
            </button>
          </div>
          {rows.slice(0, all || tab ? rows.length : 8).map((x) => x.node)}
          {!rows.length && (
            <Blank
              title={
                tab ? t('暂时没有待处理任务', 'You’re all caught up') : t('暂无任务', 'No matching tasks')
              }
              sub={t('可以直接输入目标，也可以选择模板。', 'Enter a goal or choose a template.')}
            />
          )}
          {!tab && rows.length > 8 && (
            <button className="link" onClick={() => expand(!all)}>
              {all ? t('收起', 'Show less') : t('查看全部', 'Show all')}
              <ArrowRight size={14} />
            </button>
          )}
        </div>
      </div>
    </main>
  )
}
