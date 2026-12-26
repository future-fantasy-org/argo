import { useState } from 'react'
import { ChevronRight, FileCheck2, RefreshCw } from 'lucide-react'
import { useApp } from './app'
import { person, people, activeTasks, stamp } from './model'
import { event, hasAdmin, runLabel } from './studio'
import type { CheckRecord, Run } from './studio'
import { Blank, Modal, Tabs, Toggle, User } from './ui'

const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
export function Readiness() {
  const { who, db, t, update, org } = useApp()
  const [filter, select] = useState(0)
  const [os, switchOS] = useState(0)
  const [checked, refresh] = useState(Date.now())
  const platforms = ['macOS', 'Windows']
  const [edit, begin] = useState('')
  const [rev, set] = useState<CheckRecord>()
  const [conflict, error] = useState(false)
  const [before, expect] = useState('')
  const checks = [
    ['identity', t('企业认证与隔离', 'Identity and isolation'), t('企业服务未接入', 'No identity service')],
    ['dsh', t('DSH 受控环境', 'Managed DSH'), t('未连接', 'Disconnected')],
    ['access', t('撤权与跨端恢复', 'Revocation and recovery'), t('仅本机', 'Local only')],
    ['delivery', t('交付一致性', 'Delivery consistency'), t('无远端回执', 'No remote receipts')],
    ['audit', t('审计与工具限制', 'Audit and tool limits'), t('仅本机', 'Local only')],
    ['billing', t('企业用量计费', 'Metering and billing'), t('未接入', 'Not connected')],
  ]
  const labels = [
    t('全部', 'All'),
    t('尚缺证据', 'Missing'),
    t('需要复核', 'Needs review'),
    t('样例已核对', 'Sample reviewed'),
  ]
  const entries = checks.map(([id, title, detail]) => {
    const key = platforms[os] + '-' + id
    const record = db.studio.reviews?.[key]
    const status = !record ? 1 : record.status === 'review' ? 2 : 3
    return { key, title, record, detail, status }
  })
  const rows = entries.filter((x) => !filter || x.status === filter)
  const draft = entries.find((x) => x.key === edit)
  const save = () => {
    if (!rev || !draft) return
    const ok = update((d) => {
      if (!hasAdmin(d, who) || JSON.stringify(d.studio.reviews?.[edit] ?? null) !== before) return false
      ;(d.studio.reviews ??= {})[edit] = {
        ...rev,
        reviewer: who,
        version: rev.version.trim(),
        proof: rev.proof.trim(),
        time: Date.now(),
      }
      event(d, who, '记录样例复核', 'Saved sample review', edit)
    })
    if (ok) begin('')
    else error(true)
  }
  if (draft && rev)
    return (
      <Modal
        title={t('记录复核', 'Record review')}
        onBack={() => begin('')}
        onClose={() => begin('')}
        footer={
          <>
            <button className="btn" onClick={() => begin('')}>
              {t('取消', 'Cancel')}
            </button>
            <button
              className="btn primary"
              disabled={
                !/^[a-z\d.\-_]{1,32}$/i.test(rev.version.trim()) ||
                !/^[a-z\d_-]{3,32}$/i.test(rev.proof.trim()) ||
                conflict
              }
              onClick={save}
            >
              {t('保存记录', 'Save review')}
            </button>
          </>
        }
      >
        <h3>
          {platforms[os]} · {draft.title}
        </h3>
        <div className="notice">
          {t(
            '仅供演练。请填虚构版本和脱敏编号，不能上传业务内容。',
            'Practice only. Use a sample version and anonymous ID. No business content.',
          )}
        </div>
        <label className="form-group">
          {t('受测版本', 'Test version')}
          <input
            placeholder="0.2.0"
            value={rev.version}
            maxLength={32}
            onChange={(e) => set({ ...rev, version: e.target.value })}
          />
        </label>
        <label className="form-group">
          {t('证据编号', 'Evidence ID')}
          <input
            placeholder="DEMO-01"
            value={rev.proof}
            maxLength={32}
            onChange={(e) => set({ ...rev, proof: e.target.value })}
          />
          <small>
            {t('3 至 32 位字母、数字、连字符或下划线。', '3–32 letters, digits, hyphens or underscores.')}
          </small>
        </label>
        <label className="form-group">
          {t('样例结论', 'Sample result')}
          <select
            value={rev.status}
            onChange={(e) => set({ ...rev, status: e.target.value === 'sample' ? 'sample' : 'review' })}
          >
            <option value="review">{labels[2]}</option>
            <option value="sample">{labels[3]}</option>
          </select>
        </label>
        <User id={who} />
        {conflict && (
          <p className="error">
            {t('记录或角色已变化，请返回重新核对。', 'Role or record changed. Reopen to review.')}
          </p>
        )}
      </Modal>
    )
  return (
    <Modal title={t('开通检查', 'Readiness checks')} wide>
      <div className="notice warn">
        {t(
          '仅允许虚构样本。双端记录用于演练，不能开通真实资料处理。',
          'Fictional data only. Practice records cannot enable production processing.',
        )}
      </div>
      <div className="line-between wrap">
        <Tabs labels={platforms} active={os} onChange={switchOS} />
        <select
          aria-label={t('筛选检查', 'Filter checks')}
          value={filter}
          onChange={(e) => select(+e.target.value)}
        >
          {labels.map((a, i) => (
            <option value={i} key={a}>
              {a}
            </option>
          ))}
        </select>
      </div>
      <p className="hint">
        {org.name} · {platforms[os]} · {t('待核实', 'Unverified')}{' '}
        {entries.filter((a) => a.status !== 3).length} / {entries.length} · {stamp(checked)}
      </p>
      <div className="dense-list">
        {rows.map(({ key, title, detail, status, record }) => (
          <button
            className="menu-line padded"
            key={key}
            onClick={() => {
              begin(key)
              set(record ?? { reviewer: who, proof: '', version: '', time: Date.now(), status: 'review' })
              expect(JSON.stringify(record ?? null))
              error(false)
            }}
          >
            <FileCheck2 size={17} />
            <span className="work-label">
              <b>{title}</b>
              <small>{detail}</small>
              {record && (
                <small>
                  {record.version} · {record.proof} · {person(record.reviewer)?.name} ·{' '}
                  {new Date(record.time).toLocaleString()}
                </small>
              )}
            </span>
            <span className="gap-fill" />
            <small>{labels[status]}</small>
            <ChevronRight size={15} />
          </button>
        ))}
      </div>
      {!rows.length && <Blank title={t('没有匹配的检查项', 'No matching checks')} />}
      <button
        className="btn"
        onClick={() => {
          update(() => true)
          refresh(Date.now())
        }}
      >
        <RefreshCw size={14} />
        {t('重新检查', 'Check again')}
      </button>
    </Modal>
  )
}

