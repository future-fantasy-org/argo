import { isIPv4 } from 'node:net';
import path from 'node:path';
import {
  ARGO_DESKTOP_APP_SCHEME,
  ARGO_DESKTOP_RENDERER_HOST,
  ARGO_DESKTOP_RENDERER_ORIGIN,
  DesktopBridgeError,
  type RemoteNodeConfigInput,
} from '../shared/bridge.js';

export interface SecurityOriginOptions {
  devOrigin?: string | null;
}

export interface SenderFrameLike {
  url: string;
}

export interface WebContentsLike {
  id: number;
  mainFrame: SenderFrameLike | null;
}

export interface IpcInvokeEventLike {
  sender: WebContentsLike;
  senderFrame: SenderFrameLike | null;
}

export const ALLOWED_RPC_NAMESPACES = new Set([
  'runtime',
  'config',
  'pool',
  'ticket',
  'session',
  'workspace',
  'identity',
  'plugin',
  'mcp',
]);

const ALLOWED_COMPAT_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const ALLOWED_COMPAT_PATH_PATTERNS: readonly RegExp[] = [
  /^\/v1\/superagent\/overview$/,
  /^\/v1\/superagent\/policy$/,
  /^\/v1\/superagent\/tickets$/,
  /^\/v1\/superagent\/tickets\/[^/?#]+$/,
  /^\/v1\/superagent\/tickets\/[^/?#]+\/(?:reply|approve|stop)$/,
  /^\/v1\/agent\/profile$/,
  /^\/v1\/agent\/(?:soul|memory|feed-instructions)$/,
  /^\/v1\/agent\/goals$/,
  /^\/v1\/agent\/goals\/[^/?#]+$/,
  /^\/v1\/agent\/goals\/[^/?#]+\/discussions$/,
  /^\/v1\/agent\/feed\/generate$/,
  /^\/v1\/agent\/feed\/[^/?#]+\/(?:like|feedback|adopt)$/,
];

const RPC_METHOD_PATTERN = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/;
const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function parseLoopbackDevOrigin(rawUrl: string | undefined | null): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new DesktopBridgeError('INVALID_PARAMS', 'Invalid dev renderer URL');
  }
  if (parsed.protocol !== 'http:') {
    throw new DesktopBridgeError('INVALID_PARAMS', 'Dev renderer URL must use http on loopback');
  }
  if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
    throw new DesktopBridgeError('INVALID_PARAMS', 'Dev renderer URL must bind to 127.0.0.1 or localhost');
  }
  return parsed.origin;
}

export function createSecureWebPreferences(preloadPath: string) {
  return {
    preload: preloadPath,
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    nodeIntegrationInWorker: false,
    nodeIntegrationInSubFrames: false,
    webSecurity: true,
    allowRunningInsecureContent: false,
    webviewTag: false,
    navigateOnDragDrop: false,
    spellcheck: true,
  } as const;
}

export function buildContentSecurityPolicy(options: SecurityOriginOptions = {}): string {
  const devOrigin = options.devOrigin ?? null;
  const connectSources = devOrigin ? `'self' ${devOrigin} ws://${new URL(devOrigin).host}` : "'none'";
  const scriptSources = devOrigin ? `'self' ${devOrigin}` : `'self' ${ARGO_DESKTOP_RENDERER_ORIGIN}`;
  const styleSources = devOrigin
    ? `'self' 'unsafe-inline' ${devOrigin}`
    : `'self' 'unsafe-inline' ${ARGO_DESKTOP_RENDERER_ORIGIN}`;
  const mediaSources = devOrigin
    ? `'self' data: blob: ${devOrigin}`
    : `'self' data: blob: ${ARGO_DESKTOP_RENDERER_ORIGIN}`;

  return [
    `default-src 'self' ${ARGO_DESKTOP_RENDERER_ORIGIN}`,
    `script-src ${scriptSources}`,
    `style-src ${styleSources}`,
    `img-src ${mediaSources}`,
    `font-src ${mediaSources}`,
    `connect-src ${connectSources}`,
    `frame-src 'self'`,
    `object-src 'none'`,
    `base-uri 'none'`,
    `form-action 'none'`,
  ].join('; ');
}

export function isTrustedRendererUrl(rawUrl: string, options: SecurityOriginOptions = {}): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }

  if (parsed.protocol === `${ARGO_DESKTOP_APP_SCHEME}:` && parsed.hostname === ARGO_DESKTOP_RENDERER_HOST) {
    return true;
  }

  if (options.devOrigin && parsed.origin === options.devOrigin) {
    return true;
  }

  return false;
}

