/**
 * Argo Protocol (`argo-rpc`) v1.0 — Transport-agnostic JSON-RPC 2.0 + monotonic `seq` event stream.
 *
 * Shared readable source of truth across all 5 standalone platforms:
 * - macOS (`SwiftUI + AppKit`, `argo-host-node`)
 * - Windows (`WinUI 3`, `argo-host-node`)
 * - Web (`React + TS`, `argo-host-node` self-hosted or `argo-host-embedded` static Worker)
 * - iOS (`SwiftUI`, `argo-host-embedded` via Headless WKWebView)
 * - Android (`Jetpack Compose`, `argo-host-embedded` via Headless WebView)
 *
 * Zero Node.js imports — safe to bundle directly into browsers, WKWebView, and Android WebView.
 */

export const ARGO_PROTOCOL_VERSION = '1.0' as const;
export const ARGO_RUNTIME_PLUGIN_NAME = 'argo-runtime' as const;

export type HostProfile = 'node' | 'embedded';

export type ArgoCapability =
  | 'fs.workspace'
  | 'exec.shell.native'
  | 'exec.shell.virtual'
  | 'exec.python'
  | 'web.fetch'
  | 'subagent'
  | 'mcp'
  | 'mcp.http'
  | 'mcp.stdio'
  | 'plugin.skill'
  | 'plugin.js'
  /** Real DSH plugin management bridged from `@deepseek-ai/dsh-plugin-manager` (argo-host-node only). */
  | 'dsh_plugins'
  | 'runtime.upgrade'
  | 'background.keepalive'
  | 'worker_pool'
  | 'byok.config'
  /** This host executes work itself and routes dispatches to registered nodes. */
  | 'local_node'
  /** This host can reach and dispatch to remote `argo-host-node` gateways. */
  | 'remote_node';

export type LlmWireProtocol = 'anthropic' | 'openai';

// ---------------------------------------------------------------------------
// JSON-RPC 2.0 Envelopes & Error Codes
// ---------------------------------------------------------------------------

export const ARGO_RPC_ERROR_CODES = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
  // Argo domain error codes
  SESSION_BUSY: -32001,
  CONTEXT_ISOLATION_REQUIRED: -32002,
  WORKSPACE_MISSING: -32003,
  ETAG_MISMATCH: -32004,
  TRUNCATED_WRITE_FORBIDDEN: -32005,
  WORKER_NOT_FOUND: -32006,
  POOL_FULL: -32007,
  CONFIG_INVALID: -32008,
  MISSING_CREDENTIAL: -32009,
  // DSH plugin management (argo-host-node, #57); -32011..-32019 belong to persistence/routing (#56)
  /** The host exposes no plugin manager (host-embedded, or booted without a profile context). */
  PLUGIN_MANAGER_UNAVAILABLE: -32021,
  /** A source outside the official DSH catalog needs an explicit `acceptRisk: true` confirmation. */
  PLUGIN_RISK_CONFIRMATION_REQUIRED: -32022,
  /** No plugin build approval with that id, or it was already decided. */
  PLUGIN_APPROVAL_RESOLVED: -32023,
  NOT_FOUND: -32010,
  NODE_NOT_FOUND: -32011,
  NODE_UNREACHABLE: -32012,
  DISPATCH_IN_PROGRESS: -32013,
} as const;

export type ArgoRpcErrorCode = (typeof ARGO_RPC_ERROR_CODES)[keyof typeof ARGO_RPC_ERROR_CODES];

// ---------------------------------------------------------------------------
// Run Failure Codes (projected once by the kernel as `errorCode` on tickets/workers)
// ---------------------------------------------------------------------------

/** Stable, provider-neutral reason a run was blocked. Clients branch on these, never on upstream text. */
export const ARGO_RUN_ERROR_CODES = {
  /** No API key saved for the configured provider. */
  MISSING_CREDENTIAL: 'MISSING_CREDENTIAL',
  /** The provider rejected the saved key (HTTP 401/403, authentication_error). */
  INVALID_CREDENTIAL: 'INVALID_CREDENTIAL',
  /** Provider rate limit or account quota/balance exhausted. */
  QUOTA_OR_RATE_LIMIT: 'QUOTA_OR_RATE_LIMIT',
  /** Model name, endpoint, or request shape rejected (HTTP 400/404/422, unknown model). */
  MODEL_OR_CONFIG: 'MODEL_OR_CONFIG',
  /** Endpoint unreachable, timed out, or the stream dropped. */
  NETWORK_UNAVAILABLE: 'NETWORK_UNAVAILABLE',
  /** Runtime or upstream returned a server error (HTTP 5xx). */
  SERVER_ERROR: 'SERVER_ERROR',
  /** Anything else (tool failure, malformed response, refused content...). */
  EXECUTION_ERROR: 'EXECUTION_ERROR',
} as const;

