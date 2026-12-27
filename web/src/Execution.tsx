import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Clock3,
  Copy,
  Download,
  FilePlus,
  FileText,
  History,
  Layers,
  Library,
  ListChecks,
  LoaderCircle,
  LockKeyhole,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  Pause,
  Pencil,
  Pin,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Square,
  Columns3,
  List,
  Search,
  AlertCircle,
  SquareArrowOutUpRight,
  NotebookPen,
} from 'lucide-react'
import { useApp } from './app'
import type { Controller } from './app'
import { canReadDoc, day, stamp, latest, person } from './model'
import {
  moveRun,
  ownRun,
  saveReport,
  savedReport,
  elapsed,
  blockers,
  sourceInfo,
  runLabel,
  platforms,
  userAccess,
  stepCount,
  planSources,
  scheduleSuggestion,
  destination,
  used,
} from './studio'
import type { Run, Platform } from './studio'
import { Mark, RunPill, Marks } from './Marks'
import { Blank, FileIcon, IconButton, Modal, Tabs, Toggle, State } from './ui'
import { RunGlyph } from './Home'
import { PageView } from './Work'
import { SearchBox } from './Panels'
import { formatNames, formats, outputFormat, reportLayout, suggestedFocus, sourceRecords } from './report'
import type { OutputOptions, Format } from './report'
import { SuperAgentPanel } from './SuperAgentPanel'

