import { useState } from 'react'
import { ChevronRight, Copy, RefreshCw, Search } from 'lucide-react'
import { useApp } from './app'
import { bot, canReadDoc, day, latest, person, stamp, taskPair } from './model'
import type { Task, Version } from './model'
import { canSeeVersion, currentSources, fileAt, occupiedBy, reconcile } from './policy'
import { copyText } from './Execution'
import { FileButton, IconButton } from './ui'

type Sources = Record<string, number>
export function SourceHistory({
  sources,
  earlier = [],
  next = false,
}: {
  sources: Sources
  earlier?: Sources[]
  next?: boolean
}) {
  const { who, db, t } = useApp()
  const previous: Sources = Object.assign({}, ...earlier)
  function line(id: string, version: number, past = false) {
    const file = db.docs.find((x) => x.id === id)
    const readable = !!file && !!fileAt(file, version) && canReadDoc(db, file, who, version)
    const round = earlier.findIndex((s) => s[id] === version) + 1
    const state = !readable
      ? t('引用不可用', 'Unavailable')
      : past
        ? t('未带入', 'Excluded')
        : !earlier.length
          ? t('已选择', 'Selected')
          : previous[id] === version
            ? t('沿用', 'Reused')
            : previous[id]
              ? t('换版', 'New version')
              : t('新增', 'Added')
    return (
      <div key={id} className="scope-file">
        {file ? <FileButton id={id} version={version} /> : <span>{t('资料已失效', 'File unavailable')}</span>}
        <small>
          {state}
          {readable && file.v !== version ? ' · ' + t('最新', 'Latest') + ' v' + file.v : ''}
          {round ? ' · ' + t('首次使用于第 ', 'First used in turn ') + round + t(' 轮', '') : ''}
        </small>
      </div>
    )
  }
  return (
    <div className="source-history">
      <b>{next ? t('本次要发', 'Current selection') : t('当时使用的资料', 'Files used')}</b>
      {Object.entries(sources).map(([id, n]) => line(id, n))}
      {!Object.keys(sources).length && (
        <p className="hint">
          {earlier.length ? t('本轮未附加资料。', 'No files in this turn.') : t('仅本次输入', 'Input only')}
        </p>
      )}
      {Object.keys(previous).length > 0 && (
        <details>
          <summary>
            {t('之前已发', 'Previously used')} · {Object.keys(previous).length}
          </summary>
          {Object.entries(previous).map(([id, n]) => line(id, n, sources[id] !== n))}
        </details>
      )}
      <p className="hint">
        {t(
          '仅使用列出的本机文本版本，未挂载电脑目录。访问受限时隐藏资料内容。',
          'Only listed local text versions are in scope. No device folders are mounted. Restricted text is hidden.',
        )}
      </p>
    </div>
  )
}
export function WorkspaceEvidence({ task: a }: { task: Task }) {
  const app = useApp()
  const { db, who, t, show } = app
  const versions = a.versions.filter((v) => !v.author || v.author === who)
  const [selected, setSelected] = useState(0)
  const source = versions.find((v) => v.v === selected)
  const next = !source && ['start', 'stopped', 'revise'].includes(a.stage)
  const active = next ? currentSources(db, a.files) : (source?.sources ?? a.sources ?? {})
  const prior = versions.filter(
    (v) =>
      v.v < (source?.v ?? a.versions.length + (next || a.stage === 'run' ? 1 : 0)) &&
      v.session === (source?.session ?? a.session),
  )
  const occupied = occupiedBy(db, a)
  const last = latest(a)
  const trace = a.trace
  const [checked, refresh] = useState<number>()
  const [reply, notify] = useState('')
  const [refreshed, check] = useState(false)
  const ownReceipt =
    last &&
    db.messages.find(
      (m) => m.room === bot(who) && m.task === a.id && m.kind === 'delivery' && m.version === last.v,
    )
  const state =
    a.stage === 'run'
      ? a.finish
        ? t('本机执行中', 'Running locally')
        : t('执行状态待核对', 'Status unknown')
      : a.stage === 'stopped'
        ? t('已停止，未产生新稿', 'Stopped without a new draft')
        : last
          ? t('已交付', 'Delivered') + ' v' + last.v
          : t('尚无交付', 'No delivery yet')
  const verify = () => {
    const ok = app.update((data) => !!taskPair(data, a.id))
    if (ok) {
      refresh(Date.now())
      check(true)
    } else notify(t('无法核实原任务，请返回刷新。', 'Task unavailable. Reopen to check.'))
  }
  const restore = () => {
    let count = 0
    const ok = app.update((data) => {
      const pair = taskPair(data, a.id)
      if (!pair || latest(pair.task)?.v !== last?.v || pair.task.trace !== trace) return false
      const n = reconcile(data, a.id, who)
      if (n === false) return false
      count = n
    })
    notify(
      !ok
        ? t('版本或访问已变化，请重新核对。', 'Version or access changed. Check again.')
        : count
          ? t(
              '已补回缺失的入口，未重新执行或新增版本。',
              'Missing links restored without rerunning or adding versions.',
            )
          : t('未发现可修复的入口。', 'No missing links to repair.'),
    )
  }
  return (
    <>
      <details className="evidence-check">
        <summary>
          {t('工作区资料', 'Workspace files')} · {Object.keys(active).length}
        </summary>
        <div className="line-between wrap">
          <small>{source?.session || a.session || t('未建立会话', 'No session')}</small>
          <select
            aria-label={t('查看执行轮次', 'Inspect turn')}
            value={source?.v ?? 0}
            onChange={(e) => setSelected(+e.target.value)}
          >
            <option value={0}>{next ? t('待执行', 'Next run') : t('最近一次执行', 'Last run')}</option>
            {versions.map((v) => (
              <option key={v.v} value={v.v}>
                v{v.v} · {v.session}
              </option>
            ))}
          </select>
        </div>
        <SourceHistory sources={active} earlier={prior.map((v) => v.sources ?? {})} next={next} />
      </details>
      <details className="evidence-check">
        <summary>{t('会话信息与执行核对', 'Session and run details')}</summary>
        <div className="line-between wrap">
          <span>
            {t('Argo 会话', 'Argo session')} · {a.session || '—'}
          </span>
          {a.session && (
            <IconButton
              label={t('复制 Argo 会话号', 'Copy Argo session ID')}
              onClick={() => copyText(a.session, app)}
            >
              <Copy size={14} />
            </IconButton>
          )}
        </div>
        {trace && (
          <div className="line-between wrap">
            <span>{trace}</span>
            <IconButton label={t('复制追踪号', 'Copy trace ID')} onClick={() => copyText(trace, app)}>
              <Copy size={14} />
            </IconButton>
          </div>
        )}
        <p>{last && t('上次交付', 'Previous delivery') + ' · ' + last.session + ' · v' + last.v}</p>
        <p>
          {occupied
            ? t('本地会话占用中', 'Local session busy')
            : a.stage === 'run'
              ? t('本次执行占用', 'In use by this run')
              : a.newSession
                ? t('需要新会话', 'New session required')
                : t('当前空间未发现其他本地执行占用', 'No competing local run in this workspace')}
        </p>
        {occupied?.by === who && (
          <button className="link" onClick={() => show({ type: 'session', id: occupied.id })}>
            {occupied.id} · {t('查看占用的执行', 'Inspect blocking run')}
            <ChevronRight size={14} />
          </button>
        )}
        <p className="hint">
          {t(
            '这里核对的是 Argo 本地记录。DSH 未连接，无法核实远端 Session ID、占用人或迟到结果。',
            'This checks local Argo records. Remote session IDs, locks and delayed results cannot be verified without DSH.',
          )}
        </p>
      </details>
      <button className="menu-line" onClick={verify}>
        <Search size={16} />
        {t('核对状态与交付回执', 'Check status and receipts')}
        <ChevronRight size={16} />
      </button>
      {refreshed && (
        <div className="evidence-check" role="status">
          <div className="line-between wrap">
            <b>{state}</b>
            <small>
              {checked && day(checked, t)} {checked && stamp(checked)}
            </small>
          </div>
          {last && (
            <>
              <p>
                {t('原任务', 'Original task')} · {a.id} · v{last.v}
              </p>
              <p>
                {t('我的助手私信', 'My assistant messages')} ·{' '}
                {ownReceipt ? t('已有入口', 'Linked') : t('未找到入口', 'Missing link')}
              </p>
              <div className="control-bank">
                {canSeeVersion(db, a, who, last) && (
                  <button className="link" onClick={() => app.view(a, last.v)}>
                    {t('查看交付', 'View delivery')}
                  </button>
                )}
                {ownReceipt && (
                  <button
                    className="link"
                    onClick={() => app.showChat('argo', { type: 'task', id: a.id }, ownReceipt.id)}
                  >
                    {t('定位私信', 'Go to message')}
                  </button>
                )}
                <button className="link" onClick={restore}>
                  {t('修复缺失入口', 'Repair missing links')}
                </button>
              </div>
            </>
          )}
          <p className="hint">
            {t(
              '只核对本地已交付版本，不显示他人的私信或阅读状态。',
              'Checks local deliveries only. Other people’s messages and read status are private.',
            )}
          </p>
        </div>
      )}
      {reply && (
        <p role="status" className="notice">
          {reply}
        </p>
      )}
    </>
  )
}

