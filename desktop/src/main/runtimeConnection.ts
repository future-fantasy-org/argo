import crypto from 'node:crypto';
import {
  DesktopBridgeError,
  redactSecretText,
  sanitizeForRenderer,
  type DesktopBridgeErrorCode,
  type RemoteNodeTestResult,
  type RuntimeHealthView,
} from '../shared/bridge.js';

/**
 * The single active attachment of the desktop shell. Exactly one endpoint is connected at a time:
 * the embedded local `argo-host-node` (loopback, dynamic port, spawned by this process) or a
 * remote `argo-host-node` (TLS / loopback-only http + bearer token held in OS credential storage).
 * Both speak the same Argo Protocol (`POST /v1/rpc`, `GET /v1/rpc/events?fromSeq=`), so the
 * supervisor only needs to swap the base URL and the `Authorization` header.
 */
export type LocalRuntimeEndpoint = {
  kind: 'local';
  id: typeof LOCAL_ENDPOINT_ID;
  name: string;
  host: string;
  port: number;
  token: string;
};

export type RemoteRuntimeEndpoint = {
  kind: 'remote';
  id: string;
  name: string;
  baseUrl: string;
  token: string;
};

export type RuntimeEndpoint = LocalRuntimeEndpoint | RemoteRuntimeEndpoint;

export const LOCAL_ENDPOINT_ID = 'local';

/** Mirrors `ARGO_PROTOCOL_VERSION` in runtime/src/protocol.ts. */
export const ARGO_PROTOCOL_VERSION = '1.0' as const;
/** Mirrors `ARGO_RUNTIME_PLUGIN_NAME` in runtime/src/protocol.ts. */
export const ARGO_RUNTIME_PLUGIN_NAME = 'argo-runtime' as const;

/** Mirrors `ARGO_RPC_ERROR_CODES.METHOD_NOT_FOUND` in runtime/src/protocol.ts (JSON-RPC 2.0 standard code). */
export const RPC_METHOD_NOT_FOUND = -32601;

export function resolveRuntimeUrl(endpoint: RuntimeEndpoint, pathname: string): string {
  return endpoint.kind === 'local'
    ? `http://${endpoint.host}:${endpoint.port}${pathname}`
    : `${endpoint.baseUrl}${pathname}`;
}

export function runtimeAuthorization(endpoint: RuntimeEndpoint): string {
  return `Bearer ${endpoint.token}`;
}

export function endpointSecrets(endpoint: RuntimeEndpoint | null | undefined): string[] {
  return endpoint?.token ? [endpoint.token] : [];
}

function redact(text: string, secrets: readonly string[]): string {
  return redactSecretText(text, secrets);
}

function isRedirect(response: Response): boolean {
  return response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400);
}

function failureCode(endpoint: RuntimeEndpoint, remoteCode: 'NODE_UNREACHABLE' | 'NODE_AUTH_FAILED'): DesktopBridgeErrorCode {
  return endpoint.kind === 'remote' ? remoteCode : 'RUNTIME_UNAVAILABLE';
}

function detailFromErrorBody(body: unknown): string {
  const errPayload = body as { error?: string; code?: number } | null;
  if (errPayload?.error) {
    return `: ${errPayload.error}${errPayload.code ? ` (${errPayload.code})` : ''}`;
  }
  return '';
}

/**
 * Performs an authenticated request against a runtime endpoint and normalises every failure into a
 * `DesktopBridgeError` with a stable code. Redirects are never followed: the bearer token must only
 * reach the validated node URL, so a 3xx is reported instead of silently re-sending the credential
 * elsewhere. Network/timeout problems never leak the URL query or token.
 */