export function AccessProgress({ target }: { target: string }) {
  const { db, show, t, update, admin } = useApp(),
    s = db.studio
  const [open, setOpen] = useState(false)
  const [checked, refresh] = useState(Date.now())
  const receipt = s.events.find(
    (e) =>
      e.target === target &&
      ['停用账号', '重新启用账号', '撤销本机登录', '撤销企业管理资格'].includes(e.action),
  )
  if (!receipt || !admin) return null
  const off = s.disabled.includes(target)
  const device = s.devices.includes(target)
  const areas = s.spaces.map((x) => {
    const area = db.areas?.[x.id]
    const works = area?.data.works ?? (x.id === s.active ? db.works : [])
    const active = works.filter((w) => !w.archived && !w.completed)
    const pending = active.filter(
      (w) =>
        w.owner === target ||
        activeTasks(w).some((a) => (a.by === target || a.reviewer === target) && a.stage !== 'approved'),
    )
    const runs = area?.studio.runs ?? (x.id === s.active ? s.runs : [])
    const running =
      runs.filter((r) => r.who === target && ['running', 'queue', 'paused'].includes(r.status)).length +
      active.flatMap((w) => w.tasks).filter((a) => a.by === target && a.stage === 'run').length
    return { id: x.id, name: x.name, running, pending: pending.length }
  })
  const rows = [
    {
      label: t('访问限制', 'Access'),
      value: off ? t('本机账号已停用', 'Account disabled locally') : t('本机账号可用', 'Enabled locally'),
      pending: false,
    },
    {
      label: t('本机浏览器', 'Browser session'),
      value: device
        ? t('已撤销登录', 'Session revoked')
        : off
          ? t('账号已阻止访问', 'Access blocked by account')
          : t('未撤销', 'Active'),
      pending: false,
    },
    ...(off
      ? areas
          .filter((a) => a.pending || a.running)
          .map((a) => ({
            label: a.name,
            value:
              t('进行中 ', 'Active ') + a.running + ' · ' + t('待交接事项 ', 'Open handoffs ') + a.pending,
            pending: true,
          }))
      : []),
    {
      label: t('其他设备与远端执行', 'Other devices and remote runs'),
      value: t('未连接，无法核实', 'Offline, unverified'),
      pending: true,
    },
  ]
  return (
    <details className="evidence-check">
      <summary>
        {t('撤权进度', 'Revocation progress')} · {t('待核对', 'Unverified')}{' '}
        {rows.filter((a) => a.pending).length}
      </summary>
      <button className="link" onClick={() => show({ type: 'audit', id: receipt.id })}>
        #{receipt.id} · {person(receipt.by)?.name}
      </button>
      <p>
        {t(receipt.action, receipt.alt)} · {new Date(receipt.time).toLocaleString()}
      </p>
      <Toggle value={open} onClick={() => setOpen(!open)}>
        {t('仅看未完成', 'Open only')}
      </Toggle>
      {rows
        .filter((r) => !open || r.pending)
        .map((r, i) => (
          <div className="line-between wrap" key={i}>
            <span>{r.label}</span>
            <small>{r.value}</small>
          </div>
        ))}
      {off && !areas.some((a) => a.pending || a.running) && !open && (
        <p>{t('无待交接事项或活动执行。', 'No open handoffs or active runs.')}</p>
      )}
      <button
        className="link"
        onClick={() => {
          update(() => true)
          refresh(Date.now())
        }}
      >
        <RefreshCw size={14} />
        {t('核对本机状态', 'Refresh local status')} · {stamp(checked)}
      </button>
    </details>
  )
}

