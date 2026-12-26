import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUp,
  AtSign,
  BellOff,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Copy,
  Ellipsis,
  FileText,
  Flag,
  FolderOpen,
  Inbox,
  MessageCircle,
  MessagesSquare,
  PanelRight,
  Paperclip,
  Pin,
  Plus,
  Reply,
  Search,
  Smile,
  SmilePlus,
  SquareCheckBig,
  X,
} from 'lucide-react'
import { canSeeVersion } from './policy'
import { useApp, editingKey } from './app'
import {
  bot,
  canReadDoc,
  activeTasks,
  channel,
  canPost,
  roomMembers,
  activeChannels,
  activePeople,
  contactName,
  day,
  done,
  inChat,
  inThread,
  latest,
  makeMessage,
  person,
  ready,
  roomId,
  shortTime,
  stamp,
  taskPair,
  uid,
  unread,
} from './model'
import type { Message, Task, Work } from './model'
import { Avatar, Blank, Count, FileButton, IconButton, StageIcon, State } from './ui'

function ThreadIndex({ filter }: { filter: string }) {
  const { db, t, who, showChat, works } = useApp()
  const rooms = [
    'argo',
    ...activeChannels(db, who).map((c) => c.id),
    ...activePeople(db)
      .filter((p) => p.id !== who)
      .map((p) => p.id),
  ]
  const topics = rooms
    .flatMap((id) => inChat(db, who, id).map((m) => ({ m, id, replies: inThread(db, m.room, m.id, who) })))
    .filter((a) => a.replies.length)
  const assignments = works
    .flatMap((w) => w.tasks)
    .filter((a) => a.versions.length || inThread(db, bot(who), a.id, who).length)
  return (
    <>
      {assignments
        .filter((a) => a.title.toLowerCase().includes(filter))
        .map((task) => {
          const length = inThread(db, bot(who), task.id, who).length + task.versions.length
          return (
            <button
              key={task.id}
              className="chat-row"
              onClick={() => showChat('argo', { type: 'thread', id: task.id })}
            >
              <Avatar id="argo" size={40} />
              <span className="row-copy">
                <strong className="cut">{task.title}</strong>
                <small>
                  {length}
                  {t(' 条回复', length === 1 ? ' reply' : ' replies')}
                </small>
              </span>
            </button>
          )
        })}
      {topics
        .filter((a) => a.m.body.toLowerCase().includes(filter))
        .map(({ m, id, replies }) => (
          <button key={m.id} className="chat-row" onClick={() => showChat(id, { type: 'thread', id: m.id })}>
            <Avatar id={id} size={40} />
            <span className="row-copy">
              <strong className="cut">{m.body}</strong>
              <small className="cut">{replies.at(-1)?.body}</small>
            </span>
          </button>
        ))}
      {!topics.length && !assignments.length && <Blank title={t('暂时没有话题', 'No threads yet')} />}
    </>
  )
}
function Conversations() {
  const { db, who, t, show, contact, showChat, panel, chatShown, narrow, lang } = useApp()
  const [tab, setTab] = useState(0)
  const [query, setQuery] = useState('')
  const filter = query.trim().toLowerCase()
  const all = [
    'argo',
    ...activePeople(db)
      .filter((p) => p.id !== who)
      .map((p) => p.id),
    ...activeChannels(db, who).map((c) => c.id),
  ]
  const rooms = all
    .map((id) => {
      const room = roomId(who, id)
      const history = inChat(db, who, id)
      const matched = filter
        ? history
            .filter((m) => m.body.toLowerCase().includes(filter) || m.alt?.toLowerCase().includes(filter))
            .at(-1)
        : undefined
      const pinned = id === 'argo' || db.pins[who + room]
      return { id, room, pinned, matched, item: matched || history.at(-1) }
    })
    .filter(
      (r) =>
        (tab === 0 || (tab === 1 && !channel(r.id, db)) || (tab === 2 && channel(r.id, db))) &&
        (r.item || channel(r.id, db) || r.id === 'argo' || r.id === contact || filter) &&
        (!filter || r.matched || contactName(r.id, t, db).toLowerCase().includes(filter)),
    )
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || (b.item?.time || 0) - (a.item?.time || 0))
  return (
    <aside className={'conversations ' + (chatShown ? 'show-chat' : '')}>
      <div className="list-top">
        <h1>{t('消息', 'Messages')}</h1>
        <IconButton
          label={t('新建对话', 'New chat')}
          className="add-chat"
          onClick={() => show({ type: 'newChat' })}
        >
          <Plus size={21} />
        </IconButton>
      </div>
      <div className="search-bar">
        <Search size={16} />
        <input
          value={query}
          id="message-search"
          aria-label={t('搜索消息', 'Search messages')}
          placeholder={t('搜索消息', 'Search messages')}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setQuery('')
            if (e.key === 'Enter' && rooms[0] && !e.nativeEvent.isComposing)
              showChat(rooms[0].id, undefined, rooms[0].matched?.id)
          }}
          onChange={(e) => setQuery(e.target.value)}
        />
        {query ? (
          <IconButton label={t('清空', 'Clear')} onClick={() => setQuery('')}>
            <X size={14} />
          </IconButton>
        ) : (
          <button title={t('全局搜索', 'Search everywhere')} onClick={() => show({ type: 'search' })}>
            <kbd>{navigator.platform.includes('Mac') ? '⌘' : 'Ctrl'} K</kbd>
          </button>
        )}
      </div>
      <div className="chat-filters">
        {[t('全部', 'All'), t('私信', 'DMs'), t('频道', 'Channels'), t('话题', 'Threads')].map((v, i) => (
          <button
            aria-pressed={i === tab}
            key={v}
            className={tab === i ? 'active' : ''}
            onClick={() => setTab(i)}
          >
            {v}
          </button>
        ))}
      </div>
      <div className="chat-list scroll">
        {tab === 2 &&
          (db.studio.rules.channels ? (
            <button className="menu-line new-channel" onClick={() => show({ type: 'channel' })}>
              <Plus size={15} />
              {t('新建受邀频道', 'Create private channel')}
            </button>
          ) : (
            <Blank title={t('企业已停用频道', 'Channels disabled')} />
          ))}
        {tab === 3 ? (
          <ThreadIndex filter={filter} />
        ) : (
          rooms.map(({ id, room, pinned, matched, item }) => {
            const selected = (!narrow || chatShown) && contact === id
            const count = unread(db, who, id).length
            const value = db.unsent[editingKey(who, room)]
            const reviewer = item?.kind === 'returned' ? taskPair(db, item.task)?.task.reviewer : undefined
            const preview = item
              ? reviewer
                ? t(person(reviewer).name + '提出了修改意见', 'Changes requested by ' + person(reviewer).name)
                : (lang === 'en' && item.alt ? item.alt : item.body) || t('[附件]', '[File]')
              : t('发起对话', 'Start a conversation')
            return (
              <button
                className={'chat-row ' + (selected ? 'selected' : '')}
                key={id}
                onClick={() => {
                  showChat(id, id === 'argo' && selected ? panel : undefined, matched?.id)
                }}
              >
                <Avatar id={id} size={42} />
                <div className="row-copy">
                  <div className="row-head">
                    <strong className="cut">{contactName(id, t, db)}</strong>
                    {pinned && <Pin size={12} className="pin" />}
                    <time>{item && shortTime(item.time, t)}</time>
                  </div>
                  <div className="row-preview">
                    <span className="cut">
                      {value && !matched ? (
                        <>
                          <em>{t('[草稿] ', '[Draft] ')}</em>
                          {value}
                        </>
                      ) : (
                        <>
                          {channel(id, db) && item && (
                            <>
                              {contactName(item.author, t)}
                              {t('：', ': ')}
                            </>
                          )}
                          {preview}
                        </>
                      )}
                    </span>
                    {db.mute[who + ':' + room] && <BellOff size={14} />}
                    <Count n={count} />
                  </div>
                </div>
              </button>
            )
          })
        )}
        {tab !== 3 && !rooms.length && (
          <Blank
            title={t('未找到消息', 'No messages found')}
            sub={t('试试其他关键词', 'Try a different search')}
          />
        )}
      </div>
    </aside>
  )
}
function RoomHead() {
  const { t, contact, db, who, narrow, setChatShown, panel, togglePanel, setPanel, jobs, incoming } = useApp()
  const roomIsBot = contact === 'argo'
  const c = channel(contact, db)
  const showTool = (type: 'inbox' | 'info' | 'find' | 'tasks') => togglePanel({ type })
  return (
    <header className="room-head">
      {narrow && (
        <IconButton
          label={t('对话列表', 'Conversations')}
          onClick={() => {
            setChatShown(false)
            setPanel(undefined)
          }}
        >
          <ArrowLeft size={21} />
        </IconButton>
      )}
      <div className="room-title">
        <button className="title-click" onClick={() => showTool('info')}>
          <h2 className="cut">{contactName(contact, t, db)}</h2>
          {roomIsBot ? <span className="ai-mark">AI</span> : <ChevronDown size={15} />}
        </button>
        {roomIsBot && (
          <span className="online">
            <i />
            {t('在线', 'Online')}
          </span>
        )}
        {c && (
          <small>
            {roomMembers(db, contact).length}
            {t(' 人', ' members')}
          </small>
        )}
      </div>
      <div className="tools">
        {roomIsBot && (
          <button
            className={'inbox-btn ' + (panel?.type === 'inbox' ? 'chosen' : '')}
            aria-label={t('收件箱', 'Inbox')}
            onClick={() => showTool('inbox')}
          >
            <Inbox size={18} />
            <span>{t('收件箱', 'Inbox')}</span>
            <Count n={jobs.length + incoming.length} />
          </button>
        )}
        <i className="divider" />
        <IconButton
          className={panel?.type === 'find' ? 'chosen' : ''}
          label={t('搜索聊天记录', 'Find in chat')}
          onClick={() => showTool('find')}
        >
          <Search size={19} />
        </IconButton>
        {roomIsBot && (
          <IconButton
            label={t('任务面板', 'Task panel')}
            className={panel?.type === 'task' || panel?.type === 'tasks' ? 'chosen' : ''}
            onClick={() => {
              if (panel?.type === 'task' || panel?.type === 'tasks') setPanel(undefined)
              else if (db.works.length === 1 && db.works[0].owner === who)
                setPanel({ type: 'task', id: db.works[0].tasks.at(-1)?.id })
              else showTool('tasks')
            }}
          >
            <PanelRight size={19} />
          </IconButton>
        )}
        <IconButton
          label={t('聊天资料与设置', 'Details and preferences')}
          className={panel?.type === 'info' ? 'chosen' : ''}
          onClick={() => showTool('info')}
        >
          <Ellipsis size={21} />
        </IconButton>
      </div>
    </header>
  )
}
export function WorkCard({ w }: { w: Work }) {
  const { t, openTask, showWork, panel, who, act } = useApp()
  return (
    <div className="work-card">
      <button className="voyage" onClick={() => showWork(w.id)}>
        <div className="eyebrow">
          <Flag size={13} fill="currentColor" />
          {t('事项', 'Work item')} <span>{w.id}</span>
        </div>
        <h3>
          {w.title} <ChevronRight size={17} />
        </h3>
      </button>
      <div className="card-rows">
        {w.tasks.map((task) => (
          <button
            className={'task-line ' + (task.id === panel?.id ? 'focused' : '')}
            key={task.id}
            onClick={() => (task.stage === 'start' && task.by === who ? act(task) : openTask(task.id))}
          >
            <StageIcon stage={task.stage} size={18} />
            <span className="task-key">{task.id}</span>
            <strong className="cut">{task.title}</strong>
            <State stage={task.stage} plain />
            <ChevronRight size={15} />
          </button>
        ))}
      </div>
      <div className="card-foot">
        <span>{t('验收进度', 'Approved')}</span>
        <span className="track">
          <i style={{ width: (done(w) / activeTasks(w).length) * 100 + '%' }} />
        </span>
        <b>
          {done(w)}/{activeTasks(w).length}
        </b>
        <button onClick={() => showWork(w.id)}>
          {t('查看事项', 'View work item')}
          <ChevronRight size={13} />
        </button>
      </div>
    </div>
  )
}
function ActionMessage({ task, w, m }: { task: Task; w: Work; m: Message }) {
  const { t, who, db, view, act, setPanel, show, showWork } = useApp()
  const current = latest(task)
  const v = task.versions.find((a) => a.v === m.version)
  const returned = m.kind === 'returned' || m.kind === 'reopen'
  const approval = m.kind === 'approval'
  const need = task.reviewer === who && task.stage === 'review' && v === current
  const revision =
    task.stage === 'revise' &&
    task.by === who &&
    current === v &&
    task.history
      .slice()
      .reverse()
      .find((h) => h.type === 'reopened' || h.type === 'returned')?.time === m.time
  const threadCount = task.versions.length + inThread(db, m.room, task.id, who).length
  const note = m.kind === 'reopen' ? task.history.find((a) => a.time === m.time)?.note : v?.note
  const canSwitch = task.stage === 'review' && task.by === who && v === current
  if (approval)
    return (
      <div className="actions">
        {ready(w) && w.owner === who && !w.completed ? (
          <button className="btn primary" onClick={() => show({ type: 'closeWork', id: w.id })}>
            {t('完成事项', 'Complete work item')}
          </button>
        ) : (
          <button className="link" onClick={() => showWork(w.id)}>
            {t('查看事项', 'View work item')} <ChevronRight size={14} />
          </button>
        )}
      </div>
    )
  return (
    <>
      {returned && note && canSeeVersion(db, task, who, v) && (
        <div className="feedback">
          <Avatar id={m.kind === 'reopen' ? w.owner : task.reviewer} size={20} />
          <span>{note}</span>
        </div>
      )}
      <div className="actions">
        {revision ? (
          <button className="btn primary" onClick={() => act(task)}>
            <ClipboardCheck size={16} />
            {t('确认修改', 'Confirm changes')}
          </button>
        ) : need ? (
          <button className="btn primary" onClick={() => view(task, v?.v)}>
            {t('查看并验收', 'Review')}
          </button>
        ) : null}
        {!need && v && (
          <button className="btn" onClick={() => view(task, v.v)}>
            {returned ? t('查看原稿', 'View original') : t('查看交付', 'View deliverable')}
          </button>
        )}
        {canSwitch && (
          <button
            className="btn primary-soft"
            onClick={() => show({ type: 'roles', id: task.reviewer, source: task.id })}
          >
            {t('切换至', 'Switch to ')}
            {person(task.reviewer).name}
          </button>
        )}
        <button className="thread-link" onClick={() => setPanel({ type: 'thread', id: task.id })}>
          <MessageCircle size={15} />
          {threadCount}
          {t(' 条回复', threadCount === 1 ? ' reply' : ' replies')}
        </button>
      </div>
    </>
  )
}
export function QuickActions({
  m,
  onReply,
  hideThread = false,
}: {
  m: Message
  onReply?: (m: Message) => void
  hideThread?: boolean
}) {
  const { who, t, update, show, setPanel, say } = useApp()
  const [picker, setPicker] = useState(false)
  const excerpt = () => {
    const s = window.getSelection()
    const el = document.getElementById('message-' + m.id)?.querySelector('.bubble > p')
    return s?.anchorNode && s.focusNode && el?.contains(s.anchorNode) && el.contains(s.focusNode)
      ? s.toString().trim()
      : ''
  }
  return (
    <div
      className="quick-actions"
      onMouseLeave={() => setPicker(false)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setPicker(false)
      }}
    >
      {picker && (
        <div className="emoji-picker">
          {['👍', '❤️', '👏', '😊', '👀', '✅'].map((emoji) => (
            <button
              key={emoji}
              onClick={() => {
                update((data) => {
                  const target = data.messages.find((x) => x.id === m.id)
                  if (!target) return false
                  const rx = (target.reactions ??= {})
                  const arr = rx[emoji] || []
                  rx[emoji] = arr.includes(who) ? arr.filter((u) => u !== who) : [...arr, who]
                })
                setPicker(false)
              }}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
      <IconButton label={t('添加表情反应', 'Add reaction')} onClick={() => setPicker((v) => !v)}>
        <SmilePlus size={15} />
      </IconButton>
      {onReply && (
        <IconButton label={t('回复', 'Reply')} onClick={() => onReply(m)}>
          <Reply size={15} />
        </IconButton>
      )}
      {!hideThread && (
        <IconButton
          label={t('在话题中回复', 'Reply in thread')}
          onClick={() => setPanel({ type: 'thread', id: m.task || m.id })}
        >
          <MessagesSquare size={15} />
        </IconButton>
      )}
      <IconButton
        label={t('复制', 'Copy')}
        onMouseDown={(e) => e.preventDefault()}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(excerpt() || (m.alt ? t(m.body, m.alt) : m.body))
            say(t('已复制', 'Copied'))
          } catch {
            say(t('请选中文字复制', 'Select text to copy'))
          }
        }}
      >
        <Copy size={15} />
      </IconButton>
      {m.body && (
        <IconButton
          label={t('转为事项', 'Create work item')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => show({ type: 'excerpt', mode: 'message', source: excerpt(), id: m.id })}
        >
          <SquareCheckBig size={15} />
        </IconButton>
      )}
    </div>
  )
}
function ChatItem({ m, reply }: { m: Message; reply: (m: Message) => void }) {
  const { who, db, t, draft, lang, showWork, setPanel, update } = useApp()
  const mine = m.author === who
  const assistant = m.author === 'argo'
  const work = useApp().works.find((w) => w.id === m.work)
  const task = work?.tasks.find((task) => task.id === m.task)
  const replies = inThread(db, m.room, m.id, who)
  const text = lang === 'en' && m.alt ? m.alt : m.body
  return (
    <article
      id={'message-' + m.id}
      className={'chat-item ' + (mine ? 'mine' : assistant ? 'assistant' : 'other')}
    >
      <Avatar id={m.author} size={36} />
      <div className="message-wrap">
        <div className="byline">
          {!mine && <strong>{contactName(m.author, t)}</strong>}
          <time>{stamp(m.time)}</time>
        </div>
        <div className="bubble">
          <QuickActions m={m} onReply={reply} />
          {m.quote && <blockquote>{m.quote}</blockquote>}
          {text && <p>{text}</p>}
          {m.files?.length ? (
            <div className="attachments">
              {m.files.map((id) => (
                <FileButton id={id} key={id} compact />
              ))}
            </div>
          ) : null}
          {(m.kind === 'card' || m.kind === 'assign') && work && <WorkCard w={work} />}
          {task && work && m.kind !== 'context' && <ActionMessage task={task} w={work} m={m} />}
          {m.kind === 'suggest' && (
            <div className="actions">
              <button className="btn primary" onClick={() => draft(m.id, m.reply, m.files)}>
                <FileText size={15} />
                {db.drafts[who]?.source === m.id
                  ? t('继续草稿', 'Resume draft')
                  : t('查看草稿', 'View draft')}
              </button>
            </div>
          )}
          {m.kind === 'complete' && work && (
            <div className="actions">
              <button className="btn" onClick={() => showWork(work.id)}>
                {t('查看事项', 'View work item')}
              </button>
            </div>
          )}
        </div>
        {m.reactions && (
          <div className="reactions">
            {Object.entries(m.reactions)
              .filter(([, ids]) => ids.length)
              .map(([e, ids]) => (
                <button
                  className={ids.includes(who) ? 'active' : ''}
                  key={e}
                  onClick={() =>
                    update((d) => {
                      const node = d.messages.find((row) => row.id === m.id)!
                      node.reactions![e] = ids.includes(who) ? ids.filter((id) => id !== who) : [...ids, who]
                    })
                  }
                >
                  {e} {ids.length}
                </button>
              ))}
          </div>
        )}
        {replies.length > 0 && (
          <button className="thread-link" onClick={() => setPanel({ type: 'thread', id: m.id })}>
            <MessageCircle size={14} />
            {replies.length}
            {t(' 条回复', replies.length === 1 ? ' reply' : ' replies')}
          </button>
        )}
      </div>
    </article>
  )
}
const emojis = [
  '👍',
  '👌',
  '👏',
  '🙏',
  '✅',
  '🎉',
  '💡',
  '📌',
  '🙂',
  '😊',
  '😄',
  '😂',
  '🤔',
  '👀',
  '💪',
  '❤️',
  '🚀',
  '⏰',
]
export function Composer({
  thread,
  reply,
  clearReply,
}: {
  thread?: string
  reply?: Message
  clearReply?: () => void
}) {
  const { db, who, t, room, contact, draft, update, say, prefs } = useApp()
  const key = editingKey(who, room, thread)
  const input = useRef<HTMLTextAreaElement>(null)
  const area = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState('')
  const fileKey = 'files/' + key
  const files = (db.unsent[fileKey] || '').split(',').filter(Boolean)
  const setFiles = (ids: string[]) =>
    update((data) => {
      data.unsent[fileKey] = ids.join(',')
    })
  const body = db.unsent[key] || ''
  const valid = canPost(db, who, contact, files)
  const ready = valid && !!(body.trim() || files.length)
  const isBot = contact === 'argo' && !thread
  const localFiles = useRef<HTMLInputElement>(null)
  const placeholder = thread
    ? t('回复此话题…', 'Reply to thread…')
    : t('发消息给 ' + contactName(contact, t, db) + '…', 'Message ' + contactName(contact, t, db) + '…')
  useLayoutEffect(() => {
    const el = input.current
    if (el) {
      el.style.height = '0px'
      el.style.height = Math.min(el.scrollHeight, 124) + 'px'
    }
  }, [body])
  useEffect(() => {
    if (reply) input.current?.focus()
  }, [reply])
  useEffect(() => {
    if (!menu) return
    function outside(e: PointerEvent) {
      if (!area.current?.contains(e.target as Node)) setMenu('')
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setMenu('')
      }
    }
    window.addEventListener('pointerdown', outside)
    window.addEventListener('keydown', escape, true)
    return () => {
      window.removeEventListener('pointerdown', outside)
      window.removeEventListener('keydown', escape, true)
    }
  }, [menu])
  const write = (s: string) => {
    update((data) => {
      data.unsent[key] = s
    })
  }
  const insert = (value: string) => {
    const at = input.current?.selectionStart ?? body.length
    const end = input.current?.selectionEnd ?? at
    write(body.slice(0, at) + value + body.slice(end))
    setMenu('')
    requestAnimationFrame(() => {
      input.current?.focus()
      input.current?.setSelectionRange(at + value.length, at + value.length)
    })
  }
  function send() {
    if (!ready) return
    const now = Date.now()
    const text = body.trim()
    const sent = update((data) => {
      if (!canPost(data, who, contact, files)) return false
      data.messages.push(
        makeMessage(room, who, text, now, {
          thread,
          quote: reply ? contactName(reply.author, t) + t('：', ': ') + reply.body : undefined,
          files,
        }),
      )
      delete data.unsent[key]
      delete data.unsent[fileKey]
      if (isBot) {
        const check = /进度|情况|状态|progress|status/i.test(text)
        const workLike =
          (!check &&
            /请|帮|写|拟|整理|任务|汇总|文档|交付|计划|报告|分配|跟进|制作|生成|安排|撰写|分析|assign|make|plan|prepar|create|summari[zs]|draft|writ/i.test(
              text,
            )) ||
          files.length
        if (workLike) {
          data.messages.push(
            makeMessage(
              room,
              'argo',
              t(
                '已整理好草稿。确认分配后，任务才会开始。',
                'Your draft is ready. Confirm the assignment to start.',
              ),
              now + 1,
              { kind: 'suggest', reply: text, files, read: [who] },
            ),
          )
        } else {
          const work = data.works.find((w) => w.owner === who || w.tasks.some((a) => a.reviewer === who))
          const answer =
            check && work
              ? t(
                  '「' + work.title + '」已验收 ' + done(work) + '/' + activeTasks(work).length + ' 项。',
                  '“' + work.title + '” · ' + done(work) + '/' + activeTasks(work).length + ' approved.',
                )
              : t(
                  '你好，我是 Argo 助手。这里是本地演示，你可以发来一项工作，例如「帮我整理一份项目周报」，我会先准备分配草稿。',
                  'Hi, I’m Argo Assistant. In this local demo, try “Draft a weekly report” to prepare an assignment.',
                )
          data.messages.push(
            makeMessage(room, 'argo', answer, now + 1, {
              kind: check && work ? 'card' : 'context',
              work: check ? work?.id : undefined,
              read: [who],
            }),
          )
        }
      }
    })
    if (!sent) {
      say(t('范围已变化，请重新核对', 'Audience changed. Check again.'))
      return
    }
    setMenu('')
    clearReply?.()
    input.current?.focus()
  }
  const toggle = (k: string) => setMenu(menu === k ? '' : k)
  const addFile = (id: string) => {
    if (!files.includes(id)) setFiles([...files, id])
    setMenu('')
  }
  return (
    <div className={'composer-wrap ' + (thread ? 'thread-compose' : '')} ref={area}>
      {menu && (
        <div className={'compose-menu ' + menu}>
          {menu === 'emoji' &&
            emojis.map((e) => (
              <button key={e} onClick={() => insert(e)}>
                {e}
              </button>
            ))}
          {menu === 'people' &&
            activePeople(db)
              .filter((p) => p.id !== who)
              .map((p) => (
                <button key={p.id} onClick={() => insert('@' + p.name + ' ')}>
                  <Avatar id={p.id} size={22} />
                  {p.name}
                </button>
              ))}
          {menu === 'file' && (
            <>
              <h4>{t('添加资料', 'Attach files')}</h4>
              {db.docs
                .filter((doc) => canReadDoc(db, doc, who))
                .map((d) => (
                  <button key={d.id} onClick={() => addFile(d.id)}>
                    <FileText size={15} />
                    <span className="cut">{d.name}</span>
                    {files.includes(d.id) && <Check size={15} />}
                  </button>
                ))}
              <button onClick={() => localFiles.current?.click()}>
                <FolderOpen size={16} />
                {t('本机文本文件', 'Local text file')}
              </button>
            </>
          )}
        </div>
      )}
      <input
        ref={localFiles}
        type="file"
        accept=".txt,.md,text/plain,text/markdown"
        hidden
        onChange={async (e) => {
          const doc = e.target.files?.[0]
          e.target.value = ''
          if (!doc) return
          if (doc.size > 100000 || !/\.(txt|md)$/i.test(doc.name)) {
            say(t('请选择 100 KB 内的 TXT 或 Markdown 文件', 'Choose a TXT or Markdown file up to 100 KB'))
            return
          }
          const id = uid()
          try {
            const body = await doc.text()
            update((data) => {
              data.docs.unshift({
                id,
                body,
                name: doc.name,
                size: Math.ceil(doc.size / 1000) + ' KB',
                v: 1,
                type: 'text',
                owner: who,
              })
            })
            addFile(id)
          } catch {
            say(t('无法读取文件', 'Could not read the file'))
          }
        }}
      />
      <div className="composer">
        {reply && (
          <div className="reply-target">
            <span className="cut">
              {contactName(reply.author, t)} · {reply.body}
            </span>
            <IconButton label={t('取消回复', 'Cancel reply')} onClick={clearReply}>
              <X size={14} />
            </IconButton>
          </div>
        )}
        {!valid && files.length > 0 && (
          <p className="error">
            {t(
              '有人无权访问附件，请先移除附件或核对权限。',
              'An attachment is restricted. Remove it or review access first.',
            )}
          </p>
        )}
        {files.length > 0 && (
          <div className="attachments">
            {files.map((id) => (
              <button key={id} className="attachment" onClick={() => setFiles(files.filter((f) => f !== id))}>
                <FileText size={14} />
                {db.docs.find((d) => d.id === id && canReadDoc(db, d, who))?.name ??
                  t('受限资料', 'Restricted file')}
                <X size={13} />
              </button>
            ))}
          </div>
        )}
        {!valid && (
          <p className="error">
            {t('成员、频道或附件已不可用，草稿已保留。', 'Member, channel or file unavailable. Draft kept.')}
          </p>
        )}
        <textarea
          rows={1}
          ref={input}
          value={body}
          aria-label={placeholder}
          placeholder={placeholder}
          onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === 'Enter' &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing &&
              e.keyCode !== 229 &&
              (!prefs.enter || e.ctrlKey || e.metaKey)
            ) {
              e.preventDefault()
              send()
            }
          }}
        />
        <div className="composer-bar">
          <IconButton label={t('添加资料', 'Attach files')} onClick={() => toggle('file')}>
            <Paperclip size={19} />
          </IconButton>
          <IconButton label={t('表情', 'Emoji')} onClick={() => toggle('emoji')}>
            <Smile size={19} />
          </IconButton>
          <IconButton label={t('提及成员', 'Mention')} onClick={() => toggle('people')}>
            <AtSign size={19} />
          </IconButton>
          {!thread && (
            <>
              <i className="divider" />
              <button className="new-action" onClick={() => draft('chat', body, files)}>
                <SquareCheckBig size={16} />
                {t('新建事项', 'New work item')}
              </button>
            </>
          )}
          <button
            className="send"
            title={t('发送 · Enter', 'Send · Enter')}
            aria-label={t('发送', 'Send')}
            disabled={!ready}
            onClick={send}
          >
            <ArrowUp size={21} strokeWidth={2.5} />
          </button>
        </div>
      </div>
    </div>
  )
}
function Feed() {
  const { db, room, who, t, contact, jump, update, chatShown, narrow } = useApp()
  const [reply, setReply] = useState<Message>()
  const el = useRef<HTMLDivElement>(null)
  const rows = inChat(db, who, contact)
  const lastId = rows.at(-1)?.id
  const [away, setAway] = useState(false)
  const atBottom = useRef(true)
  const focusEnd = () => {
    if (el.current) el.current.scrollTop = el.current.scrollHeight
  }
  useLayoutEffect(() => {
    const target = jump ? document.getElementById('message-' + jump.id) : null
    if (target) {
      target.scrollIntoView({ block: 'center' })
      target.animate([{ background: '#e3edff' }, { background: 'transparent' }], { duration: 1500 })
    } else focusEnd()
  }, [room, jump, chatShown])
  useLayoutEffect(() => {
    if (!jump && (atBottom.current || rows.at(-1)?.author === who)) focusEnd()
  }, [lastId, who])
  useEffect(() => {
    const root = el.current
    if (!root || (!chatShown && narrow)) return
    const entries = rows.filter((m) => m.author !== who && !m.read.includes(who))
    if (!entries.length) return
    const observer = new IntersectionObserver(
      (changes) => {
        const visible = new Set(changes.filter((c) => c.isIntersecting).map((c) => c.target.id))
        if (visible.size)
          update((data) => {
            let read = false
            for (const m of data.messages)
              if (visible.has('message-' + m.id) && !m.read.includes(who)) {
                m.read.push(who)
                read = true
              }
            return read
          })
      },
      { root, threshold: 0.1 },
    )
    for (const m of entries) {
      const node = document.getElementById('message-' + m.id)
      if (node) observer.observe(node)
    }
    return () => observer.disconnect()
  }, [lastId, who, contact, chatShown, narrow])
  return (
    <>
      <div
        className="feed scroll"
        ref={el}
        role="log"
        aria-label={t('聊天记录', 'Chat history')}
        onScroll={(e) => {
          const node = e.currentTarget
          atBottom.current = node.scrollHeight - node.clientHeight - node.scrollTop < 96
          setAway(!atBottom.current)
        }}
      >
        <div className="messages-inner">
          {!rows.length && (
            <Blank
              title={contactName(contact, t, db)}
              sub={t('发一条消息，开始对话。', 'Send a message to start chatting.')}
              icon={<Avatar id={contact} size={56} />}
            />
          )}
          {rows.map((m, i) => (
            <div key={m.id}>
              {(!i || day(rows[i - 1].time, t) !== day(m.time, t)) && (
                <div className="date-line">
                  <span>{day(m.time, t)}</span>
                </div>
              )}
              <ChatItem m={m} reply={setReply} />
            </div>
          ))}
        </div>
      </div>
      {away && (
        <button className="jump-down" onClick={focusEnd}>
          <ChevronDown size={16} />
          {t('回到底部', 'Latest')}
        </button>
      )}
      <Composer key={room} reply={reply} clearReply={() => setReply(undefined)} />
    </>
  )
}
export function Messages() {
  const { chatShown, room, who } = useApp()
  return (
    <>
      <Conversations key={who} />
      <main className={'chat-main ' + (!chatShown ? 'show-list' : '')}>
        <RoomHead />
        <Feed key={room} />
      </main>
    </>
  )
}
