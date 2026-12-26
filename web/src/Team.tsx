import { TemplateDecision } from './Methods'
import { useState } from 'react'
import {
  ArrowRight,
  Building2,
  ChevronRight,
  DoorOpen,
  FileLock2,
  FolderClosed,
  Plus,
  Shield,
  UserRoundCog,
} from 'lucide-react'
import { useApp } from './app'
import type { Dialog } from './app'
import { canReadDoc, day, isMember, people, person, stamp, uid } from './model'
import type { Translate } from './model'
import { event, hasAdmin } from './studio'
import type { Request } from './studio'
import { ControlledRequest, requestLabel } from './Controlled'
import { answer, ask, allowedPerson, isControlled, pendingResponsibilities, removeMember } from './policy'
import { organizations, organizationOf } from './organizations'
import { SearchBox } from './Panels'
import { PageView } from './Work'
import { Avatar, Blank, Modal, Section, Tabs, Toggle, User } from './ui'
export const typeName = (x: Request['kind'], t: Translate) =>
  ({
    template: t('模板审核', 'Template review'),
    channel: t('频道邀请', 'Channel invite'),
    invite: t('空间邀请', 'Invitation'),
    join: t('加入申请', 'Join request'),
    source: t('资料权限', 'File access'),
    tool: t('写回授权', 'Write approval'),
    handoff: t('职责交接', 'Handoff'),
    export: t('另存已验收稿', 'Save approved text'),
    share: t('交付预演', 'Rehearsal'),
  })[x]
const reqState = (r: Request, t: Translate) =>
  isControlled(r)
    ? requestLabel(r, t)
    : r.state === 'waiting' && r.expires && r.expires < Date.now()
      ? t('已过期', 'Expired')
      : {
          waiting: t('待处理', 'Pending'),
          accepted: t('已接受', 'Accepted'),
          declined: t('已拒绝', 'Declined'),
          withdrawn: t('已撤回', 'Withdrawn'),
        }[r.state]