export function validateNavigationUrl(rawUrl: string, options: SecurityOriginOptions = {}): boolean {
  return isTrustedRendererUrl(rawUrl, options);
}

export function authorizeIpcSender(
  event: IpcInvokeEventLike,
  trustedWebContentsIds: ReadonlySet<number>,
  options: SecurityOriginOptions = {}
): void {
  if (!event || !event.sender || typeof event.sender.id !== 'number') {
    throw new DesktopBridgeError('UNAUTHORIZED_CALLER', 'Missing IPC sender');
  }
  if (!trustedWebContentsIds.has(event.sender.id)) {
    throw new DesktopBridgeError('UNAUTHORIZED_CALLER', 'Untrusted renderer window');
  }
  if (!event.senderFrame || !event.sender.mainFrame || event.senderFrame !== event.sender.mainFrame) {
    throw new DesktopBridgeError('UNAUTHORIZED_CALLER', 'IPC is restricted to the main frame');
  }
  if (!isTrustedRendererUrl(event.senderFrame.url, options)) {
    throw new DesktopBridgeError('UNAUTHORIZED_CALLER', 'Untrusted renderer origin');
  }
}

function hasForbiddenKey(value: unknown, depth = 0): boolean {
  if (depth > 16) return true;
  if (Array.isArray(value)) {
    return value.some((item) => hasForbiddenKey(item, depth + 1));
  }
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value as Record<string, unknown>)) {
      if (FORBIDDEN_OBJECT_KEYS.has(key)) return true;
      if (hasForbiddenKey((value as Record<string, unknown>)[key], depth + 1)) return true;
    }
  }
  return false;
}

export function validateRpcMethodAndParams(
  method: unknown,
  params: unknown
): { method: string; params: Record<string, unknown> } {
  if (typeof method !== 'string' || !RPC_METHOD_PATTERN.test(method) || method.length > 128) {
    throw new DesktopBridgeError('METHOD_FORBIDDEN', 'Invalid or disallowed RPC method');
  }

  const namespace = method.split('.')[0] ?? '';
  if (!ALLOWED_RPC_NAMESPACES.has(namespace)) {
    throw new DesktopBridgeError('METHOD_FORBIDDEN', `RPC namespace "${namespace}" is not allowed`);
  }

  if (params === undefined || params === null) {
    return { method, params: {} };
  }
  if (typeof params !== 'object' || Array.isArray(params)) {
    throw new DesktopBridgeError('INVALID_PARAMS', 'RPC params must be a plain object');
  }
  if (hasForbiddenKey(params)) {
    throw new DesktopBridgeError('INVALID_PARAMS', 'RPC params contain forbidden keys or excessive depth');
  }

  return { method, params: params as Record<string, unknown> };
}

export function validateSubscribeOptions(raw: unknown): { fromSeq: number } {
  if (raw === undefined || raw === null) {
    return { fromSeq: 0 };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new DesktopBridgeError('INVALID_PARAMS', 'Subscribe options must be an object');
  }
  const fromSeq = (raw as Record<string, unknown>).fromSeq;
  if (fromSeq === undefined) {
    return { fromSeq: 0 };
  }
  if (typeof fromSeq !== 'number' || !Number.isInteger(fromSeq) || fromSeq < 0) {
    throw new DesktopBridgeError('INVALID_PARAMS', 'fromSeq must be a non-negative integer');
  }
  return { fromSeq };
}

export function validateSubscriptionId(raw: unknown): string {
  if (typeof raw !== 'string' || !/^[a-zA-Z0-9_-]{8,64}$/.test(raw)) {
    throw new DesktopBridgeError('INVALID_PARAMS', 'Invalid subscriptionId');
  }
  return raw;
}

