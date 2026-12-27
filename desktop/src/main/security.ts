import path from 'node:path';
import {
  ARGO_DESKTOP_APP_SCHEME,
  ARGO_DESKTOP_RENDERER_HOST,
  ARGO_DESKTOP_RENDERER_ORIGIN,
  DesktopBridgeError,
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
  'session',
  'workspace',
  'identity',
  'plugin',
  'mcp',
]);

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
    `frame-src 'none'`,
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
