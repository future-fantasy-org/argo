import http from 'node:http';
import { ARGO_RPC_ERROR_CODES, ArgoRpcDomainError } from '../protocol.js';
import { credentialMatches, queryTokenAllowed, type ListenPolicy } from './listenPolicy.js';

export interface GatewayRequest {
  req: http.IncomingMessage;
  res: http.ServerResponse;
  url: URL;
  pathname: string;
}

/** True means the response is complete or an SSE stream has taken ownership. */
export type GatewayRoute = (request: GatewayRequest) => Promise<boolean>;

export function readJsonBody<T>(req: http.IncomingMessage): Promise<T> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve((raw ? JSON.parse(raw) : {}) as T);
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

export function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  });
  res.end(data);
}

export function createHttpGateway(
  listenPolicy: ListenPolicy,
  authToken: string,
  routes: readonly GatewayRoute[]
): http.RequestListener {
  return async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      });
      res.end();
      return;
    }

    const url = URL.parse(req.url || '/', 'http://localhost');
    if (!url) {
      sendJson(res, 400, { error: 'Invalid request URL' });
      return;
    }
    const pathname = url.pathname;

    if (listenPolicy.tokenRequired || authToken) {
      // Header always; `?token=` only where a browser `EventSource` cannot set one (SSE routes on a
      // network bind, anything on loopback). A missing token on a network bind never reaches here:
      // the host refuses to start without one.
      const bearer = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : '';
      const queryToken = queryTokenAllowed(listenPolicy, req.method ?? '', pathname) ? url.searchParams.get('token') || '' : '';
      if (!credentialMatches(bearer, authToken) && !credentialMatches(queryToken, authToken)) {
        sendJson(res, 401, { error: 'Unauthorized' });
        return;
      }
    }

    try {
      for (const route of routes) {
        if (await route({ req, res, url, pathname })) return;
      }
      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (err instanceof ArgoRpcDomainError) {
        const status =
          err.code === ARGO_RPC_ERROR_CODES.CONFIG_INVALID ||
          err.code === ARGO_RPC_ERROR_CODES.INVALID_PARAMS
            ? 400
            : err.code === ARGO_RPC_ERROR_CODES.NOT_FOUND ||
                err.code === ARGO_RPC_ERROR_CODES.WORKER_NOT_FOUND
              ? 404
              : 409;
        sendJson(res, status, { code: err.code, error: err.message, data: err.data });
        return;
      }
      const code = (err as NodeJS.ErrnoException)?.code;
      const message = err instanceof Error ? err.message : String(err);
      if (
        code === 'SESSION_BUSY' ||
        code === 'CONTEXT_ISOLATION_REQUIRED' ||
        code === 'WORKSPACE_MISSING'
      ) {
        sendJson(res, 409, { code, error: message });
        return;
      }
      sendJson(res, 500, { error: message });
    }
  };
}
