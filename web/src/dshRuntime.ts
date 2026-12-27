export type AcceptMode = 'auto' | 'observe' | 'off'

export type TicketOutcome = 'completed' | 'stopped_by_person' | 'dropped'

export type TicketStage =
  | 'awaiting_answer'
  | 'awaiting_review'
  | 'blocked'
  | 'queued'
  | 'working'
  | 'waiting'
  | 'ended'

export interface TodoPlanItem {
  id: string
  content: string
  status: string
}

export interface WorkspaceArtifact {
  path: string
  name: string
  sizeBytes: number
  ext: string
  isOutput: boolean
  updatedAt: string
}

export interface TicketToolStep {
  id: string
  name: string
  status: 'in_progress' | 'completed' | 'denied'
  category?: string
  userLabelZh?: string
  userLabelEn?: string
  userDetail?: string
  technicalDetail?: string
  errorMessage?: string
  inputPreview: string
  outputPreview: string
  timestamp: string
}

export function stepDisplayLabel(step: TicketToolStep, lang: string): string {
  if (lang === 'en' && step.userLabelEn) return step.userLabelEn
  if (lang !== 'en' && step.userLabelZh) return step.userLabelZh
  const lower = (step.name || '').toLowerCase()
  const done = step.status === 'completed'
  const err = step.status === 'denied'
  if (lower.includes('todo') || lower.includes('plan')) return lang === 'en' ? (done ? 'Updated plan' : 'Planning steps') : (done ? '已更新执行计划' : '正在梳理执行计划')
  if (lower.includes('web') || lower.includes('search') || lower.includes('fetch')) return lang === 'en' ? (err ? 'Web access failed' : done ? 'Completed web search' : 'Searching web') : (err ? '联网访问未成功' : done ? '已完成联网检索' : '正在联网检索资料')
  if (lower.includes('write') || lower.includes('edit')) return lang === 'en' ? (err ? 'Write failed' : done ? 'Saved deliverable' : 'Writing deliverable') : (err ? '写入交付文件未成功' : done ? '已生成交付文件' : '正在撰写交付文件')
  if (lower.includes('read') || lower.includes('glob') || lower.includes('grep') || lower === 'ls') return lang === 'en' ? (err ? 'Read failed' : done ? 'Read source' : 'Reading source') : (err ? '读取资料未成功' : done ? '已阅读工作区资料' : '正在阅读工作区资料')
  if (lower.includes('bash') || lower.includes('shell')) return lang === 'en' ? (err ? 'Analysis issue' : done ? 'Completed analysis' : 'Analyzing data') : (err ? '本地分析遇到问题' : done ? '已完成数据整理与验证' : '正在整理并验证数据')
  return lang === 'en' ? (err ? 'Step failed' : done ? 'Completed step' : 'Working on step') : (err ? '该步骤未成功' : done ? '已完成处理步骤' : '正在处理当前步骤')
}

export interface SuperAgentPolicy {
  version: number
  acceptMode: AcceptMode
  maxConcurrency: number
  routerModel: string
  workerModel: string
}

export interface TicketMandate {
  policyVersion: number
  acceptMode: AcceptMode
  scope: string
  sourceKind: string
  actorId: string
  matchedRule: string
  grantedAt: string
  withdrawnAt?: string
}

export interface EvalDecision {
  id: string
  triggerId: string
  sourceKind: string
  actorId: string
  summary: string
  decision: string
  reason: string
  policyVersion: number
  ticketId?: string
  createdAt: string
}

export interface TicketMessage {
  id: string
  role: 'user' | 'assistant' | 'system'
  actorId: string
  text: string
  timestamp: string
}

export interface SuperAgentTicket {
  id: string
  chatKind?: 'main' | 'side'
  spaceId: string
  argoSessionId: string
  title: string
  prompt: string
  stage: TicketStage
  outcome: TicketOutcome | null
  mandate: TicketMandate
  evalDecisionId: string
  dshSessionId?: string
  dshFingerprint?: string
  workspacePath?: string
  modelLabel?: string
  activeRunId?: string
  lastTraceId?: string
  planItems: TodoPlanItem[]
  toolSteps: TicketToolStep[]
  thinkingText: string
  responseText: string
  messages?: TicketMessage[]
  artifacts: WorkspaceArtifact[]
  attentionQuestion?: string
  errorDetail?: string
  contextUsed?: number
  contextSize?: number
  createdAt: string
  updatedAt: string
}