export function VersionState({
  task: a,
  version: v,
  onLatest,
}: {
  task: Task
  version: Version
  onLatest: () => void
}) {
  const { t, db, who, show, showChat } = useApp()
  const last = latest(a)
  const decision = [...a.history]
    .reverse()
    .find((h) => h.v === v.v && ['returned', 'approved', 'reopened', 'recheck'].includes(h.type))
  const receipt = db.messages.find(
    (m) => m.room === bot(who) && m.task === a.id && m.version === v.v && m.kind === 'delivery',
  )
  const old = v.v !== last?.v
  return (
    <>
      {old && (
        <div className="notice warn">
          <span>
            {t('当前阅读', 'Reading')} v{v.v} · {t('最新交付', 'Latest delivery')} v{last?.v}
          </span>
          <button className="link" onClick={onLatest}>
            {t('查看当前版本', 'Open latest')}
          </button>
        </div>
      )}
      <details className="evidence-check">
        <summary>
          {t('版本与回执', 'Version and receipt')} · v{v.v}
        </summary>
        <p>
          {t('交付', 'Delivered')} · {day(v.created, t)} {stamp(v.created)} · {v.session}
        </p>
        {decision && (
          <p>
            {person(decision.who)?.name ?? 'Argo'} ·{' '}
            {decision.type === 'returned'
              ? t('要求修改', 'Requested changes')
              : decision.type === 'approved'
                ? t('已验收', 'Approved')
                : t('需重新核对', 'Needs review')}{' '}
            · {day(decision.time, t)} {stamp(decision.time)}
          </p>
        )}
        {receipt ? (
          <button className="link" onClick={() => showChat('argo', { type: 'task', id: a.id }, receipt.id)}>
            {t('定位我的交付私信', 'Open my delivery message')}
          </button>
        ) : (
          <p className="hint">
            {t('当前身份无可见的交付私信。', 'No delivery message visible to this profile.')}
          </p>
        )}
        {a.by === who && (
          <button className="link" onClick={() => show({ type: 'session', id: a.id })}>
            <RefreshCw size={14} />
            {t('核对执行记录', 'Check run history')}
          </button>
        )}
      </details>
    </>
  )
}