export function Requests({ items }: { items: Request[] }) {
  const { t, show } = useApp()
  return (
    <div className="dense-list requests">
      {items.map((r) => (
        <button className="menu-line" key={r.id} onClick={() => show({ type: 'request', id: r.id })}>
          <Avatar id={r.owner} size={30} />
          <span className="work-label">
            <b className="cut">
              {typeName(r.kind, t)} · {person(r.owner).name}
              {r.kind === 'invite' ? ' → ' + person(r.to).name : ''}
            </b>
            <small className="cut">{r.note}</small>
          </span>
          <span className="subtle-tag">{reqState(r, t)}</span>
          <ChevronRight size={14} />
        </button>
      ))}
      {!items.length && <Blank title={t('暂无申请记录', 'No requests')} />}
    </div>
  )
}
export function OrganizationPicker() {
  const { org, switchOrganization, temporary, t, pop, db, who } = useApp()
  const [id, choose] = useState<string>()
  const next = organizationOf(id)
  const hasDraft =
    !!db.drafts[who] || Object.entries(db.unsent).some(([k, v]) => k.startsWith(who + '/') && !!v.trim())
  return (
    <Modal
      title={t('切换企业', 'Switch organization')}
      mini
      footer={
        <>
          <button className="btn" onClick={pop}>
            {t('取消', 'Cancel')}
          </button>
          <button
            className="btn primary"
            disabled={!next || temporary}
            onClick={() => {
              if (next) switchOrganization(next)
            }}
          >
            {t('确认切换', 'Switch')}
          </button>
        </>
      }
    >
      <p className="hint">{t('本机演示企业', 'Local demo organizations')}</p>
      {organizations.map((o) => (
        <button
          key={o.id}
          aria-pressed={o.id === (id ?? org.id)}
          disabled={o.id === org.id}
          className={'menu-line padded ' + (o === next ? 'found' : '')}
          onClick={() => choose(o.id)}
        >
          <Building2 size={17} />
          {o.name}
          <span className="gap-fill" />
          {o === org ? <small>{t('当前企业', 'Current')}</small> : <ChevronRight size={15} />}
        </button>
      ))}
      <p>
        {t(
          '切换后将关闭本企业的工作视图。资料、平台连接和权限各自保存。',
          'Switching closes the current business views. Sources, connections and permissions stay with their organization.',
        )}
      </p>
      {hasDraft && (
        <p className="notice">
          {t('已有草稿保留在原项目，切回后可继续。', 'Existing drafts stay in the original workspace.')}
        </p>
      )}
      {temporary && (
        <p className="error">
          {t(
            '当前浏览器无法保存草稿，请先恢复本机存储。',
            'Storage is unavailable. Restore it before switching.',
          )}
        </p>
      )}
    </Modal>
  )
}
export function Enterprise() {
  const { db, t, who, admin, space, enter, show, requests, accessible, go, lock, incoming, org } = useApp()
  const [tab, set] = useState(0)
  const [query, search] = useState('')
  const matches = (s: string) => s.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
  const mine = db.studio.spaces
    .filter((s) => s.members.includes(who) && matches(s.name))
    .sort((a, b) => Number(b.id === space.id) - Number(a.id === space.id))
  const available = db.studio.spaces.filter(
    (s) => s.discoverable !== false && !s.members.includes(who) && !s.locked && matches(s.name),
  )
  const pending = incoming
  return (
    <PageView
      back={accessible ? () => go('home') : undefined}
      title={t('企业空间', 'Workspaces')}
      tools={
        <>
          {admin && (
            <button className="btn primary" onClick={() => show({ type: 'space' })}>
              <Plus size={16} />
              {t('新建空间', 'New space')}
            </button>
          )}
          <button className="btn" onClick={() => lock(true)}>
            <DoorOpen size={16} />
            {t('切换账号', 'Switch account')}
          </button>
        </>
      }
    >
      <div className="section-brief">
        <div className="flex">
          <span className="run-glyph">
            <Building2 size={20} />
          </span>
          <div>
            <h2>{org.name}</h2>
            <p>
              {person(who).name} · {t('本地演示企业', 'Local demo organization')}
            </p>
          </div>
        </div>
        <div className="control-bank">
          <button className="link" onClick={() => show({ type: 'onboard' })}>
            {t('使用引导', 'Quick tour')}
          </button>
          <button className="btn" onClick={() => show({ type: 'organization' })}>
            {t('切换企业', 'Switch organization')}
            <ChevronRight size={14} />
          </button>
        </div>
      </div>
      <div className="filters">
        <Tabs
          active={tab}
          onChange={set}
          labels={[
            t('我的空间', 'My spaces'),
            t('可申请', 'Discover'),
            t('邀请与申请', 'Requests') + (pending.length ? ' ' + pending.length : ''),
          ]}
        />
        {tab !== 2 && (
          <SearchBox placeholder={t('搜索空间', 'Find a workspace')} value={query} set={search} />
        )}
      </div>
      {tab === 2 ? (
        <Requests items={requests} />
      ) : (
        <>
          <div className="connect-grid">
            {(tab ? available : mine).map((s) => (
              <div key={s.id} className="connect-tile">
                <div className="line-between">
                  <span className="run-glyph">
                    <FolderClosed size={20} />
                  </span>
                  <small>
                    {s.locked
                      ? t('暂停', 'Paused')
                      : s.id === space.id && accessible
                        ? t('当前空间', 'Current')
                        : s.admin === who
                          ? t('管理员', 'Admin')
                          : t('项目空间', 'Project')}
                  </small>
                </div>
                <h3>{s.name}</h3>
                <p>
                  {t('管理员', 'Admin')} · {person(s.admin).name}
                </p>
                <div className="line-between">
                  <small>
                    {tab ? t('需审批', 'Approval required') : s.members.length + t(' 位成员', ' members')}
                  </small>
                  <button
                    className="link"
                    disabled={s.locked}
                    onClick={() => (tab ? show({ type: 'join', id: s.id }) : enter(s.id))}
                  >
                    {tab ? t('申请加入', 'Request to join') : t('进入空间', 'Open space')}
                    <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
          {!(tab ? available : mine).length && (
            <Blank
              title={
                query.trim()
                  ? t('没有匹配的空间', 'No matching workspaces')
                  : tab
                    ? t('暂无开放的空间', 'No discoverable spaces')
                    : t('你还没有加入项目', 'No spaces yet')
              }
            >
              <button className="link" onClick={() => (query.trim() ? search('') : set(tab ? 0 : 1))}>
                {query.trim()
                  ? t('清空搜索', 'Clear search')
                  : tab
                    ? t('回到我的空间', 'My spaces')
                    : t('申请加入', 'Request to join')}
              </button>
            </Blank>
          )}
        </>
      )}
    </PageView>
  )
}
export function NewSpace() {
  const { t, db, admin, who, update, pop } = useApp()
  const [name, set] = useState(''),
    [owner, choose] = useState(who),
    [check, setCheck] = useState(false)
  const exists = db.studio.spaces.some((s) => s.name.toLowerCase() === name.trim().toLowerCase())
  return (
    <Modal
      title={t('新建项目空间', 'Create project space')}
      footer={
        <>
          <button className="btn" onClick={pop}>
            {t('取消', 'Cancel')}
          </button>
          <button
            className="btn primary"
            disabled={!admin || !name.trim() || exists || !check}
            onClick={() => {
              const id = uid()
              if (
                update((d) => {
                  if (
                    !hasAdmin(d, who) ||
                    d.studio.spaces.some((s) => s.name.toLowerCase() === name.trim().toLowerCase()) ||
                    !allowedPerson(d, owner)
                  )
                    return false
                  d.studio.spaces.push({
                    id,
                    name: name.trim(),
                    admin: owner,
                    members: [owner],
                    discoverable: false,
                  })
                  event(d, who, '新建空间', 'Created space', id)
                })
              )
                pop()
            }}
          >
            {t('确认创建', 'Create')}
          </button>
        </>
      }
    >
      <label className="form-group">
        {t('空间名称', 'Name')}
        <input
          data-first
          maxLength={50}
          value={name}
          onChange={(e) => {
            set(e.target.value)
            setCheck(false)
          }}
        />
      </label>
      {exists && <p className="error">{t('已存在同名空间', 'That name is taken')}</p>}
      <label className="form-group">
        {t('空间管理员', 'Space admin')}
        <select
          value={owner}
          onChange={(e) => {
            choose(e.target.value)
            setCheck(false)
          }}
        >
          {people
            .filter((p) => allowedPerson(db, p.id))
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </select>
      </label>
      <Toggle value={check} onClick={() => setCheck(!check)}>
        {t('只添加指定管理员，新空间从空白开始。', 'Start empty with only the selected admin.')}
      </Toggle>
    </Modal>
  )
}
export function MakeRequest({ d }: { d: Dialog }) {
  const { db, space, who, works, show, pop, t, update } = useApp()
  const s = db.studio.spaces.find((x) => x.id === d.id) ?? space
  const file = db.docs.find((f) => d.id === f.id)
  const item = works.find((w) => w.id === d.id)
  const managed = db.studio.channels?.find((c) => c.id === d.id && c.space === space.id)
  const kind =
    d.type === 'join'
      ? 'join'
      : d.type === 'handoff'
        ? 'handoff'
        : d.type === 'permission'
          ? 'source'
          : 'invite'
  const target = kind === 'join' || kind === 'invite' ? s.id : d.id!
  const list = people.filter(
    (p) =>
      p.id !== who &&
      allowedPerson(db, p.id) &&
      (kind === 'invite' ? !s.members.includes(p.id) : s.members.includes(p.id)),
  )
  const [to, choose] = useState(
    kind === 'join' ? s.admin : kind === 'source' ? (file?.owner ?? 'lin') : list[0]?.id || '',
  )
  const [note, set] = useState(''),
    [check, setCheck] = useState(false),
    [error, setError] = useState('')
  const [other, invite] = useState<string[]>([])
  const [batch, setBatch] = useState<string[]>([])
  const { requests } = useApp()
  const targets = [...new Set([to, ...other])]
  const title =
    kind === 'join' || kind === 'invite'
      ? s.name
      : file
        ? canReadDoc(db, file, who, d.v)
          ? file.name
          : t('受限资料', 'Restricted file')
        : managed
          ? managed.since[who] != null
            ? '# ' + managed.name
            : t('受邀频道', 'Private channel')
          : (item?.title ?? target)
  const submit = () => {
    if (!check) {
      setCheck(true)
      return
    }
    const ids: string[] = []
    if (
      update((data) => {
        for (const person of targets) {
          const id = ask(
            data,
            who,
            person,
            kind,
            target,
            note.trim() ||
              (kind === 'invite'
                ? s.name
                : managed
                  ? t('频道负责人交接', 'Channel ownership transfer')
                  : target),
            undefined,
            Date.now(),
            d.v ?? file?.v,
          )
          if (!id) return false
          ids.push(id)
        }
        return true
      })
    ) {
      if (ids.length > 1) {
        setBatch(ids)
        return
      }
      pop()
      show({ type: 'request', id: ids[0] })
    } else setError(t('请检查成员资格或处理人是否可用', 'Check member and approver availability'))
  }
  if (batch.length)
    return (
      <Modal title={t('邀请记录', 'Invitations')}>
        <p>
          {s.name} · {batch.length}
        </p>
        <Requests items={requests.filter((r) => batch.includes(r.id))} />
      </Modal>
    )
  if (kind === 'source' && file && (file.owner ?? 'lin') === who) return <ManageFile id={file.id} />
  return (
    <Modal
      title={typeName(kind, t)}
      onBack={check ? () => setCheck(false) : undefined}
      footer={
        <>
          <button className="btn" onClick={pop}>
            {t('取消', 'Cancel')}
          </button>
          <button
            className="btn primary"
            disabled={
              !to ||
              (['source', 'join'].includes(kind) && !note.trim()) ||
              (kind === 'invite' && s.admin !== who)
            }
            onClick={submit}
          >
            {check ? t('确认提交', 'Submit') : t('预览范围', 'Review scope')}
          </button>
        </>
      }
    >
      <h3>
        {title}
        {kind === 'source' && file ? ' · v' + (d.v ?? file.v) : ''}
      </h3>
      {kind === 'handoff' && d.source && (
        <div className="notice">
          <User id={d.source} />
          {t(
            '账号已停用，由空间管理员指定接手人。',
            'Disabled account. The space admin nominates a successor.',
          )}
        </div>
      )}
      {kind === 'invite' && s.admin !== who && (
        <p className="error">{t('请联系空间管理员发出邀请。', 'Only the space admin can invite.')}</p>
      )}
      {to ? (
        check ? (
          <>
            <div className="flex wrap">
              <User id={who} />
              <ArrowRight size={15} />
              {targets.map((id) => (
                <User key={id} id={id} />
              ))}
            </div>
            <p>{note}</p>
          </>
        ) : (
          <>
            {kind === 'source' || kind === 'join' ? (
              <User id={to} />
            ) : (
              <label className="form-group">
                {kind === 'invite' ? t('邀请成员', 'Invite') : t('移交给', 'Transfer to')}
                <select
                  value={to}
                  onChange={(e) => {
                    choose(e.target.value)
                    invite(other.filter((id) => id !== e.target.value))
                  }}
                >
                  {list.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {t(p.role, p.title)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {kind === 'invite' && list.length > 1 && (
              <details className="source-override">
                <summary>
                  {t('同时邀请其他成员', 'Invite additional people')}
                  {other.length ? ' · ' + other.length : ''}
                </summary>
                {list
                  .filter((p) => p.id !== to)
                  .map((p) => (
                    <Toggle
                      value={other.includes(p.id)}
                      key={p.id}
                      onClick={() =>
                        invite(other.includes(p.id) ? other.filter((x) => x !== p.id) : [...other, p.id])
                      }
                    >
                      <User id={p.id} />
                    </Toggle>
                  ))}
              </details>
            )}
            <label className="form-group">
              {t('说明', 'Message')}
              <textarea rows={3} maxLength={400} value={note} onChange={(e) => set(e.target.value)} />
            </label>
          </>
        )
      ) : (
        <Blank title={t('没有其他可选成员', 'No additional members')} />
      )}
      <div className="notice">
        <Shield size={15} />
        {kind === 'handoff'
          ? t(
              '对方接受后再变更负责人，不转交私信。',
              'Ownership changes on acceptance. No private chats are transferred.',
            )
          : kind === 'source'
            ? t(
                '只申请这一版本的阅读权，换版后需重新申请。',
                'Request this version only. New versions require separate access.',
              )
            : t(
                '加入后可查看空间成员和已开放的共享内容。7 天内有效。',
                'Membership gives access to people and shared items. Expires in 7 days.',
              )}
      </div>
      {error && <p className="error">{error}</p>}
    </Modal>
  )
}
function ManageFile({ id }: { id: string }) {
  const { db, t, update, who, space } = useApp()
  const [target, set] = useState('')
  const f = db.docs.find((x) => x.id === id)!
  const granted = (p: string) => canReadDoc(db, f, p) || !!f.versionAccess?.[p]?.length
  const revoked = !granted(target)
  return (
    <Modal title={t('资料访问权限', 'File access')}>
      <h3>{f.name}</h3>
      <p className="hint">
        {t(
          '撤销后会隐藏关联交付的正文，历史决定仍保留。',
          'Revoking access hides dependent content while preserving the decision history.',
        )}
      </p>
      {space.members
        .filter((p) => p !== who)
        .map((p) => (
          <div className="line-between" key={p}>
            <User id={p} />
            <small>{f.versionAccess?.[p]?.map((v) => 'v' + v).join(' · ')}</small>
            <button className="link" onClick={() => set(p)}>
              {granted(p) ? t('撤销访问', 'Revoke') : t('允许查看', 'Grant access')}
            </button>
          </div>
        ))}
      {target && (
        <div className="notice warn">
          <User id={target} />
          <button className="link" onClick={() => set('')}>
            {t('取消', 'Cancel')}
          </button>
          <button
            className="link"
            onClick={() => {
              update((data) => {
                const file = data.docs.find((x) => x.id === id)
                if (!file || (file.owner ?? 'lin') !== who) return false
                const has = canReadDoc(data, file, target) || !!file.versionAccess?.[target]?.length
                if (has === revoked) return false
                if (file.versionAccess) delete file.versionAccess[target]
                file.restricted = has
                  ? [...(file.restricted || []), target]
                  : file.restricted?.filter((x) => x !== target)
                file.readers = has
                  ? file.readers?.filter((x) => x !== target)
                  : [...new Set([...(file.readers || []), target])]
                event(
                  data,
                  who,
                  has ? '撤销资料访问' : '允许资料访问',
                  has ? 'File access revoked' : 'File access granted',
                  id,
                )
              })
              set('')
            }}
          >
            {revoked ? t('确认授权', 'Grant') : t('确认撤销', 'Revoke')}
          </button>
        </div>
      )}
    </Modal>
  )
}

export function RequestDetail({ id }: { id: string }) {
  const { requests, db, t, who, show, pop, update, enter, showChat, go } = useApp()
  const [error, setError] = useState('')
  const r = requests.find((r) => r.id === id)
  if (!r)
    return (
      <Modal title={t('申请', 'Request')}>
        <Blank title={t('请切换到对应空间或身份', 'Open the original workspace or profile')} />
      </Modal>
    )
  if (r.kind === 'template') return <TemplateDecision r={r} />
  if (isControlled(r)) return <ControlledRequest r={r} title={typeName(r.kind, t)} />
  const s = db.studio.spaces.find((s) => s.id === r.target)
  const to = r.to === who
  const active = r.state === 'waiting' && (!r.expires || Date.now() < r.expires)
  const decide = (action: Parameters<typeof answer>[3]) => {
    if (!update((d) => answer(d, id, who, action)))
      setError(
        t(
          '对象、版本或授权已发生变化。请重新核对或撤回。',
          'Object, version or policy changed. Check or withdraw this request.',
        ),
      )
  }
  return (
    <Modal
      title={typeName(r.kind, t)}
      footer={
        <>
          <button className="btn" onClick={pop}>
            {t('关闭', 'Close')}
          </button>
          {active && to && (
            <>
              <button className="btn" onClick={() => decide('declined')}>
                {t('拒绝', 'Decline')}
              </button>
              <button className="btn primary" onClick={() => decide('accepted')}>
                {t('接受', 'Accept')}
              </button>
            </>
          )}
          {active && !to && (
            <button className="btn" onClick={() => decide('withdrawn')}>
              {t('撤回申请', 'Withdraw')}
            </button>
          )}
          {(r.kind === 'channel' || r.kind === 'handoff') &&
            r.state === 'accepted' &&
            db.studio.channels?.some((c) => c.id === r.target && c.since[who] != null) && (
              <button className="btn primary" onClick={() => showChat(r.target)}>
                {t('打开频道', 'Open channel')}
              </button>
            )}
          {r.kind === 'handoff' &&
            r.to === who &&
            r.state === 'accepted' &&
            db.works.some((w) => w.id === r.target && w.owner === who) && (
              <button className="btn primary" onClick={() => go('work', r.target)}>
                {t('打开事项', 'Open work item')}
              </button>
            )}
          {s?.members.includes(who) && r.state === 'accepted' && (
            <button className="btn primary" onClick={() => enter(s.id)}>
              {t('进入空间', 'Enter')}
            </button>
          )}
        </>
      }
    >
      <div className="line-between">
        <div className="flex">
          <User id={r.owner} />
          <ArrowRight size={14} />
          {r.to !== 'external' && <User id={r.to} />}
        </div>
        <span className="subtle-tag">{reqState(r, t)}</span>
      </div>
      <h3>
        {s?.name ||
          db.studio.channels?.find((c) => c.id === r.target && (r.kind === 'channel' || c.since[who] != null))
            ?.name ||
          db.docs.find((f) => f.id === r.target && canReadDoc(db, f, who))?.name ||
          db.works.find((w) => w.id === r.target && isMember(w, who))?.title ||
          r.target}
        {r.sourceVersion ? ' · v' + r.sourceVersion : ''}
      </h3>
      {r.kind === 'source' && (
        <p className="hint">
          {t('本次申请只涉及列出的版本。', 'This request covers only the specified version.')}
        </p>
      )}
      {r.from && (
        <div className="flex">
          {t('原负责人', 'Previous owner')} <User id={r.from} />
        </div>
      )}
      <p>{r.note}</p>
      {r.kind === 'channel' && (
        <p className="hint">
          {t('仅能查看接受邀请后发布的内容。', 'Only messages posted after you accept are visible.')}
        </p>
      )}
      <small>
        {day(r.time, t)} {stamp(r.time)} ·{' '}
        {r.expires && t('到期', 'Expires') + ' ' + new Date(r.expires).toLocaleString()}
      </small>
      {error && <p className="error">{error}</p>}
      {active && !to && r.to !== 'external' && (
        <button className="link" onClick={() => show({ type: 'roles', id: r.to })}>
          {t('切换至', 'Switch to ')}
          {person(r.to).name}
          <ChevronRight size={14} />
        </button>
      )}
    </Modal>
  )
}
export function ShareWork({ id }: { id: string }) {
  const { works, t, who, space, show, pop, update } = useApp()
  const w = works.find((w) => w.id === id)
  const [shared, set] = useState(w?.shared ?? [])
  if (!w)
    return (
      <Modal title={t('可见范围', 'Access')}>
        <Blank title={t('已无权访问', 'Access lost')} />
      </Modal>
    )
  const locked = w.owner !== who || !!w.archived
  const core = space.members.filter((p) => isMember({ ...w, shared: [] }, p))
  return (
    <Modal
      title={t('事项可见范围', 'Work item visibility')}
      footer={
        <>
          <button className="btn" onClick={pop}>
            {t('关闭', 'Close')}
          </button>
          {!locked && (
            <button
              className="btn primary"
              onClick={() => {
                update((data) => {
                  const next = data.works.find((w) => w.id === id)
                  if (!next || next.owner !== who || next.archived) return false
                  next.shared = shared
                  event(data, who, '调整事项可见范围', 'Changed visibility', id)
                })
                pop()
              }}
            >
              {t('保存范围', 'Save access')}
            </button>
          )}
        </>
      }
    >
      <h3>{w.title}</h3>
      <Section title={t('参与人', 'Participants')}>
        {core.map((p) => (
          <div key={p} className="line-between person-line">
            <User id={p} />
            <small>{p === w.owner ? t('负责人', 'Owner') : t('分工成员', 'Assigned')}</small>
          </div>
        ))}
      </Section>
      <Section title={t('其他可见成员', 'Additional viewers')}>
        <p className="hint">
          {t(
            '可查看事项、交付和关联资料。不会开放私人执行会话。',
            'Allows viewing the item, deliveries and associated sources. Personal sessions stay private.',
          )}
        </p>
        {space.members
          .filter((p) => !core.includes(p) && (!locked || shared.includes(p)))
          .map((p) =>
            locked ? (
              <User id={p} key={p} />
            ) : (
              <Toggle
                key={p}
                value={shared.includes(p)}
                onClick={() => set(shared.includes(p) ? shared.filter((v) => v !== p) : [...shared, p])}
              >
                <User id={p} />
              </Toggle>
            ),
          )}
      </Section>
      {!locked && (
        <button className="link" onClick={() => show({ type: 'handoff', id })}>
          {t('移交负责人', 'Transfer ownership')}
          <ChevronRight size={15} />
        </button>
      )}
    </Modal>
  )
}
export function MemberAccess({ id }: { id: string }) {
  const { db, space, t, who, works, show, pop, update } = useApp()
  const responsibilities = works.filter((w) => !w.archived && isMember(w, id))
  const sources = db.docs.filter((f) => !f.removed && (f.owner ?? 'lin') === id && canReadDoc(db, f, who))
  const [action, set] = useState('')
  const manager = space.admin === who && id !== who
  const blocked = pendingResponsibilities(db, id)
  const unavailable = db.studio.disabled.includes(id)
  const delegate = manager && unavailable
  const managed = (db.studio.channels ?? []).filter(
    (c) => c.space === space.id && c.owner === id && (id === who || delegate),
  )
  const legacy = delegate
    ? [
        ...db.works
          .filter((w) => w.owner === id && !w.archived)
          .map((w) => ({
            id: w.id,
            label: works.some((visible) => visible.id === w.id)
              ? w.title
              : t('事项', 'Work item') + ' ' + w.id,
          })),
        ...db.docs
          .filter((f) => !f.removed && (f.owner ?? 'lin') === id)
          .map((f, i) => ({
            id: f.id,
            label: canReadDoc(db, f, who) ? f.name : t('受限资料', 'Restricted file') + ' ' + (i + 1),
          })),
      ]
    : []
  return (
    <Modal title={t('成员与交接', 'Membership and handoff')}>
      <div className="line-between">
        <User id={id} size={40} />
        <span className="subtle-tag">
          {space.admin === id ? t('空间管理员', 'Space admin') : t('成员', 'Member')}
        </span>
      </div>
      {managed.length > 0 && (
        <Section title={t('负责的频道', 'Owned channels')}>
          {managed.map((c, i) => (
            <div key={c.id} className="line-between">
              <span className="cut">
                {c.since[who] != null ? '# ' + c.name : t('受邀频道', 'Private channel') + ' ' + (i + 1)}
              </span>
              <button
                className="link"
                onClick={() => show({ type: 'handoff', id: c.id, source: delegate ? id : undefined })}
              >
                {t('移交频道', 'Transfer channel')}
              </button>
            </div>
          ))}
        </Section>
      )}
      {delegate && (
        <Section title={t('待交接', 'Awaiting handoff')}>
          <p className="hint">
            {t(
              '原负责人已停用。接手人确认后可重新分工，原会话和私人消息不会移交。',
              'The previous owner is disabled. On acceptance, the successor can reassign work. Private sessions and messages stay separate.',
            )}
          </p>
          {legacy.map((x) => {
            const req = db.studio.requests.find(
              (r) =>
                r.kind === 'handoff' &&
                r.target === x.id &&
                r.owner === who &&
                r.state === 'waiting' &&
                r.space === space.id &&
                (!r.expires || r.expires > Date.now()),
            )
            return (
              <div className="line-between" key={x.id}>
                <b className="cut">{x.label}</b>
                <button
                  className="link"
                  onClick={() =>
                    show(req ? { type: 'request', id: req.id } : { type: 'handoff', id: x.id, source: id })
                  }
                >
                  {req ? t('查看交接', 'View handoff') : t('指定接手人', 'Choose successor')}
                </button>
              </div>
            )
          })}
          {!legacy.length && (
            <p className="hint">{t('没有待移交的事项或资料。', 'No pending ownership transfers.')}</p>
          )}
        </Section>
      )}
      <Section title={t('关联事项', 'Related work')}>
        {responsibilities.map((w) => (
          <div key={w.id} className="stack-list">
            <div className="line-between">
              <b>{w.title}</b>
              {who === w.owner && (
                <button className="link" onClick={() => show({ type: 'handoff', id: w.id })}>
                  {t('移交负责人', 'Transfer')}
                </button>
              )}
            </div>
            {w.tasks
              .filter((a) => a.by === id || a.reviewer === id)
              .map((a) => (
                <button
                  key={a.id}
                  className="menu-line"
                  onClick={() => show({ type: 'editTask', id: a.id, source: w.id })}
                  disabled={who !== w.owner || ['run', 'approved', 'canceled'].includes(a.stage)}
                >
                  {a.id} · {a.title}
                  <ChevronRight size={14} />
                </button>
              ))}
          </div>
        ))}
        {!responsibilities.length && (
          <p className="hint">{t('没有可见的关联事项', 'No visible related work')}</p>
        )}
      </Section>
      {!!sources.length && (
        <Section title={t('负责的资料', 'Owned sources')}>
          {sources.map((f) => (
            <button key={f.id} className="menu-line" onClick={() => show({ type: 'file', id: f.id })}>
              <FileLock2 size={16} />
              {f.name}
            </button>
          ))}
        </Section>
      )}
      {manager && (
        <>
          <div className="control-bank">
            <button className="btn" disabled={unavailable} onClick={() => set('admin')}>
              <UserRoundCog size={15} />
              {t('转交空间管理', 'Transfer space admin')}
            </button>
            <button className="btn" disabled={blocked} onClick={() => set('remove')}>
              {t('移出空间', 'Remove member')}
            </button>
          </div>
          {blocked && (
            <p className="hint">
              {t(
                '仍有工作或资料需要交接，暂不能移出。',
                'Reassign work and transfer sources before removal.',
              )}
            </p>
          )}
          {action && (
            <div className="notice warn">
              {action === 'admin'
                ? t('将管理权移交给此成员，自己保留成员资格。', 'Transfer admin access and remain a member.')
                : t('该成员将无法继续访问此空间。', 'The member will lose access to this workspace.')}
              <button className="link" onClick={() => set('')}>
                {t('取消', 'Cancel')}
              </button>
              <button
                className="link"
                onClick={() => {
                  update((d) => {
                    const s = d.studio.spaces.find((x) => x.id === space.id)
                    if (action === 'remove') return removeMember(d, who, id)
                    if (!s || s.admin !== who || !allowedPerson(d, id) || !s.members.includes(id))
                      return false
                    s.admin = id
                    event(d, who, '调整空间成员', 'Updated membership', id)
                  })
                  pop()
                }}
              >
                {t('确认', 'Confirm')}
              </button>
            </div>
          )}
        </>
      )}
    </Modal>
  )
}
export function Onboard() {
  const { t, go, show } = useApp()
  return (
    <Modal title={t('开始使用 Argo', 'Getting started')}>
      {[
        [
          t('说出目标', 'Set a goal'),
          t(
            '从工作台选择一个模板，先检查需要的平台和资料。',
            'Pick a template and review required platforms.',
          ),
        ],
        [
          t('看执行全景', 'Watch runs'),
          t('并排查看不同来源、暂停任务，或补齐缺少的授权。', 'Compare runs, pause work or restore access.'),
        ],
        [
          t('收回结果', 'Review results'),
          t('将草稿转成事项，通过消息发起验收。', 'Create a work item from the result and request review.'),
        ],
      ].map(([a, b], i) => (
        <div key={i} className="padbox inspector-box">
          <h3>
            {i + 1} · {a}
          </h3>
          <p>{b}</p>
        </div>
      ))}
      <div className="control-bank">
        <button className="btn" onClick={() => go('home')}>
          {t('返回工作台', 'Home')}
        </button>
        <button className="btn primary" onClick={() => show({ type: 'templates' })}>
          {t('选择示例', 'Try a template')}
        </button>
      </div>
    </Modal>
  )
}