export interface SuperAgentOverview {
  policy: SuperAgentPolicy
  slots: { used: number; max: number; humanPrioritySlotFree: boolean }
  counts: {
    attention: number
    awaitingReview: number
    awaitingAnswer: number
    blocked: number
    working: number
    queued: number
    ended: number
  }
  tickets: SuperAgentTicket[]
  recentEvals: EvalDecision[]
  defaultModel?: string
  runtimeMode?: string
}

export interface DshHealth {
  ok: boolean
  mode?: string
  runtimeMode?: string
  dshVersion?: string
  permissionMode?: string
  defaultModel?: string
}

export interface RunStart {
  runId: string
  traceId: string
  argoSessionId: string
  dshSessionId: string
  dshFingerprint: string
  resumeState: string
  workspacePath: string
  modelLabel: string
}

export interface RunSseEvent {
  type:
    | 'status'
    | 'text_delta'
    | 'reasoning_delta'
    | 'tool'
    | 'todo_update'
    | 'artifacts_update'
    | 'usage'
    | 'permission_denied'
    | 'completed'
    | 'stopped'
    | 'uncertain'
    | 'failed'
  timestamp: string
  runId: string
  traceId: string
  argoSessionId: string
  dshSessionId: string
  payload: Record<string, unknown>
}

const DEFAULT_BASE_URL = 'http://127.0.0.1:4310'

export function getDshBaseUrl(): string {
  try {
    return localStorage.getItem('argo.dsh.url') || DEFAULT_BASE_URL
  } catch {
    return DEFAULT_BASE_URL
  }
}

export function setDshBaseUrl(url: string): void {
  try {
    localStorage.setItem('argo.dsh.url', url.replace(/\/+$/, ''))
  } catch {
    // ignore
  }
}

export function getDshToken(): string {
  try {
    return localStorage.getItem('argo.dsh.token') || ''
  } catch {
    return ''
  }
}

function authHeaders(json = false): Record<string, string> {
  const h: Record<string, string> = {}
  if (json) h['Content-Type'] = 'application/json'
  const tok = getDshToken()
  if (tok) h['Authorization'] = `Bearer ${tok}`
  return h
}

export async function probeDshHealth(): Promise<DshHealth | null> {
  try {
    const ctrl = new AbortController()
    const timer = window.setTimeout(() => ctrl.abort(), 1800)
    const res = await fetch(`${getDshBaseUrl()}/v1/health`, {
      headers: authHeaders(),
      signal: ctrl.signal,
    })
    window.clearTimeout(timer)
    if (!res.ok) return null
    return (await res.json()) as DshHealth
  } catch {
    return null
  }
}

export async function fetchSuperagentOverview(spaceId: string): Promise<SuperAgentOverview> {
  const res = await fetch(
    `${getDshBaseUrl()}/v1/superagent/overview?spaceId=${encodeURIComponent(spaceId)}`,
    { headers: authHeaders() },
  )
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return (await res.json()) as SuperAgentOverview
}

