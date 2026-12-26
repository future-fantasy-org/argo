import { useEffect, useState } from 'react'
import { ArrowRight, Check, CircleAlert, Download, Eye, FileText, Lock, Send } from 'lucide-react'
import { useApp } from './app'
import { activePeople, isMember, latest, person, taskPair } from './model'
import type { Pair, Translate, Version } from './model'
import type { Request } from './studio'
import { sourceInfo, userAccess } from './studio'
import {
  activeRequest,
  answer,
  awaitsExecution,
  canSeeVersion,
  executeApproved,
  requestDelivery,
  updateReceipt,
  validAction,
  writeTarget,
} from './policy'
import { Blank, Modal, Section, Toggle, User } from './ui'
import { download } from './Execution'

export function requestLabel(r: Request, t: Translate) {
  if (r.voided) return t('已撤销', 'Revoked')
  if (r.state === 'declined') return t('已拒绝', 'Declined')
  if (r.state === 'withdrawn') return t('已撤回', 'Withdrawn')
  if (r.received && r.kind === 'export') return t('本人已核对', 'Verified locally')
  if (r.executed && r.kind === 'tool') return t('已写回本地', 'Written locally')
  if (r.executed && r.kind === 'export') return t('下载待核对', 'Check download')
  if (!activeRequest(r)) return t('已到期', 'Expired')
  if (r.received) return t('已模拟接收', 'Receipt simulated')
  if (r.opened) return t('已模拟查看', 'View simulated')
  if (r.executed && r.kind === 'share') return t('待模拟接收', 'Awaiting recipient')
  if (awaitsExecution(r)) return t('已批准待执行', 'Approved, ready')
  return r.state === 'accepted' ? t('已接受', 'Accepted') : t('待审批', 'Pending')
}
const recipients = ['青屿客户 · 陈昕', '青屿客户 · 顾岚']
export function HandoverOptions({ pair, v }: { pair: Pair; v: Version }) {
  const { db, who, t, requests, update, show } = useApp()
  const { w, task } = pair
  const [mode, setMode] = useState<'export' | 'share'>()
  const [label, setLabel] = useState('')
  const [duration, hours] = useState(24)
  const [agreed, consent] = useState(false)
  const [error, flag] = useState('')
  const all = activePeople(db).filter(
    (x) => x.id !== who && isMember(w, x.id) && canSeeVersion(db, task, x.id, v),
  )
  const [to, choose] = useState(all[0]?.id || '')
  const items = requests.filter((x) => x.delivery?.version === v.v && x.target === task.id)
  const approved = !w.archived && v.approved && task.stage === 'approved' && latest(task)?.v === v.v
  const owner = who === w.owner
  const allowSave = approved && db.studio.rules.writes && (owner || task.by === who)
  const allowShare = approved && db.studio.rules.external && owner && w.completed
  const prepare = (m: 'export' | 'share') => {
    setMode(m)
    flag('')
    consent(false)
    setLabel(m === 'export' ? task.id + '-v' + v.v + '.txt' : recipients[0])
  }
  const submit = () => {
    if (!mode) return
    let id: string | undefined
    if (
      update((data) => {
        id = requestDelivery(data, who, task.id, v.v, mode, to, label, duration * 3600000)
        return !!id
      })
    ) {
      setMode(undefined)
      show({ type: 'request', id })
    } else
      flag(t('版本、收件人或策略已变更，请重新核对。', 'Version, recipient or policy changed. Review again.'))
  }
  return (
    <>
      <Section title={t('受控操作', 'Controlled actions')}>
        {!mode ? (
          <>
            <div className="control-bank">
              <button disabled={!allowSave} className="btn" onClick={() => prepare('export')}>
                <Download size={15} />
                {t('另存已验收稿', 'Save approved text')}
              </button>
              <button disabled={!allowShare} className="btn" onClick={() => prepare('share')}>
                <Send size={15} />
                {t('对外交付预演', 'Rehearse delivery')}
              </button>
            </div>
            {!allowSave && (
              <p className="hint">
                {t(
                  '另存需开放一次写入，由经办人或负责人申请当前已验收稿。',
                  'Saving requires a local write policy and the current approved version. Only its owner or assignee can apply.',
                )}
              </p>
            )}
            {!allowShare && (
              <p className="hint">
                {t(
                  '外部预演需开启企业策略，并由负责人在事项完成后申请。',
                  'Delivery rehearsal requires an enabled policy and a completed work item. Only its owner can apply.',
                )}
              </p>
            )}
          </>
        ) : (
          <>
            <h3>
              {mode === 'export'
                ? t('另存为纯文本', 'Save a text copy')
                : t('模拟接收人可见内容', 'Recipient preview')}
            </h3>
            <div className="snapshot">{v.text}</div>
            {mode === 'export' ? (
              <label className="form-group">
                {t('新文件名', 'New file name')}
                <input
                  value={label}
                  maxLength={90}
                  onChange={(e) => {
                    setLabel(e.target.value.replace(/[\\/:*?"<>|]/g, '-'))
                    consent(false)
                  }}
                />
              </label>
            ) : (
              <label className="form-group">
                {t('演示接收人', 'Demo recipient')}
                <select
                  value={label}
                  onChange={(e) => {
                    setLabel(e.target.value)
                    consent(false)
                  }}
                >
                  {recipients.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
              </label>
            )}
            {all.length ? (
              <div className="form-pair">
                <label className="form-group">
                  {t('审批人', 'Approver')}
                  <select
                    value={to}
                    onChange={(e) => {
                      choose(e.target.value)
                      consent(false)
                    }}
                  >
                    {all.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="form-group">
                  {t('有效期', 'Validity')}
                  <select
                    value={duration}
                    onChange={(e) => {
                      hours(Number(e.target.value))
                      consent(false)
                    }}
                  >
                    {[1, 8, 24].map((x) => (
                      <option key={x} value={x}>
                        {x}
                        {t(' 小时', ' hours')}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            ) : (
              <p className="error">
                {t('没有其他能阅读此版本的审批人。', 'No other authorized reviewer can read this version.')}
              </p>
            )}
            <Toggle value={agreed} onClick={() => consent(!agreed)}>
              {mode === 'export'
                ? t(
                    '只申请一次另存，获批后再下载，文件名以浏览器为准。',
                    'Request one download. Your browser chooses the final location.',
                  )
                : t(
                    '只申请本地预演，不发送给真实接收人。',
                    'Request a local rehearsal only. No external transmission.',
                  )}
            </Toggle>
            {error && <p className="error">{error}</p>}
            <div className="control-bank">
              <button className="btn" onClick={() => setMode(undefined)}>
                {t('取消', 'Cancel')}
              </button>
              <button
                className="btn primary"
                disabled={
                  !to || !agreed || !label.trim() || (mode === 'export' && !/^.+\.txt$/i.test(label.trim()))
                }
                onClick={submit}
              >
                {t('申请批准', 'Request approval')}
              </button>
            </div>
            {mode === 'export' && !/^.+\.txt$/i.test(label.trim()) && (
              <small>{t('请输入 .txt 文件名', 'Use a .txt file name')}</small>
            )}
          </>
        )}
      </Section>
      {!!items.length && (
        <Section title={t('审批与执行记录', 'Approval history')}>
          {items.map((x) => (
            <button
              className="menu-line padded"
              key={x.id}
              onClick={() => show({ type: 'request', id: x.id })}
            >
              <FileText size={15} />
              <span className="cut">{x.note}</span>
              <span className="gap-fill" />
              <small>{requestLabel(x, t)}</small>
            </button>
          ))}
        </Section>
      )}
    </>
  )
}

export function ControlledRequest({ r, title }: { r: Request; title: string }) {
  const { t, db, who, show, update, pop, org } = useApp()
  const [mode, set] = useState<'review' | 'execute' | 'void' | 'recipient'>('review')
  const [error, flag] = useState('')
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    if (!r.expires || r.expires < now) return
    const handle = setTimeout(() => tick(Date.now()), Math.max(100, r.expires - now + 10))
    return () => clearTimeout(handle)
  }, [r.expires, now])
  const valid = validAction(db, r, Math.max(now, Date.now()))
  const pending = r.state === 'waiting' && activeRequest(r)
  const approved = awaitsExecution(r)
  const owner = who === r.owner
  const source = writeTarget(r)
  const version = r.delivery && taskPair(db, r.target)?.task.versions[r.delivery.version - 1]
  const label = r.delivery?.label
  const body = source?.output || version?.text
  const send = (action: 'accepted' | 'declined' | 'withdrawn' | 'execute' | 'open' | 'received' | 'void') => {
    const ok = update((d) => {
      if (action === 'execute') return executeApproved(d, r.id, who)
      if (action === 'open' || action === 'received' || action === 'void')
        return updateReceipt(d, r.id, who, action)
      return answer(d, r.id, who, action)
    })
    if (!ok) {
      flag(t('授权或版本已变化，操作未执行。', 'Authorization or version changed. No action taken.'))
      return
    }
    if (action === 'execute' && r.kind === 'export' && body && label) download(label, body)
    set(action === 'open' ? 'recipient' : 'review')
    flag('')
  }
  const share = r.kind === 'share'
  const expire = r.expires ? new Date(r.expires).toLocaleString() : null
  const back = () => set('review')
  if (mode === 'recipient')
    return (
      <Modal
        title={t('接收方视图 · 仅本地预演', 'Recipient preview · Local only')}
        onBack={back}
        footer={
          <>
            <button className="btn" onClick={back}>
              {t('返回记录', 'Back')}
            </button>
            {valid && !r.received && (
              <button className="btn primary" onClick={() => send('received')}>
                {t('模拟确认接收', 'Simulate receipt')}
              </button>
            )}
          </>
        }
      >
        {valid && r.executed ? (
          <>
            <small>
              {org.name} · {r.target} v{r.delivery?.version}
            </small>
            <h2>{label}</h2>
            <div className="reading">
              <p>{body}</p>
            </div>
            <small>
              {t('有效期至', 'Valid until')} {expire}
            </small>
          </>
        ) : (
          <Blank title={t('授权不可用，已隐藏内容', 'This preview is no longer authorized')} />
        )}
      </Modal>
    )
  if (mode === 'void')
    return (
      <Modal
        title={t('确认撤销', 'Confirm revocation')}
        onBack={back}
        footer={
          <>
            <button className="btn" onClick={back}>
              {t('取消', 'Cancel')}
            </button>
            <button className="btn danger" onClick={() => send('void')}>
              {t('确认撤销', 'Revoke')}
            </button>
          </>
        }
      >
        <p>{r.note}</p>
        <p>
          {t(
            '撤销后不再允许按这次授权操作或继续查看预演。已留存的副本无法收回。',
            'Revocation blocks future actions and preview access. Existing copies remain.',
          )}
        </p>
        {error && <p className="error">{error}</p>}
      </Modal>
    )
  const confirm = mode === 'execute'
  return (
    <Modal
      title={confirm ? t('执行前最后核对', 'Final check') : title}
      onBack={confirm ? back : undefined}
      footer={
        <>
          <button className="btn" onClick={confirm ? back : pop}>
            {confirm ? t('返回', 'Back') : t('关闭', 'Close')}
          </button>
          {pending &&
            (owner ? (
              <button className="btn" onClick={() => send('withdrawn')}>
                {t('撤回申请', 'Withdraw')}
              </button>
            ) : (
              <>
                <button className="btn" onClick={() => send('declined')}>
                  {t('拒绝', 'Decline')}
                </button>
                <button className="btn primary" disabled={!valid} onClick={() => send('accepted')}>
                  {source ? t('批准本次写回', 'Approve once') : t('批准申请', 'Approve request')}
                </button>
              </>
            ))}
          {owner && !confirm && (approved || (share && !!r.executed && !r.voided && activeRequest(r))) && (
            <button className="btn" onClick={() => set('void')}>
              {t('撤销授权', 'Revoke')}
            </button>
          )}
          {owner && approved && (
            <button
              className="btn primary"
              disabled={!valid}
              onClick={() => (confirm ? send('execute') : set('execute'))}
            >
              {!confirm
                ? t('核对并执行', 'Check and run')
                : source
                  ? t('执行一次', 'Apply once')
                  : share
                    ? t('确认生成预演', 'Create rehearsal')
                    : t('下载一次', 'Download once')}
            </button>
          )}
          {owner && !!r.executed && !r.received && r.kind === 'export' && (
            <button className="btn primary" onClick={() => send('received')}>
              {t('已核对下载文件', 'Verified download')}
            </button>
          )}
          {owner && share && !!r.executed && valid && (
            <button className="btn primary" onClick={() => (r.opened ? set('recipient') : send('open'))}>
              <Eye size={15} />
              {t('模拟接收人查看', 'Simulate opening')}
            </button>
          )}
        </>
      }
    >
      <div className="line-between wrap">
        <span className="flex">
          <User id={r.owner} />
          <ArrowRight size={15} />
          <User id={r.to} />
        </span>
        <span className="subtle-tag">{requestLabel(r, t)}</span>
      </div>
      <h3>{r.note}</h3>
      {source && (
        <p className="hint">
          {sourceInfo(t)[source.app]?.scope} · v{source.version} → v{source.version + 1}
        </p>
      )}
      {owner && source && confirm && (
        <>
          <small>{t('追加前', 'Before')}</small>
          <div className="snapshot">
            {userAccess(db, who, source.app).text ?? sourceInfo(t)[source.app]?.sample}
          </div>
          <small>{t('本次追加', 'Append')}</small>
        </>
      )}
      {valid && (pending || approved) && <div className="snapshot">{body}</div>}
      {!valid && (pending || approved || (r.executed && share && !r.voided)) && (
        <div className="notice warn">
          <CircleAlert size={17} />
          {t(
            '策略、版本或访问权限已变化。请回到原稿重新核对。',
            'Policy, version or access changed. Return to the original.',
          )}
        </div>
      )}
      {!r.executed && (
        <p className="notice">
          <Lock size={15} />
          {t(
            '批准只对当前内容有效。发起人须在本机再次确认，不向外部平台发送。',
            'Approval covers this exact content. The requester confirms locally. Nothing is sent externally.',
          )}
        </p>
      )}
      {!!r.executed && (
        <p className="notice">
          <Check size={16} />
          {source
            ? t('已追加到平台本地副本，授权已使用。', 'Appended to the local snapshot. Permission used.')
            : share
              ? t('预演仅限本地，不代表真实外部送达。', 'Local rehearsal only. No external delivery.')
              : t(
                  '已请求浏览器下载。请检查下载目录，未保存时需重新申请。',
                  'Download requested. Check the browser’s downloads. A new request is needed if the file was not saved.',
                )}
        </p>
      )}
      <dl className="confirm-table">
        {[
          [t('申请', 'Created'), r.time],
          [t('决定', 'Decision'), r.decided],
          [t('执行', 'Executed'), r.executed],
          [t('查看', 'Viewed'), r.opened],
          [t('确认', 'Acknowledged'), r.received],
          [t('撤销', 'Revoked'), r.voided],
        ].map(([k, v]) =>
          v ? (
            <div style={{ display: 'contents' }} key={k}>
              <dt>{k}</dt>
              <dd>{new Date(Number(v)).toLocaleString()}</dd>
            </div>
          ) : null,
        )}
        <dt>{t('到期', 'Expires')}</dt>
        <dd>{expire}</dd>
      </dl>
      {error && <p className="error">{error}</p>}
      {((pending && owner) || (approved && !owner)) && (
        <button className="link" onClick={() => show({ type: 'roles', id: owner ? r.to : r.owner })}>
          {t('切换至', 'Switch to ')}
          {person(owner ? r.to : r.owner).name}
          <ArrowRight size={15} />
        </button>
      )}
    </Modal>
  )
}