export type ArgoRunErrorCode = (typeof ARGO_RUN_ERROR_CODES)[keyof typeof ARGO_RUN_ERROR_CODES];

export interface ArgoRpcRequest<P = Record<string, unknown>> {
  jsonrpc: '2.0';
  id: string | number;
  method: string;
  params?: P;
}

export interface ArgoRpcSuccess<R = unknown> {
  jsonrpc: '2.0';
  id: string | number;
  result: R;
}

export interface ArgoRpcErrorBody {
  code: number;
  message: string;
  data?: Record<string, unknown>;
}

export interface ArgoRpcError {
  jsonrpc: '2.0';
  id: string | number | null;
  error: ArgoRpcErrorBody;
}

export type ArgoRpcResponse<R = unknown> = ArgoRpcSuccess<R> | ArgoRpcError;

export type ArgoStreamEventType =
  | 'status'
  | 'text_delta'
  | 'reasoning_delta'
  | 'step_card'
  | 'todo_update'
  | 'artifacts_update'
  | 'awaiting_answer'
  | 'approval_request'
  | 'permission_denied'
  | 'pool_update'
  | 'config_update'
  | 'usage'
  | 'completed'
  | 'stopped'
  | 'uncertain'
  | 'failed'
  // DSH plugin management (argo-host-node)
  /** One chunk of a running pnpm install/update, streamed as produced. */
  | 'plugin_log'
  /** An installation moved between phases: installing (per registry), cancelling, applying. */
  | 'plugin_install_state'
  /** An update moved to its next step: checking, removing, installing, restoring. */
  | 'plugin_update_state'
  /** The profile composition changed; clients re-read `plugin.list`. */
  | 'plugin_changed'
  /** A manager invocation started or settled (diagnostic facts for the approval/audit trail). */
  | 'plugin_operation'
  /** A dependency build-script approval was requested, allowed, or denied (`kind: 'plugin_build'`); decide with `plugin.approval.resolve`. */
  | 'plugin_approval';

export interface ArgoStreamEvent<P = Record<string, unknown>> {
  seq: number;
  type: ArgoStreamEventType;
  timestamp: string;
  runId?: string;
  traceId?: string;
  workerId?: string;
  argoSessionId?: string;
  dshSessionId?: string;
  payload: P;
}

export interface ArgoRpcEventEnvelope<P = Record<string, unknown>> {
  jsonrpc: '2.0';
  method: 'argo.event';
  params: ArgoStreamEvent<P>;
}

export class ArgoRpcDomainError extends Error {
  readonly code: number;
  readonly data?: Record<string, unknown>;

  constructor(code: number, message: string, data?: Record<string, unknown>) {
    super(message);
    this.name = 'ArgoRpcDomainError';
    this.code = code;
    this.data = data;
  }
}

export function isRpcRequest(value: unknown): value is ArgoRpcRequest {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  return (
    obj.jsonrpc === '2.0' &&
    typeof obj.method === 'string' &&
    (typeof obj.id === 'string' || typeof obj.id === 'number')
  );
}

export function makeRpcSuccess<R>(id: string | number, result: R): ArgoRpcSuccess<R> {
  return { jsonrpc: '2.0', id, result };
}

export function makeRpcError(
  id: string | number | null,
  code: number,
  message: string,
  data?: Record<string, unknown>
): ArgoRpcError {
  return {
    jsonrpc: '2.0',
    id,
    error: data ? { code, message, data } : { code, message },
  };
}

export function makeRpcEvent<P>(event: ArgoStreamEvent<P>): ArgoRpcEventEnvelope<P> {
  return {
    jsonrpc: '2.0',
    method: 'argo.event',
    params: event,
  };
}

// ---------------------------------------------------------------------------
// BYOK Provider Config (`apiKey` + `baseUrl`, dsh web style)
// ---------------------------------------------------------------------------

export interface ArgoProviderConfigInput {
  baseUrl: string;
  /** Optional on update: omit or leave undefined to preserve the previously saved key. */
  apiKey?: string;
  /** Optional default model id (e.g. `deepseek-chat`, `deepseek-reasoner`, `gpt-4.1`). */
  model?: string;
  /** Optional explicit wire protocol; auto-detected from `baseUrl` when omitted. */
  protocol?: LlmWireProtocol;
  /** Optional extra static headers (never logged in plaintext). */
  headers?: Record<string, string>;
}