export function validateCompatRequest(
  rawMethod: unknown,
  rawPath: unknown,
  rawBody: unknown
): { method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; path: string; body?: Record<string, unknown> } {
  if (typeof rawMethod !== 'string' || !ALLOWED_COMPAT_METHODS.has(rawMethod)) {
    throw new DesktopBridgeError('METHOD_FORBIDDEN', 'Disallowed compatibility HTTP method');
  }
  if (typeof rawPath !== 'string' || !rawPath.startsWith('/v1/') || rawPath.length > 512) {
    throw new DesktopBridgeError('METHOD_FORBIDDEN', 'Disallowed compatibility path');
  }
  if (rawPath.includes('\0') || rawPath.includes('\\') || rawPath.includes('..')) {
    throw new DesktopBridgeError('METHOD_FORBIDDEN', 'Invalid compatibility path');
  }

  let parsed: URL;
  try {
    parsed = new URL(rawPath, 'http://127.0.0.1');
  } catch {
    throw new DesktopBridgeError('INVALID_PARAMS', 'Malformed compatibility path');
  }

  if (parsed.origin !== 'http://127.0.0.1' || parsed.searchParams.has('token')) {
    throw new DesktopBridgeError('METHOD_FORBIDDEN', 'Forbidden query or origin in compatibility path');
  }

  const pathname = parsed.pathname;
  if (!ALLOWED_COMPAT_PATH_PATTERNS.some((pattern) => pattern.test(pathname))) {
    throw new DesktopBridgeError('METHOD_FORBIDDEN', `Compatibility route "${pathname}" is not allowlisted`);
  }

  if (rawBody === undefined || rawBody === null) {
    return {
      method: rawMethod as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
      path: `${pathname}${parsed.search}`,
    };
  }
  if (typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    throw new DesktopBridgeError('INVALID_PARAMS', 'Compatibility request body must be a plain object');
  }
  if (hasForbiddenKey(rawBody)) {
    throw new DesktopBridgeError('INVALID_PARAMS', 'Compatibility request body contains forbidden keys');
  }

  return {
    method: rawMethod as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: `${pathname}${parsed.search}`,
    body: rawBody as Record<string, unknown>,
  };
}

// ---------------------------------------------------------------------------
// Remote node (Remote Worker) connection hardening
// ---------------------------------------------------------------------------

export const LOCAL_NODE_ID = 'local' as const;
const NODE_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const MAX_NODE_NAME_LENGTH = 64;
const MAX_NODE_URL_LENGTH = 512;
const MAX_NODE_TOKEN_LENGTH = 4096;
const LOOPBACK_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

export function isLoopbackHostname(hostname: string): boolean {
  return LOOPBACK_HOSTNAMES.has(hostname) || (isIPv4(hostname) && hostname.startsWith('127.'));
}

/**
 * Remote nodes must be reached over TLS. Plain `http:` is tolerated only on loopback so a
 * same-machine or SSH-tunnelled self-hosted node can be used; the bearer token would otherwise
 * travel in clear text. Credentials, query strings and fragments are rejected so tokens can never
 * end up inside a URL (URLs are persisted, logged and shown to renderers).
 */
export function validateRemoteNodeUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== 'string') {
    throw new DesktopBridgeError('INVALID_PARAMS', 'Remote node URL must be a string');
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > MAX_NODE_URL_LENGTH) {
    throw new DesktopBridgeError('INVALID_PARAMS', 'Remote node URL is empty or too long');
  }
  if (/[\s\u0000-\u001f]/.test(trimmed)) {
    throw new DesktopBridgeError('INVALID_PARAMS', 'Remote node URL contains whitespace or control characters');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new DesktopBridgeError('INVALID_PARAMS', 'Remote node URL is malformed');
  }

  if (parsed.username || parsed.password) {
    throw new DesktopBridgeError('INVALID_PARAMS', 'Remote node URL must not embed credentials');
  }
  if (parsed.search || parsed.hash) {
    throw new DesktopBridgeError('INVALID_PARAMS', 'Remote node URL must not contain a query string or fragment');
  }

  if (parsed.protocol === 'http:') {
    if (!isLoopbackHostname(parsed.hostname)) {
      throw new DesktopBridgeError(
        'INVALID_PARAMS',
        'Remote node must use https; plain http is only allowed on loopback (127.0.0.1 / localhost / ::1)'
      );
    }
  } else if (parsed.protocol !== 'https:') {
    throw new DesktopBridgeError('INVALID_PARAMS', 'Remote node URL must use https (or http on loopback)');
  }

  if (parsed.pathname.includes('%') || parsed.pathname.includes('\\') || parsed.pathname.includes('//')) {
    throw new DesktopBridgeError('INVALID_PARAMS', 'Remote node URL path is not a plain prefix');
  }
  const prefix = parsed.pathname.replace(/\/+$/, '');
  if (prefix.split('/').some((seg) => seg === '.' || seg === '..')) {
    throw new DesktopBridgeError('INVALID_PARAMS', 'Remote node URL path contains traversal segments');
  }

  return `${parsed.origin}${prefix}`;
}

