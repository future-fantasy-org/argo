import { useState } from 'react'
import { ArrowRight, LockKeyhole } from 'lucide-react'
import { useApp } from './app'
import type { Dialog } from './app'
import { canReadDoc, visibleMessage } from './model'
import { Blank, FileIcon, Modal, Section, Toggle } from './ui'

export function Excerpt({ d }: { d: Dialog }) {
  const { t, db, who, draft, pop } = useApp()
  const msg =
    d.mode === 'message' ? db.messages.find((x) => x.id === d.id && visibleMessage(db, who, x)) : undefined
  const turn =
    d.mode === 'turn' ? db.personal.find((x) => x.by === who && x.id === d.id)?.entries[d.v ?? 0] : undefined
  const ids = msg?.files || turn?.files || []
  const files = db.docs.filter((f) => ids.includes(f.id) && canReadDoc(db, f, who))
  const allowed =
    !!msg ||
    (!!turn &&
      ids.every((id) => db.docs.some((f) => f.id === id && canReadDoc(db, f, who, turn.versions?.[id]))))
  const original = msg
    ? msg.alt
      ? t(msg.body, msg.alt)
      : msg.body
    : turn
      ? turn.text + '\n\n' + turn.answer
      : ''
  const [text, set] = useState(d.source && original.includes(d.source) ? d.source : original)
  const [selection, select] = useState<string[]>([])
  if (!allowed)
    return (
      <Modal title={t('摘录受限', 'Excerpt restricted')}>
        <Blank title={t('来源不可用，已隐藏正文。', 'Source unavailable. Excerpt hidden.')} />
      </Modal>
    )
  return (
    <Modal
      title={t('核对要共享的摘录', 'Review excerpt to share')}
      footer={
        <>
          <button className="btn" onClick={pop}>
            {t('取消', 'Cancel')}
          </button>
          <button
            className="btn primary"
            disabled={
              !text.trim() || text.length > 4000 || selection.some((id) => !files.some((x) => x.id === id))
            }
            onClick={() => {
              pop()
              draft(msg?.id || d.id + '-' + d.v, text.trim(), selection)
            }}
          >
            {t('查看事项草稿', 'Preview draft')}
            <ArrowRight size={15} />
          </button>
        </>
      }
    >
      <p className="notice">
        <LockKeyhole size={16} />
        {t(
          '只把下面的文字和勾选的资料带入私人草稿。分配前不会分享给同事。',
          'Only this text and the checked files enter your private draft. Nothing is shared until assignment.',
        )}
      </p>
      <label className="form-group">
        {t('摘录', 'Excerpt')}
        <textarea data-first rows={7} value={text} maxLength={4000} onChange={(e) => set(e.target.value)} />
      </label>
      <div className="line-between">
        <small>{text.length} / 4000</small>
        <button className="link" onClick={() => set(original)}>
          {t('还原本条原文', 'Restore original')}
        </button>
      </div>
      {files.length > 0 && (
        <Section title={t('选择随附资料', 'Optional files')}>
          {files.map((f) => (
            <Toggle
              key={f.id}
              value={selection.includes(f.id)}
              onClick={() =>
                select(selection.includes(f.id) ? selection.filter((a) => a !== f.id) : [...selection, f.id])
              }
            >
              <FileIcon kind={f.type} small />
              {f.name} · v{f.v}
            </Toggle>
          ))}
        </Section>
      )}
    </Modal>
  )
}
