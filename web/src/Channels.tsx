import { useState } from 'react'
import { Hash, LockKeyhole } from 'lucide-react'
import { useApp } from './app'
import { activePeople, activeChannels, customChannel, roomMembers, uid } from './model'
import { activeRequest, ask, currentMember } from './policy'
import { event } from './studio'
import { Blank, Modal, Toggle, User } from './ui'
import { Requests } from './Team'

export function ChannelDialog({ id }: { id?: string }) {
  const { db, who, t, update, pop, showChat, requests, space, show } = useApp()
  const c = id ? customChannel(db, id) : undefined
  const [name, setName] = useState('')
  const [detail, setDetail] = useState('')
  const [members, select] = useState<string[]>([])
  const [confirm, review] = useState(false)
  const [leave, setLeave] = useState(false)
  const [error, flag] = useState('')
  if (!db.studio.rules.channels || (id && (!c || c.since[who] == null)))
    return (
      <Modal title={t('受邀频道', 'Private channel')}>
        <Blank title={t('此频道不可用', 'Channel unavailable')} />
      </Modal>
    )
  const manager = !c || c.owner === who
  const title = c?.name ?? name.trim()
  const pending = requests.filter(
    (x) => x.kind === 'channel' && x.target === id && x.state === 'waiting' && activeRequest(x),
  )
  const list = activePeople(db).filter(
    (p) => p.id !== who && c?.since[p.id] == null && !pending.some((x) => x.to === p.id),
  )
  const exists = !c && activeChannels(db, who).some((x) => x.name.toLowerCase() === title.toLowerCase())
  const save = () => {
    if (!confirm) {
      review(true)
      return
    }
    const room = id ?? 'ch-' + uid()
    const ok = update((data) => {
      if (!data.studio.rules.channels || data.studio.active !== space.id || !currentMember(data, who))
        return false
      const existing = customChannel(data, room)
      if (
        (id && existing?.owner !== who) ||
        (!id && activeChannels(data, who).some((x) => x.name.toLowerCase() === title.toLowerCase()))
      )
        return false
      if (members.some((p) => !currentMember(data, p) || existing?.since[p] != null)) return false
      if (!existing) {
        ;(data.studio.channels ??= []).push({
          id: room,
          name: title,
          detail: detail.trim(),
          space: space.id,
          color: 'violet',
          owner: who,
          since: { [who]: Date.now() },
        })
        event(data, who, '创建受邀频道', 'Created private channel', room)
      }
      for (const member of members) ask(data, who, member, 'channel', room, '# ' + title)
    })
    if (!ok) flag(t('成员或频道权限已变化，请重新选择。', 'Channel or membership changed. Choose again.'))
    else if (id) {
      review(false)
      select([])
      flag('')
    } else showChat(room)
  }
  if (leave && id)
    return (
      <Modal
        title={t('退出频道？', 'Leave channel?')}
        onBack={() => setLeave(false)}
        footer={
          <>
            <button className="btn" onClick={() => setLeave(false)}>
              {t('取消', 'Cancel')}
            </button>
            <button
              className="btn danger"
              onClick={() => {
                const ok = update((data) => {
                  const target = customChannel(data, id)
                  if (!target || target.owner === who || target.since[who] == null) return false
                  delete target.since[who]
                  delete data.pins[who + id]
                  delete data.mute[who + ':' + id]
                  for (const key of Object.keys(data.unsent))
                    if (key.startsWith(who + '/' + id + '/')) delete data.unsent[key]
                  event(data, who, '退出频道', 'Left channel', id)
                })
                if (ok) showChat('argo')
                else flag(t('频道已变化', 'Channel changed'))
              }}
            >
              {t('确认退出', 'Leave')}
            </button>
          </>
        }
      >
        <p># {title}</p>
        <p>
          {t(
            '退出后不再显示频道、话题和相关搜索结果。下次加入从新消息开始。',
            'The channel, threads and search results will disappear. Rejoining starts with new messages.',
          )}
        </p>
        {error && <p className="error">{error}</p>}
      </Modal>
    )
  return (
    <Modal
      title={
        confirm
          ? t('核对邀请范围', 'Review audience')
          : c
            ? t('管理频道', 'Manage channel')
            : t('新建受邀频道', 'Create private channel')
      }
      onBack={confirm ? () => review(false) : undefined}
      footer={
        <>
          <button className="btn" onClick={confirm ? () => review(false) : pop}>
            {confirm ? t('返回编辑', 'Back') : t('关闭', 'Close')}
          </button>
          {manager ? (
            <button
              className="btn primary"
              disabled={!title || exists || (!!c && !members.length)}
              onClick={save}
            >
              {confirm
                ? c
                  ? t('确认邀请', 'Invite')
                  : t('创建频道', 'Create channel')
                : t('核对范围', 'Review audience')}
            </button>
          ) : (
            <button className="btn danger" onClick={() => setLeave(true)}>
              {t('退出频道', 'Leave channel')}
            </button>
          )}
        </>
      }
    >
      {c || confirm ? (
        <h3 className="flex">
          <Hash size={16} />
          {title}
        </h3>
      ) : (
        <>
          <label className="form-group">
            {t('频道名', 'Channel name')}
            <input maxLength={35} data-first value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          {exists && (
            <p className="error">{t('已有同名频道，请换一个名称。', 'Choose a different channel name.')}</p>
          )}
          <label className="form-group">
            {t('用途', 'Description')}
            <textarea rows={2} maxLength={300} value={detail} onChange={(e) => setDetail(e.target.value)} />
          </label>
        </>
      )}
      <p className="notice">
        <LockKeyhole size={15} />
        {t(
          '仅受邀成员可以加入。接受后才能看到从加入时起的新消息。',
          'Invitation only. Members see messages posted after they accept.',
        )}
      </p>
      {c &&
        !confirm &&
        roomMembers(db, c.id).map((p) => (
          <div key={p.id} className="line-between">
            <User id={p.id} />
            <small>{p.id === c.owner ? t('频道负责人', 'Owner') : t('已加入', 'Joined')}</small>
          </div>
        ))}
      {manager && c && !confirm && (
        <button className="link" onClick={() => show({ type: 'handoff', id: c.id })}>
          {t('移交频道', 'Transfer channel')}
        </button>
      )}
      {!confirm && !!pending.length && <Requests items={pending} />}
      {manager && (
        <>
          <h3>
            {t('邀请成员', 'Invite members')} · {members.length}
          </h3>
          {(confirm ? list.filter((p) => members.includes(p.id)) : list).map((p) =>
            confirm ? (
              <div key={p.id}>
                <User id={p.id} />
              </div>
            ) : (
              <Toggle
                key={p.id}
                value={members.includes(p.id)}
                onClick={() =>
                  select(members.includes(p.id) ? members.filter((x) => x !== p.id) : [...members, p.id])
                }
              >
                <User id={p.id} />
              </Toggle>
            ),
          )}
          {!list.length && (
            <p className="hint">{t('没有其他可邀请的成员。', 'No available members to invite.')}</p>
          )}
        </>
      )}
      {error && <p className="error">{error}</p>}
    </Modal>
  )
}
