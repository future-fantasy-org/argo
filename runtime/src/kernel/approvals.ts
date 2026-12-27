export interface ToolApproval {
  approvalId: string;
  runId: string;
  argoSessionId: string;
  action: string;
  purpose: string;
}

type Decision = 'allow' | 'deny';

/** Pending decisions are intentionally process-local. No grant survives a restart or run cancellation. */
export class ToolApprovals {
  private readonly pending = new Map<string, { request: ToolApproval; settle: (decision: Decision) => void }>();

  constructor(private readonly timeoutMs = 120_000) {}

  list(): ToolApproval[] {
    return [...this.pending.values()].map(({ request }) => ({ ...request }));
  }

  wait(request: ToolApproval): Promise<Decision> {
    if (this.pending.has(request.approvalId)) return Promise.resolve('deny');
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.decide(request.approvalId, 'deny'), this.timeoutMs);
      this.pending.set(request.approvalId, {
        request,
        settle: (decision) => {
          clearTimeout(timer);
          resolve(decision);
        },
      });
    });
  }

  decide(id: string, decision: Decision): boolean {
    const entry = this.pending.get(id);
    if (!entry) return false;
    this.pending.delete(id);
    entry.settle(decision);
    return true;
  }

  cancelRun(runId: string): void {
    for (const { request } of this.pending.values()) {
      if (request.runId === runId) this.decide(request.approvalId, 'deny');
    }
  }
}
