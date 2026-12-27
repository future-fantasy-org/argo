import { useEffect, useRef, useState } from 'react'
import { ArrowUp, Paperclip, Plus, Square, X } from 'lucide-react'

export interface AttachableDoc {
  id: string
  name: string
  v: number
}

interface SuperAgentComposerProps {
  t: (zh: string, en: string) => string
  value: string
  attachedDocIds: string[]
  availableDocs: AttachableDoc[]
  busy: boolean
  isWorking: boolean
  narrow: boolean
  onChange: (next: string) => void
  onSend: () => void
  onStop: () => void
  onStartNewSideChat: () => void
  onToggleAttachDoc: (docId: string) => void
  onRemoveAttachDoc: (docId: string) => void
}

/**
 * macOS-faithful bottom rounded pill composer:
 * - Left `+` menu: New Side chat + attach authorized workspace docs (chips shown above)
 * - Auto-growing multi-line textarea: Enter sends, Shift+Enter inserts newline, IME composition safe
 * - Right circular Send button (disabled when empty) or Stop button when working
 */
export function SuperAgentComposer({
  t,
  value,
  attachedDocIds,
  availableDocs,
  busy,
  isWorking,
  narrow,
  onChange,
  onSend,
  onStop,
  onStartNewSideChat,
  onToggleAttachDoc,
  onRemoveAttachDoc,
}: SuperAgentComposerProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const composingRef = useRef(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const menuWrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(110, Math.max(24, el.scrollHeight))}px`
  }, [value])

  useEffect(() => {
    if (!menuOpen) return
    const handlePointerDown = (e: PointerEvent) => {
      if (!menuWrapRef.current?.contains(e.target as Node)) setMenuOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [menuOpen])

  const canSend = !busy && value.trim().length > 0

  return (
    <div
      style={{
        padding: narrow ? '8px 12px 12px' : '6px 24px 16px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 6,
      }}
    >
      {attachedDocIds.length > 0 && (
        <div
          style={{
            width: '100%',
            maxWidth: 680,
            display: 'flex',
            gap: 6,
            flexWrap: 'wrap',
          }}
        >
          {attachedDocIds.map((docId) => {
            const doc = availableDocs.find((d) => d.id === docId)
            if (!doc) return null
            return (
              <span
                key={docId}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '3px 9px',
                  borderRadius: 999,
                  background: 'var(--accent-bg)',
                  color: 'var(--accent)',
                  fontSize: 11.5,
                  fontWeight: 500,
                }}
              >
                <Paperclip size={11} />
                <span>
                  {doc.name} v{doc.v}
                </span>
                <button
                  type="button"
                  onClick={() => onRemoveAttachDoc(docId)}
                  aria-label={t('移除附件', 'Remove attachment')}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: 'inherit',
                    padding: 0,
                    display: 'inline-flex',
                    cursor: 'pointer',
                  }}
                >
                  <X size={11} />
                </button>
              </span>
            )
          })}
        </div>
      )}

      <div
        ref={menuWrapRef}
        style={{
          width: '100%',
          maxWidth: 680,
          minHeight: 46,
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '8px 12px',
          borderRadius: 23,
          border: '1px solid var(--border)',
          background: 'var(--surface)',
          boxSizing: 'border-box',
        }}
      >
        <button
          type="button"
          data-testid="chat-attach"
          title={t('附加资料或新建 Side chat', 'Attach files or start Side chat')}
          aria-label={t('附加资料或新建 Side chat', 'Attach files or start Side chat')}
          onClick={() => setMenuOpen((v) => !v)}
          style={{
            width: 28,
            height: 28,
            borderRadius: 999,
            border: 'none',
            background: menuOpen ? 'var(--soft)' : 'transparent',
            color: 'var(--secondary)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          <Plus size={16} />
        </button>

        {menuOpen && (
          <div
            style={{
              position: 'absolute',
              bottom: 'calc(100% + 8px)',
              left: 0,
              minWidth: 220,
              maxWidth: 280,
              zIndex: 40,
              background: 'var(--paper)',
              border: '1px solid var(--border)',
              borderRadius: 12,
              boxShadow: '0 10px 28px rgba(0,0,0,0.14)',
              padding: 6,
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
              fontSize: 12.5,
            }}
          >
            <button
              type="button"
              data-testid="chat-new-side-inline"
              onClick={() => {
                setMenuOpen(false)
                onStartNewSideChat()
              }}
              style={{
                textAlign: 'left',
                padding: '7px 10px',
                borderRadius: 8,
                border: 'none',
                background: 'transparent',
                color: 'inherit',
                cursor: 'pointer',
                fontWeight: 500,
              }}
            >
              + {t('新建 Side chat', 'New Side chat')}
            </button>
            {availableDocs.length > 0 && (
              <>
                <div style={{ height: 1, background: 'var(--line)', margin: '4px 0' }} />
                <div style={{ padding: '3px 10px', fontSize: 11, color: 'var(--muted)' }}>
                  {t('附加当前空间资料', 'Attach authorized docs')}
                </div>
                <div style={{ maxHeight: 180, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 2 }}>
                  {availableDocs.map((doc) => {
                    const checked = attachedDocIds.includes(doc.id)
                    return (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() => onToggleAttachDoc(doc.id)}
                        style={{
                          textAlign: 'left',
                          padding: '6px 10px',
                          borderRadius: 8,
                          border: 'none',
                          background: checked ? 'var(--accent-bg)' : 'transparent',
                          color: checked ? 'var(--accent)' : 'inherit',
                          cursor: 'pointer',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {checked ? '✓ ' : ''}
                        {doc.name} (v{doc.v})
                      </button>
                    )
                  })}
                </div>
              </>
            )}
          </div>
        )}

        <textarea
          ref={textareaRef}
          data-testid="chat-input"
          rows={1}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onCompositionStart={() => {
            composingRef.current = true
          }}
          onCompositionEnd={() => {
            composingRef.current = false
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              if (composingRef.current || e.nativeEvent.isComposing || e.keyCode === 229) {
                return
              }
              e.preventDefault()
              if (canSend && !isWorking) onSend()
            }
          }}
          placeholder={t('Message', 'Message')}
          style={{
            flex: 1,
            border: 'none',
            background: 'transparent',
            outline: 'none',
            resize: 'none',
            fontFamily: 'inherit',
            fontSize: 14,
            lineHeight: '22px',
            color: 'inherit',
            padding: '2px 2px',
            maxHeight: 110,
            overflowY: 'auto',
          }}
        />

        {isWorking ? (
          <button
            type="button"
            data-testid="chat-stop"
            onClick={onStop}
            title={t('停止当前执行', 'Stop execution')}
            aria-label={t('停止当前执行', 'Stop execution')}
            style={{
              width: 28,
              height: 28,
              borderRadius: 999,
              border: 'none',
              background: '#dc2626',
              color: '#fff',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <Square size={11} fill="currentColor" />
          </button>
        ) : (
          <button
            type="button"
            data-testid="chat-send"
            disabled={!canSend}
            onClick={onSend}
            title={t('发送', 'Send')}
            aria-label={t('发送', 'Send')}
            style={{
              width: 28,
              height: 28,
              borderRadius: 999,
              border: 'none',
              background: canSend ? 'var(--accent)' : 'rgba(138,148,166,0.35)',
              color: '#fff',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: canSend ? 'pointer' : 'not-allowed',
              flexShrink: 0,
            }}
          >
            <ArrowUp size={14} strokeWidth={2.5} />
          </button>
        )}
      </div>
    </div>
  )
}
