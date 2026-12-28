import { randomUUID } from 'node:crypto';
import {
  ARGO_RPC_ERROR_CODES,
  ArgoRpcDomainError,
  type ArgoPluginBuildApproval,
} from '../protocol.js';

export type BuildApprovalDecision = 'allow' | 'deny';

export type BuildApprovalRequest = Omit<
  ArgoPluginBuildApproval,
  'approvalId' | 'kind' | 'status' | 'createdAt'
>;

/**
 * Dependency build-script approvals for one host run.
 *
 * pnpm 11 blocks dependency lifecycle scripts until the profile's `allowBuilds` names them; the manager reports the
 * undecided keys as `pendingBuilds`. Each failure opens one approval here, `approval.resolve` decides it, and the
 * operation is retried with the approved keys. Decided records stay queryable (bounded) so a reconnecting client can
 * show what happened; the durable permission itself lives in the profile's pnpm settings.
 */
export class PluginBuildApprovalRegistry {
  private readonly approvals = new Map<string, ArgoPluginBuildApproval>();
  private readonly maxResolvedKept: number;

  constructor(maxResolvedKept = 100) {
    this.maxResolvedKept = maxResolvedKept;
  }

  request(input: BuildApprovalRequest): ArgoPluginBuildApproval {
    const approval: ArgoPluginBuildApproval = {
      ...input,
      approvalId: `pba-${randomUUID().slice(0, 12)}`,
      kind: 'plugin_build',
      status: 'pending',
      pendingBuilds: [...input.pendingBuilds],
      createdAt: new Date().toISOString(),
    };
    this.approvals.set(approval.approvalId, approval);
    return approval;
  }

  get(approvalId: string): ArgoPluginBuildApproval | undefined {
    return this.approvals.get(approvalId);
  }

  pending(): ArgoPluginBuildApproval[] {
    return [...this.approvals.values()].filter((approval) => approval.status === 'pending');
  }

  /** Record the person's decision exactly once. */
  resolve(approvalId: string, decision: BuildApprovalDecision, note?: string): ArgoPluginBuildApproval {
    const approval = this.approvals.get(approvalId);
    if (!approval) {
      throw new ArgoRpcDomainError(
        ARGO_RPC_ERROR_CODES.NOT_FOUND,
        `No plugin build approval with id ${approvalId}`
      );
    }
    if (approval.status !== 'pending') {
      throw new ArgoRpcDomainError(
        ARGO_RPC_ERROR_CODES.INVALID_PARAMS,
        `Plugin build approval ${approvalId} was already ${approval.status}`
      );
    }
    const resolved: ArgoPluginBuildApproval = {
      ...approval,
      status: decision === 'allow' ? 'allowed' : 'denied',
      resolvedAt: new Date().toISOString(),
      ...(note ? { note } : {}),
    };
    this.approvals.set(approvalId, resolved);
    this.prune();
    return resolved;
  }

  private prune(): void {
    const resolved = [...this.approvals.values()].filter((approval) => approval.status !== 'pending');
    for (const stale of resolved.slice(0, Math.max(0, resolved.length - this.maxResolvedKept))) {
      this.approvals.delete(stale.approvalId);
    }
  }
}
