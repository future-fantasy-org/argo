import { useEffect, useRef } from 'react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  CircleDashed,
  Clock3,
  Hash,
  Inbox,
  LoaderCircle,
  Languages,
  X,
} from 'lucide-react'
import { useApp } from './app'
import type { FileRef, Stage, Work } from './model'
import { channel, canReadDoc, contactName, people, titles, workStage } from './model'

export function IconButton({
  label,
  className = '',
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} className={'icon-btn ' + className} {...props}>
      {children}
    </button>
  )
}
export function Avatar({ id, size = 36, online = false }: { id: string; size?: number; online?: boolean }) {
  const i = people.findIndex((p) => p.id === id)
  const { t, db } = useApp()
  const c = channel(id, db)
  return (
    <span
      aria-label={contactName(id, t, db)}
      role="img"
      className={'avatar ' + (c ? 'channel ' + c.color : i === -1 ? 'bot' : 'human')}
      style={{
        width: size,
        height: size,
        ...(i < 0 ? {} : { backgroundPosition: (i % 3) * 50 + '% ' + Math.floor(i / 3) * 50 + '%' }),
      }}
    >
      {c && <Hash size={Math.round(size * 0.53)} strokeWidth={2.35} />}
      {online && <i className="online-dot" />}
    </span>
  )
}
export function User({ id, size = 22 }: { id: string; size?: number }) {
  const { t, db } = useApp()
  return (
    <span className="person">
      <Avatar id={id} size={size} />
      {contactName(id, t, db)}
    </span>
  )
}
export function State({
  stage,
  plain = false,
}: {
  stage: Stage | 'complete' | 'completed'
  plain?: boolean
}) {
  const { t } = useApp()
  return (
    <span className={'status ' + stage + (plain ? ' plain' : '')}>
      {!plain && <i />}
      {titles(t)[stage]}
    </span>
  )
}
export function WorkState({ w }: { w: Work }) {
  const { t } = useApp()
  if (w.archived) return <span className="status archived">{t('已归档', 'Archived')}</span>
  return <State stage={workStage(w)} />
}
export const StageIcon = ({ stage, size = 17 }: { stage: Stage; size?: number }) => {
  const Icon = {
    stopped: Circle,
    canceled: X,
    declined: ArrowLeft,
    start: Circle,
    run: LoaderCircle,
    review: Clock3,
    revise: CircleDashed,
    approved: CheckCircle2,
  }[stage]
  return (
    <Icon
      size={size}
      className={'stage-icon ' + stage + (stage === 'run' ? ' spin' : '')}
      strokeWidth={2.1}
    />
  )
}
export function Count({ n, blue = false }: { n: number; blue?: boolean }) {
  return n > 0 ? <span className={'count' + (blue ? ' blue' : '')}>{n > 99 ? '99+' : n}</span> : null
}
export function FileIcon({ kind, small = false }: { kind: FileRef['type']; small?: boolean }) {
  return (
    <span className={'file-icon ' + kind + (small ? ' mini' : '')} aria-hidden>
      <span>{{ pdf: 'PDF', doc: 'W', sheet: 'X', text: 'TXT' }[kind]}</span>
    </span>
  )
}
export function FileButton({
  id,
  compact = false,
  detail = false,
  version,
}: {
  id: string
  compact?: boolean
  detail?: boolean
  version?: number
}) {
  const { db, who, t, show } = useApp()
  const doc = db.docs.find((d) => d.id === id)
  if (!doc) return null
  if (!canReadDoc(db, doc, who, version))
    return (
      <button className="btn" onClick={() => show({ type: 'file', id, v: version })}>
        {t('资料受限', 'Restricted file')}
      </button>
    )
  return (
    <button
      type="button"
      className={'file-button ' + (compact ? 'compact' : '') + (detail ? ' detailed' : '')}
      onClick={() => show({ type: 'file', id, v: version })}
    >
      <FileIcon kind={doc.type} small={compact} />
      <span className="file-info">
        <strong className="cut">{doc.name}</strong>
        {detail && (
          <small>
            v{version ?? doc.v} <span className="mid-dot">·</span>{' '}
            {doc.versions?.find((entry) => entry.v === version)?.size ?? doc.size}
          </small>
        )}
      </span>
      {!compact && !detail && <span className="version">v{version ?? doc.v}</span>}
      {detail && <ChevronRight size={15} className="muted" />}
    </button>
  )
}
export function Blank({
  title,
  sub,
  icon,
  children,
}: {
  title: string
  sub?: string
  icon?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="blank">
      <span>{icon || <Inbox size={30} />}</span>
      <strong>{title}</strong>
      {sub && <p>{sub}</p>}
      {children}
    </div>
  )
}
export function Tabs({
  labels,
  active,
  onChange,
}: {
  labels: string[]
  active: number
  onChange: (i: number) => void
}) {
  return (
    <div className="tabs">
      {labels.map((label, i) => (
        <button
          key={label}
          aria-pressed={i === active}
          onClick={() => onChange(i)}
          className={active === i ? 'active' : ''}
        >
          {label}
        </button>
      ))}
    </div>
  )
}
export function Toggle({
  value,
  onClick,
  children,
}: {
  value: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button type="button" className="toggle-line" role="checkbox" aria-checked={value} onClick={onClick}>
      <span>{value ? <Check size={13} strokeWidth={3} /> : null}</span>
      {children}
    </button>
  )
}
export function Modal({
  title,
  children,
  footer,
  onClose,
  onBack,
  wide = false,
  mini = false,
}: {
  title: string
  children: ReactNode
  footer?: ReactNode
  onClose?: () => void
  onBack?: () => void
  wide?: boolean
  mini?: boolean
}) {
  const { pop, t, changeLang, lang, modal } = useApp()
  const close = onClose || pop
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    const focus = el.querySelector<HTMLElement>('[data-first]') || el.querySelector<HTMLElement>('h2')
    focus?.focus()
    return () => {
      el.close()
    }
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={'modal' + (wide ? ' wide' : '') + (mini ? ' small' : '')}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          const r = e.currentTarget.getBoundingClientRect()
          if (e.clientX < r.left || e.clientY < r.top || e.clientX > r.right || e.clientY > r.bottom) close()
        }
      }}
    >
      <div className="dialog-head">
        {onBack && (
          <IconButton label={t('返回', 'Back')} onClick={onBack}>
            <ArrowLeft size={19} />
          </IconButton>
        )}
        <h2 tabIndex={-1} className="cut">
          {title}
        </h2>
        {['review', 'revise', 'draft', 'newSession', 'plan', 'schedule'].includes(modal?.type || '') && (
          <IconButton
            label={t('切换到 English', '切换到简体中文')}
            onClick={() => changeLang(lang === 'zh' ? 'en' : 'zh')}
          >
            <Languages size={16} />
          </IconButton>
        )}
        <IconButton label={t('关闭', 'Close')} onClick={close}>
          <X size={19} />
        </IconButton>
      </div>
      <div className="dialog-body">{children}</div>
      {footer && <div className="dialog-footer">{footer}</div>}
    </dialog>
  )
}
export function Section({
  title,
  children,
  aside,
}: {
  title: string
  children: ReactNode
  aside?: ReactNode
}) {
  return (
    <section className="section">
      <div className="section-name">
        <h3>{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  )
}
