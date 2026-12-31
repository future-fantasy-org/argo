import type { WorkerPoolManager } from '../kernel/pool.js';
import { ARGO_RPC_ERROR_CODES, ArgoRpcDomainError, type WorkspaceWriteParams } from '../protocol.js';
import type { SessionRecordStore } from '../store/sessionStore.js';
import type { SuperAgentStateStore } from '../superagent.js';
import type { WorkspaceMaterializer } from '../workspace.js';
import { ticketToPoolNode } from './ticketProjection.js';

interface WorkspaceDependencies {
  store: Pick<SessionRecordStore, 'get'>;
  materializer: Pick<WorkspaceMaterializer, 'readArtifact' | 'writeArtifactChecked' | 'listArtifacts'>;
  superagent: Pick<SuperAgentStateStore, 'findTicketBySessionId' | 'upsertTicket'>;
  workerPool: Pick<WorkerPoolManager, 'syncNode'>;
}

export type WorkspaceAccess = ReturnType<typeof createWorkspaceAccess>;

export function createWorkspaceAccess(deps: WorkspaceDependencies) {
  const { store, materializer, superagent, workerPool } = deps;

  function find(argoSessionId: string) {
    const record = store.get(argoSessionId);
    if (!record) return undefined;
    const { workspacePath } = record;
    return {
      workspacePath,
      list: () => materializer.listArtifacts(workspacePath),
      read: (path: string) => materializer.readArtifact(workspacePath, path),
      write({ path, content, expectedEtag, sourceTruncated }: Omit<WorkspaceWriteParams, 'argoSessionId'>) {
        if (typeof content !== 'string') {
          throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.INVALID_PARAMS, 'content must be a string');
        }
        const saved = materializer.writeArtifactChecked(workspacePath, path, content, {
          expectedEtag, sourceTruncated,
        });
        const ticket = superagent.findTicketBySessionId(argoSessionId);
        if (ticket) {
          ticket.artifacts = materializer.listArtifacts(workspacePath);
          superagent.upsertTicket(ticket);
          workerPool.syncNode(ticketToPoolNode(ticket));
        }
        return saved;
      },
    };
  }

  function requireWorkspace(argoSessionId: string) {
    const workspace = find(argoSessionId);
    if (!workspace) {
      throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.WORKSPACE_MISSING, 'Session not found');
    }
    return workspace;
  }

  return { find, requireWorkspace };
}
