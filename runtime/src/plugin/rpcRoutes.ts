import type { ArgoProtocolRouter } from '../kernel/router.js';
import { type GatewayRoute, readJsonBody, sendJson } from '../host-node/httpGateway.js';

interface Dependencies {
  argoRouter: Pick<ArgoProtocolRouter, 'dispatch' | 'subscribe'>;
}

export function createRpcRoutes(deps: Dependencies): GatewayRoute {
  const { argoRouter } = deps;
  return async ({ req, res, url, pathname }) => {
    // POST /v1/rpc — Unified Argo Protocol (JSON-RPC 2.0) endpoint
    if (req.method === 'POST' && pathname === '/v1/rpc') {
      const rpcBody = await readJsonBody<unknown>(req);
      const rpcResp = await argoRouter.dispatch(rpcBody);
      sendJson(res, 200, rpcResp);
      return true;
    }

    // GET /v1/rpc/events?fromSeq=<n> — monotonic seq SSE stream for Argo Protocol
    if (req.method === 'GET' && pathname === '/v1/rpc/events') {
      const fromSeq = Number(url.searchParams.get('fromSeq') || '0');
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'Access-Control-Allow-Origin': '*',
      });
      res.flushHeaders();
      const unsubscribe = argoRouter.subscribe(
        (ev) => {
          try {
            res.write(`id: ${ev.seq}\ndata: ${JSON.stringify({ jsonrpc: '2.0', method: 'argo.event', params: ev })}\n\n`);
          } catch {
            res.destroy();
          }
        },
        Number.isFinite(fromSeq) ? fromSeq : 0
      );
      res.once('close', () => {
        unsubscribe();
      });
      return true;
    }

    return false;
  };
}
