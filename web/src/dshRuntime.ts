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

import {
  getDshBaseUrl as transportGetDshBaseUrl,
  getDshToken as transportGetDshToken,
  getRuntimeTransport,
  isDesktopHost,
  setDshBaseUrl as transportSetDshBaseUrl,
  type ArgoProtocolEvent,
  type ArtifactReadResult,
  type ArtifactWriteOptions,
  type ArtifactWriteResult,
} from './runtimeTransport'

export { isDesktopHost }
export type { ArgoProtocolEvent, ArtifactReadResult, ArtifactWriteOptions, ArtifactWriteResult }

export function getDshBaseUrl(): string {
  return transportGetDshBaseUrl()
}

export function setDshBaseUrl(url: string): void {
  transportSetDshBaseUrl(url)
}

export function getDshToken(): string {
  return transportGetDshToken()
}

export async function probeDshHealth(): Promise<DshHealth | null> {
  const h = await getRuntimeTransport().probeHealth()
  return h as DshHealth | null
}

export async function fetchSuperagentOverview(spaceId: string): Promise<SuperAgentOverview> {
  return await getRuntimeTransport().compatRequest<SuperAgentOverview>(
    'GET',
    `/v1/superagent/overview?spaceId=${encodeURIComponent(spaceId)}`,
  )
}

export async function updateSuperagentPolicy(patch: {
  acceptMode?: AcceptMode
  maxConcurrency?: number
}): Promise<SuperAgentPolicy> {
  return await getRuntimeTransport().compatRequest<SuperAgentPolicy>(
    'POST',
    '/v1/superagent/policy',
    patch as Record<string, unknown>,
  )
}

export async function createSuperagentTicket(params: {
  spaceId: string
  actorId: string
  title?: string
  prompt: string
  docs?: Array<{ id: string; name: string; version: number; body: string }>
  language?: 'zh' | 'en'
}): Promise<{ accepted: boolean; evalDecision: EvalDecision; ticket: SuperAgentTicket | null; run: RunStart | null }> {
  return await getRuntimeTransport().compatRequest(
    'POST',
    '/v1/superagent/tickets',
    {
      ...params,
      sourceKind: 'workbench',
      explicitMention: true,
    },
  )
}

export async function replySuperagentTicket(
  ticketId: string,
  actorId: string,
  message: string,
  docs?: Array<{ id: string; name: string; version: number; body: string }>,
): Promise<{ ticket: SuperAgentTicket; run: RunStart }> {
  return await getRuntimeTransport().compatRequest(
    'POST',
    `/v1/superagent/tickets/${encodeURIComponent(ticketId)}/reply`,
    { actorId, message, ...(docs && docs.length > 0 ? { docs } : {}) },
  )
}

export async function approveSuperagentTicket(ticketId: string): Promise<SuperAgentTicket> {
  return await getRuntimeTransport().compatRequest<SuperAgentTicket>(
    'POST',
    `/v1/superagent/tickets/${encodeURIComponent(ticketId)}/approve`,
  )
}

export async function stopSuperagentTicket(ticketId: string): Promise<SuperAgentTicket> {
  return await getRuntimeTransport().compatRequest<SuperAgentTicket>(
    'POST',
    `/v1/superagent/tickets/${encodeURIComponent(ticketId)}/stop`,
  )
}

export async function deleteSuperagentTicket(ticketId: string): Promise<{ deleted: boolean }> {
  return await getRuntimeTransport().compatRequest<{ deleted: boolean }>(
    'DELETE',
    `/v1/superagent/tickets/${encodeURIComponent(ticketId)}`,
  )
}

export async function fetchArtifactContent(
  argoSessionId: string,
  relPath: string,
): Promise<ArtifactReadResult> {
  return await getRuntimeTransport().readArtifact(argoSessionId, relPath)
}