export function validateNodeId(raw: unknown): string {
  if (typeof raw !== 'string' || !NODE_ID_PATTERN.test(raw)) {
    throw new DesktopBridgeError('INVALID_PARAMS', 'Invalid node id');
  }
  return raw;
}

export interface ValidatedRemoteNodeConfig {
  id: string | undefined;
  name: string;
  url: string;
  token: string | undefined;
}

/**
 * Validates a renderer-supplied remote node configuration. The returned `token` is `undefined`
 * when the caller sent nothing (meaning "keep the stored token"); it must only ever be handed to
 * the OS credential store and never to a renderer, log or URL.
 */
export function validateRemoteNodeConfig(raw: unknown): ValidatedRemoteNodeConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new DesktopBridgeError('INVALID_PARAMS', 'Remote node configuration must be a plain object');
  }
  if (hasForbiddenKey(raw)) {
    throw new DesktopBridgeError('INVALID_PARAMS', 'Remote node configuration contains forbidden keys');
  }
  const input = raw as Record<string, unknown>;

  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name || name.length > MAX_NODE_NAME_LENGTH || /[\u0000-\u001f]/.test(name)) {
    throw new DesktopBridgeError('INVALID_PARAMS', 'Remote node name must be 1-64 visible characters');
  }

  const url = validateRemoteNodeUrl(input.url);

  let token: string | undefined;
  if (input.token !== undefined && input.token !== null) {
    if (typeof input.token !== 'string') {
      throw new DesktopBridgeError('INVALID_PARAMS', 'Remote node token must be a string');
    }
    const trimmedToken = input.token.trim();
    if (trimmedToken.length > MAX_NODE_TOKEN_LENGTH) {
      throw new DesktopBridgeError('INVALID_PARAMS', 'Remote node token is too long');
    }
    token = trimmedToken || undefined;
  }

  const validated: ValidatedRemoteNodeConfig = { id: undefined, name, url, token };
  if (input.id !== undefined && input.id !== null) {
    if (input.id === LOCAL_NODE_ID) {
      throw new DesktopBridgeError('INVALID_PARAMS', 'The local node cannot be reconfigured as remote');
    }
    validated.id = validateNodeId(input.id);
  }
  return validated;
}

export function toRemoteNodeConfigInput(validated: ValidatedRemoteNodeConfig): RemoteNodeConfigInput {
  return {
    ...(validated.id ? { id: validated.id } : {}),
    name: validated.name,
    url: validated.url,
    ...(validated.token ? { token: validated.token } : {}),
  };
}

/**
 * Maps an `argo-app://renderer/...` request URL to a concrete file strictly inside `distDir`.
 * Rejects path traversal and null bytes.
 */
export function resolveLocalAssetPath(distDir: string, requestUrl: string): string | null {
  if (!requestUrl || typeof requestUrl !== 'string') {
    return null;
  }

  // Reject explicit traversal segments (raw or percent-encoded) before URL normalization strips them.
  const withoutOrigin = requestUrl.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^/?#]*/, '').split(/[?#]/)[0] ?? '';
  let rawDecoded: string;
  try {
    rawDecoded = decodeURIComponent(withoutOrigin);
  } catch {
    return null;
  }
  if (rawDecoded.includes('\0') || rawDecoded.includes('\\')) {
    return null;
  }
  if (rawDecoded.split('/').some((seg) => seg === '..')) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(requestUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== `${ARGO_DESKTOP_APP_SCHEME}:` || parsed.hostname !== ARGO_DESKTOP_RENDERER_HOST) {
    return null;
  }

  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(parsed.pathname);
  } catch {
    return null;
  }

  if (decodedPath.includes('\0') || decodedPath.includes('\\') || decodedPath.split('/').some((seg) => seg === '..')) {
    return null;
  }

  const normalizedRel = decodedPath === '/' || decodedPath === '' ? 'index.html' : decodedPath.replace(/^\/+/, '');
  const rootAbs = path.resolve(distDir);
  const candidate = path.resolve(rootAbs, normalizedRel);

  if (candidate !== rootAbs && !candidate.startsWith(`${rootAbs}${path.sep}`)) {
    return null;
  }

  return candidate;
}