export async function updateSuperagentPolicy(patch: {
  acceptMode?: AcceptMode
  maxConcurrency?: number
}): Promise<SuperAgentPolicy> {
  const res = await fetch(`${getDshBaseUrl()}/v1/superagent/policy`, {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify(patch),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return (await res.json()) as SuperAgentPolicy
}

export async function createSuperagentTicket(params: {
  spaceId: string
  actorId: string
  title?: string
  prompt: string
  docs?: Array<{ id: string; name: string; version: number; body: string }>
  language?: 'zh' | 'en'
}): Promise<{ accepted: boolean; evalDecision: EvalDecision; ticket: SuperAgentTicket | null; run: RunStart | null }> {
  const res = await fetch(`${getDshBaseUrl()}/v1/superagent/tickets`, {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify({
      ...params,
      sourceKind: 'workbench',
      explicitMention: true,
    }),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return await res.json()
}

export async function replySuperagentTicket(
  ticketId: string,
  actorId: string,
  message: string,
  docs?: Array<{ id: string; name: string; version: number; body: string }>,
): Promise<{ ticket: SuperAgentTicket; run: RunStart }> {
  const res = await fetch(`${getDshBaseUrl()}/v1/superagent/tickets/${encodeURIComponent(ticketId)}/reply`, {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify({ actorId, message, ...(docs && docs.length > 0 ? { docs } : {}) }),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return await res.json()
}

export async function approveSuperagentTicket(ticketId: string): Promise<SuperAgentTicket> {
  const res = await fetch(`${getDshBaseUrl()}/v1/superagent/tickets/${encodeURIComponent(ticketId)}/approve`, {
    method: 'POST',
    headers: authHeaders(),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return (await res.json()) as SuperAgentTicket
}

export async function stopSuperagentTicket(ticketId: string): Promise<SuperAgentTicket> {
  const res = await fetch(`${getDshBaseUrl()}/v1/superagent/tickets/${encodeURIComponent(ticketId)}/stop`, {
    method: 'POST',
    headers: authHeaders(),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return (await res.json()) as SuperAgentTicket
}

export async function deleteSuperagentTicket(ticketId: string): Promise<{ deleted: boolean }> {
  const res = await fetch(`${getDshBaseUrl()}/v1/superagent/tickets/${encodeURIComponent(ticketId)}`, {
    method: 'DELETE',
    headers: authHeaders(),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return (await res.json()) as { deleted: boolean }
}

export async function fetchArtifactContent(
  argoSessionId: string,
  relPath: string,
): Promise<{ path: string; content: string; sizeBytes: number; truncated: boolean }> {
  const res = await fetch(
    `${getDshBaseUrl()}/v1/sessions/${encodeURIComponent(argoSessionId)}/files/content?path=${encodeURIComponent(relPath)}`,
    { headers: authHeaders() },
  )
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return await res.json()
}

export async function saveArtifactContent(
  argoSessionId: string,
  relPath: string,
  content: string,
): Promise<{ path: string; sizeBytes: number }> {
  const res = await fetch(
    `${getDshBaseUrl()}/v1/sessions/${encodeURIComponent(argoSessionId)}/files/content?path=${encodeURIComponent(relPath)}`,
    {
      method: 'PUT',
      headers: authHeaders(true),
      body: JSON.stringify({ content }),
    },
  )
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return await res.json()
}

export interface ScopeQuery {
  orgId?: string
  spaceId?: string
  actorId?: string
}

function scopeQueryString(scope?: ScopeQuery): string {
  if (!scope) return ''
  const qs = new URLSearchParams()
  if (scope.orgId) qs.set('orgId', scope.orgId)
  if (scope.spaceId) qs.set('spaceId', scope.spaceId)
  if (scope.actorId) qs.set('actorId', scope.actorId)
  const str = qs.toString()
  return str ? `?${str}` : ''
}

export interface AgentActivityItem {
  id: string
  title: string
  subtitle: string
  status: string
  outcome?: string
  timestamp: string
  chatId?: string
  ticketId?: string
  runId?: string
  orgId?: string
  spaceId?: string
  actorId?: string
}

export interface AgentApprovalItem {
  id: string
  title: string
  action?: string
  target?: string
  purpose?: string
  detail: string
  technicalDetail?: string
  scope: string
  kind: string
  timestamp: string
  ticketId?: string
  runId?: string
  orgId?: string
  spaceId?: string
  actorId?: string
}

export interface AgentGoalSubGoal {
  id: string
  title: string
  done: boolean
  updatedAt: string
}

export interface AgentGoalDiscussion {
  id: string
  actorId: string
  text: string
  createdAt: string
}

export interface AgentGoalArtifactLink {
  ticketId: string
  name: string
  path: string
}

export interface AgentGoalItem {
  id: string
  title: string
  description: string
  category: string
  status: 'active' | 'completed' | 'paused' | string
  linkedDocs: Array<{ name: string; path: string; status: string; version?: number }>
  updatedAt: string
  orgId?: string
  spaceId?: string
  ownerId?: string
  isolationScope?: 'scoped' | 'legacy_unscoped'
  subGoals?: AgentGoalSubGoal[]
  discussions?: AgentGoalDiscussion[]
  linkedRunIds?: string[]
  linkedArtifacts?: AgentGoalArtifactLink[]
  linkedWorkIds?: string[]
}

export interface AgentFeedSourceRef {
  kind: 'doc' | 'goal' | 'run' | 'artifact'
  id: string
  label: string
  version?: number
  timestamp?: string
}

export interface AgentFeedItem {
  id: string
  kind: 'feed' | 'idea'
  category: string
  title: string
  summary: string
  rationale?: string
  sources?: AgentFeedSourceRef[]
  suggestedPrompt?: string
  actionPrompt?: string
  liked: boolean
  feedback?: 'more_like_this' | 'not_interested'
  adoptionState?: 'none' | 'drafted' | 'adopted'
  adoptedRunId?: string
  orgId?: string
  spaceId?: string
  actorId?: string
  isolationScope?: 'scoped' | 'legacy_unscoped'
  createdAt: string
}

export interface AgentProfileState {
  name: string
  email: string
  inboxEnabled: boolean
  feedInstructions?: string
  soul: { content: string; updatedAt: string; scope?: string }
  memory: { content: string; updatedAt: string; scope?: string }
  activities: AgentActivityItem[]
  approvals: AgentApprovalItem[]
  scheduledTasks: Array<{ id: string; title: string; scheduleLabel: string; cadence: string; enabled: boolean }>
  goals?: AgentGoalItem[]
  feedItems?: AgentFeedItem[]
  isolationMode?: 'local_demo_isolation_no_server_auth' | 'legacy_unscoped'
  scope?: ScopeQuery
}

export async function fetchAgentProfile(scope?: ScopeQuery): Promise<AgentProfileState> {
  const res = await fetch(`${getDshBaseUrl()}/v1/agent/profile${scopeQueryString(scope)}`, {
    headers: authHeaders(),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return (await res.json()) as AgentProfileState
}

export async function saveAgentSoul(
  content: string,
  scope?: ScopeQuery,
): Promise<{ content: string; updatedAt: string }> {
  const res = await fetch(`${getDshBaseUrl()}/v1/agent/soul`, {
    method: 'PUT',
    headers: authHeaders(true),
    body: JSON.stringify({ content, ...scope }),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return await res.json()
}

export async function saveAgentMemory(
  content: string,
  scope?: ScopeQuery,
): Promise<{ content: string; updatedAt: string }> {
  const res = await fetch(`${getDshBaseUrl()}/v1/agent/memory`, {
    method: 'PUT',
    headers: authHeaders(true),
    body: JSON.stringify({ content, ...scope }),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return await res.json()
}

export async function createAgentGoal(input: {
  title: string
  description: string
  category: string
  orgId?: string
  spaceId?: string
  ownerId?: string
  linkedDocs?: Array<{ name: string; path: string; status: 'ACTIVE' | 'ARCHIVED'; version?: number }>
  linkedRunIds?: string[]
  linkedArtifacts?: AgentGoalArtifactLink[]
  linkedWorkIds?: string[]
  subGoals?: Array<{ title: string; done?: boolean }>
}): Promise<AgentGoalItem> {
  const res = await fetch(`${getDshBaseUrl()}/v1/agent/goals`, {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify(input),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return await res.json()
}

export async function updateAgentGoal(
  id: string,
  patch: Partial<
    Pick<
      AgentGoalItem,
      | 'title'
      | 'description'
      | 'category'
      | 'status'
      | 'ownerId'
      | 'linkedDocs'
      | 'subGoals'
      | 'linkedRunIds'
      | 'linkedArtifacts'
      | 'linkedWorkIds'
    >
  >,
  scope?: ScopeQuery,
): Promise<AgentGoalItem> {
  const res = await fetch(`${getDshBaseUrl()}/v1/agent/goals/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: authHeaders(true),
    body: JSON.stringify({ ...patch, ...scope }),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return await res.json()
}

export async function addAgentGoalDiscussion(
  id: string,
  actorId: string,
  text: string,
  scope?: ScopeQuery,
): Promise<AgentGoalItem> {
  const res = await fetch(`${getDshBaseUrl()}/v1/agent/goals/${encodeURIComponent(id)}/discussions`, {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify({ actorId, text, ...scope }),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return await res.json()
}

export async function saveFeedInstructions(
  feedInstructions: string,
  scope?: ScopeQuery,
): Promise<{ feedInstructions: string }> {
  const res = await fetch(`${getDshBaseUrl()}/v1/agent/feed-instructions`, {
    method: 'PUT',
    headers: authHeaders(true),
    body: JSON.stringify({ feedInstructions, ...scope }),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return await res.json()
}

export async function generateFeedAndIdeas(params: {
  orgId?: string
  spaceId: string
  actorId: string
  docs?: Array<{ id: string; name: string; version: number; body: string }>
}): Promise<{ generated: number; items: AgentFeedItem[]; allItems: AgentFeedItem[]; reason?: string }> {
  const res = await fetch(`${getDshBaseUrl()}/v1/agent/feed/generate`, {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify(params),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return await res.json()
}

export async function toggleFeedLike(id: string, scope?: ScopeQuery): Promise<AgentFeedItem> {
  const res = await fetch(`${getDshBaseUrl()}/v1/agent/feed/${encodeURIComponent(id)}/like`, {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify(scope ?? {}),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return await res.json()
}

export async function sendFeedFeedback(
  id: string,
  feedback: 'more_like_this' | 'not_interested',
  scope?: ScopeQuery,
): Promise<AgentFeedItem> {
  const res = await fetch(`${getDshBaseUrl()}/v1/agent/feed/${encodeURIComponent(id)}/feedback`, {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify({ feedback, ...scope }),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return await res.json()
}

export async function setFeedAdoption(
  id: string,
  adoptionState: 'none' | 'drafted' | 'adopted',
  adoptedRunId?: string,
  scope?: ScopeQuery,
): Promise<AgentFeedItem> {
  const res = await fetch(`${getDshBaseUrl()}/v1/agent/feed/${encodeURIComponent(id)}/adopt`, {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify({ adoptionState, adoptedRunId, ...scope }),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return await res.json()
}

export function subscribeRunEvents(
  runId: string,
  onEvent: (ev: RunSseEvent) => void,
  onDone?: () => void,
): () => void {
  const tok = getDshToken()
  const qs = tok ? `?token=${encodeURIComponent(tok)}` : ''
  const es = new EventSource(`${getDshBaseUrl()}/v1/runs/${encodeURIComponent(runId)}/events${qs}`)
  const types: RunSseEvent['type'][] = [
    'status',
    'text_delta',
    'reasoning_delta',
    'tool',
    'todo_update',
    'artifacts_update',
    'usage',
    'permission_denied',
    'completed',
    'stopped',
    'uncertain',
    'failed',
  ]
  for (const type of types) {
    es.addEventListener(type, (msg) => {
      try {
        const parsed = JSON.parse((msg as MessageEvent).data) as RunSseEvent
        onEvent(parsed)
        if (type === 'completed' || type === 'stopped' || type === 'uncertain' || type === 'failed') {
          es.close()
          onDone?.()
        }
      } catch {
        // ignore malformed frame
      }
    })
  }
  es.onerror = () => {
    es.close()
    onDone?.()
  }
  return () => es.close()
}

// ---------------------------------------------------------------------------
// Unified Argo Protocol (argo-rpc v1.0), BYOK apiKey+baseUrl & Worker Pool
// ---------------------------------------------------------------------------

export interface ArgoProviderConfigView {
  configured: boolean
  baseUrl: string
  protocol: 'anthropic' | 'openai'
  model: string
  apiKeySet: boolean
  apiKeyMasked: string
  availableModels: string[]
  source: 'stored' | 'env' | 'unconfigured'
  updatedAt: string
}

export interface ArgoProviderTestResult {
  ok: boolean
  status?: number
  latencyMs: number
  resolvedProtocol: 'anthropic' | 'openai'
  endpoint: string
  models: string[]
  error?: string
}

export interface ArgoStarboatAggregate {
  state: 'idle' | 'working' | 'needs_attention' | 'completed'
  activeCount: number
  queuedCount: number
  pendingReviewCount: number
  pendingAnswerCount: number
  pendingApprovalCount: number
  blockedCount: number
  bannerLabel: { zh: string; en: string }
}

export interface ArgoPoolSnapshot {
  supervisorId: string
  maxWorkers: number
  activeCount: number
  queuedCount: number
  attentionCount: number
  idleCapacity: number
  starboat: ArgoStarboatAggregate
}

export async function callArgoRpc<R = unknown>(
  method: string,
  params: Record<string, unknown> = {},
): Promise<R> {
  const res = await fetch(`${getDshBaseUrl()}/v1/rpc`, {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params }),
  })
  const payload = (await res.json()) as { result?: R; error?: { code: number; message: string } }
  if (payload.error) throw new Error(`${payload.error.message} (${payload.error.code})`)
  return payload.result as R
}

export async function getProviderConfig(): Promise<ArgoProviderConfigView> {
  return callArgoRpc<ArgoProviderConfigView>('runtime.config.get')
}

export async function saveProviderConfig(input: {
  baseUrl: string
  apiKey?: string
  model?: string
  protocol?: 'anthropic' | 'openai'
}): Promise<ArgoProviderConfigView> {
  return callArgoRpc<ArgoProviderConfigView>('runtime.config.set', input)
}

export async function testProviderConfig(override?: {
  baseUrl?: string
  apiKey?: string
  model?: string
  protocol?: 'anthropic' | 'openai'
}): Promise<ArgoProviderTestResult> {
  return callArgoRpc<ArgoProviderTestResult>('runtime.config.test', override ?? {})
}

export async function fetchPoolOverview(spaceId?: string): Promise<ArgoPoolSnapshot> {
  return callArgoRpc<ArgoPoolSnapshot>('pool.overview', spaceId ? { spaceId } : {})
}
