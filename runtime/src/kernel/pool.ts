/**
 * Super-Agent Worker Pool Manager (`1 DSH Runtime Host` -> `1 Supervisor + N Isolated Worker Nodes`).
 *
 * Instead of spawning N separate OS / WebView runtime processes (which explodes memory on
 * desktop and gets killed on iOS/Android), each Argo client runs ONE DSH runtime host that
 * supervises a bounded pool of isolated worker nodes. Each worker node owns:
 * - its own `argoSessionId` & `dshSessionId`
 * - its own isolated `workspacePath`
 * - its own lifecycle state (`idle | queued | working | awaiting_answer | awaiting_review | blocked | stopped | completed`)
 * - its own cancellation handle and heartbeat
 *
 * The Super Agent (Supervisor / Main chat) dispatches work into this pool and monitors
 * nodes via explicit orchestration tools (`POOL_TOOL_DEFINITIONS`).
 *
 * Zero Node.js imports — shared identically by `host-node` and `host-embedded`.
 */

import {
  ARGO_RPC_ERROR_CODES,
  ArgoRpcDomainError,
  type PoolDispatchParams,
  type PoolSnapshot,
  type PoolWorkerNode,
  type PoolWorkerStatus,
  type StarboatAggregate,
} from '../protocol.js';
import { classifyRunError } from './runErrors.js';

export interface PoolToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

/**
 * Tool schemas registered on the Super Agent (Supervisor) so it can dispatch and
 * watch isolated worker nodes in the pool instead of cramming all work inline.
 */
export const POOL_TOOL_DEFINITIONS: PoolToolDefinition[] = [
  {
    name: 'pool_dispatch',
    description:
      'Dispatch a new independent task to an isolated worker node in the Argo agent pool. Use this when the user asks you to start, research, build, or analyze tasks in parallel.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Concise 2-8 word task title.' },
        prompt: { type: 'string', description: 'Complete actionable goal and acceptance criteria for the worker.' },
        model: { type: 'string', description: 'Optional model override for this worker.' },
      },
      required: ['title', 'prompt'],
    },
  },
  {
    name: 'pool_list_workers',
    description: 'List all worker nodes in the pool with their current status, step summary, and artifact counts.',
    inputSchema: {
      type: 'object',
      properties: {
        spaceId: { type: 'string', description: 'Optional space filter.' },
      },
    },
  },
  {
    name: 'pool_inspect_worker',
    description: 'Inspect detailed progress, output summary, error detail, and files of one worker node.',
    inputSchema: {
      type: 'object',
      properties: {
        workerId: { type: 'string', description: 'Target worker node id.' },
      },
      required: ['workerId'],
    },
  },
  {
    name: 'pool_send_worker',
    description: 'Send a follow-up instruction or clarification answer to an existing worker node in the pool.',
    inputSchema: {
      type: 'object',
      properties: {
        workerId: { type: 'string', description: 'Target worker node id.' },
        message: { type: 'string', description: 'Follow-up instruction or clarification for the worker.' },
      },
      required: ['workerId', 'message'],
    },
  },
  {
    name: 'pool_stop_worker',
    description: 'Stop a running or queued worker node in the pool.',
    inputSchema: {
      type: 'object',
      properties: {
        workerId: { type: 'string', description: 'Target worker node id.' },
        reason: { type: 'string', description: 'Short reason for stopping.' },
      },
      required: ['workerId'],
    },
  },
];

export function buildSupervisorPoolPrompt(snapshot: PoolSnapshot): string {
  const workerLines = snapshot.workers
    .filter((w) => w.role === 'worker')
    .slice(0, 12)
    .map(
      (w) =>
        `- [${w.id}] ${w.title} — status=${w.status}, artifacts=${w.artifactCount}${
          w.currentStepLabel ? `, step="${w.currentStepLabel}"` : ''
        }${w.errorDetail ? `, error="${w.errorDetail}"` : ''}`
    );

  return [
    'You are the Argo Super Agent (Supervisor) managing an isolated local worker pool.',
    `Pool capacity: ${snapshot.activeCount}/${snapshot.maxWorkers} active, ${snapshot.queuedCount} queued, ${snapshot.attentionCount} needing attention.`,
    workerLines.length > 0 ? `Current workers:\n${workerLines.join('\n')}` : 'Current workers: none yet.',
    'Operating rules:',
    '1. When the user asks you to start a distinct task or multiple parallel tasks, dispatch them via `pool_dispatch` instead of doing heavy work inline.',
    '2. Track progress with `pool_list_workers` / `pool_inspect_worker`, steer active workers with `pool_send_worker`, and stop stuck or superseded workers with `pool_stop_worker`.',
    '3. Surface any worker in `awaiting_answer`, `awaiting_review`, or `blocked` clearly to the user with its workerId and next recommended action.',
  ].join('\n');
}

