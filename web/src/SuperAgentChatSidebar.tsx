import { useState } from 'react'
import { MoreHorizontal, Plus, Search, Trash2 } from 'lucide-react'
import type { AcceptMode, SuperAgentTicket } from './dshRuntime'

interface SuperAgentChatSidebarProps {
  t: (zh: string, en: string) => string
  mainTicket: SuperAgentTicket | null
  sideTickets: SuperAgentTicket[]
  selectedId: string | null
  creatingNewSideChat: boolean
  policyMode: AcceptMode
  onSelectTicket: (ticketId: string) => void
  onStartNewSideChat: () => void
  onDeleteSideChat: (ticketId: string) => void
  onChangePolicy: (mode: AcceptMode) => void
  onToggleByok: () => void
}

function isNeedsAttention(tk: SuperAgentTicket): boolean {
  return (
    tk.stage === 'awaiting_review' ||
    tk.stage === 'awaiting_answer' ||
    tk.stage === 'blocked' ||
    tk.outcome === 'stopped_by_person'
  )
}

/**
 * macOS-faithful left chat sidebar (`224px`):
 * - Search capsule + `⋯` menu (New side chat, Policy AUTO/OBSERVE/OFF, BYOK)
 * - Pinned `Main chat` row
 * - `Side chats` header with subtle `+` icon button
 * - Single-line side chat list with status dots and `新会话…` creation indicator
 */
