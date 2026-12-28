/**
 * Shared typed contract between Electron main process, preload bridge, and renderer.
 * Zero Electron or Node.js runtime imports.
 */

export const ARGO_DESKTOP_APP_SCHEME = 'argo-app' as const;
export const ARGO_DESKTOP_RENDERER_HOST = 'renderer' as const;
export const ARGO_DESKTOP_RENDERER_ORIGIN = `${ARGO_DESKTOP_APP_SCHEME}://${ARGO_DESKTOP_RENDERER_HOST}` as const;
export const ARGO_DESKTOP_BRIDGE_GLOBAL = 'argoDesktop' as const;

export const IPC_CHANNELS = {
  RUNTIME_STATUS: 'argo:runtime:status',
  RUNTIME_HEALTH: 'argo:runtime:health',
  RUNTIME_RPC: 'argo:runtime:rpc',
  RUNTIME_COMPAT: 'argo:runtime:compat',
  RUNTIME_EVENTS_SUBSCRIBE: 'argo:runtime:events:subscribe',
  RUNTIME_EVENTS_UNSUBSCRIBE: 'argo:runtime:events:unsubscribe',
  RUNTIME_EVENT_PUSH: 'argo:runtime:event',
  RUNTIME_STATE_PUSH: 'argo:runtime:state',
  NODES_LIST: 'argo:nodes:list',
  NODES_CONFIGURE: 'argo:nodes:configure',
  NODES_REMOVE: 'argo:nodes:remove',
  NODES_SELECT: 'argo:nodes:select',
  NODES_TEST: 'argo:nodes:test',
} as const;

export type CompatHttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type DesktopBridgeErrorCode =
  | 'UNAUTHORIZED_CALLER'
  | 'INVALID_PARAMS'
  | 'METHOD_FORBIDDEN'
  | 'RUNTIME_UNAVAILABLE'
  | 'NODE_UNREACHABLE'
  | 'NODE_AUTH_FAILED'
  | 'NODE_INCOMPATIBLE'
  | 'SUBSCRIPTION_LIMIT_EXCEEDED'
  | 'INTERNAL_ERROR';

export class DesktopBridgeError extends Error {
  readonly code: DesktopBridgeErrorCode;
  /** Original JSON-RPC error code (e.g. -32601 METHOD_NOT_FOUND) when this error wraps a runtime RPC failure. */
  readonly rpcCode?: number;

  constructor(code: DesktopBridgeErrorCode, message: string, rpcCode?: number) {
    super(message);
    this.name = 'DesktopBridgeError';
    this.code = code;
    this.rpcCode = rpcCode;
  }
}

/**
 * Electron's `ipcRenderer.invoke` only preserves `error.message` when a handler rejects, so bridge-level
 * codes are serialised into a stable message prefix that the renderer can parse without guessing.
 */
export const BRIDGE_ERROR_CODE_PATTERN = /\[ARGO_BRIDGE_ERROR:([A-Z_]+)\]/;
export const RPC_ERROR_CODE_PATTERN = /\[ARGO_RPC_ERROR:(-?\d+)\]/;

export function formatBridgeError(error: DesktopBridgeError): string {
  const rpc = error.rpcCode !== undefined ? `[ARGO_RPC_ERROR:${error.rpcCode}] ` : '';
  return `${rpc}[ARGO_BRIDGE_ERROR:${error.code}] ${error.message}`;
}

/**
 * Electron's `ipcRenderer.invoke` only forwards `error.message` when a main-process handler rejects,
 * so every runtime/node handler rejection is passed through this before reaching the renderer. The
 * code and JSON-RPC code are encoded in the message prefix (`parseBridgeErrorMessage` inverts it).
 */
export function toIpcRejection(err: unknown): DesktopBridgeError {
  const source =
    err instanceof DesktopBridgeError
      ? err
      : new DesktopBridgeError('INTERNAL_ERROR', redactSecretText(err instanceof Error ? err.message : String(err)));
  return new DesktopBridgeError(source.code, formatBridgeError(source), source.rpcCode);
}

export interface ParsedBridgeError {
  code: DesktopBridgeErrorCode;
  rpcCode?: number;
  message: string;
}

/** Inverse of `formatBridgeError`; returns `null` for messages without the bridge prefix. */
export function parseBridgeErrorMessage(raw: string): ParsedBridgeError | null {
  const bridge = BRIDGE_ERROR_CODE_PATTERN.exec(raw);
  if (!bridge) return null;
  const rpc = RPC_ERROR_CODE_PATTERN.exec(raw);
  const tail = raw.slice(bridge.index + bridge[0].length).replace(/^\s+/, '');
  const rpcCode = rpc ? Number(rpc[1]) : undefined;
  return {
    code: bridge[1] as DesktopBridgeErrorCode,
    ...(rpcCode !== undefined && Number.isFinite(rpcCode) ? { rpcCode } : {}),
    message: tail,
  };
}

export type RuntimeLifecycleState = 'stopped' | 'starting' | 'ready' | 'reconnecting' | 'error';

export type RuntimeNodeKind = 'local' | 'remote';

/**
 * Sanitized node descriptor safe for renderer windows.
 * The remote bearer token never appears here: `authConfigured` only reports its presence.
 * The active node is also embedded in `DesktopRuntimeStatusView` so renderers can reset
 * node-bound state (sessions, drafts, seq cursors) whenever it changes.
 */
