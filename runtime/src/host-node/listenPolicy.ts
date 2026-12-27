/**
 * Who may reach the gateway, decided from the bind address.
 *
 * Loopback (the default; what the desktop and every local demo use): a token is optional and may travel
 * in the query string because `EventSource` cannot set headers. Any other bind address puts the gateway
 * on a network, so it must carry a strong Bearer token in a header, the query-string token is limited
 * to the two SSE routes, the launcher handshake never echoes the token, and the host refuses to start
 * otherwise. TLS is orthogonal: terminate it here (`ARGO_RUNTIME_TLS_*`), in a reverse proxy, or let
 * Tailscale serve it.
 */
import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';

/** Below this a token that guards a network-reachable gateway is treated as absent. */
export const MIN_REMOTE_TOKEN_LENGTH = 16;
export const LISTEN_POLICY_ERROR = 'ARGO_LISTEN_POLICY';

export class ListenPolicyError extends Error {
  readonly code = LISTEN_POLICY_ERROR;
}

export interface ListenPolicy {
  host: string;
  /** Only this process (or a same-machine proxy) can connect. */
  loopback: boolean;
  tokenRequired: boolean;
}

/** `GET` routes that stream events; the only routes a network-reachable gateway authenticates by query token. */
const SSE_PATH = /^\/v1\/(?:rpc\/events|runs\/[^/]+\/events)$/;

export function isLoopbackHost(host: string): boolean {
  const value = host.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (value === 'localhost' || value === '::1') return true;
  return isIP(value) === 4 && value.startsWith('127.');
}

export function resolveListenPolicy(host: string, token: string): ListenPolicy {
  const loopback = isLoopbackHost(host);
  if (loopback) return { host, loopback: true, tokenRequired: false };
  if (!token) {
    throw new ListenPolicyError(
      `ARGO_RUNTIME_TOKEN is required because ARGO_RUNTIME_HOST=${host} is reachable from a network. ` +
        'Generate one with `openssl rand -hex 32`.'
    );
  }
  if (token.length < MIN_REMOTE_TOKEN_LENGTH) {
    throw new ListenPolicyError(
      `ARGO_RUNTIME_TOKEN must be at least ${MIN_REMOTE_TOKEN_LENGTH} characters when ARGO_RUNTIME_HOST=${host} is reachable from a network.`
    );
  }
  return { host, loopback: false, tokenRequired: true };
}

/** Whether this request may authenticate through `?token=` (never for RPC or state changes on a network bind). */
export function queryTokenAllowed(policy: ListenPolicy, method: string, pathname: string): boolean {
  if (policy.loopback) return true;
  return method === 'GET' && SSE_PATH.test(pathname);
}

/** Constant-time comparison of a presented credential with the configured one. */
export function credentialMatches(presented: string, expected: string): boolean {
  const a = Buffer.from(presented);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
