import { useState } from 'react'
import {
  AlertCircle,
  ArrowRight,
  Check,
  ChevronRight,
  FileDown,
  History,
  KeyRound,
  Plug,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Unplug,
  Wrench,
} from 'lucide-react'
import { awaitsExecution, activeRequest } from './policy'
import { requestLabel } from './Controlled'
import { useApp } from './app'
import { activePeople, day, stamp, uid } from './model'
import {
  sourceInfo,
  platforms,
  userAccess,
  connections,
  ownRun,
  event,
  readableRun,
  destination,
} from './studio'
import type { Platform, Access } from './studio'
import { Mark, RunPill } from './Marks'
import { PageView } from './Work'
import { SearchBox } from './Panels'
import { Blank, Modal, Section, Tabs, Toggle } from './ui'

export function Platforms() {
  const { t, show, who, db, admin, go } = useApp()
  const [q, set] = useState('')
  const [tab, setTab] = useState(0)
  const items = sourceInfo(t),
    linked = connections(db, who)
  const rows = platforms.filter(
    (p) =>
      (items[p].name + items[p].scope + items[p].area + p).toLowerCase().includes(q.trim().toLowerCase()) &&
      (tab === 0 || linked.includes(p) === (tab === 1)),
  )
  return (
    <PageView
      title={t('平台连接', 'Platforms')}
      tools={
        <button className="btn" onClick={() => show({ type: 'tools' })}>
          <Wrench size={16} />
          {t('工具与授权', 'Tools & access')}
        </button>
      }
    >
      <div className="section-brief">
        <div>
          <h2>{t('Argo 可以调用的平台', 'Platforms available to Argo')}</h2>
          <p>
            {t(
              '连接仅读取你在本机导入的快照。更新快照后，下一次执行会读取新内容。',
              'Connections read snapshots imported locally. Update a snapshot to use it in the next run.',
            )}
          </p>
        </div>
        <button className="btn primary" onClick={() => go('home')}>
          <Plus size={15} />
          {t('新建任务', 'New task')}
        </button>
      </div>
      <div className="filters">
        <Tabs
          labels={[
            t('全部', 'All'),
            t('已连接', 'Connected') + ' ' + linked.length,
            t('未连接', 'Available'),
          ]}
          active={tab}
          onChange={setTab}
        />
        <SearchBox placeholder={t('按名称或用途搜索', 'Search by name or use')} value={q} set={set} />
      </div>
      <div className="connect-grid">
        {rows.map((p) => {
          const a = userAccess(db, who, p)
          return (
            <button key={p} className="connect-tile" onClick={() => show({ type: 'connector', id: p })}>
              <div className="line-between">
                <span className="app-square">
                  <Mark id={p} size={29} />
                </span>
                <small className={a.pending ? 'orange' : a.enabled ? 'good' : ''}>
                  {a.pending
                    ? t('同步冲突', 'Conflict')
                    : a.enabled
                      ? t('● 已连接', '● Connected')
                      : t('未连接', 'Disconnected')}
                </small>
              </div>
              <h3>{items[p].name}</h3>
              <p>{items[p].action}</p>
              <div className="line-between">
                <small>{a.enabled ? items[p].scope : items[p].area}</small>
                <span>
                  {a.enabled ? t('管理', 'Manage') : t('连接', 'Connect')}
                  <ChevronRight size={13} />
                </span>
              </div>
            </button>
          )
        })}
      </div>
      {!rows.length && <Blank title={t('没有匹配的平台', 'No matching platforms')} />}
      <div className="notice subtle">
        <ShieldCheck size={17} />
        <div>
          {t(
            '每次执行前都可以确认读取范围。授权连接不会自动发布、发信或写入。',
            'Check what Argo can read before each run. No automatic publishing, sending or writing.',
          )}{' '}
          {admin && (
            <button className="link" onClick={() => go('admin', 'policy')}>
              {t('企业策略', 'Organization policy')}
            </button>
          )}
        </div>
      </div>
    </PageView>
  )
}