export interface RuntimeNodeView {
  id: string;
  kind: RuntimeNodeKind;
  name: string;
  /** Origin (+ optional path prefix) of a remote node. Always `null` for the local node. */
  url: string | null;
  authConfigured: boolean;
  authHint: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RemoteNodeConfigInput {
  id?: string;
  name: string;
  url: string;
  /** Omit or leave blank to keep the already stored token. */
  token?: string;
}

export interface RemoteNodeTestResult {
  ok: boolean;
  nodeId: string | null;
  latencyMs: number;
  protocolVersion?: string;
  dshVersion?: string;
  runtimeMode?: 'superagent' | 'readonly';
  /** Latest event `seq` reported by the verified handshake (each node numbers its own stream). */
  latestSeq?: number;
  hostProfile?: string;
  capabilities?: string[];
  errorCode?: DesktopBridgeErrorCode;
  error?: string;
}

/** Probe either a saved node (its stored token is used) or an unsaved configuration. */
export type RemoteNodeTestInput = { nodeId: string } | RemoteNodeConfigInput;

export interface RemoteNodeRemoved {
  removed: boolean;
  activeNodeId: string;
}

/**
 * Sanitized host runtime status safe to expose to renderer windows.
 * Intentionally omits runtime token, loopback URL, and raw environment variables.
 */
export interface DesktopRuntimeStatusView {
  state: RuntimeLifecycleState;
  protocolVersion: string | null;
  hostProfile: 'node';
  dshVersion: string | null;
  runtimeMode: 'superagent' | 'readonly' | null;
  restartCount: number;
  lastSeq: number;
  lastError: string | null;
  node: RuntimeNodeView;
}

export interface RuntimeHealthView {
  ok: boolean;
  mode?: string;
  protocolVersion?: string;
  hostProfile?: string;
  runtimeMode?: string;
  dshVersion?: string;
  permissionMode?: string;
  providerConfigured?: boolean;
  capabilities?: string[];
  defaultModel?: string;
  availableModels?: string[];
  activeSessions?: number;
  workerPool?: {
    active: number;
    max: number;
    queued: number;
    attention: number;
  };
}

export interface ArgoBridgeStreamEvent {
  seq: number;
  type: string;
  timestamp: string;
  runId?: string;
  traceId?: string;
  workerId?: string;
  argoSessionId?: string;
  dshSessionId?: string;
  payload: Record<string, unknown>;
}

export interface EventPushEnvelope {
  subscriptionId: string;
  event: ArgoBridgeStreamEvent;
}

export interface SubscribeEventsOptions {
  fromSeq?: number;
}

export interface SubscribeEventsResult {
  subscriptionId: string;
  fromSeq: number;
}

export interface DesktopCapabilities {
  transport: 'ipc';
  multiWindowSingleHost: boolean;
  eventStream: boolean;
  sandboxedRenderer: boolean;
  /** Main process can attach the shell to a remote `argo-host-node` (TLS + bearer token). */
  remoteNodes: boolean;
}

export interface ArgoDesktopBridge {
  readonly platform: string;
  readonly version: string;
  readonly capabilities: DesktopCapabilities;
  getHostStatus(): Promise<DesktopRuntimeStatusView>;
  getHealth(): Promise<RuntimeHealthView>;
  rpc<R = unknown>(method: string, params?: Record<string, unknown>): Promise<R>;
  compatRequest<R = unknown>(
    method: CompatHttpMethod,
    path: string,
    body?: Record<string, unknown>
  ): Promise<R>;
  subscribeEvents(
    options: SubscribeEventsOptions,
    listener: (event: ArgoBridgeStreamEvent) => void
  ): Promise<() => Promise<void>>;
  onHostStatus(listener: (status: DesktopRuntimeStatusView) => void): () => void;
  listNodes(): Promise<RuntimeNodeView[]>;
  /** Creates or updates a remote node. The token is written to OS credential storage and never echoed back. */
  configureNode(input: RemoteNodeConfigInput): Promise<RuntimeNodeView>;
  removeNode(nodeId: string): Promise<RemoteNodeRemoved>;
  /** Switches the single desktop host attachment between the embedded local runtime and a configured remote node. */
  selectNode(nodeId: string): Promise<DesktopRuntimeStatusView>;
  /** Probes a remote node (saved or unsaved) without changing the active attachment. */
  testNode(input: RemoteNodeTestInput): Promise<RemoteNodeTestResult>;
}

const SENSITIVE_KEYS = new Set([
  'token',
  'authtoken',
  'apikey',
  'api_key',
  'authorization',
  'secret',
  'password',
  'credential',
  'runtime_token',
  'argo_runtime_token',
]);

export function redactSecretText(input: string, secrets: readonly string[] = []): string {
  let out = input
    .replace(/Bearer\s+[A-Za-z0-9._\-~+/=]+/gi, 'Bearer [REDACTED]')
    .replace(/(["']?(?:token|apiKey|api_key|authorization|secret)["']?\s*[:=]\s*["']?)[^"',\s}]+/gi, '$1[REDACTED]')
    .replace(/([?&]token=)[^&\s]+/gi, '$1[REDACTED]');
  for (const secret of secrets) {
    if (secret && secret.length >= 6) {
      out = out.split(secret).join('[REDACTED]');
    }
  }
  return out;
}

/**
 * Recursively strips sensitive credential keys and redacts known secrets
 * before any object crosses the IPC boundary to a renderer.
 */
export function sanitizeForRenderer<T>(value: T, secrets: readonly string[] = []): T {
  if (typeof value === 'string') {
    return redactSecretText(value, secrets) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForRenderer(item, secrets)) as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(key.toLowerCase())) {
        continue;
      }
      out[key] = sanitizeForRenderer(val, secrets);
    }
    return out as T;
  }
  return value;
}