export function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name.replaceAll(/[\\/:*?"<>|]/g, '-')
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 3000)
}
export async function copyText(text: string, app: Pick<Controller, 'say' | 't'>) {
  const { t, say } = app
  try {
    await navigator.clipboard.writeText(text)
    say(t('已复制', 'Copied'))
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    ;(document.querySelector('dialog[open]:last-of-type') ?? document.body).append(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    say(
      ok
        ? t('已复制', 'Copied')
        : t('复制受限，请手动选择文字', 'Copy unavailable. Select the text instead.'),
    )
  }
}

export function SourcePicker({
  tools,
  onTools,
  files = [],
  onFiles,
  fixedTools,
}: {
  tools: Platform[]
  fixedTools?: boolean
  onTools: (v: Platform[]) => void
  files?: string[]
  onFiles?: (v: string[]) => void
}) {
  const { t, db, who, show } = useApp(),
    info = sourceInfo(t)
  const [tab, setTab] = useState(0)
  return (
    <div className="choose-sources">
      {onFiles && !fixedTools && (
        <Tabs active={tab} onChange={setTab} labels={[t('平台', 'Platforms'), t('资料库', 'Library')]} />
      )}
      {fixedTools && <small>{t('可追加个人资料', 'Optional files')}</small>}
      {tab === 0 && !fixedTools
        ? platforms.map((p) => {
            const a = userAccess(db, who, p)
            return (
              <div className="source-option" key={p}>
                <Toggle
                  value={tools.includes(p)}
                  onClick={() => onTools(tools.includes(p) ? tools.filter((x) => x !== p) : [...tools, p])}
                >
                  <Mark id={p} size={22} />
                  <span>
                    <b>{info[p].name}</b>
                    <small>{info[p].scope}</small>
                  </span>
                </Toggle>
                <button
                  className={'link ' + (a.enabled ? 'muted' : '')}
                  onClick={() => show({ type: 'connector', id: p })}
                >
                  {a.enabled ? t('范围', 'Scope') : t('连接', 'Connect')}
                  <ChevronRight size={14} />
                </button>
              </div>
            )
          })
        : db.docs
            .filter((f) => canReadDoc(db, f, who))
            .map((f) => (
              <div className="source-option" key={f.id}>
                <Toggle
                  value={files.includes(f.id)}
                  onClick={() =>
                    onFiles?.(files.includes(f.id) ? files.filter((x) => x !== f.id) : [...files, f.id])
                  }
                >
                  <FileIcon kind={f.type} />
                  <span>
                    <b>{f.name}</b>
                    <small>
                      v{f.v} · {f.size}
                    </small>
                  </span>
                </Toggle>
                <button className="link muted" onClick={() => show({ type: 'file', id: f.id })}>
                  {t('预览', 'Preview')}
                </button>
              </div>
            ))}
    </div>
  )
}
export function FormatFields({
  options,
  patch,
}: {
  options: OutputOptions & { prompt: string }
  patch: (patch: OutputOptions) => void
}) {
  const { t } = useApp()
  return (
    <div className="format-fields">
      <label className="form-group">
        {t('结果格式', 'Report format')}
        <select
          value={options.format ?? 'auto'}
          onChange={(e) => patch({ format: e.target.value as Format })}
        >
          {formats.map((f) => (
            <option key={f} value={f}>
              {formatNames(t)[f]}
            </option>
          ))}
        </select>
      </label>
      <label className="form-group">
        {t('筛选关键词', 'Filter by keyword')}
        <input
          aria-label={t('筛选关键词', 'Filter by keyword')}
          placeholder={t('可选，多个词用逗号分开', 'Optional, comma-separated')}
          maxLength={120}
          value={options.focus ?? suggestedFocus(options.prompt)}
          onChange={(e) => patch({ focus: e.target.value })}
        />
      </label>
    </div>
  )
}
export function EditPlan({ id }: { id: string }) {
  const { db, who, t, update, pop } = useApp()
  const r = ownRun(db, id, who)
  const [options, patch] = useState<OutputOptions>({ focus: r?.focus, format: r?.format })
  const [original] = useState(() => JSON.stringify(r))
  const [error, flag] = useState('')
  const [tools, setTools] = useState(r?.tools || [])
  const [files, setFiles] = useState(r?.files || [])
  const [prompt, setPrompt] = useState(r?.prompt || '')
  const [title, setTitle] = useState(r?.title || '')
  const [lang, setLang] = useState(r?.lang || 'zh')
  if (!r || r.archived || !['plan', 'paused', 'blocked', 'stopped'].includes(r.status))
    return (
      <Modal title={t('计划已变更', 'Plan changed')}>
        <Blank title={t('请返回执行记录核对', 'Return to the run')} />
      </Modal>
    )
  return (
    <Modal
      title={t('调整执行计划', 'Edit plan')}
      footer={
        <>
          <button className="btn" onClick={pop}>
            {t('取消', 'Cancel')}
          </button>
          <button
            className="btn primary"
            disabled={!title.trim() || !prompt.trim()}
            onClick={() => {
              if (
                update((d) => {
                  const x = ownRun(d, id, who)
                  if (
                    !x ||
                    JSON.stringify(x) !== original ||
                    (x.status !== 'plan' && !moveRun(d, id, who, 'edit'))
                  )
                    return false
                  Object.assign(x, {
                    ...options,
                    tools,
                    files: files.filter((id) => d.docs.some((f) => f.id === id && canReadDoc(d, f, who))),
                    title: title.trim(),
                    prompt: prompt.trim(),
                    lang,
                    recipe: prompt === x.prompt ? x.recipe : undefined,
                  })
                })
              )
                pop()
              else flag(t('执行记录已更新，请重新打开计划。', 'Run changed. Reopen the plan.'))
            }}
          >
            {t('保存计划', 'Save plan')}
          </button>
        </>
      }
    >
      {error && <p className="error">{error}</p>}
      {r.status !== 'plan' && (
        <p className="hint">
          {t(
            '保存后会清空本次进度，重新确认计划后再执行。',
            'Saving clears partial progress and requires a new confirmation.',
          )}
        </p>
      )}
      {files.some((id) => !db.docs.some((f) => f.id === id && canReadDoc(db, f, who))) && (
        <p className="notice warn">
          {t(
            '保存时将移除已失效的附件。请在资料库中重新选择。',
            'Saving removes unavailable sources. Reselect files in Library.',
          )}
        </p>
      )}
      <label className="form-group">
        {t('任务名称', 'Task name')}
        <input value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="form-group">
        {t('目标', 'Goal')}
        <textarea rows={3} maxLength={4000} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
      </label>
      <div className="line-between">
        <button className="link" onClick={() => setTools(planSources(prompt))}>
          {t('重新匹配平台', 'Match platforms again')}
        </button>
        <select
          value={lang}
          aria-label={t('结果语言', 'Output language')}
          onChange={(e) => setLang(e.target.value === 'zh' ? 'zh' : 'en')}
        >
          <option value="zh">简体中文</option>
          <option value="en">English</option>
        </select>
      </div>
      <FormatFields options={{ ...options, prompt }} patch={(v) => patch({ ...options, ...v })} />
      <SourcePicker tools={tools} onTools={setTools} files={files} onFiles={setFiles} />
    </Modal>
  )
}
function Stopwatch({ r }: { r: Run }) {
  const [now, set] = useState(Date.now())
  useEffect(() => {
    if (r.status !== 'running') return
    const id = window.setInterval(() => set(Date.now()), 500)
    return () => clearInterval(id)
  }, [r.status])
  return <time>{(elapsed(r, now) / 1000).toFixed(1)} s</time>
}
function RunControls({ r, compact = false }: { r: Run; compact?: boolean }) {
  const { t, db, who, update, say, show } = useApp()
  const [stop, setStop] = useState(false)
  const act = (cmd: Parameters<typeof moveRun>[3]) => {
    if (!update((d) => moveRun(d, r.id, who, cmd)))
      say(t('状态已变化，请核对最新记录', 'Status changed. Check the latest run.'))
  }
  const s = r.status
  const issues = blockers(db, r, t)
  if (r.archived)
    return (
      <button className="btn" onClick={() => act('archive')}>
        <RotateCcw size={15} />
        {t('取消归档', 'Restore')}
      </button>
    )
  if (s === 'done') return null
  const start =
    s === 'plan'
      ? t('确认执行', 'Run plan')
      : s === 'stopped'
        ? t('重新执行', 'Run again')
        : t('继续执行', 'Resume')
  return (
    <div className="control-bank">
      {['plan', 'paused', 'blocked', 'stopped'].includes(s) && !compact && (
        <button
          className="btn"
          onClick={() => {
            show({ type: 'plan', id: r.id })
          }}
        >
          <Pencil size={14} />
          {t('调整计划', 'Edit plan')}
        </button>
      )}
      {s === 'running' && (
        <button className="btn" onClick={() => act('pause')}>
          <Pause size={14} />
          {t('暂停', 'Pause')}
        </button>
      )}
      {['running', 'paused', 'queue', 'blocked'].includes(s) && (
        <button className="btn" onClick={() => setStop(true)}>
          <Square size={13} />
          {s === 'queue' ? t('撤回', 'Withdraw') : t('停止', 'Stop')}
        </button>
      )}
      {!['running', 'queue'].includes(s) && (
        <button
          className="btn primary"
          disabled={!!issues.length}
          onClick={() => act('start')}
          title={issues.join(' · ')}
        >
          <Play size={14} fill="currentColor" />
          {start}
        </button>
      )}
      {stop && (
        <Modal
          title={t('停止这次执行？', 'Stop this run?')}
          mini
          onClose={() => setStop(false)}
          footer={
            <>
              <button className="btn" onClick={() => setStop(false)}>
                {t('取消', 'Cancel')}
              </button>
              <button
                className="btn danger"
                onClick={() => {
                  act('stop')
                  setStop(false)
                }}
              >
                {t('确认停止', 'Stop run')}
              </button>
            </>
          }
        >
          <p>
            {t(
              '保留当前执行记录，不会生成新结果。以后可以重新执行。',
              'Keep the trace without producing a result. You can run the plan again later.',
            )}
          </p>
        </Modal>
      )}
    </div>
  )
}
function RunIntro({ r }: { r: Run }) {
  const { db, t, show } = useApp()
  const pending = scheduleSuggestion(r.prompt)
  const target = destination(r.prompt)
  const queued =
    db.studio.runs
      .filter((x) => x.status === 'queue')
      .sort((a, b) => a.at - b.at)
      .findIndex((x) => x.id === r.id) + 1
  const active = db.studio.runs.filter((x) => x.status === 'running')
  const waitingForQuota =
    db.studio.limit > 0 && used(db, r.who) + active.filter((x) => x.who === r.who).length >= db.studio.limit
  const messages = {
    plan: t(
      '我会按下面的计划处理，先请你确认范围。',
      'Here’s my plan. Please confirm the scope before I start.',
    ),
    running:
      r.evidence.length < stepCount(r)
        ? t('正在收集资料。你可以先去处理其他工作。', 'Collecting sources. You can switch to other work.')
        : t(
            '已收齐资料，正在核对引用并整理结果。',
            'Sources collected. Checking references and preparing the result.',
          ),
    done: r.output
      ? t('已完成整理。可以在结果中查看每一处来源。', 'Done. Follow any citation to its source.')
      : t('原始资料已受限。', 'Source restricted.'),
    stopped: t(
      '已停止，未生成结果。重新执行会从头读取资料。',
      'Stopped without a result. Running again will read sources from the beginning.',
    ),
    paused: t(
      '进度已保留。继续执行前可先核对已收集的资料。',
      'Progress saved. Review collected sources before you resume.',
    ),
    queue: waitingForQuota
      ? t(
          '正在等待今日可用额度，可撤回本次排队。',
          'Waiting for available daily quota. You can withdraw this run.',
        )
      : t(
          '当前排在第 ' +
            queued +
            ' 位。空间最多同时执行 ' +
            db.studio.concurrency +
            ' 项，有空位后会自动开始。',
          'Queue position ' +
            queued +
            '. Up to ' +
            db.studio.concurrency +
            ' runs may be active in this workspace. This run will start automatically.',
        ),
    blocked: t('请核对来源和授权，再继续执行。', 'Check the sources and permissions before resuming.'),
  }
  return (
    <>
      <p className="intro" role="status">
        {messages[r.status]}
      </p>
      {pending && r.status === 'plan' && !r.archived && (
        <div className="notice">
          <CalendarClock size={15} />
          <div>
            {t('这项工作需要重复执行吗？', 'Want to repeat this task?')}{' '}
            <button className="link" onClick={() => show({ type: 'schedule', source: JSON.stringify(r) })}>
              {t('预览定时计划', 'Preview schedule')}
              <ArrowRight size={14} />
            </button>
          </div>
        </div>
      )}
      {target && !r.archived && (
        <p className="private-note">
          <Mark id={target} size={17} />
          {t('写回到 ', 'Write to ') +
            sourceInfo(t)[target].name +
            t(
              ' 需要单独审批。当前只生成私人草稿。',
              ' requires separate approval. This run creates a private draft only.',
            )}
        </p>
      )}
    </>
  )
}
function Trace({ r, compact = false }: { r: Run; compact?: boolean }) {
  const { t, db, who, show } = useApp()
  const [expanded, set] = useState(-1)
  const info = sourceInfo(t)
  const issues = blockers(db, r, t)
  const stages: [Platform | 'local' | 'brief', string, string, string][] = [
    ...r.tools.map((p): [Platform, string, string, string] => [
      p,
      info[p].action,
      info[p].name,
      info[p].scope,
    ]),
    ...r.files.map((id): ['local', string, string, string] => {
      const f = db.docs.find((d) => d.id === id && canReadDoc(db, d, who))
      return ['local', t('阅读资料', 'Read file'), f?.name ?? t('不可用', 'Unavailable'), f ? 'v' + f.v : '']
    }),
  ]
  if (!stages.length)
    stages.push(['brief', t('拆解输入要求', 'Outline your brief'), 'Argo', t('仅当前输入', 'Brief only')])
  const running = r.status === 'running',
    complete = r.status === 'done'
  const phase = (n: number) =>
    n < r.evidence.length
      ? 'success'
      : running && (n < stages.length || n === r.evidence.length)
        ? 'pending'
        : 'waiting'
  return (
    <>
      {r.stale && !complete && (
        <div className="notice warn">
          {t(
            '执行期间来源有更新。先前进度已清空，继续后会按当前版本重新读取。',
            'A source changed mid-run. Partial progress cleared. Resume to read the current versions.',
          )}
        </div>
      )}
      {issues.length > 0 && !complete && (
        <div className="notice warn">
          <AlertCircle size={17} />
          <div>
            {issues.map((x) => (
              <p key={x}>{x}</p>
            ))}
            <small>{t('解决后请重新确认执行。', 'Resolve these issues, then confirm the run again.')}</small>
          </div>
        </div>
      )}
      <div className={'trace ' + (compact ? 'short' : '')}>
        <div className="trace-group">
          <span
            className={
              'marker ' +
              (complete || r.evidence.length === stages.length
                ? 'success'
                : phase(0) === 'waiting'
                  ? 'waiting'
                  : 'pending')
            }
          >
            1
          </span>
          <div className="line-between">
            <h3>
              {stages.length === 1 ? t('读取来源', 'Read source') : t('并行收集资料', 'Collect in parallel')}
            </h3>
            <small>
              {r.evidence.length} / {stages.length}
            </small>
          </div>
          <div className="source-steps">
            {stages.map(([id, action, name, scope], i) => {
              const ev = r.evidence[i]
              const disk = id === 'local' || id === 'brief'
              const access = !disk ? userAccess(db, who, id) : undefined
              const off = access && (!access.enabled || access.pending) && !complete
              return (
                <div key={i} className={'trace-step ' + phase(i)}>
                  <button
                    className="step-display"
                    aria-expanded={expanded === i}
                    onClick={() => set(expanded === i ? -1 : i)}
                  >
                    <span className="step-brand">
                      {disk ? <FileText size={17} /> : <Mark id={id} size={20} />}
                    </span>
                    <span className="step-meta">
                      <b>{name}</b>
                      <small>{action}</small>
                    </span>
                    {off ? (
                      <AlertCircle size={16} className="orange" />
                    ) : ev ? (
                      <CheckCircle2 className="good" size={16} />
                    ) : phase(i) === 'pending' ? (
                      <LoaderCircle className="spin accent" size={16} />
                    ) : (
                      <Circle size={13} className="muted" />
                    )}
                    {expanded === i ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </button>
                  {expanded === i && (
                    <div className="step-extra">
                      <b>
                        {ev?.scope || scope}
                        {ev?.version ? ' · v' + ev.version : ''}
                      </b>
                      <p>
                        {ev?.body ||
                          t(
                            '执行后可查看本次读取的内容。',
                            'The captured content will appear here after the step runs.',
                          )}
                      </p>
                      {!disk && (
                        <button className="link" onClick={() => show({ type: 'connector', id })}>
                          {off ? t('检查连接', 'Check connection') : t('查看授权范围', 'Check scope')}
                          <ArrowUpRight size={14} />
                        </button>
                      )}
                      {id === 'local' && (
                        <button
                          className="link"
                          onClick={() =>
                            show({ type: 'file', id: r.files[i - r.tools.length], v: ev?.version })
                          }
                        >
                          {t('打开原文', 'Open source')}
                        </button>
                      )}
                    </div>
                  )}
                  {off && expanded !== i && (
                    <button className="link source-resolve" onClick={() => show({ type: 'connector', id })}>
                      {t('检查连接', 'Check connection')}
                      <ArrowRight size={13} />
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </div>
        <div className="trace-group">
          <span className={'marker ' + (complete ? 'success' : phase(stages.length))}>2</span>
          <div className="line-between">
            <h3>{t('整理与核对', 'Consolidate and check')}</h3>
            {complete ? (
              <Check size={16} className="good" />
            ) : (
              phase(stages.length) === 'pending' && <LoaderCircle className="spin accent" size={16} />
            )}
          </div>
          {!compact && (
            <p>
              {t('按来源归纳要点，保留引用和未确认项。', 'Group key points, citations and open questions.')}
            </p>
          )}
        </div>
        <div className="trace-group">
          <span className={'marker ' + (complete ? 'success' : 'waiting')}>3</span>
          <div className="line-between">
            <h3>{t('生成结果', 'Prepare output')}</h3>
            {complete && <Check size={16} className="good" />}
          </div>
          {!compact && (
            <p>
              {formatNames(t)[outputFormat(r)]} · {r.lang === 'en' ? 'English' : '简体中文'}
            </p>
          )}
        </div>
      </div>
    </>
  )
}

function Outline({ r }: { r: Run }) {
  const { t, db, who, show } = useApp()
  const format = outputFormat(r)
  const focus = r.focus ?? suggestedFocus(r.prompt)
  const info = sourceInfo(t)
  const columns =
    r.tools.length || r.files.length
      ? reportLayout(t)[format]
      : [t('根据输入拆解工作清单', 'Outline a checklist from your brief')]
  const reading = r.status === 'running'
  const sources = [
    ...r.tools.map((p) => ({ name: info[p].name, id: p })),
    ...r.files.map((id) => ({
      name: db.docs.find((f) => f.id === id && canReadDoc(db, f, who))?.name ?? t('受限', 'Restricted'),
      id: 'file' as const,
    })),
  ]
  const changeable = !r.archived && ['plan', 'blocked', 'paused', 'stopped'].includes(r.status)
  return (
    <div className="outline">
      <div className="line-between wrap">
        <span className="private-note">
          <NotebookPen size={15} />
          {t('交付提纲', 'Output outline')}
        </span>
        {changeable && (
          <button className="link" onClick={() => show({ type: 'plan', id: r.id })}>
            <Pencil size={13} />
            {t('调整格式', 'Change format')}
          </button>
        )}
      </div>
      <h1>{r.title}</h1>
      <div className="output-description">
        <span>{sources.length ? formatNames(t)[format] : t('工作清单', 'Checklist')}</span>
        <span>{r.lang === 'en' ? 'English' : '简体中文'}</span>
        {focus && (
          <span>
            {t('关键词', 'Keywords')} · {focus}
          </span>
        )}
      </div>
      {sources.length > 0 ? (
        <div className="preview-flow">
          <div className="preview-sources">
            {sources.map((a, i) => (
              <span key={i} className={r.evidence[i] ? 'ready' : ''} title={a.name}>
                {a.id === 'file' ? <FileText size={16} /> : <Mark id={a.id} size={16} />}
                <b className="cut">{a.name}</b>
                {r.evidence[i] ? (
                  <Check size={14} />
                ) : reading ? (
                  <LoaderCircle className="spin" size={14} />
                ) : null}
              </span>
            ))}
          </div>
          <div className="flow-spine" />
          <div className="preview-argo">
            <img src="./argo.svg" width="19" alt="" />
            Argo
          </div>
          <div className="flow-spine" />
        </div>
      ) : (
        <p>
          {t(
            '当前只会整理你输入的要求。要核对事实，请在计划中添加平台或资料。',
            'This plan uses only your brief. Add a platform or file for factual context.',
          )}
        </p>
      )}
      <div className="outline-blocks">
        {columns.map((name, i) => (
          <div className="outline-block" key={i}>
            <span>{String(i + 1).padStart(2, '0')}</span>
            <b>{name}</b>
            <i />
            <i />
          </div>
        ))}
      </div>
      <div className="outline-status" role="status">
        {reading ? <LoaderCircle className="spin" size={16} /> : <LockKeyhole size={15} />}
        {reading
          ? t('已收集 ', 'Captured ') +
            r.evidence.length +
            ' / ' +
            stepCount(r) +
            t(' 份资料，可在来源页查看。', ' sources. Check Sources for details.')
          : r.status === 'plan'
            ? t('确认后开始读取。结果默认仅自己可见。', 'Nothing read yet. Results are private by default.')
            : runLabel(r.status, t)}
      </div>
    </div>
  )
}
function Output({ r, expand, toggle }: { r: Run; expand: boolean; toggle: () => void }) {
  const app = useApp()
  const { t, who, db, update, go, say, show, draft, plan } = app
  const [tab, setTab] = useState(0)
  const [input, setInput] = useState('')
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(r.output || '')
  const doc = savedReport(db, r)
  const [base, setBase] = useState(r.output)
  const stale = editing && base !== r.output
  const save = () => {
    let id: string | undefined
    if (
      !update((d) => {
        if (ownRun(d, r.id, who)?.output !== r.output) return false
        id = saveReport(d, r.id, who)
        return !!id
      })
    )
      say(t('结果已更新，请重新核对。', 'Result changed. Check it again.'))
    return id
  }
  const follow = () => {
    if (!input.trim()) return
    const file = save()
    if (file)
      plan({
        prompt: input.trim(),
        tools: planSources(input),
        files: [file],
        parent: r.id,
        title: r.title + ' · ' + t('继续', 'Follow-up'),
        lang: r.lang,
      })
  }
  const complete = r.status === 'done' && !!r.output
  const full =
    (r.output || '') +
    '\n\n' +
    r.evidence.map((e, i) => '[' + (i + 1) + '] ' + e.name + ' · ' + e.scope).join('\n')
  const sections = (r.output || '').split('\n\n')
  return (
    <section className={'run-output ' + (expand ? 'expanded' : '')}>
      <div className="preview-tools">
        <Tabs
          active={tab}
          onChange={setTab}
          labels={[t('结果', 'Result'), t('来源', 'Sources') + ' ' + r.evidence.length, t('记录', 'Trace')]}
        />
        <div className="gap-fill" />
        {complete && (
          <>
            <IconButton label={t('复制结果', 'Copy result')} onClick={() => copyText(full, app)}>
              <Copy size={16} />
            </IconButton>
            <IconButton label={t('下载', 'Download')} onClick={() => download(r.title + '.md', full)}>
              <Download size={16} />
            </IconButton>
          </>
        )}
        <IconButton
          className="enlarge"
          label={expand ? t('退出全屏', 'Restore') : t('放大阅读', 'Expand')}
          onClick={toggle}
        >
          {expand ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </IconButton>
      </div>
      <div className="note-page scroll">
        {tab === 0 &&
          (r.status === 'done' && !r.output ? (
            <Blank title={t('原始资料已受限，结果暂不可见', 'Result hidden due to a restricted source')}>
              <button className="link" onClick={() => go('library')}>
                {t('前往资料库', 'Open library')}
              </button>
            </Blank>
          ) : complete ? (
            <article className="result-article">
              <div className="private-note">
                <FileText size={14} />
                {t('个人草稿', 'Private draft')} · {day(r.at, t)} {stamp(r.at)}
              </div>
              <h1>{r.title}</h1>
              {editing ? (
                <>
                  {stale && (
                    <p role="alert" className="error">
                      {t(
                        '结果已在另一窗口修改。请先复制当前内容，取消后核对新版。',
                        'The result changed in another window. Copy your edits, cancel and review the updated draft.',
                      )}
                    </p>
                  )}
                  <textarea
                    aria-label={t('编辑结果', 'Edit result')}
                    className="output-edit"
                    rows={14}
                    maxLength={25000}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                  />
                  <div className="control-bank">
                    <button className="btn" onClick={() => setEditing(false)}>
                      {t('取消', 'Cancel')}
                    </button>
                    <button
                      className="btn primary"
                      disabled={!text.trim() || stale}
                      onClick={() => {
                        if (
                          update((d) => {
                            const x = ownRun(d, r.id, who)
                            if (!x || x.archived || x.output !== base) return false
                            if (x.output !== text.trim()) {
                              x.output = text.trim()
                              delete x.doc
                            }
                          })
                        )
                          setEditing(false)
                        else say(t('结果已更新，请重新核对。', 'Result changed. Check it again.'))
                      }}
                    >
                      {t('保存编辑', 'Save edits')}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {sections.map((p, j) => {
                    const [h, ...items] = p.split('\n')
                    return (
                      <section key={j}>
                        {items.length ? <h3>{h}</h3> : <p>{h}</p>}
                        {items.map((s, i) => (
                          <p key={i}>
                            {s.split(/(\[\d+\])/g).map((v, n) =>
                              /^\[\d+\]$/.test(v) ? (
                                <button
                                  key={n}
                                  className="cite"
                                  onClick={() => {
                                    setTab(1)
                                    setTimeout(
                                      () =>
                                        document
                                          .getElementById('cite-' + v.slice(1, -1))
                                          ?.scrollIntoView({ block: 'nearest' }),
                                      0,
                                    )
                                  }}
                                >
                                  {v}
                                </button>
                              ) : (
                                v
                              ),
                            )}
                          </p>
                        ))}
                      </section>
                    )
                  })}
                  <div className="note-footer">
                    <button className="link" onClick={() => setTab(1)}>
                      <Layers size={14} />
                      {t('查看依据', 'View sources')} · {r.evidence.length}
                    </button>
                    {!r.archived && (
                      <button
                        className="link muted"
                        onClick={() => {
                          setBase(r.output)
                          setText(r.output!)
                          setEditing(true)
                        }}
                      >
                        <Pencil size={14} />
                        {t('编辑', 'Edit')}
                      </button>
                    )}
                  </div>
                </>
              )}
            </article>
          ) : (
            <Outline r={r} />
          ))}
        {tab === 1 && (
          <div className="evidence-list">
            {r.evidence.map((e, i) => (
              <div className="source-sheet" id={'cite-' + (i + 1)} key={i}>
                <h3>
                  {e.id !== 'brief' && e.id !== 'local' ? (
                    <Mark id={e.id} size={18} />
                  ) : (
                    <FileText size={18} />
                  )}{' '}
                  [{i + 1}] {e.name}
                  {e.version && <small>v{e.version}</small>}
                </h3>
                {e.id === 'local' && (
                  <button
                    className="link"
                    onClick={() => app.show({ type: 'file', id: r.files[i - r.tools.length], v: e.version })}
                  >
                    {t('打开引用版本', 'Open cited version')} <ArrowUpRight size={14} />
                  </button>
                )}
                <small>
                  {e.scope} · {sourceRecords(e.body, e.name).length}
                  {t(' 条记录', sourceRecords(e.body, e.name).length === 1 ? ' record' : ' records')}
                </small>
                <p>{e.body}</p>
              </div>
            ))}
            {!r.evidence.length && <Blank title={t('还没有收到资料', 'No sources collected yet')} />}
          </div>
        )}
        {tab === 2 && (
          <>
            <div className="private-note">
              {t('本地执行记录', 'Local trace')} · {r.id}
            </div>
            <div className="time-list">
              {r.trace.map((e, i) => (
                <div key={i}>
                  <Clock3 size={15} />
                  <span>{runLabel(e.event, t)}</span>
                  <time>
                    {day(e.time, t)} {new Date(e.time).toLocaleTimeString()}
                  </time>
                </div>
              ))}
            </div>
            {r.parent && (
              <button className="link" onClick={() => go('run', r.parent)}>
                {t('打开上一次执行', 'Open previous run')}
              </button>
            )}
            {r.schedule && (
              <button className="link" onClick={() => go('automations', r.schedule)}>
                {t('查看定时计划', 'Open schedule')}
              </button>
            )}
            <p className="hint">
              {t(
                '仅记录调度事件与来源。DSH 会话尚未接入。',
                'Only orchestration events and sources are recorded. DSH is not connected.',
              )}
            </p>
          </>
        )}
      </div>
      {complete && !editing && !r.archived && (
        <div className="output-actions">
          {r.doc && !doc && (
            <small>
              {t(
                '资料库的副本已变化。继续时会另存当前结果。',
                'The saved copy changed. Continuing will save a separate snapshot.',
              )}
            </small>
          )}
          <div className="control-bank">
            <button
              className="btn"
              onClick={() => {
                if (doc) show({ type: 'file', id: doc.id })
                else if (save()) say(t('已保存到个人资料库', 'Saved to your library'))
              }}
            >
              <Library size={15} />
              {doc ? t('已存入资料库', 'Open saved file') : t('存入资料库', 'Save to library')}
            </button>
            <button
              className="btn primary"
              onClick={() => {
                const id = save()
                if (id) draft(r.id, r.prompt, [id])
              }}
            >
              <ListChecks size={15} />
              {t('转为事项', 'Create work item')}
            </button>
            <button className="btn" onClick={() => show({ type: 'action', id: r.id })}>
              <SquareArrowOutUpRight size={15} />
              {t('写回预览', 'Write preview')}
            </button>
          </div>
          <div className="follow-input">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t('基于这份结果继续…', 'Follow up on this result…')}
              maxLength={3000}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) follow()
              }}
            />
            <button
              disabled={!input.trim()}
              aria-label={t('继续执行计划', 'Plan follow-up')}
              onClick={follow}
            >
              <ArrowUp size={17} />
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
export function Execution() {
  const { t, workId, runs, go, update, who, show, plan, backSearch } = useApp()
  const [expanded, setExpanded] = useState(false)
  const [more, setMore] = useState(false)
  const [mobile, setMobile] = useState(0)
  const r = runs.find((x) => x.id === workId)
  if (!r)
    return (
      <PageView title={t('执行详情', 'Run details')} back={() => go('home')}>
        <Blank title={t('找不到该任务，或当前身份无权查看', 'Task unavailable for this profile')} />
      </PageView>
    )
  return (
    <main
      className="run-page"
      onClick={() => {
        if (more) setMore(false)
      }}
    >
      <header className="page-head">
        <IconButton
          label={backSearch ? t('返回搜索结果', 'Back to results') : t('返回工作台', 'Back home')}
          onClick={backSearch ?? (() => go('home'))}
        >
          <ArrowLeft size={18} />
        </IconButton>
        <h1 className="cut">{r.title}</h1>
        <RunPill s={r.status} />
        <div className="head-tools">
          <button className="btn ghost" onClick={() => go('panorama')}>
            <Columns3 size={16} />
            {t('执行全景', 'Live runs')}
          </button>
          <IconButton
            label={r.pinned ? t('取消固定', 'Unpin task') : t('固定任务', 'Pin task')}
            className={r.pinned ? 'accent' : ''}
            onClick={() => update((d) => moveRun(d, r.id, who, 'pin'))}
          >
            <Pin size={17} fill={r.pinned ? 'currentColor' : 'none'} />
          </IconButton>
          <div className="relative">
            <IconButton label={t('更多操作', 'More actions')} onClick={() => setMore(!more)}>
              <MoreHorizontal size={18} />
            </IconButton>
            {more && (
              <div className="popover run-more">
                <button onClick={() => show({ type: 'schedule', source: JSON.stringify(r) })}>
                  <CalendarClock size={16} />
                  {t('设为定时计划', 'Schedule this')}
                </button>
                <button disabled={r.archived} onClick={() => show({ type: 'method', mode: 'run', id: r.id })}>
                  <FilePlus size={16} />
                  {t('存为模板', 'Save template')}
                </button>
                <button
                  onClick={() =>
                    plan({
                      title: r.title,
                      prompt: r.prompt,
                      tools: r.tools,
                      files: r.files,
                      lang: r.lang,
                      recipe: r.recipe,
                      format: r.format,
                      focus: r.focus,
                    })
                  }
                >
                  <Copy size={16} />
                  {t('复制为新计划', 'Duplicate plan')}
                </button>
                <button
                  disabled={r.status === 'running' || r.status === 'queue'}
                  onClick={() => {
                    update((d) => moveRun(d, r.id, who, 'archive'))
                    go('panorama')
                  }}
                >
                  <History size={16} />
                  {r.archived ? t('取消归档', 'Restore') : t('归档', 'Archive')}
                </button>
              </div>
            )}
          </div>
        </div>
      </header>
      <div className="run-mobile-tabs">
        <Tabs
          active={mobile}
          onChange={setMobile}
          labels={[t('执行计划', 'Plan'), t('结果与来源', 'Results & sources') + (r.output ? ' ✓' : '')]}
        />
      </div>
      <div className={'run-split ' + (expanded ? 'expanded ' : '') + (mobile ? 'use-output' : '')}>
        <section className="run-plan">
          <div className="run-sheet scroll">
            <div className="line-between">
              <span className="private-note">
                <LockKeyhole size={13} />
                {t('仅自己可见', 'Private')}
              </span>
              <Stopwatch r={r} />
            </div>
            <div className="intention">{r.prompt}</div>
            <div className="agent-line">
              <img src="./argo.svg" width="24" alt="" />
              Argo <span className="subtle-tag">{t('本地工作空间', 'Local workspace')}</span>
            </div>
            <RunIntro r={r} />
            <Trace r={r} />
            <p className="private-note">
              <ShieldCheck size={15} />
              {t(
                '只读本地快照，不会写入或发送到外部平台。',
                'Local snapshots only. No external reads, writes or sends.',
              )}
            </p>
          </div>
          <div className="plan-footer">
            {r.status === 'done' && r.output && !r.archived ? (
              <>
                <button className="btn" onClick={() => show({ type: 'schedule', source: JSON.stringify(r) })}>
                  <CalendarClock size={15} />
                  {t('定时执行', 'Schedule')}
                </button>
                <button
                  className="btn primary-soft"
                  onClick={() =>
                    plan({
                      title: r.title,
                      prompt: r.prompt,
                      tools: r.tools,
                      files: r.files,
                      lang: r.lang,
                      recipe: r.recipe,
                      format: r.format,
                      focus: r.focus,
                    })
                  }
                >
                  <RefreshCw size={15} />
                  {t('再次运行', 'Run again')}
                </button>
                <button className="btn primary see-output" onClick={() => setMobile(1)}>
                  {t('查看结果', 'View result')}
                  <ArrowRight size={14} />
                </button>
              </>
            ) : (
              <RunControls r={r} />
            )}
          </div>
        </section>
        <Output r={r} expand={expanded} toggle={() => setExpanded(!expanded)} />
      </div>
    </main>
  )
}

export function Panorama() {
  const { runs, t, go, works, who, openTask, show } = useApp()
  const [mode, setMode] = useState(0),
    [q, setQ] = useState(''),
    [view, setView] = useState(0),
    [superagentView, setSuperagentView] = useState(false)
  const list = runs.filter(
    (r) =>
      !!r.archived === (mode === 3) &&
      (mode === 0 ||
        mode === 3 ||
        (mode === 1 ? ['running', 'paused', 'queue', 'blocked'].includes(r.status) : r.status === 'done')) &&
      [r.title, r.prompt, r.tools.join(' '), r.output]
        .join(' ')
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  )
  const [selected, setSelected] = useState<string[]>()
  const byId = new Map(list.map((r) => [r.id, r]))
  const visible = selected
    ? selected.flatMap((id) => byId.get(id) ?? [])
    : [...list].sort((a, b) => b.created - a.created).slice(0, 3)
  const titles = new Map<string, number>()
  const times = new Map<string, number>()
  const when = (r: Run) => day(r.created, t) + ' ' + stamp(r.created)
  for (const r of list) {
    titles.set(r.title, (titles.get(r.title) ?? 0) + 1)
    const key = r.title + when(r)
    times.set(key, (times.get(key) ?? 0) + 1)
  }
  const tag = (r: Run) => when(r) + ((times.get(r.title + when(r)) ?? 0) > 1 ? ' · ' + r.id.slice(0, 5) : '')
  const active = works
    .filter((w) => !w.archived)
    .flatMap((w) =>
      w.tasks.filter(
        (x) =>
          x.by === who &&
          x.title.toLowerCase().includes(q.trim().toLowerCase()) &&
          (mode === 0 || (mode === 1 && x.stage === 'run') || (mode === 2 && x.stage === 'approved')),
      ),
    )
  const counts =
    runs.filter((r) => !r.archived && ['running', 'queue', 'paused', 'blocked'].includes(r.status)).length +
    works
      .filter((w) => !w.archived)
      .flatMap((w) => w.tasks)
      .filter((a) => a.by === who && a.stage === 'run').length
  return (
    <PageView
      title={t('执行全景', 'Live runs')}
      tools={
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className={superagentView ? 'btn primary' : 'btn'}
            onClick={() => setSuperagentView((v) => !v)}
          >
            {superagentView ? t('返回任务全景', 'Task panorama') : t('Super-Agent (DSH)', 'Super-Agent (DSH)')}
          </button>
          <button className="btn primary" onClick={() => go('home')}>
            <Plus size={16} />
            {t('新建任务', 'New task')}
          </button>
        </div>
      }
    >
      {superagentView ? (
        <SuperAgentPanel />
      ) : (
        <>
          <div className="filters">
        <Tabs
          labels={[
            t('全部', 'All'),
            t('执行中', 'Active') + ' ' + counts,
            t('已完成', 'Completed'),
            t('归档', 'Archived'),
          ]}
          active={mode}
          onChange={(n) => {
            setMode(n)
            setSelected(undefined)
          }}
        />
        <SearchBox
          placeholder={t('搜索任务、平台或结果', 'Find runs, apps or results')}
          value={q}
          set={(value) => {
            setQ(value)
            setSelected(undefined)
          }}
        />
      </div>
      <div className="block-title">
        <h2 className="flex">
          {t('平台调度', 'Platform runs')} <small>{list.length}</small>
        </h2>
        <div className="flex">
          {view === 1 && (
            <button className="link" onClick={() => setSelected(undefined)}>
              {t('最近三项', 'Latest three')}
            </button>
          )}
          <IconButton
            label={t('列表', 'List')}
            className={view === 0 ? 'chosen' : ''}
            onClick={() => setView(0)}
          >
            <List size={17} />
          </IconButton>
          <IconButton
            label={t('并排查看', 'Compare runs')}
            className={view === 1 ? 'chosen' : ''}
            onClick={() => setView(1)}
          >
            <Columns3 size={17} />
          </IconButton>
        </div>
      </div>
      {view === 0 ? (
        <div className="dense-list">
          {list.map((r) => (
            <div className="run-row-item" key={r.id}>
              <button className="run-group" onClick={() => go('run', r.id)}>
                <RunGlyph r={r} />
                <span className="work-label">
                  <b className="cut">
                    {r.pinned ? '⌖ ' : ''}
                    {r.title}
                  </b>
                  <small className="cut">
                    {day(r.at, t)} {stamp(r.at)} · {r.schedule ? t('定时', 'Scheduled') : t('手动', 'Manual')}
                  </small>
                </span>
                <Marks ids={r.tools} size={16} limit={3} />
                <RunPill s={r.status} />
              </button>
              <IconButton
                label={t('选作对照', 'Add to comparison')}
                onClick={() => {
                  setSelected([r.id])
                  setView(1)
                }}
              >
                <Columns3 size={16} />
              </IconButton>
              <IconButton label={t('打开', 'Open')} onClick={() => go('run', r.id)}>
                <ChevronRight size={16} />
              </IconButton>
            </div>
          ))}
        </div>
      ) : (
        <>
          {list.length > 0 && (
            <p className="hint">
              {visible.length} / 3 ·{' '}
              {visible.length === 3
                ? t('再选一项会替换最先选中的任务。', 'Choosing another run replaces the first selection.')
                : t('选择任务并排对照。', 'Select runs to compare.')}
            </p>
          )}
          <div className="compare-selector">
            {list.map((r) => (
              <button
                key={r.id}
                className={'source-chip ' + (visible.includes(r) ? 'chosen' : '')}
                aria-pressed={visible.includes(r)}
                title={r.title + ' · ' + tag(r)}
                onClick={() => {
                  const chosen = visible.map((a) => a.id)
                  setSelected(
                    chosen.includes(r.id) ? chosen.filter((s) => s !== r.id) : [...chosen.slice(-2), r.id],
                  )
                }}
              >
                {visible.includes(r) && <Check size={13} />}
                <span className="cut">{r.title}</span>
                {(titles.get(r.title) ?? 0) > 1 && <small>{tag(r)}</small>}
              </button>
            ))}
          </div>
          <div className="compare-board">
            {visible.map((r) => (
              <section className="compare-run" key={r.id}>
                <div className="line-between">
                  <RunPill s={r.status} />
                  <Stopwatch r={r} />
                  <IconButton label={t('打开', 'Open')} onClick={() => go('run', r.id)}>
                    <ArrowUpRight size={17} />
                  </IconButton>
                </div>
                <h3>{r.title}</h3>
                <small>
                  {tag(r)} · {r.schedule ? t('定时', 'Scheduled') : t('手动', 'Manual')}
                </small>
                {r.status === 'queue' && <RunIntro r={r} />}
                <Trace r={r} compact />
                <div className="control-bank">
                  {r.output ? (
                    <button className="link" onClick={() => go('run', r.id)}>
                      {t('查看结果', 'Open result')}
                      <ArrowRight size={14} />
                    </button>
                  ) : (
                    <RunControls r={r} compact />
                  )}
                </div>
              </section>
            ))}
          </div>
        </>
      )}
      {!list.length && (
        <Blank title={t('暂无符合条件的运行记录', 'No matching runs')} icon={<Search size={23} />} />
      )}
      {mode !== 3 && !!active.length && (
        <>
          <div className="block-title">
            <h2>{t('我经办的任务', 'Assigned to me')}</h2>
            <button className="link" onClick={() => go('work')}>
              {t('全部事项', 'All work items')}
              <ChevronRight size={15} />
            </button>
          </div>
          <div className="dense-list">
            {active.map((a) => (
              <div className="run-row-item" key={a.id}>
                <button className="run-group" onClick={() => openTask(a.id)}>
                  <span className="run-glyph">
                    <NotebookPen size={18} />
                  </span>
                  <span className="work-label">
                    <b className="cut">
                      {a.id} · {a.title}
                    </b>
                    <small>
                      {a.session || '–'} · {t('验收人', 'Reviewer')} {person(a.reviewer).name}
                    </small>
                  </span>
                  <State stage={a.stage} />
                </button>
                {latest(a) && (
                  <button
                    className="link"
                    onClick={() => show({ type: 'review', id: a.id, v: a.versions.length })}
                  >
                    v{a.versions.length}
                  </button>
                )}
                <IconButton
                  label={t('执行详情', 'Run details')}
                  onClick={() => show({ type: 'session', id: a.id })}
                >
                  <ChevronRight size={17} />
                </IconButton>
              </div>
            ))}
          </div>
        </>
      )}
        </>
      )}
    </PageView>
  )
}
