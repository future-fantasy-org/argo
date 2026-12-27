import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from './app'
import { canReadDoc, person } from './model'
import {
  addAgentGoalDiscussion,
  approveSuperagentTicket,
  createAgentGoal,
  createSuperagentTicket,
  deleteSuperagentTicket,
  fetchAgentProfile,
  fetchArtifactContent,
  fetchPoolOverview,
  fetchSuperagentOverview,
  generateFeedAndIdeas,
  getDshBaseUrl,
  getProviderConfig,
  isDesktopHost,
  probeDshHealth,
  replySuperagentTicket,
  saveAgentMemory,
  saveAgentSoul,
  saveArtifactContent,
  saveFeedInstructions,
  saveProviderConfig,
  sendFeedFeedback,
  setDshBaseUrl,
  setFeedAdoption,
  stepDisplayLabel,
  stopSuperagentTicket,
  subscribeRunEvents,
  testProviderConfig,
  toggleFeedLike,
  updateAgentGoal,
  updateSuperagentPolicy,
} from './dshRuntime'
import type {
  AgentFeedItem,
  AgentGoalItem,
  AgentProfileState,
  DshHealth,
  SuperAgentOverview,
  SuperAgentTicket,
  TodoPlanItem,
  WorkspaceArtifact,
} from './dshRuntime'
import { download } from './Execution'
import { ArgoStarboat } from './ArgoStarboat'
import type { StarboatState } from './ArgoStarboat'
import { SuperAgentChatSidebar } from './SuperAgentChatSidebar'
import { SuperAgentComposer } from './SuperAgentComposer'
import { FirstRunSetupModal } from './FirstRunSetupModal'
import {
  artifactKey,
  createArtifactPreviewController,
  visibleArtifactContent,
} from './artifactPreview'
import type { ArtifactLoaderState } from './artifactPreview'
import { buildIsolatedArtifactHtml } from './runtimeTransport'

function stageLabel(t: (zh: string, en: string) => string, ticket: SuperAgentTicket): string {
  switch (ticket.stage) {
    case 'awaiting_review':
      return t('待验收', 'Awaiting review')
    case 'awaiting_answer':
      return t('待回答', 'Awaiting answer')
    case 'blocked':
      return t('受阻', 'Blocked')
    case 'working':
      return t('执行中', 'Working')
    case 'queued':
      return t('排队中', 'Queued')
    case 'ended':
      return ticket.outcome === 'stopped_by_person' ? t('已中止', 'Stopped') : t('已完成', 'Completed')
    default:
      return ticket.stage
  }
}

function isDeliverableArtifact(a: WorkspaceArtifact): boolean {
  return Boolean(a.isOutput) && a.name.toUpperCase() !== 'MANIFEST.MD'
}

function preferredArtifact(ticket: SuperAgentTicket): WorkspaceArtifact | undefined {
  const outputs = ticket.artifacts.filter(isDeliverableArtifact)
  return (
    outputs.find((a) => a.ext === 'md') ??
    outputs.find((a) => a.ext === 'html' || a.ext === 'htm') ??
    outputs[0]
  )
}

function renderInline(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code style="padding:1px 5px;border-radius:4px;background:var(--soft);font-size:0.9em">$1</code>')
}

