import { AccessProgress, Readiness, Usage, DeliveryCheck } from './Governance'
import { useState } from 'react'
import {
  Activity,
  ArrowRight,
  Blocks,
  Building2,
  Check,
  ChevronRight,
  CircleAlert,
  Clock3,
  FileCheck2,
  Gauge,
  History,
  KeyRound,
  LockKeyhole,
  Monitor,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react'
import { useApp } from './app'
import type { Dialog } from './app'
import { day, people, person, stamp, titles } from './model'
import { blockers, event, hasAdmin, moveRun, runLabel, used } from './studio'
import { Blank, Modal, Section, State, Tabs, Toggle, User } from './ui'
import { PageView } from './Work'
import { SearchBox } from './Panels'
import { Requests } from './Team'
import { changeAccount, wakeAll } from './workspaces'
import { RunPill } from './Marks'

export function Admin() {
  const { t, admin, go, show, db, workId, space, requests, enter, who, org } = useApp()
  const { studio: s } = db
  const [q, setQ] = useState(''),
    [filter, setFilter] = useState(''),
    [status, setStatus] = useState(0)
  const [updated, setUpdated] = useState(Date.now())
  const [limit, setLimit] = useState(30)
  const labels = [
    ['overview', t('概览', 'Overview'), Gauge],
    ['directory', t('成员与设备', 'Accounts'), Users],
    ['spaces', t('项目空间', 'Spaces'), Building2],
    ['policy', t('助手与资料', 'Policy'), ShieldCheck],
    ['runs', t('运行与告警', 'Runs & alerts'), Activity],
    ['budget', t('用量与预算', 'Usage'), Blocks],
    ['audit', t('审计', 'Audit'), History],
  ] as const
  const tab = labels.find((a) => a[0] === workId)?.[0] ?? 'overview'
  const visit = (k: string) => {
    setQ('')
    setFilter('')
    setStatus(0)
    go('admin', k)
  }
  if (!admin)
    return (
      <PageView title={t('管理后台', 'Admin')} back={() => go('home')}>
        <Blank
          title={t('只有企业管理员可以访问', 'Organization admins only')}
          icon={<LockKeyhole size={25} />}
        />
      </PageView>
    )
  const matches = (v: string) => v.toLowerCase().includes(q.trim().toLowerCase())
  const alerts = s.runs.filter((r) => r.status === 'blocked' || r.status === 'stopped')
  const tasks = db.works.flatMap((w) => w.tasks)
  const blocked = tasks.filter((x) => x.stage === 'stopped' || x.stage === 'declined')
  const running =
    s.runs.filter((x) => x.status === 'running' || x.status === 'queue').length +
    tasks.filter((x) => x.stage === 'run').length
  const count = people.reduce((n, p) => n + used(db, p.id), 0)
  const members = people.filter(
    (p) =>
      matches(p.name + p.role + p.id + p.title + p.team + p.dept) &&
      (!filter ||
        (filter === 'admin'
          ? s.admins.includes(p.id)
          : filter === 'disabled'
            ? s.disabled.includes(p.id)
            : !s.disabled.includes(p.id))),
  )
  const events = s.events
    .filter(
      (e) =>
        matches(e.by + e.target + e.id + e.action + e.alt + (person(e.by)?.name || '')) &&
        (!filter || e.by === filter),
    )
    .sort((a, b) => b.time - a.time)
  const metrics = [
    [t('执行中与排队', 'Running & queued'), running, 'runs'],
    [t('执行异常', 'Run issues'), alerts.length + blocked.length, 'runs'],
    [
      t('待交接', 'Open handoffs'),
      s.requests.filter((r) => r.kind === 'handoff' && r.state === 'waiting').length,
      'spaces',
    ],
    [t('今日平台执行', 'Runs today'), count, 'budget'],
  ] as const
  const entries = (history = false) => (
    <div className="dense-list">
      {events.slice(0, history ? limit : 5).map((e) => (
        <button key={e.id} className="menu-line padded" onClick={() => show({ type: 'audit', id: e.id })}>
          <Clock3 size={15} />
          <span className="work-label">
            <b className="cut">{t(e.action, e.alt)}</b>
            <small className="cut">
              {person(e.by)?.name ?? e.by} · {e.target}
            </small>
          </span>
          <span className="gap-fill" />
          <small>
            {day(e.time, t)} {stamp(e.time)}
          </small>
          <ChevronRight size={14} />
        </button>
      ))}
      {!events.length && <Blank title={t('暂无记录', 'No events')} />}
      {history && events.length > limit && (
        <button className="menu-line" onClick={() => setLimit(limit + 30)}>
          {t('显示更多', 'Show more')}
        </button>
      )}
    </div>
  )
  const runList = (status === 1 ? alerts : s.runs).filter((r) =>
    matches(r.id + person(r.who).name + r.status + runLabel(r.status, t)),
  )
  const taskList = (status === 1 ? blocked : tasks).filter((a) =>
    matches(a.id + a.session + person(a.by).name + titles(t)[a.stage]),
  )
  return (
    <PageView
      title={t('管理后台', 'Admin')}
      tools={
        <>
          <small className="admin-org">
            {org.name} · {space.name}
          </small>
          <button className="btn" onClick={() => go('home')}>
            {t('回工作台', 'Go home')}
          </button>
        </>
      }
    >
      <div className="admin-nav">
        {labels.map(([key, label, Icon]) => (
          <button key={key} onClick={() => visit(key)} className={key === tab ? 'active' : ''}>
            <Icon size={15} />
            {label}
          </button>
        ))}
      </div>
      {tab === 'overview' && (
        <>
          <div className="section-brief">
            <div>
              <h2>{t('企业运行概览', 'Operations')}</h2>
              <p>
                Argo · {s.paused ? t('已暂停', 'Paused') : t('本地空间运行中', 'Local workspace active')} ·{' '}
                {stamp(updated)}
              </p>
            </div>
            <button className="btn" onClick={() => setUpdated(Date.now())}>
              <RefreshCw size={15} />
              {t('刷新', 'Refresh')}
            </button>
          </div>
          <div className="admin-metrics">
            {metrics.map(([label, n, to], i) => (
              <button
                className="inspector-box"
                key={label}
                onClick={() => {
                  visit(to)
                  if (i === 1) setStatus(1)
                }}
              >
                <small>
                  {label}
                  <ChevronRight size={14} />
                </small>
                <strong>{n}</strong>
              </button>
            ))}
          </div>
          <div className="notice warn">
            <CircleAlert size={16} />
            <div>
              {t(
                '当前为本地空间配置模式（无服务端企业身份鉴权）。',
                'Running in local workspace configuration mode (no enterprise identity server).',
              )}{' '}
              <button className="link" onClick={() => show({ type: 'policy', mode: 'checks' })}>
                {t('开通检查', 'Check readiness')}
              </button>
            </div>
          </div>
          <div className="block-title">
            <h2>{t('最近事件', 'Recent events')}</h2>
            <button className="link" onClick={() => visit('audit')}>
              {t('全部记录', 'Audit log')}
              <ChevronRight size={14} />
            </button>
          </div>
          {entries()}
        </>
      )}
      {tab === 'directory' && (
        <>
          <div className="filters">
            <SearchBox value={q} set={setQ} placeholder={t('账号、姓名或部门', 'Account, name or team')} />
            <select
              value={filter}
              aria-label={t('账号状态', 'Account status')}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="">{t('全部账号', 'All accounts')}</option>
              <option value="admin">{t('管理员', 'Admins')}</option>
              <option value="enabled">{t('启用中', 'Enabled')}</option>
              <option value="disabled">{t('已停用', 'Disabled')}</option>
            </select>
          </div>
          <div className="dense-list">
            {members.map((p) => (
              <button
                key={p.id}
                className="menu-line padded"
                onClick={() => show({ type: 'device', id: p.id })}
              >
                <User id={p.id} size={30} />
                <span className="gap-fill" />
                <small>{t(p.team, p.dept)}</small>
                <span className="subtle-tag">
                  {s.disabled.includes(p.id)
                    ? t('已停用', 'Disabled')
                    : s.admins.includes(p.id)
                      ? t('企业管理员', 'Admin')
                      : t('员工', 'Employee')}
                </span>
                <ChevronRight size={16} />
              </button>
            ))}
          </div>
          {!members.length && <Blank title={t('没有匹配的成员', 'No matching accounts')} />}
        </>
      )}
      {tab === 'spaces' && (
        <>
          <div className="block-title">
            <h2>
              {t('项目空间', 'Project spaces')} <small>{s.spaces.length}</small>
            </h2>
            <button className="btn primary" onClick={() => show({ type: 'space' })}>
              <Plus size={15} />
              {t('新建空间', 'New space')}
            </button>
          </div>
          <div className="dense-list">
            {s.spaces.map((a) => (
              <div key={a.id} className="run-row-item">
                <span className="work-label">
                  <b>{a.name}</b>
                  <small>
                    {person(a.admin).name} · {a.members.length} {t('人', 'members')}
                  </small>
                </span>
                <span className="gap-fill" />
                {!a.locked && a.members.includes(who) && (
                  <button
                    className="link"
                    onClick={() => {
                      if (a.id !== space.id) enter(a.id)
                      else go('members')
                    }}
                  >
                    {t('进入', 'Open')}
                  </button>
                )}
                <button className="btn" onClick={() => show({ type: 'policy', id: a.id, mode: 'space' })}>
                  {a.locked ? t('恢复', 'Resume') : t('管理', 'Manage')}
                </button>
              </div>
            ))}
          </div>
          <div className="block-title">
            <h2>{t('我的交接记录', 'My handoffs')}</h2>
          </div>
          <Requests items={requests.filter((r) => r.kind === 'handoff')} />
        </>
      )}
      {tab === 'policy' && (
        <>
          <div className="section-brief">
            <div>
              <h2>Argo · Super Agent</h2>
              <p>
                {t(
                  '企业托管 DSH · 尚未连接。以下规则作用于本地工作台。',
                  'Managed DSH is not connected. These rules apply to the local workspace.',
                )}
              </p>
            </div>
            <button className="btn primary" onClick={() => show({ type: 'policy', mode: 'rules' })}>
              {t('调整策略', 'Edit policy')}
            </button>
          </div>
          <div className="padbox inspector-box">
            <div className="line-between">
              <b>{t('执行状态', 'Execution')}</b>
              <button className="btn" onClick={() => show({ type: 'policy', mode: 'pause' })}>
                {s.paused ? <Play size={14} /> : <Pause size={14} />}
                {s.paused ? t('恢复执行', 'Resume runs') : t('暂停执行', 'Pause runs')}
              </button>
            </div>
            {[
              [t('频道消息', 'Channels'), s.rules.channels],
              [t('一次授权写回本地副本', 'One-time write to local copy'), s.rules.writes],
              [t('外部交付预演', 'External delivery rehearsal'), s.rules.external],
            ].map(([label, v]) => (
              <div className="line-between" key={String(label)}>
                <span>{label}</span>
                <b className={v ? 'good' : 'muted'}>{v ? t('已开放', 'Enabled') : t('未开放', 'Disabled')}</b>
              </div>
            ))}
            <div className="line-between">
              <span>{t('每个空间并行执行上限', 'Concurrent runs per workspace')}</span>
              <b>{s.concurrency}</b>
            </div>
          </div>
          <button className="menu-line padded" onClick={() => show({ type: 'policy', mode: 'checks' })}>
            <FileCheck2 size={18} />
            {t('开通检查', 'Readiness checks')}
            <ArrowRight size={14} />
          </button>
          <div className="block-title">
            <h2>{t('我参与的工具审批', 'My tool approvals')}</h2>
          </div>
          <Requests items={requests.filter((x) => x.kind === 'tool')} />
        </>
      )}
      {tab === 'runs' && (
        <>
          <div className="filters">
            <Tabs
              active={status}
              onChange={setStatus}
              labels={[
                t('全部执行', 'All runs'),
                t('告警', 'Alerts') + ' ' + (alerts.length + blocked.length),
              ]}
            />
            <SearchBox value={q} set={setQ} placeholder={t('执行编号、状态或人员', 'ID, status or person')} />
          </div>
          <p className="hint">
            {t(
              '仅显示当前空间的执行元数据，不读取成员私人内容。',
              'Run metadata only for this workspace. No private content.',
            )}
          </p>
          <div className="dense-list admin-runs">
            {runList.map((r) => (
              <button
                key={r.id}
                className="menu-line padded"
                onClick={() => show({ type: 'policy', mode: 'run', id: r.id })}
              >
                <User id={r.who} />
                <span className="cut">{r.id}</span>
                <span className="gap-fill" />
                {s.seen[r.id] && s.seen[r.id] >= r.at ? <small>{t('已跟进', 'Handled')}</small> : null}
                <RunPill s={r.status} />
                <ChevronRight size={15} />
              </button>
            ))}
            {taskList.map((a) => (
              <button
                key={a.id}
                className="menu-line padded"
                onClick={() => show({ type: 'session', id: a.id })}
              >
                <User id={a.by} />
                <span>
                  {a.id} · {a.session || '–'}
                </span>
                <span className="gap-fill" />
                <State stage={a.stage} />
                <ChevronRight size={15} />
              </button>
            ))}
          </div>
          {!runList.length && !taskList.length && <Blank title={t('没有匹配记录', 'No matching runs')} />}
        </>
      )}
      {tab === 'budget' && <Usage />}
      {tab === 'audit' && (
        <>
          <div className="filters">
            <SearchBox
              value={q}
              set={setQ}
              placeholder={t('事件号、对象或操作', 'Event, object or action')}
            />
            <select
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              aria-label={t('操作者', 'Actor')}
            >
              <option value="">{t('全部人员', 'All actors')}</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          {entries(true)}
        </>
      )}
    </PageView>
  )
}
export function AdminDetail({ d }: { d: Dialog }) {
  const { db, t, who, admin, update, pop, show, lock, space, accessible } = useApp()
  const s = db.studio
  const [rules, setRules] = useState(s.rules)
  const [limit, setLimit] = useState(String(s.limit))
  const [concurrency, setConcurrency] = useState(s.concurrency)
  const [confirm, ask] = useState('')
  const [message, setMessage] = useState('')
  const [reason, setReason] = useState('')
  const mode = d.mode
  const target = d.id || who
  const a = s.spaces.find((x) => x.id === target)
  const [enabled, setEnabled] = useState(!a?.locked)
  const [manager, setManager] = useState(a?.admin || '')
  const [discover, setDiscover] = useState(a?.discoverable !== false)
  const r = s.runs.find((x) => x.id === target)
  const personOnly = d.type === 'device' && who === target
  if (!admin && !personOnly)
    return (
      <Modal title={t('权限不足', 'Access denied')}>
        <Blank title={t('仅管理员可操作', 'Admins only')} />
      </Modal>
    )
  if (d.type === 'audit') {
    const entry = s.events.find((x) => x.id === target)
    if (!entry)
      return (
        <Modal title={t('审计详情', 'Audit detail')}>
          <Blank title={t('未找到事件', 'Not found')} />
        </Modal>
      )
    return (
      <Modal title={t('审计详情', 'Audit detail')}>
        <div className="private-note">#{entry.id}</div>
        <h2>{t(entry.action, entry.alt)}</h2>
        <dl className="confirm-table">
          <dt>{t('操作人', 'Actor')}</dt>
          <dd>{person(entry.by)?.name || entry.by}</dd>
          <dt>{t('操作时角色', 'Role')}</dt>
          <dd>
            {entry.role === 'admin'
              ? t('管理员', 'Admin')
              : entry.role === 'member'
                ? t('成员', 'Member')
                : '—'}
          </dd>
          <dt>{t('对象', 'Object')}</dt>
          <dd>{entry.target}</dd>
          <dt>{t('空间', 'Space')}</dt>
          <dd>{s.spaces.find((x) => x.id === entry.space)?.name || '—'}</dd>
          <dt>{t('时间', 'Time')}</dt>
          <dd>
            {new Date(entry.time).toLocaleString()} · {Intl.DateTimeFormat().resolvedOptions().timeZone}
          </dd>
          <dt>{t('设备', 'Device')}</dt>
          <dd>{t('本机浏览器', 'Local browser')}</dd>
        </dl>
        {entry.note && <div className="snapshot">{entry.note}</div>}
        {['停用账号', '重新启用账号', '撤销本机登录', '撤销企业管理资格'].includes(entry.action) && (
          <button className="link" onClick={() => show({ type: 'device', id: entry.target })}>
            {t('查看当前撤权进度', 'Check revocation status')}
            <ChevronRight size={14} />
          </button>
        )}
        <Section title={t('关联记录', 'Related events')}>
          {s.events
            .filter((x) => x.target === entry.target && x.id !== entry.id)
            .slice(0, 8)
            .map((x) => (
              <button className="menu-line" key={x.id} onClick={() => show({ type: 'audit', id: x.id })}>
                {t(x.action, x.alt)}
                <small>
                  {day(x.time, t)} {stamp(x.time)}
                </small>
              </button>
            ))}
        </Section>
      </Modal>
    )
  }
  if (d.type === 'device') {
    const disabled = s.disabled.includes(target),
      manager = s.admins.includes(target)
    const revoked = s.devices.includes(target)
    const apply = () => {
      const ok = update((data) => {
        if (!hasAdmin(data, who) && !(confirm === 'revoke' && target === who)) return false
        const st = data.studio
        if (confirm === 'role' && target !== who) {
          if (st.admins.includes(target) !== manager || st.disabled.includes(target)) return false
          st.admins = manager ? st.admins.filter((x) => x !== target) : [...st.admins, target]
          event(
            data,
            who,
            manager ? '撤销企业管理资格' : '授予企业管理资格',
            manager ? 'Removed admin role' : 'Granted admin role',
            target,
          )
        }
        if (confirm === 'disable' && target !== who) {
          return changeAccount(data, who, target, !disabled)
        }
        if (confirm === 'revoke') {
          if (!st.devices.includes(target)) st.devices.push(target)
          event(data, who, '撤销本机登录', 'Revoked browser session', target)
        }
      })
      if (ok && target === who && confirm === 'revoke') {
        pop()
        lock(true)
        return
      }
      ask('')
      setMessage(
        ok
          ? t('权限变更已生效，已写入审计。', 'Change applied and logged.')
          : t('权限已变更', 'Permission changed'),
      )
    }
    const owned = s.spaces.filter((x) => x.admin === target)
    return (
      <Modal
        title={t('账号与设备', 'Account and device')}
        footer={
          <>
            <button className="btn" onClick={pop}>
              {t('关闭', 'Close')}
            </button>
            {confirm && (
              <button className="btn primary" onClick={apply}>
                {t('确认变更', 'Apply changes')}
              </button>
            )}
          </>
        }
      >
        <div className="line-between">
          <User id={target} size={36} />
          <small>
            {disabled ? t('停用', 'Disabled') : manager ? t('企业管理员', 'Admin') : t('员工', 'Employee')}
          </small>
        </div>
        <div className="padbox inspector-box">
          <h3 className="flex">
            <Monitor size={18} />
            {t('本机浏览器', 'Local browser')} · WEB-{target.toUpperCase()}
          </h3>
          <p>
            {revoked
              ? t('登录已撤销，需重新确认进入。', 'Revoked. Unlock again to restore this session.')
              : t(
                  '仅管理当前浏览器中的本地会话，不会抹除设备数据。',
                  'This only affects the local browser session. No device data is erased.',
                )}
          </p>
          <button className="btn" disabled={revoked} onClick={() => ask('revoke')}>
            <KeyRound size={15} />
            {t('撤销本机登录', 'Revoke session')}
          </button>
        </div>
        {admin && !personOnly && (
          <>
            <div className="control-bank">
              <button className="btn" disabled={disabled} onClick={() => ask('role')}>
                {manager ? t('撤销管理资格', 'Remove admin') : t('设为企业管理员', 'Make admin')}
              </button>
              <button className="btn" disabled={!disabled && owned.length > 0} onClick={() => ask('disable')}>
                {disabled ? t('重新启用', 'Enable') : t('停用账号', 'Disable')}
              </button>
            </div>
            {!!owned.length && (
              <div className="notice warn">
                {t('停用前，需先移交空间管理权。', 'Transfer workspace admin first.')}{' '}
                {owned.map((a) => a.name).join(' · ')}
              </div>
            )}
          </>
        )}
        {accessible && space.members.includes(target) && (
          <button className="link" onClick={() => show({ type: 'members', id: target })}>
            {t('核对工作交接', 'Review handoffs')}
            <ChevronRight size={15} />
          </button>
        )}
        {confirm && (
          <div className="notice warn">
            {confirm === 'role'
              ? t('仅变更企业管理资格，不授予项目内容权限。', 'Admin role only. No project file access.')
              : confirm === 'revoke'
                ? t(
                    '撤销该账号在本机的登录，其他设备不受影响。',
                    'Revoke this browser only. Other devices are unaffected.',
                  )
                : disabled
                  ? t(
                      '恢复账号登录，工作不会自动重启。',
                      'Restore sign-in. Runs do not resume automatically.',
                    )
                  : t(
                      '阻止登录和新执行，已有分工仍需交接。',
                      'Block access and new work. Reassign existing duties.',
                    )}
            <button className="link" onClick={() => ask('')}>
              {t('取消', 'Cancel')}
            </button>
          </div>
        )}
        {message && (
          <div className="notice">
            <Check size={16} />
            {message}
          </div>
        )}
        <AccessProgress target={target} />
        <Section title={t('处置记录', 'Account history')}>
          {s.events
            .filter((x) => x.target === target)
            .slice(0, 3)
            .map((e) => (
              <p className="hint" key={e.id}>
                {t(e.action, e.alt)} · {day(e.time, t)} {stamp(e.time)}
              </p>
            ))}
        </Section>
      </Modal>
    )
  }
  if (mode === 'checks') return <Readiness />
  if (mode === 'run' && r)
    return (
      <Modal title={t('执行与告警详情', 'Run & alert details')}>
        <div className="line-between">
          <b>#{r.id}</b>
          <RunPill s={r.status} />
        </div>
        <div className="private-note">
          <User id={r.who} /> · {r.tools.length} {t('个平台', 'platforms')}
        </div>
        {r.status === 'blocked' && (
          <div className="notice warn">
            {blockers(db, r, t).join(' · ') ||
              t('条件已恢复，等待经办人继续。', 'Ready for the assignee to resume.')}
          </div>
        )}
        <div className="time-list">
          {r.trace.map((e, i) => (
            <div key={i}>
              {runLabel(e.event, t)}
              <time>{new Date(e.time).toLocaleString()}</time>
            </div>
          ))}
        </div>
        <DeliveryCheck run={r} />
        {confirm === 'stop' && (
          <>
            <div className="notice warn">
              {t(
                '只停止这一追踪号，不生成结果。其他任务和定时计划不受影响。',
                'Stop this run only. No result will be generated. Other tasks and schedules continue.',
              )}
            </div>
            <label className="form-group">
              {t('停止原因', 'Reason for stopping')}
              <input maxLength={140} value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
            <button className="btn" onClick={() => ask('')}>
              {t('取消', 'Cancel')}
            </button>
          </>
        )}
        {['stopped', 'blocked'].includes(r.status) ? (
          <>
            <label className="form-group">
              {t('处置说明', 'Resolution note')}
              <textarea maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
            <button
              className="btn"
              disabled={!reason.trim()}
              onClick={() => {
                update((data) => {
                  if (!hasAdmin(data, who) || data.studio.runs.find((x) => x.id === r.id)?.at !== r.at)
                    return false
                  data.studio.seen[r.id] = Date.now()
                  event(data, who, '告警已跟进', 'Alert handled', r.id)
                  data.studio.events[0].note = reason
                })
                setMessage(t('已记录处置，任务未重新启动。', 'Logged without restarting.'))
              }}
            >
              {t('标记已跟进', 'Mark as handled')}
            </button>
          </>
        ) : (
          !r.archived &&
          ['queue', 'running', 'paused'].includes(r.status) && (
            <button
              className="btn"
              disabled={!!confirm && !reason.trim()}
              onClick={() => {
                if (!confirm) {
                  ask('stop')
                  return
                }
                const ok = update((data) => {
                  const current = data.studio.runs.find((x) => x.id === r.id)
                  if (!hasAdmin(data, who) || !current || current.at !== r.at || current.status !== r.status)
                    return false
                  const changed = moveRun(data, r.id, r.who, 'stop')
                  if (changed) {
                    event(data, who, '管理员停止调度', 'Run stopped by admin', r.id)
                    data.studio.events[0].note = reason.trim()
                  }
                  return changed
                })
                ask('')
                setReason('')
                setMessage(
                  ok
                    ? t('本地执行已停止，未交付。', 'Local run stopped without delivery.')
                    : t('执行状态变化，请重新核对。', 'Run state changed. Review again.'),
                )
              }}
            >
              {confirm ? t('确认停止这次执行', 'Confirm stop') : t('停止执行', 'Stop')}
            </button>
          )
        )}
        {message && <p className="hint">{message}</p>}
      </Modal>
    )

  const save = () => {
    if (!confirm) {
      ask('apply')
      return
    }
    if (
      update((data) => {
        if (!hasAdmin(data, who)) return false
        const st = data.studio
        if (mode === 'space') {
          const x = st.spaces.find((z) => z.id === target)
          if (
            !x ||
            JSON.stringify(x) !== JSON.stringify(a) ||
            !x.members.includes(manager) ||
            st.disabled.includes(manager)
          )
            return false
          x.admin = manager
          x.locked = !enabled
          x.discoverable = discover
          event(data, who, '更新空间', 'Space updated', target)
        } else if (mode === 'rules') {
          if (JSON.stringify(st.rules) !== JSON.stringify(s.rules) || s.concurrency !== st.concurrency)
            return false
          for (const req of st.requests) {
            const denied =
              ((req.kind === 'tool' || req.kind === 'export') && !rules.writes) ||
              (req.kind === 'share' && !rules.external)
            if (
              denied &&
              (req.state === 'waiting' ||
                (req.state === 'accepted' && (!req.executed || req.kind === 'share'))) &&
              !req.voided
            )
              req.voided = Date.now()
          }
          st.rules = { ...rules }
          st.concurrency = concurrency
          event(data, who, '更新企业策略', 'Updated policy', 'Argo')
        } else if (mode === 'pause') {
          if (st.paused !== s.paused) return false
          st.paused = !s.paused
          event(
            data,
            who,
            s.paused ? '恢复执行' : '暂停执行',
            s.paused ? 'Resumed execution' : 'Suspended execution',
            'Argo',
          )
        } else if (mode === 'budget') {
          if (st.limit !== s.limit) return false
          st.limit = Number(limit)
          event(data, who, '调整每日上限', 'Changed daily limit', 'Argo')
        } else return false
        st.events[0].note = reason
        wakeAll(data)
      })
    )
      pop()
    else setMessage(t('原记录已变化，重新检查', 'Data changed. Check again.'))
  }
  const label =
    mode === 'space'
      ? t('管理空间', 'Space settings')
      : mode === 'rules'
        ? t('调整策略', 'Change policy')
        : mode === 'budget'
          ? t('调整每日上限', 'Change daily limit')
          : s.paused
            ? t('恢复执行', 'Resume execution')
            : t('暂停执行', 'Pause execution')
  return (
    <Modal
      title={label}
      onBack={confirm ? () => ask('') : undefined}
      footer={
        <>
          <button className="btn" onClick={pop}>
            {t('取消', 'Cancel')}
          </button>
          <button
            className="btn primary"
            disabled={!reason.trim() || (mode === 'budget' && !/^\d{1,5}$/.test(limit))}
            onClick={save}
          >
            {confirm ? t('确认变更', 'Apply changes') : t('预览影响', 'Review impact')}
          </button>
        </>
      }
    >
      {mode === 'rules' && (
        <>
          {(['channels', 'writes', 'external'] as const).map((k, i) => (
            <div className="line-between" key={k}>
              <Toggle
                value={rules[k]}
                onClick={() => {
                  if (!confirm) setRules({ ...rules, [k]: !rules[k] })
                }}
              >
                {
                  [
                    t('允许频道消息', 'Enable channels'),
                    t('允许审批后写回本机副本', 'Allow approved local writes'),
                    t('开放外部交付预演', 'Enable delivery rehearsal'),
                  ][i]
                }
              </Toggle>
            </div>
          ))}
          <label className="form-group">
            {t('每个空间同时执行', 'Parallel runs per space')}
            <select
              disabled={!!confirm}
              value={concurrency}
              onChange={(e) => setConcurrency(+e.target.value)}
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        </>
      )}
      {mode === 'budget' && (
        <>
          <p>
            {t('当前每人、每空间、每日平台执行次数上限', 'Current daily cap per person per workspace')} ·{' '}
            {s.limit || '∞'}
          </p>
          <label className="form-group">
            {t('新上限（0 为不限制）', 'New limit (0 for unlimited)')}
            <input
              disabled={!!confirm}
              inputMode="numeric"
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
            />
          </label>
        </>
      )}
      {mode === 'space' && a && (
        <>
          <h3>{a.name}</h3>
          <label className="form-group">
            {t('空间管理员', 'Admin')}
            <select disabled={!!confirm} value={manager} onChange={(e) => setManager(e.target.value)}>
              {a.members.map((p) => (
                <option key={p} disabled={s.disabled.includes(p)} value={p}>
                  {person(p).name}
                </option>
              ))}
            </select>
          </label>
          <Toggle
            value={enabled}
            onClick={() => {
              if (!confirm) setEnabled(!enabled)
            }}
          >
            {t('空间可用', 'Space enabled')}
          </Toggle>
          <Toggle
            value={discover}
            onClick={() => {
              if (!confirm) setDiscover(!discover)
            }}
          >
            {t('允许企业成员申请加入', 'Allow membership requests')}
          </Toggle>
        </>
      )}
      <div className="notice warn">
        {mode === 'pause'
          ? s.paused
            ? t('恢复后需手动继续受阻的工作。', 'Resume blocked runs manually.')
            : t(
                '新执行将被阻止。在途本地执行会停止或转为待处理。',
                'New runs are blocked. Active local runs will stop or require attention.',
              )
          : mode === 'space'
            ? t('空间暂停会阻止成员进入。不删除已有资料。', 'Pausing blocks access without deleting data.')
            : t(
                '新策略适用于当前工作空间，已有结果保留。',
                'Applies across workspaces. Existing results are preserved.',
              )}
      </div>
      <label className="form-group">
        {t('变更原因', 'Reason')}
        <input
          maxLength={240}
          value={reason}
          disabled={!!confirm}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      {confirm && (
        <div className="notice">
          <Check size={16} />
          {t('确认后立即生效，保留审计事件。', 'Takes effect immediately and creates an audit event.')}
        </div>
      )}
      {message && <p className="error">{message}</p>}
    </Modal>
  )
}