function month(time: number) {
  const date = new Date(time)
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0')
}
export function Usage() {
  const { db, t, show, space, org, update } = useApp()
  const [period, select] = useState('today')
  const [total, group] = useState(0)
  const [asOf, refresh] = useState(Date.now())
  const [sort, reorder] = useState('done')
  const areas = db.studio.spaces
    .filter((s) => total || s.id === space.id)
    .flatMap((s) => (s.id === space.id ? db.studio.runs : (db.areas?.[s.id]?.studio.runs ?? [])))
  const months = Array.from(
    new Set([month(asOf), ...areas.map((r) => month(r.at)), ...(period === 'today' ? [] : [period])]),
  )
    .sort()
    .reverse()
  const records = areas.filter(
    (r) =>
      r.status !== 'plan' &&
      (period === 'today'
        ? new Date(r.at).toDateString() === new Date(asOf).toDateString()
        : month(r.at) === period),
  )
  const split = (rows: Run[]) => ({
    done: rows.filter((r) => r.status === 'done').length,
    active: rows.filter((r) => ['running', 'queue', 'paused'].includes(r.status)).length,
    pending: rows.filter((r) => ['stopped', 'blocked'].includes(r.status)).length,
  })
  const sums = split(records)
  const members = people
    .filter((p) => total || space.members.includes(p.id) || records.some((r) => r.who === p.id))
    .map((p) => {
      const runs = records.filter((r) => r.who === p.id)
      return { p, runs, ...split(runs) }
    })
    .sort((a, b) =>
      sort === 'done'
        ? b.done - a.done
        : sort === 'pending'
          ? b.pending - a.pending
          : a.p.name.localeCompare(b.p.name),
    )
  const labels = [
    t('已完成', 'Completed'),
    t('在途及暂停', 'In progress or paused'),
    t('受阻及停止', 'Blocked or stopped'),
  ]
  return (
    <>
      <div className="section-brief">
        <div>
          <h2>{t('平台调度用量', 'Platform usage')}</h2>
          <p>
            {total ? org.name : space.name} · {localZone()} · {new Date(asOf).toLocaleString()}
          </p>
        </div>
        <button className="btn primary" onClick={() => show({ type: 'policy', mode: 'budget' })}>
          {t('调整上限', 'Change limit')}
        </button>
      </div>
      <div className="filters">
        <Tabs
          labels={[t('当前空间', 'Workspace'), t('企业合计', 'Organization')]}
          active={total}
          onChange={group}
        />
        <select
          value={period}
          aria-label={t('统计周期', 'Reporting period')}
          onChange={(e) => select(e.target.value)}
        >
          <option value="today">{t('今天', 'Today')}</option>
          {months.map((x) => (
            <option value={x} key={x}>
              {x}
            </option>
          ))}
        </select>
        <select value={sort} aria-label={t('排序方式', 'Sort by')} onChange={(e) => reorder(e.target.value)}>
          <option value="done">{labels[0]}</option>
          <option value="pending">{labels[2]}</option>
          <option value="name">{t('姓名', 'Name')}</option>
        </select>
        <button
          className="btn"
          onClick={() => {
            update(() => true)
            refresh(Date.now())
          }}
        >
          <RefreshCw size={15} />
          {t('刷新', 'Refresh')}
        </button>
      </div>
      <div className="usage-counts">
        {[sums.done, sums.active, sums.pending].map((n, i) => (
          <div key={i}>
            <small>{labels[i]}</small>
            <b>{n}</b>
          </div>
        ))}
      </div>
      <p className="hint">
        {t(
          '按本机最后状态变更时间统计平台调度次数。仅完成计入每日上限。未接入模型计量，无法核对 Token 或费用。',
          'Local runs by last status change. Only completions count toward the daily limit. Model usage, tokens and costs are unavailable.',
        )}
      </p>
      <div className="dense-list">
        {members.map(({ p, runs, done, pending, active }) => (
          <details key={p.id} className="usage-row">
            <summary>
              <User id={p.id} />
              <span>
                {done} / {active} / {pending}
              </span>
            </summary>
            <p className="hint">
              {labels[0]} {done} · {labels[1]} {active} · {labels[2]} {pending}
            </p>
            {!runs.length && <p>{t('此期间暂无本机记录。', 'No local records in this period.')}</p>}
            {runs.map((r) => (
              <button
                key={r.id}
                className="menu-line"
                disabled={!db.studio.runs.includes(r)}
                onClick={() => show({ type: 'policy', mode: 'run', id: r.id })}
              >
                <span className="cut">#{r.id}</span>
                <span className="gap-fill" />
                <small>{runLabel(r.status, t)}</small>
                {db.studio.runs.includes(r) ? (
                  <ChevronRight size={14} />
                ) : (
                  <small>{t('其他空间', 'Other workspace')}</small>
                )}
              </button>
            ))}
          </details>
        ))}
      </div>
    </>
  )
}

