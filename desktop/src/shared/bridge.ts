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
} as const;

export type CompatHttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type DesktopBridgeErrorCode =
  | 'UNAUTHORIZED_CALLER'
  | 'INVALID_PARAMS'
  | 'METHOD_FORBIDDEN'
  | 'RUNTIME_UNAVAILABLE'
  | 'SUBSCRIPTION_LIMIT_EXCEEDED'
  | 'INTERNAL_ERROR';

export class DesktopBridgeError extends Error {
  readonly code: DesktopBridgeErrorCode;

  constructor(code: DesktopBridgeErrorCode, message: string) {
    super(message);
    this.name = 'DesktopBridgeError';
    this.code = code;
  }
}

export type RuntimeLifecycleState = 'stopped' | 'starting' | 'ready' | 'reconnecting' | 'error';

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