export async function fetchRuntime(
  endpoint: RuntimeEndpoint,
  pathname: string,
  init: RequestInit = {}
): Promise<Response> {
  const url = resolveRuntimeUrl(endpoint, pathname);
  const headers = new Headers(init.headers);
  headers.set('Authorization', runtimeAuthorization(endpoint));

  let response: Response;
  try {
    response = await fetch(url, { ...init, headers, redirect: 'manual' });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new DesktopBridgeError(
      failureCode(endpoint, 'NODE_UNREACHABLE'),
      redact(`Runtime request failed: ${msg}`, endpointSecrets(endpoint))
    );
  }

  const label = endpoint.kind === 'remote' ? 'Remote node' : 'Runtime';

  if (isRedirect(response)) {
    void response.body?.cancel().catch(() => undefined);
    throw new DesktopBridgeError(
      failureCode(endpoint, 'NODE_UNREACHABLE'),
      redact(
        `${label} redirected with HTTP ${response.status} on ${pathname}; redirects are refused for authenticated requests`,
        endpointSecrets(endpoint)
      )
    );
  }

  if (!response.ok) {
    let detail = '';
    try {
      detail = detailFromErrorBody(await response.json());
    } catch {
      // Ignore non-JSON error body.
    }
    const code = failureCode(
      endpoint,
      response.status === 401 || response.status === 403 ? 'NODE_AUTH_FAILED' : 'NODE_UNREACHABLE'
    );
    throw new DesktopBridgeError(
      code,
      redact(`${label} HTTP ${response.status} on ${pathname}${detail}`, endpointSecrets(endpoint))
    );
  }
  return response;
}

export interface RemoteProbeInput {
  id: string | null;
  name: string;
  baseUrl: string;
  token: string;
}

/** Facts the desktop relies on from a verified `runtime.handshake` result. */
export interface RemoteHandshakeFacts {
  protocolVersion: string;
  dshVersion: string;
  runtimeMode: 'superagent' | 'readonly';
  latestSeq: number;
  capabilities: string[];
}