function makeShortId(prefix: string): string {
  const raw =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 10)}`;
  return `${prefix}-${raw.slice(0, 6).toUpperCase()}`;
}

export function computeStarboatAggregate(
  workers: PoolWorkerNode[],
  pendingApprovalCount = 0
): StarboatAggregate {
  let activeCount = 0;
  let queuedCount = 0;
  let pendingReviewCount = 0;
  let pendingAnswerCount = 0;
  let blockedCount = 0;
  let completedCount = 0;

  for (const w of workers) {
    if (w.status === 'working') activeCount++;
    else if (w.status === 'queued') queuedCount++;
    else if (w.status === 'awaiting_review') pendingReviewCount++;
    else if (w.status === 'awaiting_answer') pendingAnswerCount++;
    else if (w.status === 'blocked') blockedCount++;
    else if (w.status === 'completed') completedCount++;
  }

  const attention = pendingReviewCount + pendingAnswerCount + blockedCount + pendingApprovalCount;
  if (attention > 0) {
    return {
      state: 'needs_attention',
      activeCount,
      queuedCount,
      pendingReviewCount,
      pendingAnswerCount,
      pendingApprovalCount,
      blockedCount,
      bannerLabel: {
        zh: `${attention} 项待确认`,
        en: `${attention} awaiting attention`,
      },
    };
  }
  if (activeCount > 0 || queuedCount > 0) {
    return {
      state: 'working',
      activeCount,
      queuedCount,
      pendingReviewCount,
      pendingAnswerCount,
      pendingApprovalCount,
      blockedCount,
      bannerLabel: {
        zh: queuedCount > 0 ? `${activeCount} 运行中 · ${queuedCount} 排队中` : `${activeCount} 运行中`,
        en: queuedCount > 0 ? `${activeCount} working · ${queuedCount} queued` : `${activeCount} working`,
      },
    };
  }
  if (completedCount > 0) {
    return {
      state: 'completed',
      activeCount,
      queuedCount,
      pendingReviewCount,
      pendingAnswerCount,
      pendingApprovalCount,
      blockedCount,
      bannerLabel: { zh: '全部已完成', en: 'All completed' },
    };
  }
  return {
    state: 'idle',
    activeCount,
    queuedCount,
    pendingReviewCount,
    pendingAnswerCount,
    pendingApprovalCount,
    blockedCount,
    bannerLabel: { zh: '待命中', en: 'Ready' },
  };
}

export type PoolChangeListener = (snapshot: PoolSnapshot, changedWorker?: PoolWorkerNode) => void;

export interface WorkerPoolOptions {
  maxWorkers?: number;
  supervisorId?: string;
  onStartWorker?: (worker: PoolWorkerNode, params: PoolDispatchParams) => Promise<void> | void;
  onStopWorker?: (worker: PoolWorkerNode, reason: string) => Promise<void> | void;
  onChange?: PoolChangeListener;
}

export class WorkerPoolManager {
  private readonly supervisorId: string;
  private maxWorkers: number;
  private readonly workers = new Map<string, PoolWorkerNode>();
  private readonly pendingParams = new Map<string, PoolDispatchParams>();
  private readonly onStartWorker?: WorkerPoolOptions['onStartWorker'];
  private readonly onStopWorker?: WorkerPoolOptions['onStopWorker'];
  private readonly onChange?: PoolChangeListener;
  private pendingApprovalCount = 0;

  constructor(options: WorkerPoolOptions = {}) {
    this.supervisorId = options.supervisorId ?? 'SUPERVISOR-MAIN';
    this.maxWorkers = Math.max(1, Math.min(16, options.maxWorkers ?? 3));
    this.onStartWorker = options.onStartWorker;
    this.onStopWorker = options.onStopWorker;
    this.onChange = options.onChange;
  }

  getMaxWorkers(): number {
    return this.maxWorkers;
  }

  setMaxWorkers(max: number): void {
    this.maxWorkers = Math.max(1, Math.min(16, Math.floor(max)));
    void this.drainQueue();
    this.emit();
  }

  setPendingApprovalCount(count: number): void {
    this.pendingApprovalCount = Math.max(0, count);
    this.emit();
  }

  ensureSupervisor(spaceId: string, actorId: string): PoolWorkerNode {
    const id = `${this.supervisorId}-${spaceId}`;
    const existing = this.workers.get(id);
    if (existing) return existing;
    const now = new Date().toISOString();
    const node: PoolWorkerNode = {
      id,
      role: 'supervisor',
      spaceId,
      actorId,
      ticketId: `MAIN-${spaceId}`,
      argoSessionId: `main-${spaceId}`,
      title: 'Super Agent',
      prompt: '',
      status: 'idle',
      artifactCount: 0,
      lastHeartbeatAt: now,
      createdAt: now,
      updatedAt: now,
    };
    this.workers.set(id, node);
    this.emit(node);
    return node;
  }

  /**
   * Synchronize an externally managed ticket (e.g. from `SuperAgentStateStore` in Node host)
   * into the unified pool view without duplicating state ownership.
   */
  syncNode(node: PoolWorkerNode): PoolWorkerNode {
    const copy: PoolWorkerNode = { ...node, updatedAt: new Date().toISOString() };
    this.workers.set(copy.id, copy);
    this.emit(copy);
    return copy;
  }

  activeWorkerCount(): number {
    let count = 0;
    for (const w of this.workers.values()) {
      if (w.role === 'worker' && w.status === 'working') count++;
    }
    return count;
  }

  /** Resolves once the worker's first turn has finished (or immediately when queued). */
  async dispatch(params: PoolDispatchParams): Promise<PoolWorkerNode> {
    const node = this.enqueue(params);
    if (node.status === 'working') await this.launchWorker(node, params);
    return { ...node };
  }

  /**
   * Non-blocking `dispatch` for ticket-style callers that poll instead of awaiting the turn:
   * registers the node synchronously and lets its first turn run in the background.
   */
  startDispatch(params: PoolDispatchParams): PoolWorkerNode {
    const node = this.enqueue(params);
    if (node.status === 'working') void this.launchWorker(node, params);
    return { ...node };
  }

  private enqueue(params: PoolDispatchParams): PoolWorkerNode {
    const id = makeShortId('WK');
    const now = new Date().toISOString();
    const hasSlot = this.activeWorkerCount() < this.maxWorkers;
    const node: PoolWorkerNode = {
      id,
      role: 'worker',
      spaceId: params.spaceId,
      actorId: params.actorId,
      ticketId: `TK-${id.slice(3)}`,
      argoSessionId: `worker-${id}`,
      parentWorkerId: params.parentWorkerId ?? `${this.supervisorId}-${params.spaceId}`,
      title: params.title.trim().slice(0, 80) || 'Worker Task',
      prompt: params.prompt,
      status: hasSlot ? 'working' : 'queued',
      modelLabel: params.model,
      artifactCount: 0,
      lastHeartbeatAt: now,
      createdAt: now,
      updatedAt: now,
    };

    this.workers.set(id, node);
    if (hasSlot) {
      this.emit(node);
    } else {
      this.pendingParams.set(id, params);
      this.emit(node);
    }
    return node;
  }

  private async launchWorker(node: PoolWorkerNode, params: PoolDispatchParams): Promise<void> {
    if (!this.onStartWorker) return;
    try {
      await this.onStartWorker(node, params);
    } catch (err) {
      const failure = classifyRunError(err);
      this.updateStatus(node.id, {
        status: 'blocked',
        errorDetail: failure.detail,
        errorCode: failure.code,
      });
    }
  }

  async drainQueue(): Promise<void> {
    while (this.activeWorkerCount() < this.maxWorkers) {
      const next = Array.from(this.workers.values())
        .filter((w) => w.role === 'worker' && w.status === 'queued')
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
      if (!next) break;
      const params = this.pendingParams.get(next.id) ?? {
        spaceId: next.spaceId,
        actorId: next.actorId,
        title: next.title,
        prompt: next.prompt,
        parentWorkerId: next.parentWorkerId,
        model: next.modelLabel,
      };
      this.pendingParams.delete(next.id);
      next.status = 'working';
      next.lastHeartbeatAt = new Date().toISOString();
      next.updatedAt = next.lastHeartbeatAt;
      this.emit(next);
      await this.launchWorker(next, params);
    }
  }

  updateStatus(
    workerId: string,
    patch: Partial<
      Pick<
        PoolWorkerNode,
        | 'status'
        | 'activeRunId'
        | 'dshSessionId'
        | 'dshFingerprint'
        | 'workspacePath'
        | 'modelLabel'
        | 'currentStepLabel'
        | 'attentionQuestion'
        | 'errorDetail'
        | 'errorCode'
        | 'artifactCount'
        | 'contextUsed'
        | 'contextSize'
      >
    >
  ): PoolWorkerNode {
    const node = this.workers.get(workerId);
    if (!node) {
      throw new ArgoRpcDomainError(
        ARGO_RPC_ERROR_CODES.WORKER_NOT_FOUND,
        `Unknown workerId: ${workerId}`
      );
    }
    const prevStatus: PoolWorkerStatus = node.status;
    Object.assign(node, patch);
    const now = new Date().toISOString();
    node.lastHeartbeatAt = now;
    node.updatedAt = now;
    this.emit(node);

    if (prevStatus === 'working' && node.status !== 'working') {
      void this.drainQueue();
    }
    return { ...node };
  }

  async stop(workerId: string, reason = 'Stopped by user'): Promise<PoolWorkerNode> {
    const node = this.workers.get(workerId);
    if (!node) {
      throw new ArgoRpcDomainError(
        ARGO_RPC_ERROR_CODES.WORKER_NOT_FOUND,
        `Unknown workerId: ${workerId}`
      );
    }
    this.pendingParams.delete(workerId);
    if (this.onStopWorker && (node.status === 'working' || node.status === 'queued')) {
      await this.onStopWorker(node, reason);
    }
    node.status = 'stopped';
    node.activeRunId = undefined;
    node.errorDetail = reason;
    node.updatedAt = new Date().toISOString();
    node.lastHeartbeatAt = node.updatedAt;
    this.emit(node);
    await this.drainQueue();
    return { ...node };
  }

  get(workerId: string): PoolWorkerNode | undefined {
    const found = this.workers.get(workerId);
    return found ? { ...found } : undefined;
  }

  findBySessionId(argoSessionId: string): PoolWorkerNode | undefined {
    for (const w of this.workers.values()) {
      if (w.argoSessionId === argoSessionId) return { ...w };
    }
    return undefined;
  }

  findByTicketId(ticketId: string): PoolWorkerNode | undefined {
    for (const w of this.workers.values()) {
      if (w.ticketId === ticketId) return { ...w };
    }
    return undefined;
  }

  list(spaceId?: string): PoolWorkerNode[] {
    const all = Array.from(this.workers.values());
    const filtered = spaceId ? all.filter((w) => w.spaceId === spaceId) : all;
    return filtered
      .sort((a, b) => {
        if (a.role !== b.role) return a.role === 'supervisor' ? -1 : 1;
        return b.updatedAt.localeCompare(a.updatedAt);
      })
      .map((w) => ({ ...w }));
  }

  snapshot(spaceId?: string): PoolSnapshot {
    const list = this.list(spaceId);
    const workersOnly = list.filter((w) => w.role === 'worker');
    const starboat = computeStarboatAggregate(workersOnly, this.pendingApprovalCount);
    const activeCount = workersOnly.filter((w) => w.status === 'working').length;
    const queuedCount = workersOnly.filter((w) => w.status === 'queued').length;
    const attentionCount =
      starboat.pendingReviewCount +
      starboat.pendingAnswerCount +
      starboat.blockedCount +
      starboat.pendingApprovalCount;
    return {
      supervisorId: spaceId ? `${this.supervisorId}-${spaceId}` : this.supervisorId,
      maxWorkers: this.maxWorkers,
      activeCount,
      queuedCount,
      attentionCount,
      idleCapacity: Math.max(0, this.maxWorkers - activeCount),
      workers: list,
      starboat,
    };
  }

  private emit(changedWorker?: PoolWorkerNode): void {
    if (!this.onChange) return;
    this.onChange(this.snapshot(), changedWorker ? { ...changedWorker } : undefined);
  }
}