function RichMarkdown({ text, compact = false }: { text: string; compact?: boolean }) {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const blocks: Array<
    | { kind: 'h'; level: number; text: string }
    | { kind: 'p'; text: string }
    | { kind: 'ul'; items: string[] }
    | { kind: 'ol'; items: string[] }
    | { kind: 'table'; headers: string[]; rows: string[][] }
    | { kind: 'code'; code: string }
  > = []

  let i = 0
  while (i < lines.length) {
    const t = lines[i].trim()
    if (!t) {
      i++
      continue
    }
    if (t.startsWith('```')) {
      i++
      const buf: string[] = []
      while (i < lines.length && !lines[i].trim().startsWith('```')) buf.push(lines[i++])
      if (i < lines.length) i++
      blocks.push({ kind: 'code', code: buf.join('\n') })
      continue
    }
    const hMatch = t.match(/^(#{1,4})\s+(.+)$/)
    if (hMatch) {
      blocks.push({ kind: 'h', level: hMatch[1].length, text: hMatch[2] })
      i++
      continue
    }
    if (t.includes('|') && i + 1 < lines.length && /^\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1].trim())) {
      const splitRow = (s: string) =>
        s
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim())
      const headers = splitRow(t)
      i += 2
      const rows: string[][] = []
      while (i < lines.length && lines[i].trim().includes('|')) {
        rows.push(splitRow(lines[i].trim()))
        i++
      }
      blocks.push({ kind: 'table', headers, rows })
      continue
    }
    if (/^[-*•·]\s+/.test(t)) {
      const items: string[] = []
      while (i < lines.length && /^[-*•·]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•·]\s+/, ''))
        i++
      }
      blocks.push({ kind: 'ul', items })
      continue
    }
    if (/^\d+\.\s+/.test(t)) {
      const items: string[] = []
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''))
        i++
      }
      blocks.push({ kind: 'ol', items })
      continue
    }
    const pBuf = [t]
    i++
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,4}\s|```|[-*•·]\s|\d+\.\s|\|)/.test(lines[i].trim())
    ) {
      pBuf.push(lines[i].trim())
      i++
    }
    blocks.push({ kind: 'p', text: pBuf.join(' ') })
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? 10 : 16, lineHeight: compact ? 1.6 : 1.75, fontSize: compact ? 13 : 14.5 }}>
      {blocks.map((b, idx) => {
        if (b.kind === 'h') {
          const size = compact ? (b.level === 1 ? 16 : 14) : b.level === 1 ? 22 : b.level === 2 ? 18 : 15.5
          return (
            <div
              key={idx}
              style={{ fontSize: size, fontWeight: 700, marginTop: compact ? 4 : 10 }}
              dangerouslySetInnerHTML={{ __html: renderInline(b.text) }}
            />
          )
        }
        if (b.kind === 'table') {
          return (
            <div key={idx} style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: compact ? 12 : 13.5 }}>
                <thead>
                  <tr>
                    {b.headers.map((h, hi) => (
                      <th
                        key={hi}
                        style={{
                          textAlign: 'left',
                          padding: '9px 10px 9px 0',
                          borderBottom: '1px solid var(--border)',
                          color: 'var(--muted)',
                          fontWeight: 600,
                        }}
                        dangerouslySetInnerHTML={{ __html: renderInline(h) }}
                      />
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {b.rows.map((r, ri) => (
                    <tr key={ri}>
                      {r.map((c, ci) => (
                        <td
                          key={ci}
                          style={{
                            padding: '10px 10px 10px 0',
                            borderBottom: '1px solid var(--line)',
                            verticalAlign: 'top',
                          }}
                          dangerouslySetInnerHTML={{ __html: renderInline(c) }}
                        />
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
        if (b.kind === 'ul') {
          return (
            <ul key={idx} style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 5 }}>
              {b.items.map((it, ii) => (
                <li key={ii} dangerouslySetInnerHTML={{ __html: renderInline(it) }} />
              ))}
            </ul>
          )
        }
        if (b.kind === 'ol') {
          return (
            <ol key={idx} style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 5 }}>
              {b.items.map((it, ii) => (
                <li key={ii} dangerouslySetInnerHTML={{ __html: renderInline(it) }} />
              ))}
            </ol>
          )
        }
        if (b.kind === 'code') {
          return (
            <pre key={idx} style={{ margin: 0, padding: 12, borderRadius: 8, background: 'var(--soft)', overflowX: 'auto', fontSize: 12 }}>
              {b.code}
            </pre>
          )
        }
        return <p key={idx} style={{ margin: 0 }} dangerouslySetInnerHTML={{ __html: renderInline(b.text) }} />
      })}
    </div>
  )
}

function CsvTable({ csv }: { csv: string }) {
  const rows = csv
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((l) => l.trim())
    .map((line) => line.split(',').map((c) => c.trim().replace(/^"|"$/g, '')))
  if (rows.length === 0) return null
  const [headers, ...body] = rows
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead>
          <tr>
            {headers.map((h, i) => (
              <th key={i} style={{ textAlign: 'left', padding: '9px 12px 9px 0', borderBottom: '1px solid var(--border)', color: 'var(--muted)' }}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((r, ri) => (
            <tr key={ri}>
              {r.map((c, ci) => (
                <td key={ci} style={{ padding: '9px 12px 9px 0', borderBottom: '1px solid var(--line)' }}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function SuperAgentPanel() {
  const { t, lang, who, space, org, db, say, show, narrow } = useApp()
  const orgId = org?.id || 'local'
  const spaceId = space?.id || 'local'
  const actorId = who || 'owner'
  const scope = useMemo(() => ({ orgId, spaceId, actorId }), [orgId, spaceId, actorId])
  const authorizedDocs = useMemo(() => db.docs.filter((f) => canReadDoc(db, f, actorId)), [db, actorId])

  const [health, setHealth] = useState<DshHealth | null>(null)
  const [overview, setOverview] = useState<SuperAgentOverview | null>(null)
  const [profile, setProfile] = useState<AgentProfileState | null>(null)
  const [endpointInput, setEndpointInput] = useState(getDshBaseUrl())
  const [llmBaseUrl, setLlmBaseUrl] = useState('https://api.deepseek.com/anthropic')
  const [llmApiKey, setLlmApiKey] = useState('')
  const [llmModel, setLlmModel] = useState('deepseek-chat')
  const [byokStatus, setByokStatus] = useState('')
  const [providerConfigured, setProviderConfigured] = useState<boolean | null>(null)
  const [firstRunDismissed, setFirstRunDismissed] = useState(false)
  const [poolSummary, setPoolSummary] = useState('')
  const [showChats, setShowChats] = useState(() => !narrow)
  const [creatingNewSideChat, setCreatingNewSideChat] = useState(false)
  const [showCanvas, setShowCanvas] = useState(false)
  const [showInspector, setShowInspector] = useState(false)
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1440,
  )
  const [inspectorTab, setInspectorTab] = useState<'activity' | 'goals' | 'approvals' | 'identity' | 'feed'>('activity')
  const [selectedActivityId, setSelectedActivityId] = useState<string | null>(null)
  const [selectedActivityStepId, setSelectedActivityStepId] = useState<string>('__end__')
  const [showNewGoalForm, setShowNewGoalForm] = useState(false)
  const [newGoalTitle, setNewGoalTitle] = useState('')
  const [newGoalDesc, setNewGoalDesc] = useState('')
  const [newGoalCat, setNewGoalCat] = useState('项目交付')
  const [newGoalDocIds, setNewGoalDocIds] = useState<string[]>([])
  const [newGoalLinkCurrentRun, setNewGoalLinkCurrentRun] = useState(false)
  const [expandedGoalId, setExpandedGoalId] = useState<string | null>(null)
  const [subGoalDrafts, setSubGoalDrafts] = useState<Record<string, string>>({})
  const [discussionDrafts, setDiscussionDrafts] = useState<Record<string, string>>({})
  const [feedInstDraft, setFeedInstDraft] = useState('')
  const [generatingFeed, setGeneratingFeed] = useState(false)
  const [feedEmptyReason, setFeedEmptyReason] = useState<string | null>(null)
  const [reviewingIdea, setReviewingIdea] = useState<{ item: AgentFeedItem; prompt: string } | null>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const [showSteps, setShowSteps] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [draftsBySession, setDraftsBySession] = useState<Record<string, string>>({})
  const [attachedDocsBySession, setAttachedDocsBySession] = useState<Record<string, string[]>>({})
  const [canvasMode, setCanvasMode] = useState<'preview' | 'edit' | 'mandate'>('preview')
  const [previewState, setPreviewState] = useState<ArtifactLoaderState>({
    activeSessionId: null,
    activePath: null,
    loaded: null,
    loadingKey: null,
    error: null,
  })
  const [editingText, setEditingText] = useState('')
  const [busy, setBusy] = useState(false)
  const unsubRef = useRef<(() => void) | null>(null)
  const userPickedArtifactRef = useRef<{ sessionId: string; path: string } | null>(null)
  const previewCtrlRef = useRef<ReturnType<typeof createArtifactPreviewController> | null>(null)
  if (!previewCtrlRef.current) {
    previewCtrlRef.current = createArtifactPreviewController(fetchArtifactContent, (next) => {
      setPreviewState(next)
      if (next.loaded) setEditingText(next.loaded.content)
    })
  }
  useEffect(() => {
    if (narrow) {
      setShowChats(false)
      setShowCanvas(false)
    }
  }, [narrow])
  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  useEffect(() => () => previewCtrlRef.current?.dispose(), [])

  const refresh = useCallback(async () => {
    const h = await probeDshHealth()
    setHealth(h)
    if (!h?.ok) return
    try {
      const [ov, prof, cfg, pool] = await Promise.all([
        fetchSuperagentOverview(spaceId),
        fetchAgentProfile(scope),
        getProviderConfig().catch(() => null),
        fetchPoolOverview(spaceId).catch(() => null),
      ])
      setOverview(ov)
      setProfile(prof)
      setFeedInstDraft(prof.feedInstructions || '')
      setSelectedId((prev) => prev || ov.tickets[0]?.id || null)
      if (cfg) {
        setLlmBaseUrl(cfg.baseUrl)
        setLlmModel(cfg.model)
        setProviderConfigured(cfg.configured)
        setByokStatus(cfg.configured ? `${cfg.protocol} · ${cfg.apiKeyMasked}` : '')
      }
      if (pool) {
        setPoolSummary(`${pool.activeCount}/${pool.maxWorkers} active · ${pool.queuedCount} queued`)
      }
    } catch {
      // ignore
    }
  }, [spaceId, scope])

  useEffect(() => {
    void refresh()
    return () => {
      unsubRef.current?.()
    }
  }, [refresh])

  const tickets = overview?.tickets ?? []
  const mainTicket =
    tickets.find((tk) => tk.chatKind === 'main' || tk.id.startsWith('MAIN-')) ?? null
  const sideTickets = tickets.filter(
    (tk) => tk.chatKind !== 'main' && !tk.id.startsWith('MAIN-'),
  )
  const selected = creatingNewSideChat
    ? null
    : (tickets.find((tk) => tk.id === selectedId) ?? mainTicket ?? tickets[0] ?? null)

  const sessionDraftKey = creatingNewSideChat ? '__new_side__' : (selected?.id ?? '__main__')
  const composer = draftsBySession[sessionDraftKey] ?? ''
  const attachedDocIds = attachedDocsBySession[sessionDraftKey] ?? []
  const setComposer = useCallback(
    (next: string) => {
      setDraftsBySession((prev) => {
        if (!next) {
          if (!(sessionDraftKey in prev)) return prev
          const copy = { ...prev }
          delete copy[sessionDraftKey]
          return copy
        }
        return { ...prev, [sessionDraftKey]: next }
      })
    },
    [sessionDraftKey],
  )
  const toggleAttachDoc = useCallback(
    (docId: string) => {
      setAttachedDocsBySession((prev) => {
        const cur = prev[sessionDraftKey] ?? []
        const next = cur.includes(docId) ? cur.filter((id) => id !== docId) : [...cur, docId]
        return { ...prev, [sessionDraftKey]: next }
      })
    },
    [sessionDraftKey],
  )
  const removeAttachDoc = useCallback(
    (docId: string) => {
      setAttachedDocsBySession((prev) => {
        const cur = prev[sessionDraftKey] ?? []
        return { ...prev, [sessionDraftKey]: cur.filter((id) => id !== docId) }
      })
    },
    [sessionDraftKey],
  )

  const openArtifact = useCallback(async (ticket: SuperAgentTicket, art: WorkspaceArtifact, userInitiated = false) => {
    if (userInitiated) {
      userPickedArtifactRef.current = { sessionId: ticket.argoSessionId, path: art.path }
    }
    await previewCtrlRef.current?.open(ticket.argoSessionId, art.path)
  }, [])

  const selectedSessionId = selected?.argoSessionId ?? null
  useEffect(() => {
    userPickedArtifactRef.current = null
    previewCtrlRef.current?.setSession(selectedSessionId)
  }, [selectedSessionId])

  useEffect(() => {
    if (!selected) return
    const pref = preferredArtifact(selected)
    if (!pref) return
    const current = previewCtrlRef.current?.getState()
    const explicit =
      userPickedArtifactRef.current?.sessionId === selected.argoSessionId
        ? selected.artifacts.find((a) => a.path === userPickedArtifactRef.current?.path)
        : undefined
    const desired = explicit ?? pref

    if (!current || current.activeSessionId !== selected.argoSessionId) {
      previewCtrlRef.current?.setSession(selected.argoSessionId)
      void openArtifact(selected, desired)
      return
    }
    // Auto-upgrade from MANIFEST.md / non-output to an output deliverable unless the user explicitly picked another file.
    const currentArt = selected.artifacts.find((a) => a.path === current.activePath)
    if (!explicit && (!currentArt || (!currentArt.isOutput && pref.isOutput))) {
      void openArtifact(selected, pref)
      return
    }
    if (!current.activePath || !currentArt) {
      void openArtifact(selected, desired)
      return
    }
    const key = artifactKey(selected.argoSessionId, current.activePath)
    if (
      current.loadingKey !== key &&
      (!current.loaded || current.loaded.sessionId !== selected.argoSessionId || current.loaded.path !== current.activePath)
    ) {
      void openArtifact(selected, currentArt)
    }
  }, [selected, openArtifact])

  const attachStream = useCallback(
    (ticketId: string, runId: string, argoSessionId?: string) => {
      unsubRef.current?.()
      unsubRef.current = subscribeRunEvents(
        runId,
        (ev) => {
          setOverview((prev) => {
            if (!prev) return prev
            const nextTickets = prev.tickets.map((tk) => {
              if (tk.id !== ticketId) return tk
              const copy = { ...tk }
              if (ev.type === 'text_delta' && typeof ev.payload.text === 'string') {
                copy.responseText = (copy.responseText || '') + ev.payload.text
              } else if (ev.type === 'todo_update' && Array.isArray(ev.payload.items)) {
                copy.planItems = ev.payload.items as TodoPlanItem[]
              } else if (ev.type === 'tool') {
                const callId = String(ev.payload.callId || '')
                const name = String(ev.payload.name || 'tool')
                const status = (ev.payload.status as 'in_progress' | 'completed' | 'denied') || 'in_progress'
                const steps = [...copy.toolSteps]
                const idx = steps.findIndex((s) => s.id === callId)
                const patch = {
                  status,
                  userLabelZh: typeof ev.payload.userLabelZh === 'string' ? ev.payload.userLabelZh : undefined,
                  userLabelEn: typeof ev.payload.userLabelEn === 'string' ? ev.payload.userLabelEn : undefined,
                  technicalDetail: typeof ev.payload.technicalDetail === 'string' ? ev.payload.technicalDetail : undefined,
                  errorMessage: typeof ev.payload.errorMessage === 'string' ? ev.payload.errorMessage : undefined,
                }
                if (idx >= 0) steps[idx] = { ...steps[idx], ...patch }
                else steps.push({ id: callId || `s-${steps.length}`, name, ...patch, inputPreview: String(ev.payload.inputPreview || ''), outputPreview: '', timestamp: ev.timestamp })
                copy.toolSteps = steps
              } else if (ev.type === 'artifacts_update' && Array.isArray(ev.payload.artifacts)) {
                copy.artifacts = ev.payload.artifacts as WorkspaceArtifact[]
              } else if (ev.type === 'completed') {
                copy.stage = 'awaiting_review'
              } else if (ev.type === 'stopped') {
                copy.stage = 'ended'
                copy.outcome = 'stopped_by_person'
              }
              return copy
            })
            return { ...prev, tickets: nextTickets }
          })
        },
        () => void refresh(),
        { argoSessionId },
      )
    },
    [refresh],
  )

  const submitPrompt = async (rawText: string) => {
    const text = rawText.trim()
    if (!text || busy) return
    setBusy(true)
    const docsPayload = authorizedDocs
      .filter((d) => attachedDocIds.includes(d.id))
      .map((d) => ({ id: d.id, name: d.name, version: d.v, body: d.body }))
    setDraftsBySession((prev) => {
      const copy = { ...prev }
      delete copy[sessionDraftKey]
      return copy
    })
    setAttachedDocsBySession((prev) => {
      const copy = { ...prev }
      delete copy[sessionDraftKey]
      return copy
    })
    try {
      if (selected && !creatingNewSideChat) {
        const res = await replySuperagentTicket(selected.id, actorId, text, docsPayload)
        await refresh()
        attachStream(selected.id, res.run.runId, selected.argoSessionId)
      } else {
        const res = await createSuperagentTicket({
          spaceId,
          actorId,
          prompt: text,
          docs: docsPayload,
          language: lang === 'en' ? 'en' : 'zh',
        })
        if (res.accepted && res.ticket) {
          setCreatingNewSideChat(false)
          setSelectedId(res.ticket.id)
          previewCtrlRef.current?.setSession(res.ticket.argoSessionId)
          setShowCanvas(false)
          await refresh()
          if (res.run) attachStream(res.ticket.id, res.run.runId, res.ticket.argoSessionId)
        } else {
          say(res.evalDecision.reason)
        }
      }
    } catch (err) {
      say(String(err))
    } finally {
      setBusy(false)
    }
  }

  const handleSend = () => submitPrompt(composer)

  if (!health?.ok) {
    return (
      <div style={{ padding: 28, maxWidth: 560, margin: '48px auto', border: '1px solid var(--line)', borderRadius: 16, background: 'var(--paper)' }}>
        <h3 style={{ marginTop: 0 }}>{t('连接本地 DSH Super-Agent 运行时', 'Connect DSH Super-Agent Runtime')}</h3>
        <p style={{ color: 'var(--muted)', fontSize: 13 }}>
          {t('运行 `cd runtime && npm start` 后点击连接，即可使用与 macOS 一致的 Muse 风格 Super-Agent 现场。', 'Run `cd runtime && npm start` and connect to launch the Muse-style Super-Agent workspace.')}
        </p>
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          <input data-testid="runtime-endpoint" value={endpointInput} onChange={(e) => setEndpointInput(e.target.value)} style={{ flex: 1, padding: '8px 12px', borderRadius: 10, border: '1px solid var(--border)' }} />
          <button data-testid="runtime-connect" className="btn primary" onClick={() => { setDshBaseUrl(endpointInput); void refresh() }}>
            {t('连接', 'Connect')}
          </button>
        </div>
        <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--line)', display: 'grid', gap: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 600 }}>{t('模型接入（仅需 Base URL + API Key）', 'Model BYOK (Base URL + API Key)')}</div>
          <input placeholder="Base URL (e.g. https://api.deepseek.com/anthropic)" value={llmBaseUrl} onChange={(e) => setLlmBaseUrl(e.target.value)} style={{ padding: '7px 10px', borderRadius: 8, border: '1px solid var(--border)' }} />
          <input type="password" placeholder="API Key (sk-...)" value={llmApiKey} onChange={(e) => setLlmApiKey(e.target.value)} style={{ padding: '7px 10px', borderRadius: 8, border: '1px solid var(--border)' }} />
          <div style={{ display: 'flex', gap: 8 }}>
            <input placeholder="Model (optional)" value={llmModel} onChange={(e) => setLlmModel(e.target.value)} style={{ flex: 1, padding: '7px 10px', borderRadius: 8, border: '1px solid var(--border)' }} />
            <button
              className="btn"
              onClick={() => {
                void (async () => {
                  try {
                    const saved = await saveProviderConfig({
                      baseUrl: llmBaseUrl,
                      ...(llmApiKey.trim() ? { apiKey: llmApiKey.trim() } : {}),
                      model: llmModel,
                    })
                    setLlmApiKey('')
                    const check = await testProviderConfig()
                    setByokStatus(check.ok ? `${check.resolvedProtocol} · ${check.latencyMs}ms · ${saved.apiKeyMasked}` : (check.error || 'Failed'))
                  } catch (err) {
                    setByokStatus(err instanceof Error ? err.message : String(err))
                  }
                })()
              }}
            >
              {t('保存并测试', 'Save & Test')}
            </button>
          </div>
          {byokStatus && <div style={{ fontSize: 12, color: 'var(--muted)' }}>{byokStatus}</div>}
          {poolSummary && <div style={{ fontSize: 12, color: 'var(--muted)' }}>Worker Pool: {poolSummary}</div>}
        </div>
      </div>
    )
  }

  const deliverableArtifacts = selected ? selected.artifacts.filter(isDeliverableArtifact) : []
  const artifactPath =
    selected && previewState.activeSessionId === selected.argoSessionId ? previewState.activePath : null
  const activeArt =
    deliverableArtifacts.find((a) => a.path === artifactPath) ??
    (selected ? preferredArtifact(selected) : undefined)
  const artifactContent = visibleArtifactContent(previewState, selected?.argoSessionId, activeArt?.path)
  const ext = (activeArt?.ext || 'md').toLowerCase()
  const isHtml = ext === 'html' || ext === 'htm'
  const isCsv = ext === 'csv'
  const policyMode = overview?.policy.acceptMode ?? 'auto'
  const slots = overview?.slots ?? { used: 0, max: 3 }
  const boatState: StarboatState =
    selected?.stage === 'working'
      ? 'working'
      : selected?.stage === 'awaiting_review' || selected?.stage === 'awaiting_answer' || selected?.stage === 'blocked' || selected?.outcome === 'stopped_by_person'
        ? 'needsAttention'
        : selected?.stage === 'ended' && selected?.outcome === 'completed'
          ? 'completed'
          : 'idle'
  const isVoyageTab = inspectorTab === 'activity' || inspectorTab === 'feed'
  const hasCanvasPane = Boolean(showCanvas && selected && deliverableArtifacts.length > 0)
  const hasInspectorPane = Boolean(showInspector && profile)
  const hasRightPane = hasCanvasPane || hasInspectorPane
  // Match macOS SuperAgentChatView: artifact preview explicitly collapses chat list;
  // Nautical Chart inspector keeps chat list when horizontal width allows.
  const effectiveShowChats = narrow
    ? showChats
    : hasCanvasPane
      ? false
      : showChats && !(hasInspectorPane && viewportWidth <= 1180)

  const openCanvasForArtifact = (ticket: SuperAgentTicket, art: WorkspaceArtifact) => {
    setShowInspector(false)
    setShowCanvas(true)
    setCanvasMode('preview')
    void openArtifact(ticket, art, true)
  }

  return (
    <div style={{ display: 'flex', height: '100%', width: '100%', boxSizing: 'border-box', overflow: 'hidden', background: 'var(--paper)', position: 'relative' }}>
      {/* 1. macOS-faithful Left Chat Column (slide-over drawer on narrow screens) */}
      {!fullscreen && effectiveShowChats && (
        narrow ? (
          <div style={{ position: 'absolute', inset: 0, zIndex: 30, display: 'flex' }}>
            <div style={{ position: 'relative', zIndex: 2, display: 'flex', height: '100%' }}>
              <SuperAgentChatSidebar
                t={t}
                mainTicket={mainTicket}
                sideTickets={sideTickets}
                selectedId={selected?.id ?? null}
                creatingNewSideChat={creatingNewSideChat}
                policyMode={policyMode}
                onSelectTicket={(id) => {
                  setCreatingNewSideChat(false)
                  setSelectedId(id)
                  setShowSteps(false)
                  setShowChats(false)
                }}
                onStartNewSideChat={() => {
                  setCreatingNewSideChat(true)
                  previewCtrlRef.current?.setSession(null)
                  setShowSteps(false)
                  setShowChats(false)
                }}
                onDeleteSideChat={(id) => {
                  void deleteSuperagentTicket(id).then(() => {
                    if (selectedId === id) setSelectedId(mainTicket?.id ?? null)
                    return refresh()
                  })
                }}
                onChangePolicy={(mode) => {
                  void updateSuperagentPolicy({ acceptMode: mode }).then(refresh)
                }}
                onToggleByok={() => { setShowChats(false); show({ type: 'settings', mode: 'runtime' }) }}
              />
            </div>
            <div style={{ flex: 1, background: 'rgba(0,0,0,0.24)' }} onClick={() => setShowChats(false)} />
          </div>
        ) : (
        <SuperAgentChatSidebar
          t={t}
          mainTicket={mainTicket}
          sideTickets={sideTickets}
          selectedId={selected?.id ?? null}
          creatingNewSideChat={creatingNewSideChat}
          policyMode={policyMode}
          onSelectTicket={(id) => {
            setCreatingNewSideChat(false)
            setSelectedId(id)
            setShowSteps(false)
            setShowCanvas(false)
            setFullscreen(false)
          }}
          onStartNewSideChat={() => {
            setCreatingNewSideChat(true)
            previewCtrlRef.current?.setSession(null)
            setShowSteps(false)
            setShowCanvas(false)
            setFullscreen(false)
          }}
          onDeleteSideChat={(id) => {
            void deleteSuperagentTicket(id).then(() => {
              if (selectedId === id) setSelectedId(mainTicket?.id ?? null)
              return refresh()
            })
          }}
          onChangePolicy={(mode) => {
            void updateSuperagentPolicy({ acceptMode: mode }).then(refresh)
          }}
          onToggleByok={() => show({ type: 'settings', mode: 'runtime' })}
        />
        )
      )}

      {/* 2. Center Calm Conversational Pane */}
      {!fullscreen && (
        <div style={{ flex: 1, minWidth: narrow ? 0 : 320, display: 'flex', flexDirection: 'column', borderRight: !narrow && hasRightPane ? '1px solid var(--line)' : 'none', position: 'relative' }}>
          {/* 52px Argo Header with Sidebar Toggle + Starboat Trigger */}
          <div style={{ height: 52, padding: '0 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--line)' }}>
            <button
              data-testid="toggle-chats"
              className="btn"
              style={{ borderRadius: 999, padding: '4px 10px', fontSize: 12 }}
              onClick={() => {
                const next = !effectiveShowChats
                setShowChats(next)
                if (next && !narrow && viewportWidth <= 1280) {
                  setShowCanvas(false)
                  setShowInspector(false)
                }
              }}
            >
              ≡ {!effectiveShowChats && !narrow ? `Chats${(overview?.counts.attention ?? 0) > 0 ? ` · ${overview?.counts.attention}` : ''}` : ''}
            </button>
            <button
              data-testid="open-voyage"
              onClick={() => {
                setShowInspector((prev) => {
                  const next = !prev
                  if (next) {
                    setShowCanvas(false)
                    setFullscreen(false)
                  }
                  return next
                })
              }}
              style={{ display: 'flex', alignItems: 'center', gap: 8, border: boatState === 'needsAttention' ? '1px solid rgba(245,158,11,0.5)' : '1px solid var(--line)', background: showInspector ? 'var(--soft)' : 'var(--surface)', borderRadius: 999, padding: '3px 12px 3px 6px', cursor: 'pointer', textAlign: 'left' }}
              title={t('打开 Argo 航海图（航程与船舱）', 'Open Argo Nautical Chart')}
            >
              <ArgoStarboat state={boatState} size={30} />
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 600, lineHeight: 1.15 }}>{profile?.name || 'Argo'}</div>
                <div style={{ fontSize: 10, color: boatState === 'needsAttention' ? '#d97706' : 'var(--muted)' }}>
                  {boatState === 'working'
                    ? t('航行处理中', 'Sailing')
                    : boatState === 'needsAttention'
                      ? (selected?.outcome === 'stopped_by_person' ? t('停泊 · 已中断', 'Docked · Interrupted') : t('停泊 · 需确认', 'Docked · Attention'))
                      : boatState === 'completed'
                        ? t('已靠岸完成', 'Completed')
                        : `${t('待机', 'Ready')} · ${slots.used}/${slots.max}`}
                </div>
              </div>
            </button>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              {narrow && (
                <button
                  data-testid="chat-new-side"
                  className="btn"
                  style={{ borderRadius: 999, padding: '4px 10px', fontSize: 12 }}
                  title={t('新建 Side chat', 'New side chat')}
                  onClick={() => {
                    setCreatingNewSideChat(true)
                    previewCtrlRef.current?.setSession(null)
                    setShowSteps(false)
                  }}
                >
                  ＋
                </button>
              )}
              {!narrow && deliverableArtifacts.length > 0 && selected && (
                <button
                  data-testid="canvas-open"
                  className="btn"
                  style={{ borderRadius: 999, padding: '4px 10px', fontSize: 11.5 }}
                  onClick={() => {
                    if (showCanvas) {
                      setShowCanvas(false)
                    } else if (activeArt) {
                      openCanvasForArtifact(selected, activeArt)
                    }
                  }}
                >
                  {t(
                    `右侧预览 (${deliverableArtifacts.length})`,
                    `Preview (${deliverableArtifacts.length})`,
                  )}
                </button>
              )}
            </div>
          </div>

          {/* Full Multi-Turn Stream Body (aligned 1:1 with macOS SuperAgentChatView) */}
          <div style={{ flex: 1, overflowY: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
            {selected && (selected.prompt || (selected.messages && selected.messages.length > 0) || selected.responseText) ? (() => {
              const history = selected.messages ?? []
              const lastAssistantId = [...history].reverse().find((m) => m.role !== 'user')?.id
              const outputArtifacts = deliverableArtifacts
              const hasStreamingTail =
                Boolean(selected.responseText) &&
                history[history.length - 1]?.text !== selected.responseText

              const renderDeliverableCard = (text: string, attachOutputs: boolean) => (
                <div style={{ borderRadius: 16, border: '1px solid var(--line)', background: 'var(--surface)', overflow: 'hidden' }}>
                  <div style={{ padding: 16 }}>
                    <RichMarkdown text={text} compact />
                  </div>
                  {attachOutputs && outputArtifacts.length > 0 && (
                    <div style={{ borderTop: '1px solid var(--line)' }}>
                      {outputArtifacts.map((art) => (
                        <button
                          key={art.path}
                          data-testid="deliverable-card"
                          onClick={() => openCanvasForArtifact(selected, art)}
                          style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', border: 'none', borderBottom: '1px solid var(--line)', background: showCanvas && artifactPath === art.path ? 'var(--soft)' : 'transparent', cursor: 'pointer', textAlign: 'left', color: 'inherit' }}
                        >
                          <span style={{ fontSize: 10, fontWeight: 700, padding: '4px 6px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--paper)' }}>
                            {(art.ext || 'DOC').toUpperCase()}
                          </span>
                          <span style={{ flex: 1, fontSize: 12.5, fontWeight: 600 }}>{art.name}</span>
                          <span style={{ fontSize: 11, color: 'var(--muted)' }}>›</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )

              return (
                <>
                  {history.length > 0 ? (
                    history.map((msg) =>
                      msg.role === 'user' ? (
                        <div
                          key={msg.id}
                          style={{ alignSelf: 'flex-end', maxWidth: '88%', padding: '9px 14px', borderRadius: 16, background: 'var(--soft)', fontSize: 13, whiteSpace: 'pre-wrap' }}
                        >
                          {msg.text}
                        </div>
                      ) : (
                        <div key={msg.id}>
                          {renderDeliverableCard(msg.text, !hasStreamingTail && msg.id === lastAssistantId)}
                        </div>
                      ),
                    )
                  ) : selected.prompt ? (
                    <div style={{ alignSelf: 'flex-end', maxWidth: '88%', padding: '9px 14px', borderRadius: 16, background: 'var(--soft)', fontSize: 13, whiteSpace: 'pre-wrap' }}>
                      {selected.prompt}
                    </div>
                  ) : null}

                  {/* Collapsible Execution Pill (Natural Language by default, opt-in Technical Details) */}
                  {(selected.toolSteps.length > 0 || selected.stage === 'working') && (
                    <>
                      <button
                        onClick={() => setShowSteps((v) => !v)}
                        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', borderRadius: 10, border: 'none', background: 'var(--soft)', fontSize: 12, color: 'var(--muted)', cursor: 'pointer' }}
                      >
                        <span>
                          {selected.stage === 'working'
                            ? (selected.toolSteps.filter((s) => s.status === 'in_progress').at(-1)
                                ? stepDisplayLabel(selected.toolSteps.filter((s) => s.status === 'in_progress').at(-1)!, lang)
                                : t('正在处理中…', 'Working…'))
                            : selected.outcome === 'stopped_by_person'
                              ? t(`已中断 · 已完成 ${selected.toolSteps.filter((s) => s.status === 'completed').length}/${selected.toolSteps.length} 项，产出 ${outputArtifacts.length} 个文件`, `Interrupted · ${selected.toolSteps.filter((s) => s.status === 'completed').length}/${selected.toolSteps.length} done`)
                              : selected.stage === 'blocked'
                                ? t(`执行未完成 · ${selected.toolSteps.filter((s) => s.status === 'completed').length}/${selected.toolSteps.length} 项完成`, `Incomplete · ${selected.toolSteps.filter((s) => s.status === 'completed').length}/${selected.toolSteps.length} done`)
                                : t(`已完成 ${selected.toolSteps.filter((s) => s.status === 'completed').length} 项处理 · 产出 ${outputArtifacts.length} 个文件`, `Completed ${selected.toolSteps.filter((s) => s.status === 'completed').length} steps · ${outputArtifacts.length} outputs`)}
                        </span>
                        <span>{showSteps ? '▴' : '▾'}</span>
                      </button>
                      {showSteps && (
                        <div style={{ padding: 10, borderRadius: 10, border: '1px solid var(--line)', fontSize: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                          {selected.toolSteps.map((s) => (
                            <div key={s.id} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, color: s.status === 'denied' ? '#dc2626' : 'inherit' }}>
                                <span>{s.status === 'completed' ? '✓' : s.status === 'denied' ? '✕' : '⋯'} {stepDisplayLabel(s, lang)}</span>
                              </div>
                              {s.errorMessage && (
                                <div style={{ fontSize: 11, color: '#dc2626', paddingLeft: 16 }}>{s.errorMessage}</div>
                              )}
                              <details style={{ paddingLeft: 16, fontSize: 11, color: 'var(--muted)' }}>
                                <summary style={{ cursor: 'pointer' }}>{t('技术详情', 'Technical details')}</summary>
                                <pre style={{ margin: '4px 0 0', padding: 6, borderRadius: 6, background: 'var(--soft)', whiteSpace: 'pre-wrap', fontSize: 10.5 }}>
                                  {s.technicalDetail || `${s.name}\n${s.inputPreview}`}
                                </pre>
                              </details>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}

                  {/* Live streaming response not yet committed into selected.messages */}
                  {hasStreamingTail && renderDeliverableCard(selected.responseText, true)}

                  {selected.errorDetail && (
                    <div style={{ padding: 10, borderRadius: 10, background: 'rgba(220,38,38,0.08)', color: '#dc2626', fontSize: 12 }}>
                      {selected.errorDetail}
                    </div>
                  )}

                  {/* Stacked Action Pills */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
                    {selected.stage === 'working' && (
                      <button className="btn" style={{ borderRadius: 10 }} onClick={() => void stopSuperagentTicket(selected.id).then(refresh)}>
                        {t('停止当前 Worker', 'Stop Worker')}
                      </button>
                    )}
                    {selected.stage === 'awaiting_review' && (
                      <button
                        data-testid="chat-signoff"
                        className="btn"
                        style={{ borderRadius: 10 }}
                        onClick={() => {
                          void approveSuperagentTicket(selected.id)
                            .then(() => refresh())
                            .catch((err) => {
                              say(err instanceof Error ? err.message : String(err))
                              return refresh()
                            })
                        }}
                      >
                        ✓ {t('签收完成本次交付', 'Approve & Complete')}
                      </button>
                    )}
                    {selected.stage === 'ended' && selected.outcome === 'completed' && (
                      <span data-testid="chat-approved" style={{ fontSize: 12, color: '#059669', fontWeight: 500 }}>
                        ✓ {t('已签收', 'Approved')}
                      </span>
                    )}
                  </div>
                </>
              )
            })() : narrow ? (
              <div style={{ margin: 'auto', width: '100%', maxWidth: 420, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, padding: '16px 4px' }}>
                <ArgoStarboat state={boatState} size={64} />
                <div style={{ fontSize: 13.5, lineHeight: 1.5, color: 'var(--muted)', textAlign: 'center', padding: '0 8px' }}>
                  {t('直接说出目标，Argo 会基于授权资料推进并产出可审阅文稿', 'Share a goal — Argo works from authorized sources and delivers reviewable outputs')}
                </div>
                <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <button
                    type="button"
                    data-testid="starter-goals"
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      gap: 4,
                      textAlign: 'left',
                      whiteSpace: 'normal',
                      wordBreak: 'break-word',
                      padding: '12px 14px',
                      borderRadius: 14,
                      border: '1px solid var(--line)',
                      background: 'var(--surface)',
                      color: 'inherit',
                      cursor: 'pointer',
                    }}
                    onClick={() => { setInspectorTab('goals'); setShowInspector(true) }}
                  >
                    <div data-testid="starter-title" style={{ fontWeight: 600, fontSize: 14, lineHeight: 1.35, width: '100%' }}>
                      {t('查看与管理空间目标（Goals）', 'Open workspace Goals')}
                    </div>
                    <div data-testid="starter-sub" style={{ fontSize: 12, lineHeight: 1.4, color: 'var(--muted)', width: '100%' }}>
                      {t('直接关联运行与授权资料，无需先建事项', 'Link runs & docs directly')}
                    </div>
                  </button>
                  <button
                    type="button"
                    data-testid="starter-ideas"
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      gap: 4,
                      textAlign: 'left',
                      whiteSpace: 'normal',
                      wordBreak: 'break-word',
                      padding: '12px 14px',
                      borderRadius: 14,
                      border: '1px solid var(--line)',
                      background: 'var(--surface)',
                      color: 'inherit',
                      cursor: 'pointer',
                    }}
                    onClick={() => { setInspectorTab('feed'); setShowInspector(true) }}
                  >
                    <div data-testid="starter-title" style={{ fontWeight: 600, fontSize: 14, lineHeight: 1.35, width: '100%' }}>
                      {t('查看有来源的企业建议（Ideas）', 'Review sourced Ideas')}
                    </div>
                    <div data-testid="starter-sub" style={{ fontSize: 12, lineHeight: 1.4, color: 'var(--muted)', width: '100%' }}>
                      {t('采纳前先审阅草稿，零自动执行', 'Review draft before running')}
                    </div>
                  </button>
                </div>
              </div>
            ) : (
              <div
                data-testid="chat-empty-state"
                style={{
                  width: '100%',
                  maxWidth: 640,
                  margin: '32px auto auto',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  gap: 10,
                  padding: '0 8px',
                }}
              >
                <div style={{ fontSize: 17, fontWeight: 600, color: 'var(--ink)' }}>
                  {creatingNewSideChat
                    ? t('新建一个并行的 Side chat', 'Start a parallel Side chat')
                    : t('这里是你的 Main chat', 'Welcome to Main chat')}
                </div>
                <div style={{ fontSize: 13, lineHeight: 1.6, color: 'var(--muted)' }}>
                  {t(
                    '直接发消息即可驱动真实 DSH Super-Agent；点击顶部星舟可随时查看活动轨迹、企业建议、审批记录或编辑 SOUL / MEMORY。',
                    'Send a message to run real DSH Super-Agent. Click the top Starboat button to open Activity, Ideas, Approvals, and SOUL / MEMORY.',
                  )}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8, marginTop: 6 }}>
                  <button
                    type="button"
                    data-testid="chat-suggestion-1"
                    onClick={() =>
                      void submitPrompt(
                        t(
                          '整理当前项目本周进展，在 output/ 中生成 Markdown 风险周报和交互 HTML 看板。',
                          'Summarize project progress and build a Markdown report and interactive HTML dashboard in output/.',
                        ),
                      )
                    }
                    style={{
                      padding: '9px 14px',
                      borderRadius: 12,
                      border: '1px dashed var(--border)',
                      background: 'var(--surface)',
                      color: 'var(--ink)',
                      fontSize: 13,
                      fontWeight: 500,
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    {t('整理项目本周进展并生成交互 HTML 看板', 'Summarize project progress & build HTML dashboard')}
                  </button>
                  <button
                    type="button"
                    data-testid="chat-suggestion-2"
                    onClick={() =>
                      void submitPrompt(
                        t(
                          '梳理当前工作区中的待办与风险项，并在 output/ 中生成结构化进度说明。',
                          'Review open tasks and risks in this workspace and write a structured status note in output/.',
                        ),
                      )
                    }
                    style={{
                      padding: '9px 14px',
                      borderRadius: 12,
                      border: '1px dashed var(--border)',
                      background: 'var(--surface)',
                      color: 'var(--ink)',
                      fontSize: 13,
                      fontWeight: 500,
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    {t('梳理工作区待办与风险并生成进度说明', 'Review workspace tasks & draft status note')}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Floating + Message Pill Composer */}
          <SuperAgentComposer
            t={t}
            value={composer}
            attachedDocIds={attachedDocIds}
            availableDocs={authorizedDocs}
            busy={busy}
            isWorking={selected?.stage === 'working'}
            narrow={narrow}
            onChange={setComposer}
            onSend={() => void handleSend()}
            onStop={() => {
              if (selected) void stopSuperagentTicket(selected.id).then(refresh)
            }}
            onStartNewSideChat={() => {
              setCreatingNewSideChat(true)
              setSelectedId(null)
              previewCtrlRef.current?.setSession(null)
              setShowCanvas(false)
              setFullscreen(false)
            }}
            onToggleAttachDoc={toggleAttachDoc}
            onRemoveAttachDoc={removeAttachDoc}
          />
        </div>
      )}

      {/* Right Argo "航海图" (Nautical Chart) Drawer */}
      {showInspector && profile && (
        <div style={{ width: selectedActivityId ? 560 : 390, borderLeft: '1px solid var(--line)', display: 'flex', flexDirection: 'column', background: 'var(--paper)' }}>
          <div style={{ padding: '10px 14px', borderBottom: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <ArgoStarboat state={boatState} size={42} />
                <div>
                  <strong style={{ fontSize: 14 }}>{profile.name} · {t('航海图', 'Nautical Chart')}</strong>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                    {t('当前航线：', 'Route: ')}{selected?.title || 'Main chat'} · {selected ? stageLabel(t, selected) : t('待命', 'Ready')}
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--muted)', marginTop: 2 }}>
                    {t('本地空间（无服务端鉴权）', 'Local workspace (no server auth)')} · {org?.name || orgId} / {space?.name || spaceId} · {person(actorId)?.name || actorId}
                  </div>
                </div>
              </div>
              <button style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontSize: 15, color: 'var(--muted)' }} onClick={() => { setSelectedActivityId(null); setShowInspector(false) }}>×</button>
            </div>

            {/* Primary Dual Section Switcher: 航程 · 进度与结果 | 船舱 · 目标、记忆、审批 */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              <button
                onClick={() => { if (!isVoyageTab) setInspectorTab('activity'); setSelectedActivityId(null) }}
                style={{ textAlign: 'left', padding: '7px 10px', borderRadius: 10, border: '1px solid var(--line)', cursor: 'pointer', background: isVoyageTab ? '#10263D' : 'var(--soft)', color: isVoyageTab ? '#F8FAFC' : 'inherit' }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>{t('航程', 'Voyage')}</div>
                <div style={{ fontSize: 10.5, color: isVoyageTab ? '#7CD9ED' : 'var(--muted)' }}>{t('进度与建议', 'Progress & Ideas')}</div>
              </button>
              <button
                onClick={() => { if (isVoyageTab) setInspectorTab('goals'); setSelectedActivityId(null) }}
                style={{ textAlign: 'left', padding: '7px 10px', borderRadius: 10, border: '1px solid var(--line)', cursor: 'pointer', background: !isVoyageTab ? '#10263D' : 'var(--soft)', color: !isVoyageTab ? '#F8FAFC' : 'inherit' }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>{t('船舱', 'Cabin')}</div>
                <div style={{ fontSize: 10.5, color: !isVoyageTab ? '#7CD9ED' : 'var(--muted)' }}>{t('目标、记忆、审批', 'Goals, Memory, Approvals')}</div>
              </button>
            </div>

            {/* Secondary Clear Text Sub-Entries */}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {(isVoyageTab
                ? ([['activity', t('活动记录', 'Activity')], ['feed', t('企业建议', 'Ideas')]] as const)
                : ([['goals', t('目标', 'Goals')], ['approvals', t('审批', 'Approvals')], ['identity', t('身份与记忆', 'Identity')]] as const)
              ).map(([tab, label]) => (
                <button
                  key={tab}
                  style={{
                    padding: '4px 10px',
                    fontSize: 11.5,
                    borderRadius: 999,
                    border: inspectorTab === tab ? '1px solid rgba(124,217,237,0.8)' : '1px solid transparent',
                    background: inspectorTab === tab ? 'rgba(124,217,237,0.22)' : 'var(--soft)',
                    color: inspectorTab === tab ? '#10263D' : 'var(--muted)',
                    fontWeight: inspectorTab === tab ? 600 : 500,
                    cursor: 'pointer',
                  }}
                  onClick={() => { setInspectorTab(tab); setSelectedActivityId(null) }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ flex: 1, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
            {inspectorTab === 'activity' && (
              selectedActivityId ? (() => {
                const act = profile.activities.find((a) => a.id === selectedActivityId)
                const tk = act?.chatId ? tickets.find((x) => x.id === act.chatId) : undefined
                const steps = tk?.toolSteps ?? []
                const isInt = act?.status === 'interrupted' || tk?.outcome === 'stopped_by_person'
                const isFail = act?.status === 'failed' || tk?.stage === 'blocked'
                const endLabel = isInt ? t('已中断 (Interrupted)', 'Interrupted') : isFail ? t('未完成 (Failed)', 'Failed') : t('已完成 (Completed)', 'Completed')
                const selStep = steps.find((s) => s.id === selectedActivityStepId)
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <button className="btn" style={{ alignSelf: 'flex-start', fontSize: 11 }} onClick={() => setSelectedActivityId(null)}>← Activity</button>
                    <div style={{ display: 'grid', gridTemplateColumns: '200px 1fr', gap: 12 }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, borderRight: '1px solid var(--line)', paddingRight: 10 }}>
                        <button className={selectedActivityStepId === '__start__' ? 'btn primary' : 'btn'} style={{ textAlign: 'left', fontSize: 11.5 }} onClick={() => setSelectedActivityStepId('__start__')}>● {t('已开始 (Started)', 'Started')}</button>
                        {steps.map((s) => (
                          <button key={s.id} className={selectedActivityStepId === s.id ? 'btn primary' : 'btn'} style={{ textAlign: 'left', fontSize: 11.5 }} onClick={() => setSelectedActivityStepId(s.id)}>
                            {s.status === 'completed' ? '✓' : s.status === 'denied' ? '✕' : '⋯'} {stepDisplayLabel(s, lang)}
                          </button>
                        ))}
                        <button className={selectedActivityStepId === '__end__' ? 'btn primary' : 'btn'} style={{ textAlign: 'left', fontSize: 11.5 }} onClick={() => setSelectedActivityStepId('__end__')}>● {endLabel}</button>
                      </div>
                      <div style={{ fontSize: 12.5 }}>
                        {selectedActivityStepId === '__start__' ? (
                          <div><strong>{t('任务目标', 'Started')}</strong><p>{tk?.prompt || act?.title}</p></div>
                        ) : selectedActivityStepId === '__end__' ? (
                          <div>
                            <strong>{endLabel}</strong>
                            {tk?.responseText ? <RichMarkdown text={tk.responseText} compact /> : <p>{act?.subtitle}</p>}
                          </div>
                        ) : selStep ? (
                          <div>
                            <strong>{stepDisplayLabel(selStep, lang)}</strong>
                            {selStep.errorMessage && <p style={{ color: '#dc2626' }}>{selStep.errorMessage}</p>}
                            <details style={{ marginTop: 8, fontSize: 11, color: 'var(--muted)' }}>
                              <summary style={{ cursor: 'pointer' }}>{t('技术详情', 'Technical details')}</summary>
                              <pre style={{ whiteSpace: 'pre-wrap', padding: 8, background: 'var(--soft)', borderRadius: 6 }}>{selStep.technicalDetail || selStep.name}</pre>
                            </details>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </div>
                )
              })() : (
                <>
                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>{t('计划任务', 'Scheduled tasks')} ({profile.scheduledTasks.length})</div>
                  {profile.scheduledTasks.map((st) => (
                    <div key={st.id} style={{ padding: 9, borderRadius: 9, border: '1px solid var(--line)', fontSize: 12 }}>
                      <div style={{ fontWeight: 600 }}>{st.title}</div>
                      <div style={{ color: 'var(--muted)', fontSize: 11 }}>{st.scheduleLabel} · {st.cadence}</div>
                    </div>
                  ))}
                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)', marginTop: 6 }}>Today</div>
                  {profile.activities.length === 0 ? (
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>{t('当前空间尚无执行记录。', 'No activity in this space yet.')}</div>
                  ) : profile.activities.map((a) => (
                    <button key={a.id} onClick={() => { setSelectedActivityId(a.id); setSelectedActivityStepId('__end__') }} style={{ textAlign: 'left', padding: 9, borderRadius: 9, border: '1px solid var(--line)', background: 'var(--surface)', cursor: 'pointer' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                        <span style={{ fontWeight: 600, fontSize: 12.5 }}>{a.title}</span>
                        {(a.ticketId || a.chatId) && <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>{a.ticketId || a.chatId}</span>}
                      </div>
                      <div style={{ fontSize: 11.5, color: a.status === 'interrupted' ? '#d97706' : a.status === 'failed' ? '#dc2626' : 'var(--muted)' }}>
                        {a.subtitle}{a.outcome ? ` · ${a.outcome}` : ''}
                      </div>
                    </button>
                  ))}
                </>
              )
            )}

            {inspectorTab === 'goals' && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ fontSize: 12, fontWeight: 600 }}>
                    {t('空间目标', 'Workspace goals')} ({(profile.goals ?? []).length})
                  </div>
                  <button className="btn primary" style={{ fontSize: 11 }} onClick={() => setShowNewGoalForm((v) => !v)}>
                    {showNewGoalForm ? t('收起', 'Close') : `+ ${t('新建目标', 'New goal')}`}
                  </button>
                </div>

                {showNewGoalForm && (
                  <div style={{ padding: 10, borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface)', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12 }}>
                    <input value={newGoalTitle} onChange={(e) => setNewGoalTitle(e.target.value)} placeholder={t('目标标题（表达期望结果）…', 'Goal title (desired outcome)…')} style={{ padding: '6px 8px', borderRadius: 8, border: '1px solid var(--border)', fontSize: 12 }} />
                    <textarea value={newGoalDesc} onChange={(e) => setNewGoalDesc(e.target.value)} rows={2} placeholder={t('目标说明与衡量口径…', 'Goal description & success criteria…')} style={{ padding: '6px 8px', borderRadius: 8, border: '1px solid var(--border)', fontSize: 12 }} />
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input value={newGoalCat} onChange={(e) => setNewGoalCat(e.target.value)} placeholder={t('分类', 'Category')} style={{ flex: 1, padding: '6px 8px', borderRadius: 8, border: '1px solid var(--border)', fontSize: 12 }} />
                      {selected && (
                        <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--muted)' }}>
                          <input type="checkbox" checked={newGoalLinkCurrentRun} onChange={(e) => setNewGoalLinkCurrentRun(e.target.checked)} />
                          {t('关联当前运行', 'Link current run')}
                        </label>
                      )}
                    </div>
                    {authorizedDocs.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>{t('关联已授权资料（仅当前用户可读）', 'Link authorized docs')}</div>
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          {authorizedDocs.map((doc) => {
                            const picked = newGoalDocIds.includes(doc.id)
                            return (
                              <button
                                key={doc.id}
                                type="button"
                                onClick={() => setNewGoalDocIds((prev) => (picked ? prev.filter((x) => x !== doc.id) : [...prev, doc.id]))}
                                style={{
                                  fontSize: 11,
                                  padding: '3px 8px',
                                  borderRadius: 999,
                                  border: picked ? '1px solid var(--accent, #2563eb)' : '1px solid var(--line)',
                                  background: picked ? 'rgba(37,99,235,0.12)' : 'var(--paper)',
                                  cursor: 'pointer',
                                }}
                              >
                                {picked ? '✓ ' : ''}{doc.name} v{doc.v}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                      <button className="btn" style={{ fontSize: 11 }} onClick={() => { setShowNewGoalForm(false); setNewGoalDocIds([]) }}>{t('取消', 'Cancel')}</button>
                      <button
                        className="btn primary"
                        style={{ fontSize: 11 }}
                        disabled={!newGoalTitle.trim()}
                        onClick={async () => {
                          const linkedDocs = authorizedDocs
                            .filter((d) => newGoalDocIds.includes(d.id))
                            .map((d) => ({ name: `${d.name} v${d.v}`, path: d.id, status: 'ACTIVE' as const, version: d.v }))
                          const linkedRunIds = newGoalLinkCurrentRun && selected ? [selected.id] : []
                          const linkedArtifacts =
                            newGoalLinkCurrentRun && selected
                              ? selected.artifacts
                                  .filter((a) => a.isOutput)
                                  .slice(0, 3)
                                  .map((a) => ({ ticketId: selected.id, name: a.name, path: a.path }))
                              : []
                          await createAgentGoal({
                            title: newGoalTitle,
                            description: newGoalDesc,
                            category: newGoalCat,
                            orgId,
                            spaceId,
                            ownerId: who,
                            linkedDocs,
                            linkedRunIds,
                            linkedArtifacts,
                          })
                          setNewGoalTitle('')
                          setNewGoalDesc('')
                          setNewGoalDocIds([])
                          setNewGoalLinkCurrentRun(false)
                          setShowNewGoalForm(false)
                          await refresh()
                        }}
                      >
                        {t('创建目标', 'Create goal')}
                      </button>
                    </div>
                  </div>
                )}

                {(profile.goals ?? []).length === 0 ? (
                  <div style={{ padding: 12, borderRadius: 10, border: '1px dashed var(--line)', fontSize: 12, color: 'var(--muted)' }}>
                    {t('当前工作空间尚无目标。目标表达期望结果，可直接关联 Agent 运行、产物和授权资料（无需先建事项）。', 'No goals in this workspace yet. Goals track outcomes and link directly to runs, artifacts, and authorized docs.')}
                  </div>
                ) : (profile.goals ?? []).map((g: AgentGoalItem) => {
                  const isOpen = expandedGoalId === g.id
                  const visibleDocs = (g.linkedDocs ?? []).filter((d) => {
                    const matched = db.docs.find((x) => x.id === d.path)
                    return matched ? canReadDoc(db, matched, who, d.version) : true
                  })
                  const hiddenDocCount = (g.linkedDocs ?? []).length - visibleDocs.length
                  const subGoals = g.subGoals ?? []
                  const discussions = g.discussions ?? []
                  const linkedRunIds = g.linkedRunIds ?? []
                  return (
                    <div key={g.id} style={{ padding: 10, borderRadius: 10, border: '1px solid var(--line)', background: 'var(--surface)', fontSize: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <button
                        onClick={() => setExpandedGoalId(isOpen ? null : g.id)}
                        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', textAlign: 'left', width: '100%' }}
                      >
                        <div>
                          <div style={{ fontWeight: 600 }}>
                            {g.status === 'completed' ? '✓ ' : g.status === 'paused' ? '⏸ ' : '◎ '}
                            {g.title}
                          </div>
                          <div style={{ fontSize: 10.5, color: 'var(--muted)', marginTop: 2 }}>
                            {g.category} · {g.status} · {t('负责人', 'Owner')}: {g.ownerId ? (person(g.ownerId)?.name || g.ownerId) : '—'} · {visibleDocs.length} {t('资料', 'docs')} · {linkedRunIds.length} {t('运行', 'runs')}
                          </div>
                        </div>
                        <span style={{ color: 'var(--muted)', fontSize: 11 }}>{isOpen ? '▴' : '▾'}</span>
                      </button>

                      {isOpen && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 6, borderTop: '1px solid var(--line)' }}>
                          {g.description && <div style={{ color: 'var(--muted)' }}>{g.description}</div>}

                          {visibleDocs.length > 0 && (
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              {visibleDocs.map((d) => (
                                <span key={d.path} style={{ fontSize: 11, padding: '2px 7px', borderRadius: 999, border: '1px solid var(--line)', background: 'var(--paper)' }}>
                                  {d.name} · <strong>{d.status}</strong>
                                </span>
                              ))}
                            </div>
                          )}
                          {hiddenDocCount > 0 && (
                            <div style={{ fontSize: 11, color: '#d97706' }}>
                              {t(`已隐藏 ${hiddenDocCount} 份当前用户无权访问的关联资料`, `${hiddenDocCount} restricted doc(s) hidden`)}
                            </div>
                          )}

                          {/* Linked Agent Runs (direct link, no Work Item required) */}
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--muted)' }}>{t('关联 Agent 运行与产物', 'Linked runs & artifacts')}</span>
                              {selected && !linkedRunIds.includes(selected.id) && (
                                <button
                                  className="btn"
                                  style={{ fontSize: 10.5, padding: '2px 7px' }}
                                  onClick={async () => {
                                    await updateAgentGoal(g.id, { linkedRunIds: [...linkedRunIds, selected.id] }, scope)
                                    await refresh()
                                  }}
                                >
                                  + {t('关联当前运行', 'Link current run')}
                                </button>
                              )}
                            </div>
                            {linkedRunIds.length > 0 && (
                              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                                {linkedRunIds.map((rid) => {
                                  const matchedTk = tickets.find((tk) => tk.id === rid)
                                  return (
                                    <button
                                      key={rid}
                                      className="btn"
                                      style={{ fontSize: 10.5, padding: '2px 7px' }}
                                      onClick={() => { setSelectedId(rid); setShowInspector(false) }}
                                    >
                                      ↗ {matchedTk ? matchedTk.title : rid}
                                    </button>
                                  )
                                })}
                              </div>
                            )}
                          </div>

                          {/* Sub-goals */}
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--muted)' }}>{t('子目标', 'Sub-goals')} ({subGoals.filter((s) => s.done).length}/{subGoals.length})</div>
                            {subGoals.map((sg) => (
                              <label key={sg.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
                                <input
                                  type="checkbox"
                                  checked={sg.done}
                                  onChange={async () => {
                                    const next = subGoals.map((x) => (x.id === sg.id ? { ...x, done: !x.done, updatedAt: new Date().toISOString() } : x))
                                    await updateAgentGoal(g.id, { subGoals: next }, scope)
                                    await refresh()
                                  }}
                                />
                                <span style={{ textDecoration: sg.done ? 'line-through' : 'none', color: sg.done ? 'var(--muted)' : 'inherit' }}>{sg.title}</span>
                              </label>
                            ))}
                            <div style={{ display: 'flex', gap: 4 }}>
                              <input
                                value={subGoalDrafts[g.id] || ''}
                                onChange={(e) => setSubGoalDrafts((prev) => ({ ...prev, [g.id]: e.target.value }))}
                                placeholder={t('添加子目标…', 'Add sub-goal…')}
                                style={{ flex: 1, padding: '4px 7px', borderRadius: 6, border: '1px solid var(--border)', fontSize: 11.5 }}
                              />
                              <button
                                className="btn"
                                style={{ fontSize: 11 }}
                                onClick={async () => {
                                  const txt = (subGoalDrafts[g.id] || '').trim()
                                  if (!txt) return
                                  const next = [...subGoals, { id: `sg-${Date.now().toString(36)}`, title: txt, done: false, updatedAt: new Date().toISOString() }]
                                  await updateAgentGoal(g.id, { subGoals: next }, scope)
                                  setSubGoalDrafts((prev) => ({ ...prev, [g.id]: '' }))
                                  await refresh()
                                }}
                              >
                                +
                              </button>
                            </div>
                          </div>

                          {/* Goal Discussions */}
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--muted)' }}>{t('讨论记录', 'Discussion')} ({discussions.length})</div>
                            {discussions.map((d) => (
                              <div key={d.id} style={{ padding: '5px 7px', borderRadius: 6, background: 'var(--paper)', fontSize: 11 }}>
                                <strong>{person(d.actorId)?.name || d.actorId}</strong>: {d.text}
                              </div>
                            ))}
                            <div style={{ display: 'flex', gap: 4 }}>
                              <input
                                value={discussionDrafts[g.id] || ''}
                                onChange={(e) => setDiscussionDrafts((prev) => ({ ...prev, [g.id]: e.target.value }))}
                                placeholder={t('补充讨论或对齐结论…', 'Add a comment…')}
                                style={{ flex: 1, padding: '4px 7px', borderRadius: 6, border: '1px solid var(--border)', fontSize: 11.5 }}
                              />
                              <button
                                className="btn"
                                style={{ fontSize: 11 }}
                                onClick={async () => {
                                  const txt = (discussionDrafts[g.id] || '').trim()
                                  if (!txt) return
                                  await addAgentGoalDiscussion(g.id, who, txt, scope)
                                  setDiscussionDrafts((prev) => ({ ...prev, [g.id]: '' }))
                                  await refresh()
                                }}
                              >
                                {t('发送', 'Post')}
                              </button>
                            </div>
                          </div>

                          {/* Lifecycle actions */}
                          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                            {g.status === 'active' && (
                              <button className="btn" style={{ fontSize: 11 }} onClick={async () => { await updateAgentGoal(g.id, { status: 'paused' }, scope); await refresh() }}>
                                {t('暂停', 'Pause')}
                              </button>
                            )}
                            <button
                              className="btn primary"
                              style={{ fontSize: 11 }}
                              onClick={async () => {
                                await updateAgentGoal(g.id, { status: g.status === 'completed' ? 'active' : 'completed' }, scope)
                                await refresh()
                              }}
                            >
                              {g.status === 'completed' ? t('重新激活', 'Reopen') : t('标记完成', 'Complete')}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </>
            )}

            {inspectorTab === 'approvals' && (
              profile.approvals.length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>{t('当前空间尚无工具审批或执行放行记录。', 'No approval records in this space yet.')}</div>
              ) : profile.approvals.map((ap) => (
                <div key={ap.id} style={{ padding: 10, borderRadius: 10, border: ap.scope === 'denied' ? '1px solid #ef4444' : '1px solid var(--line)', background: 'var(--surface)', fontSize: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                    <div style={{ fontWeight: 600, color: ap.scope === 'denied' ? '#dc2626' : 'inherit' }}>{ap.action && ap.target ? `${ap.action} · ${ap.target}` : ap.title}</div>
                    {ap.ticketId && <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>{ap.ticketId}</span>}
                  </div>
                  <div style={{ color: 'var(--muted)', marginTop: 3 }}>{ap.purpose || ap.detail}</div>
                  <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>{ap.scope}{ap.actorId ? ` · ${person(ap.actorId)?.name || ap.actorId}` : ''}</div>
                  {ap.technicalDetail && (
                    <details style={{ marginTop: 6, fontSize: 11 }}>
                      <summary style={{ cursor: 'pointer', color: 'var(--muted)' }}>{t('技术详情', 'Technical details')}</summary>
                      <pre style={{ whiteSpace: 'pre-wrap', padding: 6, background: 'var(--soft)', borderRadius: 6 }}>{ap.technicalDetail}</pre>
                    </details>
                  )}
                </div>
              ))
            )}

            {inspectorTab === 'identity' && (
              <>
                <div style={{ fontSize: 11, color: 'var(--muted)', padding: '6px 8px', borderRadius: 8, background: 'var(--soft)' }}>
                  {t('组织/空间规范按空间隔离；个人记忆仅限当前用户私有，不会自动汇总到动态与建议中。', 'Org/space norm is scoped per space; personal memory is private to the current user and never auto-aggregated into Feed/Ideas.')}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <button onClick={async () => { const next = window.prompt('Edit Org/Space SOUL', profile.soul.content); if (next !== null) { await saveAgentSoul(next, scope); await refresh(); say(t('已保存组织/空间规范', 'Saved space norm')) } }} style={{ height: 110, borderRadius: 14, border: 'none', padding: 12, textAlign: 'left', color: '#fff', cursor: 'pointer', background: 'linear-gradient(135deg,#d7263d,#6b0f1a)' }}>
                    <div style={{ fontWeight: 700 }}>{t('组织/空间规范', 'ORG / SPACE SOUL')}</div>
                    <div style={{ fontSize: 10, opacity: 0.85, marginTop: 4 }}>{org?.name || orgId} / {space?.name || spaceId}</div>
                  </button>
                  <button onClick={async () => { const next = window.prompt('Edit Personal MEMORY', profile.memory.content); if (next !== null) { await saveAgentMemory(next, scope); await refresh(); say(t('已保存个人私有记忆', 'Saved personal memory')) } }} style={{ height: 110, borderRadius: 14, border: 'none', padding: 12, textAlign: 'left', color: '#fff', cursor: 'pointer', background: 'linear-gradient(135deg,#2f52e0,#1e3a8a)' }}>
                    <div style={{ fontWeight: 700 }}>{t('个人私有记忆', 'PERSONAL MEMORY')}</div>
                    <div style={{ fontSize: 10, opacity: 0.85, marginTop: 4 }}>{person(who)?.name || who} · {t('仅本人可见', 'Private')}</div>
                  </button>
                </div>
                <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--muted)' }}>{t('当前空间规范', 'Current space norm')}</div>
                <pre style={{ whiteSpace: 'pre-wrap', fontSize: 11.5, padding: 10, borderRadius: 8, background: 'var(--soft)', margin: 0 }}>{profile.soul.content}</pre>
                <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--muted)' }}>{t('当前个人记忆（私有）', 'Current personal memory (private)')}</div>
                <pre style={{ whiteSpace: 'pre-wrap', fontSize: 11.5, padding: 10, borderRadius: 8, background: 'var(--soft)', margin: 0 }}>{profile.memory.content || t('（当前用户尚无个人记忆）', '(Empty personal memory)')}</pre>
              </>
            )}

            {inspectorTab === 'feed' && (
              <>
                <div style={{ fontSize: 12, fontWeight: 600 }}>{t('建议生成指令（作用于当前空间与本人）', 'Ideas instructions')}</div>
                <textarea value={feedInstDraft} onChange={(e) => setFeedInstDraft(e.target.value)} rows={3} placeholder={t('填写希望重点关注的主题、风险口径或输出偏好…', 'Instructions for future Ideas…')} style={{ width: '100%', padding: 8, borderRadius: 8, border: '1px solid var(--border)', fontSize: 12, boxSizing: 'border-box' }} />
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn" style={{ fontSize: 11.5 }} onClick={async () => { await saveFeedInstructions(feedInstDraft, scope); say(t('已保存建议生成指令', 'Saved')) }}>{t('保存指令', 'Save')}</button>
                  <button
                    className="btn primary"
                    style={{ fontSize: 11.5 }}
                    disabled={generatingFeed}
                    onClick={async () => {
                      setGeneratingFeed(true)
                      setFeedEmptyReason(null)
                      try {
                        const docsPayload = authorizedDocs.map((d) => ({ id: d.id, name: d.name, version: d.v, body: d.body }))
                        const r = await generateFeedAndIdeas({ orgId, spaceId, actorId: who, docs: docsPayload })
                        if (r.generated === 0) {
                          setFeedEmptyReason(
                            r.reason === 'no_authorized_sources'
                              ? t('当前空间无已授权文档、目标或运行记录，不生成无依据卡片。', 'No authorized docs, goals, or runs in this space; no cards fabricated.')
                              : t('本次未产出带真实来源的建议。', 'No verified sourced items generated.'),
                          )
                        } else {
                          say(t(`已基于真实来源生成 ${r.generated} 条建议/更新`, `Generated ${r.generated} sourced items`))
                        }
                        await refresh()
                      } finally {
                        setGeneratingFeed(false)
                      }
                    }}
                  >
                    {generatingFeed ? t('DSH 生成中…', 'Generating…') : t('基于授权来源生成建议', 'Generate from sources')}
                  </button>
                </div>
                {feedEmptyReason && (
                  <div style={{ fontSize: 11.5, color: '#d97706', padding: '6px 8px', borderRadius: 8, background: 'rgba(245,158,11,0.1)' }}>
                    {feedEmptyReason}
                  </div>
                )}

                {/* Reviewable Draft Gate before executing an Idea (zero side effects until confirmed) */}
                {reviewingIdea && (
                  <div style={{ padding: 10, borderRadius: 10, border: '1px solid var(--accent, #2563eb)', background: 'var(--surface)', fontSize: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ fontWeight: 600 }}>{t('审阅采纳草稿（确认前不会发起执行）', 'Review adoption draft (no execution until confirmed)')}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{reviewingIdea.item.title}</div>
                    <textarea
                      rows={3}
                      value={reviewingIdea.prompt}
                      onChange={(e) => setReviewingIdea({ ...reviewingIdea, prompt: e.target.value })}
                      style={{ width: '100%', padding: 7, borderRadius: 8, border: '1px solid var(--border)', fontSize: 12, boxSizing: 'border-box' }}
                    />
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      <button className="btn" style={{ fontSize: 11 }} onClick={() => setReviewingIdea(null)}>{t('取消', 'Cancel')}</button>
                      <button
                        className="btn"
                        style={{ fontSize: 11 }}
                        onClick={() => {
                          setComposer(reviewingIdea.prompt)
                          setReviewingIdea(null)
                          setShowInspector(false)
                          say(t('已填入输入框，等待你确认发送', 'Placed in composer'))
                        }}
                      >
                        {t('仅放入输入框', 'Put in composer')}
                      </button>
                      <button
                        className="btn primary"
                        style={{ fontSize: 11 }}
                        disabled={!reviewingIdea.prompt.trim()}
                        onClick={async () => {
                          const draftPrompt = reviewingIdea.prompt.trim()
                          const ideaId = reviewingIdea.item.id
                          setReviewingIdea(null)
                          setShowInspector(false)
                          const r = await createSuperagentTicket({ spaceId, actorId: who, prompt: draftPrompt, language: lang === 'en' ? 'en' : 'zh' })
                          if (r.ticket) {
                            await setFeedAdoption(ideaId, 'adopted', r.ticket.id, scope)
                            setSelectedId(r.ticket.id)
                            await refresh()
                            if (r.run) attachStream(r.ticket.id, r.run.runId)
                          }
                        }}
                      >
                        {t('确认并开始执行', 'Confirm & run')}
                      </button>
                    </div>
                  </div>
                )}

                {(profile.feedItems ?? []).filter((x) => x.kind === 'idea').length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>{t('暂无已生成的有来源企业建议。点击上方按钮仅依据当前用户可访问的文档、目标与运行生成。', 'No sourced Ideas yet. Click above to generate strictly from accessible workspace sources.')}</div>
                ) : (profile.feedItems ?? []).filter((x) => x.kind === 'idea').map((fi) => {
                  const ideaPrompt = fi.suggestedPrompt || fi.actionPrompt
                  return (
                    <div key={fi.id} style={{ padding: 10, borderRadius: 10, border: '1px solid var(--line)', background: 'var(--surface)', fontSize: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                        <strong>{fi.title}</strong>
                        <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>{fi.kind.toUpperCase()} · {fi.category}</span>
                      </div>
                      <div style={{ color: 'var(--muted)' }}>{fi.summary}</div>
                      {fi.rationale && (
                        <div style={{ fontSize: 11.5, padding: '5px 7px', borderRadius: 6, background: 'var(--paper)' }}>
                          <strong>{t('理由：', 'Rationale: ')}</strong>{fi.rationale}
                        </div>
                      )}
                      {fi.sources && fi.sources.length > 0 && (
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          {fi.sources.map((src) => (
                            <span key={`${src.kind}-${src.id}`} style={{ fontSize: 10.5, padding: '2px 6px', borderRadius: 999, border: '1px solid var(--line)', color: 'var(--muted)' }}>
                              [{src.kind}] {src.label}{src.timestamp ? ` · ${src.timestamp.slice(0, 10)}` : ''}
                            </span>
                          ))}
                        </div>
                      )}
                      <div style={{ fontSize: 10.5, color: 'var(--muted)' }}>
                        {fi.createdAt.slice(0, 16).replace('T', ' ')}
                        {fi.adoptionState && fi.adoptionState !== 'none' ? ` · ${fi.adoptionState === 'adopted' ? t('已采纳执行', 'Adopted') : t('已转草稿', 'Drafted')}` : ''}
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button className="btn" style={{ fontSize: 11 }} onClick={() => void toggleFeedLike(fi.id, scope).then(refresh)}>{fi.liked ? '♥ Liked' : '♡ Like'}</button>
                        <button className="btn" style={{ fontSize: 11 }} onClick={() => { setComposer(`围绕《${fi.title}》（${fi.summary}）讨论：`); setShowInspector(false) }}>{t('讨论', 'Discuss')}</button>
                        {ideaPrompt && (
                          <button
                            className="btn primary"
                            style={{ fontSize: 11 }}
                            onClick={async () => {
                              await setFeedAdoption(fi.id, 'drafted', undefined, scope)
                              setReviewingIdea({ item: fi, prompt: ideaPrompt })
                              await refresh()
                            }}
                          >
                            {t('采纳为草稿', 'Adopt as draft')}
                          </button>
                        )}
                        <button className={fi.feedback === 'more_like_this' ? 'btn primary' : 'btn'} style={{ fontSize: 11 }} onClick={() => void sendFeedFeedback(fi.id, 'more_like_this', scope).then(refresh)}>{t('更多类似', 'More like this')}</button>
                        <button className={fi.feedback === 'not_interested' ? 'btn primary' : 'btn'} style={{ fontSize: 11 }} onClick={() => void sendFeedFeedback(fi.id, 'not_interested', scope).then(refresh)}>{t('不感兴趣', 'Not interested')}</button>
                      </div>
                    </div>
                  )
                })}
              </>
            )}
          </div>
        </div>
      )}

      {/* Right Muse Document & Artifact Canvas (only when user opens a deliverable; never MANIFEST.md) */}
      {showCanvas && selected && deliverableArtifacts.length > 0 && (
        <div
          data-testid="artifact-canvas"
          style={
            narrow
              ? { position: 'absolute', inset: 0, zIndex: 40, display: 'flex', flexDirection: 'column', background: 'var(--paper)' }
              : { flex: 1, display: 'flex', flexDirection: 'column', minWidth: 340 }
          }
        >
          <div style={{ height: 48, padding: '0 16px', display: 'flex', alignItems: 'center', gap: 10, borderBottom: '1px solid var(--line)' }}>
            {!narrow && (
              <button className="btn" style={{ padding: '3px 8px', fontSize: 12 }} onClick={() => setFullscreen((v) => !v)}>
                {fullscreen ? '◧' : '⤢'}
              </button>
            )}
            <select
              data-testid="artifact-select"
              value={activeArt?.path || ''}
              onChange={(e) => {
                const found = deliverableArtifacts.find((a) => a.path === e.target.value)
                if (found) { setCanvasMode('preview'); void openArtifact(selected, found, true) }
              }}
              style={{
                border: 'none',
                background: 'transparent',
                fontWeight: 600,
                fontSize: 13.5,
                outline: 'none',
                minWidth: 0,
                flex: narrow ? 1 : undefined,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {deliverableArtifacts.map((a) => (
                <option key={a.path} value={a.path}>{a.name}</option>
              ))}
            </select>

            {!narrow && (
              <div style={{ margin: '0 auto', display: 'flex', gap: 4, background: 'var(--soft)', padding: 3, borderRadius: 8, flexShrink: 0 }}>
                {(['preview', 'edit', 'mandate'] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => setCanvasMode(m)}
                    style={{ border: 'none', borderRadius: 6, padding: '3px 10px', fontSize: 11.5, whiteSpace: 'nowrap', cursor: 'pointer', background: canvasMode === m ? 'var(--paper)' : 'transparent', fontWeight: canvasMode === m ? 600 : 400 }}
                  >
                    {m === 'preview' ? t('预览', 'Preview') : m === 'edit' ? (isHtml ? t('源码', 'Source') : t('编辑', 'Edit')) : t('授权', 'Mandate')}
                  </button>
                ))}
              </div>
            )}

            {canvasMode === 'edit' && activeArt && !activeArt.path.startsWith('docs/') && (
              <button
                data-testid="artifact-save-btn"
                className="btn primary"
                style={{ borderRadius: 999, padding: '4px 14px', fontSize: 12, whiteSpace: 'nowrap', flexShrink: 0 }}
                onClick={async () => {
                  try {
                    const loaded = previewState.loaded
                    const saved = await saveArtifactContent(selected.argoSessionId, activeArt.path, editingText, {
                      expectedEtag: loaded?.etag,
                      sourceTruncated: loaded?.truncated,
                    })
                    previewCtrlRef.current?.updateLoadedContent(
                      selected.argoSessionId,
                      activeArt.path,
                      editingText,
                      saved.etag,
                    )
                    say(t('已保存', 'Saved'))
                  } catch (err) {
                    say(err instanceof Error ? err.message : String(err))
                  }
                }}
              >
                Save
              </button>
            )}
            {!narrow && activeArt && artifactContent && (
              <button className="btn" style={{ padding: '3px 9px', fontSize: 11.5, flexShrink: 0 }} onClick={() => download(activeArt.name, artifactContent)}>
                ↓
              </button>
            )}
            <button
              data-testid="sheet-done"
              style={{ border: 'none', background: 'transparent', cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0, fontSize: narrow ? 14 : 15, color: narrow ? 'var(--accent, #2563eb)' : 'var(--muted)', fontWeight: narrow ? 600 : 400 }}
              onClick={() => (fullscreen ? setFullscreen(false) : setShowCanvas(false))}
            >
              {narrow ? t('完成', 'Done') : '×'}
            </button>
          </div>

          <div data-testid="artifact-preview-body" style={{ flex: 1, overflowY: 'auto' }}>
            {canvasMode === 'mandate' ? (
              <div style={{ maxWidth: 680, margin: '28px auto', padding: '0 28px', fontSize: 13 }}>
                <RichMarkdown text={`## Super-Agent 授权与追踪\n\n| 字段 | 值 |\n| --- | --- |\n| Ticket | ${selected.id} |\n| 阶段 | ${stageLabel(t, selected)} |\n| Worker 会话 | ${selected.argoSessionId} |\n| DSH 指纹 | ${selected.dshFingerprint || 'unverified'} |\n| Policy | v${selected.mandate.policyVersion} (${selected.mandate.acceptMode}) |\n| 授权范围 | ${selected.mandate.scope} |`} />
              </div>
            ) : canvasMode === 'edit' ? (
              <textarea
                value={editingText}
                onChange={(e) => setEditingText(e.target.value)}
                style={{ width: '100%', height: '100%', border: 'none', outline: 'none', resize: 'none', padding: '24px 36px', fontFamily: 'ui-monospace, monospace', fontSize: 13, background: 'transparent', boxSizing: 'border-box' }}
              />
            ) : artifactContent ? (
              isHtml ? (
                <iframe
                  data-testid="artifact-html-preview"
                  title={activeArt?.name || 'preview'}
                  srcDoc={buildIsolatedArtifactHtml(artifactContent)}
                  style={{ width: '100%', height: '100%', border: 'none' }}
                  sandbox="allow-scripts"
                  referrerPolicy="no-referrer"
                />
              ) : isCsv ? (
                <div style={{ padding: '24px 36px' }}><CsvTable csv={artifactContent} /></div>
              ) : (
                <div style={{ maxWidth: 740, margin: '0 auto', padding: '28px 40px' }}>
                  <RichMarkdown text={artifactContent} />
                </div>
              )
            ) : (
              <div style={{ padding: 64, textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>
                {t('生成的 Markdown / HTML / CSV 产物将在此实时呈现。', 'Generated artifacts render live here.')}
              </div>
            )}
          </div>
        </div>
      )}
      {isDesktopHost() &&
        providerConfigured === false &&
        !firstRunDismissed &&
        new URLSearchParams(window.location.search).get('window') !== 'quick-panel' && (
          <FirstRunSetupModal
            t={t}
            initialBaseUrl={llmBaseUrl}
            initialModel={llmModel}
            onConfigured={(saved, check) => {
              setLlmBaseUrl(saved.baseUrl)
              setLlmModel(saved.model)
              setProviderConfigured(true)
              setByokStatus(`${check.resolvedProtocol} · ${check.latencyMs}ms · ${saved.apiKeyMasked}`)
              void refresh()
            }}
            onSkip={() => setFirstRunDismissed(true)}
          />
        )}
    </div>
  )
}