export function Connector({ id }: { id: Platform }) {
  const { db, who, t, update, pop, runs, go, plan } = useApp()
  const a = userAccess(db, who, id),
    info = sourceInfo(t)[id]
  const [action, setAction] = useState<'read' | 'connect' | 'edit' | 'disconnect' | 'sync'>('read')
  const [agree, setAgree] = useState(false)
  const [text, setText] = useState(a.text || info.sample)
  const [err, setErr] = useState('')
  const [base, setBase] = useState(a.version)
  const history = runs.filter((r) => r.tools.includes(id))
  const change = (patch: Partial<Access>, label: string, en: string) => {
    const ok = update((d) => {
      const prev = userAccess(d, who, id)
      if (prev.enabled !== a.enabled || prev.version !== a.version || prev.pending !== a.pending) return false
      const m = (d.studio.integrations[who] ??= {})
      m[id] = { ...prev, ...patch, updated: Date.now() }
      event(d, who, label, en, id)
      if (patch.enabled === false)
        for (const s of d.studio.schedules) if (s.owner === who && s.tools.includes(id)) s.enabled = false
    })
    if (ok) {
      setAction('read')
      setErr('')
      setAgree(false)
      setBase(patch.version ?? a.version)
    } else setErr(t('连接已变化，请关闭后重新打开。', 'The connection changed. Reopen it.'))
  }
  if (!info)
    return (
      <Modal title={t('平台', 'Platform')}>
        <Blank title={t('不可用', 'Unavailable')} />
      </Modal>
    )
  const snapshot = a.text || info.sample
  return (
    <Modal
      title={info.name + ' · ' + t('平台连接', 'Connection')}
      onBack={
        action === 'read'
          ? undefined
          : () => {
              setAction('read')
              setErr('')
            }
      }
      footer={
        <>
          <button className="btn" onClick={action === 'read' ? pop : () => setAction('read')}>
            {action === 'read' ? t('关闭', 'Close') : t('取消', 'Cancel')}
          </button>
          {action === 'read' &&
            (a.enabled ? (
              <button
                className="btn primary"
                disabled={!!a.pending}
                onClick={() =>
                  plan({
                    prompt:
                      t('整理', 'Summarize ') +
                      info.name +
                      t(' 的最新进展与待办。', ' updates and action items.'),
                    tools: [id],
                  })
                }
              >
                {t('用此平台新建任务', 'Start a task')}
                <ArrowRight size={14} />
              </button>
            ) : (
              <button className="btn primary" onClick={() => setAction('connect')}>
                <Plug size={15} />
                {t('连接平台', 'Connect')}
              </button>
            ))}
          {action === 'connect' && (
            <button
              className="btn primary"
              disabled={!agree}
              onClick={() => change({ enabled: true }, '开启本地连接', 'Local connection enabled')}
            >
              {t('授权本地快照', 'Authorize local snapshot')}
            </button>
          )}
          {action === 'edit' && (
            <button
              className="btn primary"
              disabled={!text.trim() || text === snapshot}
              onClick={() => {
                if (base !== a.version) change({ pending: text }, '检测到冲突', 'Conflict detected')
                else
                  change(
                    { text: text.trim(), version: a.version + 1, pending: undefined },
                    '更新快照',
                    'Snapshot updated',
                  )
              }}
            >
              {t('更新快照', 'Update snapshot')}
            </button>
          )}
          {action === 'sync' && (
            <button
              className="btn primary"
              onClick={() =>
                change(
                  { pending: undefined, text: a.pending, version: a.version + 1 },
                  '采用传入快照',
                  'Applied incoming snapshot',
                )
              }
            >
              {t('采用传入版本', 'Use incoming')}
            </button>
          )}
          {action === 'disconnect' && (
            <button
              className="btn danger"
              onClick={() => change({ enabled: false }, '断开本地连接', 'Disconnected')}
            >
              {t('确认断开', 'Disconnect')}
            </button>
          )}
        </>
      }
    >
      <div className="line-between">
        <span className="flex">
          <span className="app-square">
            <Mark id={id} size={26} />
          </span>
          <span>
            <b>{info.name}</b>
            <small className="muted block">{info.area}</small>
          </span>
        </span>
        <span className="subtle-tag">{t('本地快照', 'Local snapshot')}</span>
      </div>
      <dl className="confirm-table">
        <dt>{t('读取范围', 'Read scope')}</dt>
        <dd>{info.scope}</dd>
        <dt>{t('可用操作', 'Allowed')}</dt>
        <dd>{t('只读快照', 'Read snapshot only')}</dd>
        <dt>{t('版本', 'Version')}</dt>
        <dd>
          v{a.version} ·{' '}
          {a.updated ? day(a.updated, t) + ' ' + stamp(a.updated) : t('内置示例', 'Built-in sample')}
        </dd>
      </dl>
      {err && <p className="error">{err}</p>}
      {action === 'read' && (
        <>
          {a.enabled ? (
            <>
              <Section
                title={t('当前快照', 'Current snapshot')}
                aside={
                  <button
                    className="link"
                    onClick={() => {
                      setText(snapshot)
                      setBase(a.version)
                      setAction('edit')
                    }}
                  >
                    <FileDown size={15} />
                    {t('导入更新', 'Import update')}
                  </button>
                }
              >
                <div className="snapshot">{snapshot}</div>
              </Section>
              {a.pending && (
                <button className="btn" onClick={() => setAction('sync')}>
                  <AlertCircle size={15} />
                  {t('解决同步冲突', 'Resolve conflict')}
                </button>
              )}
            </>
          ) : (
            <div className="notice">
              <KeyRound size={16} />
              {t(
                '确认连接后，Argo 才可以读取此范围的示例资料，无需输入密钥。',
                'Consent is required to use this sample. No credentials needed.',
              )}
            </div>
          )}
          <Section title={t('相关调度', 'Recent runs')} aside={<History size={15} />}>
            {history.slice(0, 4).map((r) => (
              <button className="menu-line" key={r.id} onClick={() => go('run', r.id)}>
                <span className="cut">{r.title}</span>
                <span className="gap-fill" />
                <RunPill s={r.status} />
                <ChevronRight size={14} />
              </button>
            ))}
            {!history.length && <p className="hint">{t('还没有调用记录', 'No runs yet')}</p>}
          </Section>
          {a.enabled && (
            <button className="link danger-link" onClick={() => setAction('disconnect')}>
              <Unplug size={15} />
              {t('断开连接', 'Disconnect')}
            </button>
          )}
        </>
      )}
      {action === 'connect' && (
        <>
          <p>
            {t(
              '只读取以上范围内的本机数据。随时可以断开，已有快照保留。',
              'Use only local data in this scope. Disconnect anytime. Prior snapshots remain.',
            )}
          </p>
          <Toggle value={agree} onClick={() => setAgree(!agree)}>
            {t('允许 Argo 读取此本地快照', 'Allow Argo to read this local snapshot')}
          </Toggle>
        </>
      )}
      {action === 'disconnect' && (
        <div className="notice warn">
          <ShieldOff size={18} />
          {t(
            '执行中的相关任务会受阻，关联计划将暂停，已经保存的结果不会删除。',
            'Related runs will be blocked and schedules paused. Saved results remain intact.',
          )}
        </div>
      )}
      {action === 'sync' && (
        <>
          <div className="snapshot">{snapshot}</div>
          <h3>{t('传入版本', 'Incoming version')}</h3>
          <div className="snapshot">{a.pending}</div>
          <button
            className="btn"
            onClick={() => change({ pending: undefined }, '保留当前版本', 'Kept existing version')}
          >
            {t('保留当前版本', 'Keep existing')}
          </button>
        </>
      )}
      {action === 'edit' && (
        <>
          <label className="form-group">
            {t('替换快照内容 · 仅使用非敏感示例', 'Replace snapshot · use non-sensitive examples only')}
            <textarea rows={7} value={text} maxLength={12000} onChange={(e) => setText(e.target.value)} />
          </label>
          <input
            type="file"
            accept=".txt,.md,.csv,.json"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (!f) return
              if (f.size > 12000 || !/[.](txt|md|csv|json)$/i.test(f.name)) {
                setErr(
                  t(
                    '请选择不超过 12 KB 的文本、Markdown、CSV 或 JSON。',
                    'Use TXT, Markdown, CSV or JSON under 12 KB.',
                  ),
                )
                return
              }
              try {
                setText(await f.text())
                setErr('')
              } catch {
                setErr(t('读取失败，请重选。', 'Could not read file. Try again.'))
              }
            }}
          />
          <button className="link" onClick={() => setText(info.sample)}>
            <RefreshCw size={13} />
            {t('填入示例', 'Use sample')}
          </button>
        </>
      )}
    </Modal>
  )
}
export function Tools() {
  const { db, t, show, who, admin, go } = useApp()
  const req = db.studio.requests.filter(
    (x) => x.kind === 'tool' && x.space === db.studio.active && (x.owner === who || x.to === who),
  )
  return (
    <Modal title={t('工具与授权', 'Tools and approvals')}>
      <div className="notice">
        <ShieldCheck size={17} />
        {t(
          '本地读取无需逐次申请。写回仅作用于本地快照，审批仅对指定内容的这一次操作有效。',
          'Local reads need no extra approval. Every local write requires a one-time decision for the exact content.',
        )}
      </div>
      <div className="stack-list">
        {[
          [t('平台读取', 'Platform reads'), true],
          [t('本机快照写回', 'Local write-back'), db.studio.rules.writes],
          [t('对外交付预演', 'External delivery preview'), db.studio.rules.external],
        ].map(([n, y]) => (
          <div className="line-between" key={String(n)}>
            <b>{n}</b>
            <span className="subtle-tag">{y ? t('可用', 'Enabled') : t('企业未开放', 'Disabled')}</span>
          </div>
        ))}
      </div>
      {admin && (
        <button className="link" onClick={() => go('admin', 'policy')}>
          {t('管理企业策略', 'Manage policy')}
        </button>
      )}
      <Section title={t('申请记录', 'Requests')}>
        {req.map((x) => (
          <button className="menu-line" key={x.id} onClick={() => show({ type: 'request', id: x.id })}>
            {x.note}
            <span className="subtle-tag">{requestLabel(x, t)}</span>
            <ChevronRight size={15} />
          </button>
        ))}
        {!req.length && <p className="hint">{t('还没有工具申请', 'No requests yet')}</p>}
      </Section>
    </Modal>
  )
}
export function WritePreview({ id }: { id: string }) {
  const { db, t, who, update, show, pop } = useApp()
  const run = ownRun(db, id, who)
  const hinted = destination(run?.prompt ?? '')
  const apps = connections(db, who)
  if (hinted && !apps.includes(hinted)) apps.push(hinted)
  const [app, set] = useState<Platform>(hinted || apps[0])
  const reviewers = activePeople(db).filter((p) => p.id !== who)
  const [to, choose] = useState(reviewers[0]?.id || '')
  const [error, flag] = useState('')
  const [agree, setAgree] = useState(false)
  if (!run?.output || !app || !readableRun(db, run) || run.archived)
    return (
      <Modal title={t('写回预览', 'Write preview')}>
        <Blank title={t('缺少可用平台或结果', 'No platform or result available')} />
      </Modal>
    )
  const a = userAccess(db, who, app)
  const open = db.studio.requests.find(
    (x) =>
      x.target === id &&
      x.kind === 'tool' &&
      x.space === db.studio.active &&
      activeRequest(x) &&
      (x.state === 'waiting' || awaitsExecution(x)),
  )
  const enabled = db.studio.rules.writes && a.enabled && !a.pending && !db.studio.paused
  return (
    <Modal
      title={t('写回预览', 'Write preview')}
      footer={
        <>
          <button className="btn" onClick={pop}>
            {t('取消', 'Cancel')}
          </button>
          {open ? (
            <button className="btn primary" onClick={() => show({ type: 'request', id: open.id })}>
              {t('查看申请', 'Open request')}
            </button>
          ) : (
            <button
              className="btn primary"
              disabled={!agree || !enabled || !to}
              onClick={() => {
                const key = uid()
                const ok = update((d) => {
                  const next = ownRun(d, id, who),
                    version = userAccess(d, who, app)
                  if (
                    !d.studio.rules.writes ||
                    !next?.output ||
                    !readableRun(d, next) ||
                    next.archived ||
                    !activePeople(d).some((p) => p.id === to && p.id !== who) ||
                    next.output !== run.output ||
                    !version.enabled ||
                    version.version !== a.version ||
                    version.pending ||
                    d.studio.disabled.includes(to)
                  )
                    return false
                  d.studio.requests.unshift({
                    id: key,
                    space: d.studio.active,
                    kind: 'tool',
                    target: id,
                    note: run.title + ' → ' + sourceInfo(t)[app].name,
                    owner: who,
                    to,
                    state: 'waiting',
                    time: Date.now(),
                    expires: Date.now() + 86400000,
                    detail: JSON.stringify({ app, version: a.version, output: run.output }),
                  })
                  event(d, who, '申请写回', 'Requested write', id)
                })
                if (ok) {
                  pop()
                  show({ type: 'request', id: key })
                } else flag(t('平台或审批人已变化，请重新核对。', 'Check the platform and approver again.'))
              }}
            >
              <Check size={15} />
              {t('申请一次授权', 'Request approval')}
            </button>
          )}
        </>
      }
    >
      <select
        aria-label={t('目标平台', 'Destination')}
        value={app}
        onChange={(e) => {
          set(e.target.value as Platform)
          setAgree(false)
        }}
      >
        {apps.map((p) => (
          <option key={p} value={p}>
            {sourceInfo(t)[p].name}
          </option>
        ))}
      </select>
      <p className="hint">
        {sourceInfo(t)[app].scope} · v{a.version} → v{a.version + 1}
      </p>
      {!open &&
        (reviewers.length ? (
          <label className="form-group">
            {t('本次审批人', 'Approver')}
            <select
              value={to}
              onChange={(e) => {
                choose(e.target.value)
                setAgree(false)
              }}
            >
              {reviewers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="error">
            {t('需要另一位空间成员审批。', 'Another member of this workspace must approve.')}
          </p>
        ))}
      {error && <p className="error">{error}</p>}
      <div className="snapshot">{run.output}</div>
      <p>
        {t(
          '获批后由你确认追加到目标的本机副本，不会改动真实平台。有效期 24 小时。',
          'Once approved, confirm before appending locally. No live platform changes. Valid for 24 hours.',
        )}
      </p>
      {!a.enabled ? (
        <div className="notice warn">
          {t('目标平台尚未连接。', 'Destination is not connected.')}
          <button className="link" onClick={() => show({ type: 'connector', id: app })}>
            {t('检查连接', 'Check connection')}
          </button>
        </div>
      ) : !enabled ? (
        <div className="notice warn">
          {t('企业策略未开放或来源有冲突。', 'Policy disabled or conflicting source.')}
          <button className="link" onClick={() => show({ type: 'tools' })}>
            {t('查看规则', 'View rules')}
          </button>
        </div>
      ) : (
        !open && (
          <Toggle value={agree} onClick={() => setAgree(!agree)}>
            {t('允许审批人查看本次结果', 'Allow the approver to read this result')}
          </Toggle>
        )
      )}
    </Modal>
  )
}
