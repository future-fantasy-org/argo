import type { SessionRecordStore } from '../store/sessionStore.js';
import type { SuperAgentStateStore } from '../superagent.js';
import type { WorkspaceMaterializer } from '../workspace.js';
import { ARGO_RPC_ERROR_CODES, ArgoRpcDomainError, type SessionReconcileResult } from '../protocol.js';
import { type GatewayRoute, readJsonBody, sendJson } from '../host-node/httpGateway.js';
import type { LiveSessionEntry } from './runTypes.js';

interface Dependencies {
  store: SessionRecordStore;
  materializer: WorkspaceMaterializer;
  superagent: SuperAgentStateStore;
  liveByArgoId: Map<string, LiveSessionEntry>;
  liveByDshId: Map<string, LiveSessionEntry>;
  reconcileSession: (argoSessionId: string) => SessionReconcileResult;
}

export function createSessionRoutes(deps: Dependencies): GatewayRoute {
  const { store, materializer, superagent, liveByArgoId, liveByDshId, reconcileSession } = deps;
  return async ({ req, res, url, pathname }) => {
    // GET /v1/sessions/:argoSessionId/files — list workspace files/artifacts
    const filesListMatch = pathname.match(/^\/v1\/sessions\/([^/]+)\/files$/);
    if (req.method === 'GET' && filesListMatch) {
      const argoSessionId = decodeURIComponent(filesListMatch[1]);
      const rec = store.get(argoSessionId);
      if (!rec) {
        sendJson(res, 404, { error: 'Session not found' });
        return true;
      }
      sendJson(res, 200, {
        argoSessionId,
        workspacePath: rec.workspacePath,
        artifacts: materializer.listArtifacts(rec.workspacePath),
      });
      return true;
    }

    // GET/PUT /v1/sessions/:argoSessionId/files/content?path=... — read or save artifact content
    const fileContentMatch = pathname.match(/^\/v1\/sessions\/([^/]+)\/files\/content$/);
    if ((req.method === 'GET' || req.method === 'PUT') && fileContentMatch) {
      const argoSessionId = decodeURIComponent(fileContentMatch[1]);
      const relPath = url.searchParams.get('path') || '';
      const rec = store.get(argoSessionId);
      if (!rec) {
        sendJson(res, 404, { error: 'Session not found' });
        return true;
      }
      if (!relPath) {
        sendJson(res, 400, { error: 'path query parameter is required' });
        return true;
      }
      if (req.method === 'PUT') {
        const body = await readJsonBody<{
          content: string;
          expectedEtag?: string;
          sourceTruncated?: boolean;
        }>(req);
        try {
          const saved = materializer.writeArtifactChecked(rec.workspacePath, relPath, body.content ?? '', {
            expectedEtag: body.expectedEtag,
            sourceTruncated: body.sourceTruncated,
          });
          const ticket = superagent.findTicketBySessionId(argoSessionId);
          if (ticket) {
            ticket.artifacts = materializer.listArtifacts(rec.workspacePath);
            superagent.upsertTicket(ticket);
          }
          sendJson(res, 200, saved);
        } catch (err) {
          if (err instanceof ArgoRpcDomainError) {
            const status =
              err.code === ARGO_RPC_ERROR_CODES.ETAG_MISMATCH
                ? 409
                : err.code === ARGO_RPC_ERROR_CODES.TRUNCATED_WRITE_FORBIDDEN
                  ? 422
                  : 400;
            sendJson(res, status, { error: err.message, code: err.code });
            return true;
          }
          throw err;
        }
        return true;
      }
      const file = materializer.readArtifact(rec.workspacePath, relPath);
      sendJson(res, 200, file);
      return true;
    }

    // POST /v1/sessions/:argoSessionId/close
    const closeMatch = pathname.match(/^\/v1\/sessions\/([^/]+)\/close$/);
    if (req.method === 'POST' && closeMatch) {
      const argoSessionId = decodeURIComponent(closeMatch[1]);
      const entry = liveByArgoId.get(argoSessionId);
      if (entry) {
        liveByArgoId.delete(argoSessionId);
        liveByDshId.delete(entry.dshSessionId);
        await entry.handle.dispose();
      }
      sendJson(res, 200, { argoSessionId, closed: Boolean(entry) });
      return true;
    }

    // POST /v1/sessions/:argoSessionId/reconcile
    const reconcileMatch = pathname.match(/^\/v1\/sessions\/([^/]+)\/reconcile$/);
    if (req.method === 'POST' && reconcileMatch) {
      const argoSessionId = decodeURIComponent(reconcileMatch[1]);
      sendJson(res, 200, reconcileSession(argoSessionId));
      return true;
    }

    // GET /v1/sessions/:argoSessionId
    const sessionMatch = pathname.match(/^\/v1\/sessions\/([^/]+)$/);
    if (req.method === 'GET' && sessionMatch) {
      const argoSessionId = decodeURIComponent(sessionMatch[1]);
      const rec = store.get(argoSessionId);
      if (!rec) {
        sendJson(res, 404, { error: 'Session not bound to DSH yet' });
        return true;
      }
      sendJson(res, 200, rec);
      return true;
    }

    // GET /v1/audit
    if (req.method === 'GET' && pathname === '/v1/audit') {
      sendJson(res, 200, { entries: store.recentAudit(50) });
      return true;
    }
    return false;
  };
}