export function DeliveryCheck({ run: r }: { run: Run }) {
  const { t, db, who, go, update } = useApp()
  const [checked, refresh] = useState(0)
  const count = r.doc ? db.works.filter((w) => w.tasks.some((a) => a.files.includes(r.doc!))).length : 0
  return (
    <details className="evidence-check">
      <summary>{t('核对交付', 'Check delivery')}</summary>
      <dl className="confirm-table">
        <dt>{t('结果', 'Result')}</dt>
        <dd>
          {r.status === 'done' && r.output
            ? t('已生成私人结果', 'Private result ready')
            : r.status === 'stopped'
              ? t('已停止 · 未交付', 'Stopped · No delivery')
              : t('未生成结果', 'Not generated')}
        </dd>
        <dt>{t('原任务', 'Task')}</dt>
        <dd>
          #{r.id} · {runLabel(r.status, t)}
          {count ? ' · ' + t('关联事项 ', 'Linked work ') + count : ''}
        </dd>
        <dt>{t('通知', 'Notifications')}</dt>
        <dd>{t('网页提示没有远端送达回执', 'In-page alerts have no remote receipt')}</dd>
      </dl>
      <div className="control-bank">
        <button
          className="link"
          onClick={() => {
            update(() => true)
            refresh(Date.now())
          }}
        >
          <RefreshCw size={14} />
          {t('核对状态', 'Check status')}
          {checked ? ' · ' + stamp(checked) : ''}
        </button>
        {r.who === who && (
          <button className="link" onClick={() => go('run', r.id)}>
            {t('返回执行', 'Open run')}
          </button>
        )}
      </div>
    </details>
  )
}