export interface ArgoProviderConfigView {
  configured: boolean;
  baseUrl: string;
  protocol: LlmWireProtocol;
  model: string;
  apiKeySet: boolean;
  apiKeyMasked: string;
  availableModels: string[];
  source: 'stored' | 'env' | 'unconfigured';
  updatedAt: string;
}

export interface ArgoProviderTestResult {
  ok: boolean;
  status?: number;
  latencyMs: number;
  resolvedProtocol: LlmWireProtocol;
  endpoint: string;
  models: string[];
  error?: string;
}

// ---------------------------------------------------------------------------
// Runtime Handshake & Capabilities
// ---------------------------------------------------------------------------

export interface RuntimeHandshakeResult {
  protocolVersion: typeof ARGO_PROTOCOL_VERSION;
  pluginName: typeof ARGO_RUNTIME_PLUGIN_NAME;
  dshVersion: string;
  hostProfile: HostProfile;
  runtimeMode: 'superagent' | 'readonly';
  capabilities: ArgoCapability[];
  provider: ArgoProviderConfigView;
  pool: PoolSnapshot;
  /** Highest `seq` ever emitted by this host; monotonic across restarts once the event log is durable. */
  latestSeq: number;
  /** This host's own entry in the node registry (present on `argo-host-node`). */
  node?: ArgoNodeDescriptor;
  /** Node that receives dispatches which name no `targetNode` (present on `argo-host-node`). */
  selectedNode?: ArgoTargetNode;
  /** Durable event log bounds, so a client can tell whether its `fromSeq` is still replayable. */
  eventLog?: ArgoEventLogBounds;
}

// ---------------------------------------------------------------------------
// Node Routing Layer (Local Host / Remote Host)
// ---------------------------------------------------------------------------

/** `local` is the host answering the call; `remote:<name>` is a registered remote gateway. */
export type ArgoTargetNode = 'local' | `remote:${string}`;

export type ArgoNodeKind = 'local' | 'remote';

export interface ArgoNodeDescriptor {
  id: ArgoTargetNode;
  kind: ArgoNodeKind;
  label: string;
  /** Remote gateway base URL (`http://` or `https://`). Never carries credentials. Absent for `local`. */
  url?: string;
  /** Remote only: whether a bearer token is stored. The token itself is never projected. */
  tokenSet?: boolean;
  reachable?: boolean;
  /** Human-readable reason of the last failed probe (credentials redacted). */
  lastError?: string;
  latencyMs?: number;
  /** Id the remote host reports for itself, once a probe has succeeded. */
  remoteNodeId?: string;
  protocolVersion?: string;
  lastProbeAt?: string;
  updatedAt: string;
}

export interface ArgoNodeListResult {
  selected: ArgoTargetNode;
  nodes: ArgoNodeDescriptor[];
}

export interface ArgoNodeUpsertParams {
  /** Remote node name: lowercase letters, digits and dashes (`remote:` prefix is implied). */
  id: string;
  url: string;
  label?: string;
  /** Omit to keep the stored token; an empty string clears it. */
  token?: string;
}

export interface ArgoNodeProbeResult extends ArgoNodeDescriptor {
  ok: boolean;
  /** HTTP status of the probe when the gateway answered. */
  status?: number;
}

export interface ArgoEventLogBounds {
  /** Oldest `seq` still replayable (0 when the log is empty). */
  earliestSeq: number;
  latestSeq: number;
  retainedEvents: number;
}

export type SessionReconcileRecommendation =
  | 'safe_to_retry'
  | 'still_running'
  | 'verify_before_retry'
  | 'new_session_required'
  | 'create_new_session';

export interface SessionReconcileResult {
  argoSessionId: string;
  known: boolean;
  dshSessionId?: string;
  dshFingerprint?: string;
  workspaceExists: boolean;
  inFlightRunId?: string | null;
  /** Most recent run of the session as recorded in the durable run log, when one exists. */
  lastRun?: { runId: string; traceId?: string; status: string; updatedAt: string };
  /** `verify_before_retry`: the previous run was interrupted by a restart and its outcome is unknown. */
  recommendation: SessionReconcileRecommendation;
  latestSeq: number;
}

// ---------------------------------------------------------------------------
// Super-Agent Worker Pool Contracts
// ---------------------------------------------------------------------------

export type PoolWorkerRole = 'supervisor' | 'worker';

export type PoolWorkerStatus =
  | 'idle'
  | 'queued'
  | 'working'
  | 'awaiting_answer'
  | 'awaiting_review'
  | 'blocked'
  | 'stopped'
  | 'completed';