export async function saveArtifactContent(
  argoSessionId: string,
  relPath: string,
  content: string,
  options?: ArtifactWriteOptions,
): Promise<ArtifactWriteResult> {
  return await getRuntimeTransport().writeArtifact(argoSessionId, relPath, content, options)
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
  return await getRuntimeTransport().compatRequest<AgentProfileState>(
    'GET',
    `/v1/agent/profile${scopeQueryString(scope)}`,
  )
}

export async function saveAgentSoul(
  content: string,
  scope?: ScopeQuery,
): Promise<{ content: string; updatedAt: string }> {
  return await getRuntimeTransport().compatRequest('PUT', '/v1/agent/soul', { content, ...scope })
}

export async function saveAgentMemory(
  content: string,
  scope?: ScopeQuery,
): Promise<{ content: string; updatedAt: string }> {
  return await getRuntimeTransport().compatRequest('PUT', '/v1/agent/memory', { content, ...scope })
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
  return await getRuntimeTransport().compatRequest('POST', '/v1/agent/goals', input as Record<string, unknown>)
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
  return await getRuntimeTransport().compatRequest(
    'PATCH',
    `/v1/agent/goals/${encodeURIComponent(id)}`,
    { ...patch, ...scope },
  )
}

export async function addAgentGoalDiscussion(
  id: string,
  actorId: string,
  text: string,
  scope?: ScopeQuery,
): Promise<AgentGoalItem> {
  return await getRuntimeTransport().compatRequest(
    'POST',
    `/v1/agent/goals/${encodeURIComponent(id)}/discussions`,
    { actorId, text, ...scope },
  )
}

export async function saveFeedInstructions(
  feedInstructions: string,
  scope?: ScopeQuery,
): Promise<{ feedInstructions: string }> {
  return await getRuntimeTransport().compatRequest('PUT', '/v1/agent/feed-instructions', {
    feedInstructions,
    ...scope,
  })
}

export async function generateFeedAndIdeas(params: {
  orgId?: string
  spaceId: string
  actorId: string
  docs?: Array<{ id: string; name: string; version: number; body: string }>
}): Promise<{ generated: number; items: AgentFeedItem[]; allItems: AgentFeedItem[]; reason?: string }> {
  return await getRuntimeTransport().compatRequest(
    'POST',
    '/v1/agent/feed/generate',
    params as Record<string, unknown>,
  )
}

export async function toggleFeedLike(id: string, scope?: ScopeQuery): Promise<AgentFeedItem> {
  return await getRuntimeTransport().compatRequest(
    'POST',
    `/v1/agent/feed/${encodeURIComponent(id)}/like`,
    (scope ?? {}) as Record<string, unknown>,
  )
}

export async function sendFeedFeedback(
  id: string,
  feedback: 'more_like_this' | 'not_interested',
  scope?: ScopeQuery,
): Promise<AgentFeedItem> {
  return await getRuntimeTransport().compatRequest(
    'POST',
    `/v1/agent/feed/${encodeURIComponent(id)}/feedback`,
    { feedback, ...scope },
  )
}

export async function setFeedAdoption(
  id: string,
  adoptionState: 'none' | 'drafted' | 'adopted',
  adoptedRunId?: string,
  scope?: ScopeQuery,
): Promise<AgentFeedItem> {
  return await getRuntimeTransport().compatRequest(
    'POST',
    `/v1/agent/feed/${encodeURIComponent(id)}/adopt`,
    { adoptionState, adoptedRunId, ...scope },
  )
}

export function subscribeRunEvents(
  runId: string,
  onEvent: (ev: RunSseEvent) => void,
  onDone?: () => void,
  options?: { argoSessionId?: string },
): () => void {
  return getRuntimeTransport().subscribeRunEvents(runId, onEvent, onDone, options)
}

export function subscribeProtocolEvents(
  options: { fromSeq?: number; onReconnect?: () => void },
  listener: (ev: ArgoProtocolEvent) => void,
): () => void {
  return getRuntimeTransport().subscribeProtocolEvents(options, listener)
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
  return await getRuntimeTransport().rpc<R>(method, params)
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