export type RemoteHandshakeParseResult =
  | { ok: true; facts: RemoteHandshakeFacts }
  | { ok: false; reason: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function describe(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  return typeof value === 'string' ? `"${value}"` : String(value);
}

/**
 * Strict contract check for a `runtime.handshake` response from a remote node
 * (`RuntimeHandshakeResult` in runtime/src/protocol.ts). Anything partial, embedded, foreign, or
 * speaking another protocol version is refused so a degraded or unrelated endpoint can never be
 * presented as a usable remote worker.
 */
export function parseRemoteHandshake(payload: unknown, expectedId: string): RemoteHandshakeParseResult {
  if (!isPlainObject(payload)) {
    return { ok: false, reason: 'Handshake response is not a JSON object' };
  }
  if (payload.jsonrpc !== '2.0') {
    return { ok: false, reason: 'Handshake response is not JSON-RPC 2.0' };
  }
  if (payload.id !== expectedId) {
    return { ok: false, reason: 'Handshake response id does not match the request' };
  }
  if (payload.error !== undefined && payload.error !== null) {
    const err = isPlainObject(payload.error) ? payload.error : {};
    return {
      ok: false,
      reason: `Handshake returned an error (${describe(err.code)}): ${describe(err.message)}`,
    };
  }

  const result = payload.result;
  if (!isPlainObject(result)) {
    return { ok: false, reason: 'Handshake result is missing or not an object' };
  }
  if (typeof result.hostProfile !== 'string') {
    return { ok: false, reason: 'Handshake hostProfile is missing or invalid' };
  }
  if (result.hostProfile !== 'node') {
    return {
      ok: false,
      reason: `Remote endpoint is a ${describe(result.hostProfile)} host, not a full argo-host-node (hostProfile "node")`,
    };
  }
  if (result.protocolVersion !== ARGO_PROTOCOL_VERSION) {
    return {
      ok: false,
      reason: `Remote node speaks Argo Protocol ${describe(result.protocolVersion)}; this desktop supports ${ARGO_PROTOCOL_VERSION}`,
    };
  }
  if (result.pluginName !== ARGO_RUNTIME_PLUGIN_NAME) {
    return {
      ok: false,
      reason: `Remote endpoint serves plugin ${describe(result.pluginName)}, not "${ARGO_RUNTIME_PLUGIN_NAME}"`,
    };
  }
  if (result.runtimeMode !== 'superagent' && result.runtimeMode !== 'readonly') {
    return { ok: false, reason: 'Handshake runtimeMode is missing or invalid' };
  }
  if (typeof result.dshVersion !== 'string' || !result.dshVersion.trim()) {
    return { ok: false, reason: 'Handshake dshVersion is missing or invalid' };
  }
  if (!Array.isArray(result.capabilities) || result.capabilities.some((item) => typeof item !== 'string')) {
    return { ok: false, reason: 'Handshake capabilities are missing or invalid' };
  }
  if (typeof result.latestSeq !== 'number' || !Number.isSafeInteger(result.latestSeq) || result.latestSeq < 0) {
    return { ok: false, reason: 'Handshake latestSeq is missing or invalid' };
  }

  return {
    ok: true,
    facts: {
      protocolVersion: result.protocolVersion,
      dshVersion: result.dshVersion,
      runtimeMode: result.runtimeMode,
      latestSeq: result.latestSeq,
      capabilities: result.capabilities as string[],
    },
  };
}

/**
 * Verifies that a remote endpoint is a full `argo-host-node` speaking the supported Argo Protocol
 * before the shell attaches to it. Both `/v1/health` and the real `runtime.handshake` RPC must
 * report a `node` host; `host-embedded` light-demo endpoints, partial handshake bodies and other
 * protocol versions are rejected explicitly (no fake success).
 */
export async function probeRemoteNode(input: RemoteProbeInput, timeoutMs = 8_000): Promise<RemoteNodeTestResult> {
  const endpoint: RemoteRuntimeEndpoint = {
    kind: 'remote',
    id: input.id ?? 'probe',
    name: input.name,
    baseUrl: input.baseUrl,
    token: input.token,
  };
  const started = Date.now();
  const fail = (code: DesktopBridgeErrorCode, message: string): RemoteNodeTestResult => ({
    ok: false,
    nodeId: input.id,
    latencyMs: Date.now() - started,
    errorCode: code,
    error: redact(message, endpointSecrets(endpoint)),
  });

  if (!input.token) {
    return fail('NODE_AUTH_FAILED', 'Remote node token is required');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();

  /** Maps a failed probe step to a result; timeouts get an explicit reason instead of a raw abort error. */
  const failed = (err: unknown): RemoteNodeTestResult => {
    if (controller.signal.aborted) {
      return fail('NODE_UNREACHABLE', `Remote node did not answer within ${timeoutMs}ms`);
    }
    const { code, message } = unwrapBridgeError(err, endpoint);
    return fail(code, message);
  };

  try {
    let health: RuntimeHealthView;
    try {
      const res = await fetchRuntime(endpoint, '/v1/health', { method: 'GET', signal: controller.signal });
      health = sanitizeForRenderer((await res.json()) as RuntimeHealthView, endpointSecrets(endpoint));
    } catch (err) {
      return failed(err);
    }

    if (!health || health.ok !== true) {
      return fail('NODE_UNREACHABLE', 'Remote node health check did not report ok');
    }
    if (health.hostProfile !== 'node') {
      return fail(
        'NODE_INCOMPATIBLE',
        `Remote endpoint is a ${describe(health.hostProfile)} host, not a full argo-host-node (hostProfile "node")`
      );
    }

    const probeId = crypto.randomUUID();
    let payload: unknown;
    try {
      const res = await fetchRuntime(endpoint, '/v1/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: probeId, method: 'runtime.handshake', params: {} }),
        signal: controller.signal,
      });
      payload = await res.json();
    } catch (err) {
      return failed(err);
    }

    const handshake = parseRemoteHandshake(payload, probeId);
    if (!handshake.ok) {
      return fail('NODE_INCOMPATIBLE', `Remote node handshake rejected: ${handshake.reason}`);
    }

    return {
      ok: true,
      nodeId: input.id,
      latencyMs: Date.now() - started,
      protocolVersion: handshake.facts.protocolVersion,
      dshVersion: handshake.facts.dshVersion,
      runtimeMode: handshake.facts.runtimeMode,
      latestSeq: handshake.facts.latestSeq,
      hostProfile: 'node',
      capabilities: handshake.facts.capabilities,
    };
  } finally {
    clearTimeout(timer);
  }
}

export function unwrapBridgeError(
  err: unknown,
  endpoint: RuntimeEndpoint | null
): { code: DesktopBridgeErrorCode; message: string } {
  if (err instanceof DesktopBridgeError) {
    return { code: err.code, message: redact(err.message, endpointSecrets(endpoint)) };
  }
  const raw = err instanceof Error ? err.message : String(err);
  return { code: 'INTERNAL_ERROR', message: redact(raw, endpointSecrets(endpoint)) };
}

export function isMethodNotFoundRpcError(err: unknown): boolean {
  return err instanceof DesktopBridgeError && err.message.includes(`(${RPC_METHOD_NOT_FOUND})`);
}