export interface PoolWorkerNode {
  id: string;
  role: PoolWorkerRole;
  spaceId: string;
  actorId: string;
  ticketId: string;
  argoSessionId: string;
  dshSessionId?: string;
  dshFingerprint?: string;
  workspacePath?: string;
  parentWorkerId?: string;
  title: string;
  prompt: string;
  status: PoolWorkerStatus;
  activeRunId?: string;
  modelLabel?: string;
  currentStepLabel?: string;
  attentionQuestion?: string;
  errorDetail?: string;
  /** Stable failure classification of `errorDetail` (see `ARGO_RUN_ERROR_CODES`). */
  errorCode?: ArgoRunErrorCode;
  artifactCount: number;
  contextUsed?: number;
  contextSize?: number;
  /** Owning execution node (`local`, or `remote:<name>` for a worker mirrored from a remote gateway). */
  nodeId?: ArgoTargetNode;
  lastHeartbeatAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface StarboatAggregate {
  state: 'idle' | 'working' | 'needs_attention' | 'completed';
  activeCount: number;
  queuedCount: number;
  pendingReviewCount: number;
  pendingAnswerCount: number;
  pendingApprovalCount: number;
  blockedCount: number;
  bannerLabel: { zh: string; en: string };
}

export interface PoolSnapshot {
  supervisorId: string;
  maxWorkers: number;
  activeCount: number;
  queuedCount: number;
  attentionCount: number;
  idleCapacity: number;
  workers: PoolWorkerNode[];
  starboat: StarboatAggregate;
}

export interface PoolDispatchParams {
  spaceId: string;
  actorId: string;
  title: string;
  prompt: string;
  parentWorkerId?: string;
  model?: string;
  docs?: Array<{ id: string; name: string; version: number; body: string }>;
  language?: 'zh' | 'en';
  /** Where to execute. Omitted: the selected node (`local` until `runtime.nodes.select` changes it). */
  targetNode?: ArgoTargetNode;
  /**
   * Idempotency key for retries: a repeated dispatch with the same key returns the worker the
   * first call created instead of starting another one. Without it every call dispatches anew.
   */
  idempotencyKey?: string;
}

// ---------------------------------------------------------------------------
// Workspace Contracts (ETag + Truncation Guard)
// ---------------------------------------------------------------------------

export interface WorkspaceFileEntry {
  path: string;
  name: string;
  sizeBytes: number;
  ext: string;
  isOutput: boolean;
  updatedAt: string;
}

export interface WorkspaceReadResult {
  path: string;
  content: string;
  etag: string;
  sizeBytes: number;
  truncated: boolean;
}

export interface WorkspaceWriteParams {
  argoSessionId: string;
  path: string;
  content: string;
  expectedEtag?: string;
  /** Must be omitted or false; clients cannot overwrite using a truncated preview. */
  sourceTruncated?: boolean;
}

// ---------------------------------------------------------------------------
// Mobile Delivery Tickets (start → poll → sign-off, shared by every host profile)
// ---------------------------------------------------------------------------

/** Person stages (Attention): awaiting_answer, awaiting_review, blocked. Automated: queued, working, waiting. Terminal: ended. */
export type TicketStage =
  | 'awaiting_answer'
  | 'awaiting_review'
  | 'blocked'
  | 'queued'
  | 'working'
  | 'waiting'
  | 'ended';

export type TicketOutcome = 'completed' | 'stopped_by_person' | 'dropped' | null;

export interface MobileTurnProjection {
  stage: TicketStage;
  outcome: TicketOutcome;
  statusBadge: { zh: string; en: string };
  boatState: 'Idle' | 'Working' | 'NeedsAttention' | 'Completed';
  allowedActions: ('open_canvas' | 'sign_off' | 'link_goal')[];
  signedOff: boolean;
}

/** Only the current ticket and its first readable deliverable, projected once for the phone UI. */
export interface MobileDeliveryView extends MobileTurnProjection {
  id: string;
  workerId: string;
  argoSessionId: string;
  /** True while the ticket is queued or working, i.e. the client should keep polling. */
  pending: boolean;
  responseText: string;
  stepSummary: string[];
  artifactTitle: string;
  artifactExt: string;
  artifactBody: string;
  artifactPath: string;
}

export interface TicketParams {
  ticketId: string;
  language: 'zh' | 'en';
}

// ---------------------------------------------------------------------------
// Upgradeable Runtime & Plugin / MCP Extension Contracts (3 Reserved Seams)
// ---------------------------------------------------------------------------

export type RuntimeBundleSource = 'active' | 'previous' | 'bundled';

export interface RuntimeBundleManifest {
  runtimeVersion: string;
  dshVersion: string;
  minProtocolVersion: string;
  maxProtocolVersion: string;
  hostProfile: HostProfile;
  entry: string;
  sha256: string;
  signature?: string;
  publishedAt?: string;
}

export interface RuntimeVersionInfo {
  runtimeVersion: string;
  dshVersion: string;
  protocolVersion: typeof ARGO_PROTOCOL_VERSION;
  hostProfile: HostProfile;
  bundleSource: RuntimeBundleSource;
  activeSha256?: string;
  capabilities: ArgoCapability[];
}

export type PluginKind = 'skill' | 'js-tool' | 'wasm-tool';

export interface PluginPermissions {
  workspace?: 'none' | 'read' | 'write';
  networkDomains?: string[];
  requiresApprovalFor?: string[];
}

export interface PluginDescriptor {
  id: string;
  version: string;
  kind: PluginKind;
  name: string;
  description?: string;
  entry: string;
  sha256?: string;
  enabled: boolean;
  permissions: PluginPermissions;
  installedAt: string;
}

export type McpTransportKind = 'http' | 'sse' | 'stdio';

export interface McpServerDescriptor {
  id: string;
  name: string;
  transport: McpTransportKind;
  url?: string;
  command?: string;
  enabled: boolean;
  connected: boolean;
  toolNames: string[];
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// DSH Plugin Management Contracts (`plugin.*`, bridged from `@deepseek-ai/dsh-plugin-manager`)
//
// Bundles are npm packages declaring `dsh.bundle` in their manifest; entries are the live
// Loader rows they contribute. The kernel projects display text once (`zh` falls back to `en`)
// so thin clients bind declaratively. Mutations return a structured result instead of throwing:
// `ok` is the client's branch, `application` says whether a restart is still needed.
// ---------------------------------------------------------------------------

/** Display text projected by the kernel; `zh` already fell back to `en` when untranslated. */
export interface ArgoPluginText {
  zh: string;
  en: string;
}

/** A package whose `engines.dsh` or DSH peers reject the running DSH version, without an exemption. */
export interface ArgoPluginIncompatibility {
  name: string;
  version: string;
  runtimeVersion: string;
  /** Only the unmet requirements, keyed `engines.dsh` or by DSH peer package name. */
  requirements: Record<string, string>;
}

export interface ArgoPluginError {
  code: string;
  diagnostic?: string;
  incompatible?: ArgoPluginIncompatibility[];
  platforms?: string[];
}

export type ArgoPluginBundleAvailability = 'installation' | 'profile' | 'missing';
export type ArgoPluginReadOnlyReason = 'management-required' | 'unaddressable';

/** One row a bundle's patch declares, with its live entry while the bundle contributes it. */
export interface ArgoPluginBundleRow {
  rowId: string;
  moduleName: string;
  entryId?: string;
  title: ArgoPluginText;
}

/** One shipped, installed, or discoverable DSH bundle. */
export interface ArgoPluginBundle {
  /** Package name; also the `id` accepted by `plugin.enable` / `plugin.disable` / `plugin.remove`. */
  name: string;
  title: ArgoPluginText;
  description: ArgoPluginText;
  /** Shipped optional or on-demand official catalog entry, independent of installation. */
  official: boolean;
  /** Shipped switched off for the person to turn on; never removable. */
  optional: boolean;
  availability: ArgoPluginBundleAvailability;
  installed: boolean;
  /** Selected in the profile manifest; a selected bundle may still carry a load `error`. */
  enabled: boolean;
  removable: boolean;
  version?: string;
  /** Installable `pnpm add` spec of a profile dependency. */
  source?: string;
  /** Offered install spec for an official catalog entry that is not installed yet. */
  installTarget?: { spec: string; version: string };
  /** How `plugin.update` replaces the bundle; absent when it cannot. */
  update?: 'registry' | 'git';
  readOnlyReason?: ArgoPluginReadOnlyReason;
  error?: ArgoPluginError;
  rows: ArgoPluginBundleRow[];
  /** Ids of built-in rows the bundle configures or disables without declaring them. */
  overrides: string[];
}

/** One running-profile Loader entry and whether the profile patch can toggle it. */
export interface ArgoPluginEntry {
  entryId: string;
  moduleName: string;
  title: ArgoPluginText;
  enabled: boolean;
  phase: string;
  /** The `id` accepted by `plugin.enable` / `plugin.disable` for this row; absent when read-only. */
  patchId?: string;
  readOnlyReason?: ArgoPluginReadOnlyReason;
  diagnostic?: string;
}

export interface ArgoPluginProfileInfo {
  /** Absolute directory of the persistent application-owned profile (`<dataDir>/profile`). */
  dir: string;
  dshVersion: string;
  /** Live recomposition: installs and toggles apply without a restart. */
  hmr: boolean;
  packageManager: { source: 'bundled' | 'system' | 'none'; version?: string };
}

/** Dependency build scripts pnpm blocked; the person approves them through `approval.resolve`. */
export interface ArgoPluginBuildApproval {
  approvalId: string;
  kind: 'plugin_build';
  status: 'pending' | 'allowed' | 'denied';
  operation: 'install' | 'update';
  requestId: string;
  spec: string;
  name?: string;
  version?: string;
  enabled: boolean;
  registry?: string;
  /** Exact `allowBuilds` keys pnpm reported as undecided. */
  pendingBuilds: string[];
  createdAt: string;
  resolvedAt?: string;
  note?: string;
}

export interface ArgoPluginListResult {
  /** Legacy flat seam kept for host-embedded skill / js-tool descriptors; empty on argo-host-node. */
  plugins: PluginDescriptor[];
  bundles: ArgoPluginBundle[];
  entries: ArgoPluginEntry[];
  /** Build-script approvals still waiting for a decision (survive client reconnects within one host run). */
  pendingApprovals: ArgoPluginBuildApproval[];
  profile: ArgoPluginProfileInfo;
}

export interface ArgoPluginInspectParams {
  /** Registry name[@range], absolute path, Git address, or tarball URL. */
  spec?: string;
  /** A bundle name from `plugin.list`; an uninstalled official entry answers from the offline catalog. */
  name?: string;
  registry?: string;
}

export interface ArgoPluginInspectResult {
  status: 'accepted' | 'refused';
  spec: string;
  kind?: 'registry' | 'path' | 'git' | 'tarball';
  name?: string;
  version?: string;
  description?: string;
  /** Whether the package declares a DSH bundle; null when the spec form cannot say before fetching. */
  bundle?: boolean | null;
  registry?: string | null;
  /** Host a Git or tarball spec is fetched from. */
  host?: string;
  problem?: 'invalid-spec' | 'already-installed' | 'not-found' | 'not-a-package' | 'not-a-bundle' | 'network' | 'unknown';
  reason?: string;
  registries?: Array<string | null>;
  /** Official catalog membership: `false` means `plugin.install` requires `acceptRisk: true`. */
  official: boolean;
}

export interface ArgoPluginInstallParams {
  /** Registry name[@range], absolute path, Git address, or tarball URL. */
  spec?: string;
  /** A bundle name from `plugin.list`; an official catalog entry installs its offered `installTarget.spec`. */
  name?: string;
  /** Activate the installed bundle; defaults to true. */
  enabled?: boolean;
  /** Caller-generated id naming the `plugin_log` / `plugin_install_state` stream and `plugin.cancelInstall`. */
  requestId?: string;
  /** Exact `allowBuilds` keys the person approved through `approval.resolve` for a pending approval. */
  approvedBuilds?: string[];
  /** Registry asked first, as an http(s) URL. */
  registry?: string;
  saveExact?: boolean;
  /** Explicit confirmation of the host-process risk for sources outside the official catalog. */
  acceptRisk?: boolean;
  /** Recorded on the audit trail; defaults to the host's actor. */
  actorId?: string;
}

export interface ArgoPluginUpdateParams {
  name: string;
  /** Exact version newer than the installed one; for a `git` bundle the target commit spec goes in `spec`. */
  version: string;
  spec?: string;
  requestId?: string;
  approvedBuilds?: string[];
  registry?: string;
  actorId?: string;
}

export type ArgoPluginApplication = 'applied' | 'restart-required' | 'overridden' | 'failed' | 'cancelled';
export type ArgoPluginRestartReason = 'no-hmr' | 'package-moved' | 'host-module' | 'unmanaged-plugin' | 'module-comparison';
export type ArgoPluginFailureKind =
  | 'pnpm-missing'
  | 'timeout'
  | 'not-found'
  | 'no-matching-version'
  | 'network'
  | 'disk-full'
  | 'permission'
  | 'build-blocked'
  | 'integrity'
  | 'unknown';

/** Last pnpm run of an operation, as the manager classified it. */
export interface ArgoPluginPackageResult {
  exitCode: number;
  output: string;
  truncated: boolean;
  kind?: ArgoPluginFailureKind;
  timedOut?: boolean;
  /** Unabridged diagnostic log under the profile's `.plugin-manager/logs`. */
  logPath: string;
}

/** Persisted change and independently observed application outcome of one mutation. */
export interface ArgoPluginChangeResult {
  /** `application === 'applied'`. */
  ok: boolean;
  changed: boolean;
  application: ArgoPluginApplication;
  restartReason?: ArgoPluginRestartReason;
  stage: 'install' | 'enable' | 'remove' | 'check';
  target: string;
  bundle?: string;
  version?: string;
  enabled?: boolean;
  error?: ArgoPluginError;
  warnings?: string[];
  packageResult?: ArgoPluginPackageResult;
  /** Build scripts pnpm blocked; non-empty means an approval was requested. */
  pendingBuilds?: string[];
  approvedBuilds?: string[];
  registries?: Array<string | null>;
  failedAt?: 'registry' | 'spec-host';
  /** Present when the run stopped on `pendingBuilds`: resolve it with `approval.resolve`. */
  approvalId?: string;
}

export interface ArgoPluginUpdateResult {
  from: string;
  to: string;
  step: 'check' | 'remove' | 'install';
  result: ArgoPluginChangeResult;
  /** Reinstallation of the removed version after the target failed or was cancelled. */
  restore?: ArgoPluginChangeResult;
}

export interface ArgoPluginRegistryAttempt {
  registry: string | null;
  problem?: 'not-found' | 'network' | 'unknown';
  reason?: string;
}

export interface ArgoPluginVersion {
  version: string;
  publishedAt?: string;
  tags: string[];
  prerelease: boolean;
  deprecated?: string;
  bundle: boolean;
  incompatible?: ArgoPluginIncompatibility;
}

export type ArgoPluginVersionList =
  | {
      status: 'listed';
      installed: string;
      registry: string | null;
      versions: ArgoPluginVersion[];
      omitted: number;
      attempts: ArgoPluginRegistryAttempt[];
    }
  | {
      status: 'refused';
      problem: 'not-updatable' | 'not-found' | 'network' | 'unknown';
      reason: string;
      attempts: ArgoPluginRegistryAttempt[];
    };

export type ArgoPluginCancelStatus = 'cancelled' | 'too-late' | 'not-running';

export interface ArgoPluginCancelResult {
  requestId: string;
  status: ArgoPluginCancelStatus;
}

export interface ArgoPluginWaitResult {
  requestId: string;
  /** `not-running` establishes neither success nor cancellation. */
  status: 'settled' | 'not-running';
  result: ArgoPluginChangeResult | null;
}

/** One operation or approval decision from the host's plugin audit trail (newest first). */
export interface ArgoPluginAuditRecord {
  id: string;
  timestamp: string;
  event: ArgoPluginAuditEvent;
  actorId: string;
  detail: string;
}

export type ArgoPluginAuditEvent =
  | 'plugin.install'
  | 'plugin.update'
  | 'plugin.enable'
  | 'plugin.disable'
  | 'plugin.remove'
  | 'plugin.cancel'
  | 'plugin.build_approval.requested'
  | 'plugin.build_approval.allowed'
  | 'plugin.build_approval.denied';

/**
 * Resolve one plugin dependency build-script approval. Deliberately separate from `approval.resolve`, which
 * answers DSH *tool* approvals inside a run: build approvals change the host profile for every session.
 */
export interface ArgoPluginApprovalResolveParams {
  approvalId: string;
  decision: 'allow' | 'deny';
  note?: string;
  /** Recorded on the audit trail; defaults to the host's actor. */
  actorId?: string;
}

export interface ArgoPluginApprovalResolveResult {
  approvalId: string;
  status: 'allowed' | 'denied';
  /** `allow` retried the blocked operation with the approved scripts. */
  retried: boolean;
  /** Outcome of the retry, present when `retried` is true. */
  result?: ArgoPluginChangeResult | ArgoPluginUpdateResult;
  /** The retry stopped on further blocked scripts; decide this one next. */
  nextApprovalId?: string;
}

/** Build-script approval lifecycle; `requested` is what a client shows for a decision. */
export interface ArgoPluginApprovalEvent {
  kind: 'plugin_build';
  phase: 'requested' | 'allowed' | 'denied';
  approval: ArgoPluginBuildApproval;
  result?: ArgoPluginChangeResult | ArgoPluginUpdateResult;
  /** Plain-language risk text to show beside the decision, on `requested`. */
  risk?: ArgoPluginText;
}

export interface ArgoPluginLogChunk {
  requestId?: string;
  jobId: string;
  stream: 'stdout' | 'stderr';
  text: string;
  /** Present on the chunk that ends a run. */
  exitCode?: number | null;
  argv?: string[];
}

export interface ArgoPluginInstallState {
  requestId: string;
  phase: 'installing' | 'cancelling' | 'applying';
  attempt?: { registry: string | null; index: number; total: number };
}

export interface ArgoPluginUpdateState {
  requestId: string;
  step: 'checking' | 'removing' | 'installing' | 'restoring';
}

/** Everything argo-host-node exposes for DSH plugin management; absent on host-embedded. */
export interface ArgoPluginManagerHandlers {
  list(): Promise<ArgoPluginListResult>;
  inspect(params: ArgoPluginInspectParams): Promise<ArgoPluginInspectResult>;
  install(params: ArgoPluginInstallParams): Promise<ArgoPluginChangeResult>;
  update(params: ArgoPluginUpdateParams): Promise<ArgoPluginUpdateResult>;
  /** `id` is a bundle name or an entry `patchId` from `plugin.list`; `actorId` is recorded on the audit trail. */
  setEnabled(params: { id: string; enabled: boolean; actorId?: string }): Promise<ArgoPluginChangeResult>;
  remove(params: { name: string; actorId?: string }): Promise<ArgoPluginChangeResult>;
  cancelInstall(params: { requestId: string }): Promise<ArgoPluginCancelResult>;
  waitInstall(params: { requestId: string }): Promise<ArgoPluginWaitResult>;
  listVersions(params: { name: string; registry?: string }): Promise<ArgoPluginVersionList>;
  auditList(limit?: number): Promise<ArgoPluginAuditRecord[]>;
  /** Resolves one `plugin_build` approval; `allow` retries the blocked operation with the approved scripts. */
  resolveBuildApproval(params: ArgoPluginApprovalResolveParams): Promise<ArgoPluginApprovalResolveResult>;
}

// ---------------------------------------------------------------------------
// Protocol Method Map (9 stable domains: 6 core + 3 reserved extension seams)
// ---------------------------------------------------------------------------

export type ArgoRpcMethod =
  | 'runtime.handshake'
  | 'runtime.health'
  | 'runtime.version'
  | 'runtime.upgrade.check'
  | 'runtime.upgrade.apply'
  | 'runtime.upgrade.rollback'
  | 'runtime.config.get'
  | 'runtime.config.set'
  | 'runtime.config.test'
  | 'runtime.nodes.list'
  | 'runtime.nodes.select'
  | 'runtime.nodes.upsert'
  | 'runtime.nodes.remove'
  | 'runtime.nodes.probe'
  | 'pool.overview'
  | 'pool.list'
  | 'pool.dispatch'
  | 'pool.inspect'
  | 'pool.send'
  | 'pool.stop'
  | 'ticket.start'
  | 'ticket.get'
  | 'ticket.approve'
  | 'session.list'
  | 'session.reconcile'
  | 'session.close'
  | 'run.start'
  | 'run.cancel'
  | 'run.answer'
  | 'workspace.tree'
  | 'workspace.read'
  | 'workspace.write'
  | 'approval.list'
  | 'approval.resolve'
  | 'identity.profile'
  | 'identity.audit.list'
  | 'plugin.list'
  | 'plugin.inspect'
  | 'plugin.install'
  | 'plugin.update'
  | 'plugin.enable'
  | 'plugin.disable'
  | 'plugin.remove'
  | 'plugin.cancelInstall'
  | 'plugin.waitInstall'
  | 'plugin.listVersions'
  | 'plugin.audit.list'
  | 'plugin.approval.resolve'
  | 'mcp.list'
  | 'mcp.connect'
  | 'mcp.disconnect'
  | 'mcp.tools';

// ---------------------------------------------------------------------------
// Host Adapter Seam (shared by host-node and host-embedded)
// ---------------------------------------------------------------------------

export interface HostKvAdapter {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface HostSecretAdapter {
  getSecret(key: string): Promise<string | undefined>;
  setSecret(key: string, value: string): Promise<void>;
  deleteSecret(key: string): Promise<void>;
}

export interface HostFsAdapter {
  exists(absPath: string): Promise<boolean>;
  mkdir(absPath: string): Promise<void>;
  readText(absPath: string): Promise<string>;
  writeText(absPath: string, content: string): Promise<void>;
  listDir(absPath: string): Promise<Array<{ name: string; isDir: boolean; sizeBytes: number; updatedAt: string }>>;
}

export type HostFetchCaller = 'kernel' | `plugin:${string}`;

export interface HostFetchContext {
  caller: HostFetchCaller;
}

export type HostFetch = (url: string, init?: RequestInit, context?: HostFetchContext) => Promise<Response>;

export interface HostAdapter {
  profile: HostProfile;
  capabilities: ArgoCapability[];
  dataDir: string;
  /** Isolated root directory for installed plugins/skills (never shares kernel secrets). */
  pluginsDir?: string;
  /** Runtime version metadata injected by native RuntimeBundleResolver. */
  runtimeVersion?: string;
  bundleSource?: RuntimeBundleSource;
  activeSha256?: string;
  kv: HostKvAdapter;
  secrets: HostSecretAdapter;
  fs: HostFsAdapter;
  fetch: HostFetch;
  env?: Record<string, string | undefined>;
}