export function SuperAgentChatSidebar({
  t,
  mainTicket,
  sideTickets,
  selectedId,
  creatingNewSideChat,
  policyMode,
  onSelectTicket,
  onStartNewSideChat,
  onDeleteSideChat,
  onChangePolicy,
  onToggleByok,
}: SuperAgentChatSidebarProps) {
  const [searchQuery, setSearchQuery] = useState('')
  const [showMoreMenu, setShowMoreMenu] = useState(false)

  const q = searchQuery.trim().toLowerCase()
  const filteredSides = q
    ? sideTickets.filter(
        (tk) =>
          tk.title.toLowerCase().includes(q) ||
          tk.prompt.toLowerCase().includes(q) ||
          (tk.messages ?? []).some((m) => m.text.toLowerCase().includes(q)),
      )
    : sideTickets

  const isMainSelected = !creatingNewSideChat && mainTicket != null && selectedId === mainTicket.id

  return (
    <aside
      data-testid="chat-sidebar"
      style={{
        width: 224,
        minWidth: 224,
        borderRight: '1px solid var(--line)',
        background: 'var(--paper)',
        display: 'flex',
        flexDirection: 'column',
        position: 'relative',
      }}
    >
      {/* Search pill + More menu */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '12px 12px 14px' }}>
        <div
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '6px 10px',
            borderRadius: 999,
            background: 'var(--soft)',
          }}
        >
          <Search size={12} style={{ color: 'var(--muted)', flexShrink: 0 }} />
          <input
            data-testid="chat-search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('搜索对话', 'Search')}
            style={{
              width: '100%',
              border: 'none',
              background: 'transparent',
              outline: 'none',
              fontSize: 12.5,
              color: 'inherit',
            }}
          />
        </div>
        <button
          type="button"
          onClick={() => setShowMoreMenu((v) => !v)}
          title={t('更多操作', 'More')}
          style={{
            width: 24,
            height: 24,
            borderRadius: 8,
            border: 'none',
            background: showMoreMenu ? 'var(--soft)' : 'transparent',
            color: 'var(--muted)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <MoreHorizontal size={14} />
        </button>
      </div>

      {showMoreMenu && (
        <div
          style={{
            position: 'absolute',
            top: 46,
            right: 10,
            width: 176,
            zIndex: 30,
            background: 'var(--paper)',
            border: '1px solid var(--border)',
            borderRadius: 10,
            boxShadow: '0 10px 28px rgba(0,0,0,0.14)',
            padding: 6,
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
            fontSize: 12,
          }}
        >
          <button
            type="button"
            onClick={() => {
              setShowMoreMenu(false)
              onStartNewSideChat()
            }}
            style={{
              textAlign: 'left',
              padding: '6px 8px',
              borderRadius: 7,
              border: 'none',
              background: 'transparent',
              cursor: 'pointer',
            }}
          >
            + {t('新建 Side chat', 'New side chat')}
          </button>
          <button
            type="button"
            onClick={() => {
              setShowMoreMenu(false)
              onToggleByok()
            }}
            style={{
              textAlign: 'left',
              padding: '6px 8px',
              borderRadius: 7,
              border: 'none',
              background: 'transparent',
              cursor: 'pointer',
            }}
          >
            ⚙ {t('模型与 API Key', 'Model & API Key')}
          </button>
          <div style={{ height: 1, background: 'var(--line)', margin: '4px 0' }} />
          <div style={{ padding: '2px 8px', fontSize: 10.5, color: 'var(--muted)' }}>
            {t('Router 接管策略', 'Policy')}
          </div>
          {(['auto', 'observe', 'off'] as AcceptMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => {
                setShowMoreMenu(false)
                onChangePolicy(mode)
              }}
              style={{
                textAlign: 'left',
                padding: '5px 8px',
                borderRadius: 7,
                border: 'none',
                background: policyMode === mode ? 'var(--soft)' : 'transparent',
                fontWeight: policyMode === mode ? 600 : 400,
                cursor: 'pointer',
              }}
            >
              {mode.toUpperCase()} {policyMode === mode ? '✓' : ''}
            </button>
          ))}
        </div>
      )}

      {/* Main chat pinned row */}
      <div style={{ padding: '0 8px' }}>
        <button
          type="button"
          data-testid="chat-main"
          onClick={() => {
            if (mainTicket) onSelectTicket(mainTicket.id)
          }}
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '9px 12px',
            borderRadius: 10,
            border: 'none',
            background: isMainSelected ? 'var(--soft)' : 'transparent',
            fontSize: 13.5,
            fontWeight: isMainSelected ? 600 : 500,
            color: 'inherit',
            cursor: 'pointer',
            textAlign: 'left',
          }}
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            Main chat
          </span>
          {mainTicket?.stage === 'working' && (
            <span style={{ width: 6, height: 6, borderRadius: 999, background: '#2563eb', flexShrink: 0 }} />
          )}
        </button>
      </div>

      {/* Side chats header + subtle + button (macOS benchmark) */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '18px 16px 6px',
        }}
      >
        <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--muted)' }}>
          {t('Side chats', 'Side chats')}
        </span>
        <button
          type="button"
          data-testid="chat-new-side-btn"
          onClick={onStartNewSideChat}
          title={t('新建并行 Side chat', 'New Side chat')}
          aria-label={t('新建并行 Side chat', 'New Side chat')}
          style={{
            width: 22,
            height: 22,
            borderRadius: 6,
            border: 'none',
            background: 'transparent',
            color: 'var(--muted)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <Plus size={14} />
        </button>
      </div>

      {/* Side chats list */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '0 8px 16px', display: 'flex', flexDirection: 'column', gap: 2 }}>
        {creatingNewSideChat && (
          <div
            style={{
              padding: '8px 12px',
              borderRadius: 9,
              background: 'rgba(37, 99, 235, 0.1)',
              color: '#2563eb',
              fontSize: 13,
              fontWeight: 500,
            }}
          >
            {t('新会话…', 'New side chat…')}
          </div>
        )}

        {filteredSides.map((tk) => {
          const sel = !creatingNewSideChat && selectedId === tk.id
          return (
            <div
              key={tk.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                borderRadius: 9,
                background: sel ? 'var(--soft)' : 'transparent',
                paddingRight: 4,
              }}
            >
              <button
                type="button"
                data-testid="chat-side-item"
                onClick={() => onSelectTicket(tk.id)}
                title={tk.title}
                style={{
                  flex: 1,
                  minWidth: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 6,
                  padding: '8.5px 10px 8.5px 12px',
                  border: 'none',
                  background: 'transparent',
                  fontSize: 13,
                  fontWeight: sel ? 600 : 400,
                  color: 'inherit',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {tk.title}
                </span>
                {tk.stage === 'working' ? (
                  <span style={{ width: 6, height: 6, borderRadius: 999, background: '#2563eb', flexShrink: 0 }} />
                ) : isNeedsAttention(tk) ? (
                  <span style={{ width: 6, height: 6, borderRadius: 999, background: '#d97706', flexShrink: 0 }} />
                ) : null}
              </button>
              {sel && (
                <button
                  type="button"
                  onClick={() => onDeleteSideChat(tk.id)}
                  title={t('删除此 Side chat', 'Delete Side chat')}
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 6,
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--muted)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  <Trash2 size={12} />
                </button>
              )}
            </div>
          )
        })}
      </div>
    </aside>
  )
}
