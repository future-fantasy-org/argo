import { useState } from 'react'
import { ChevronRight, MessageSquare, Plus, UserRound } from 'lucide-react'
import { Requests } from './Team'
import { useApp } from './app'
import { people } from './model'
import { Avatar, Blank, Tabs } from './ui'
import { SearchBox } from './Panels'
import { PageView } from './Work'

export function Members() {
  const { who, show, showChat, t, space, requests, db, org } = useApp()
  const [tab, setTab] = useState(0)
  const [query, setQuery] = useState('')
  const members = people
    .filter((p) => space.members.includes(p.id))
    .filter((p) =>
      (p.name + p.id + p.role + p.title + p.team + p.dept).toLowerCase().includes(query.trim().toLowerCase()),
    )
  return (
    <PageView
      title={t('成员', 'Members')}
      tools={
        who === space.admin && (
          <button
            className="btn primary"
            onClick={() => show({ type: 'source', mode: 'invite', id: space.id })}
          >
            <Plus size={16} />
            {t('邀请成员', 'Invite member')}
          </button>
        )
      }
    >
      <div className="filters">
        <Tabs
          active={tab}
          onChange={setTab}
          labels={[t('空间成员', 'Members'), t('邀请与申请', 'Requests'), t('职责交接', 'Handoffs')]}
        />
        {tab === 0 && <SearchBox placeholder={t('查找成员', 'Find people')} value={query} set={setQuery} />}
      </div>
      {tab === 1 ? (
        <Requests items={requests} />
      ) : tab === 2 ? (
        <>
          <div className="dense-list">
            {members.map((p) => (
              <button
                key={p.id}
                className="menu-line padded"
                onClick={() => show({ type: 'members', id: p.id })}
              >
                <Avatar id={p.id} size={30} />
                {p.name}
                <span className="gap-fill" />
                {t('查看交接清单', 'Review responsibilities')}
                <ChevronRight size={15} />
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="block-title">
            <h2>
              {space.name}{' '}
              <small>
                {members.length}
                {t(' 人', ' people')}
              </small>
            </h2>
            <small>{org.name}</small>
          </div>
          <div className="people-grid">
            {members.map((p) => (
              <div className="member-card" key={p.id}>
                <button className="person-summary" onClick={() => show({ type: 'profile', id: p.id })}>
                  <Avatar id={p.id} size={56} />
                  <div>
                    <h3>
                      {p.name} {p.id === who && <span className="version">{t('我', 'You')}</span>}
                    </h3>
                    <p>{t(p.role, p.title)}</p>
                  </div>
                </button>
                <div className="member-end">
                  <button className="link" onClick={() => show({ type: 'members', id: p.id })}>
                    {db.studio.disabled.includes(p.id)
                      ? t('已停用', 'Disabled')
                      : p.id === space.admin
                        ? t('管理员', 'Admin')
                        : t(p.team, p.dept)}
                    <ChevronRight size={13} />
                  </button>
                  {who === p.id ? (
                    <button className="link" onClick={() => show({ type: 'settings' })}>
                      {t('个人设置', 'Settings')}
                      <ChevronRight size={15} />
                    </button>
                  ) : (
                    <button
                      className="link"
                      disabled={db.studio.disabled.includes(p.id)}
                      onClick={() => showChat(p.id)}
                    >
                      <MessageSquare size={15} />
                      {t('发消息', 'Message')}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          {!members.length && <Blank icon={<UserRound size={28} />} title={t('未找到该成员', 'No match')} />}
        </>
      )}
    </PageView>
  )
}
