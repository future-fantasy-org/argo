import { randomUUID } from 'node:crypto';
import type { ArgoRunErrorCode, ArgoTargetNode, PoolWorkerNode, TicketOutcome, TicketStage } from './protocol.js';
import type { AuthorizedDocInput, TodoPlanItem, WorkspaceArtifact } from './types.js';
import { openArgoDatabase, type ArgoDatabase } from './store/sqliteDatabase.js';

export type { TicketOutcome, TicketStage };

export type AcceptMode = 'auto' | 'observe' | 'off';

export interface TicketMandate {
  policyVersion: number;
  acceptMode: AcceptMode;
  scope: string;
  sourceKind: 'workbench' | 'feishu' | 'github' | 'jira' | 'automation';
  actorId: string;
  matchedRule: string;
  grantedAt: string;
  withdrawnAt?: string;
}

export interface EvalDecision {
  id: string;
  triggerId: string;
  sourceKind: TicketMandate['sourceKind'];
  actorId: string;
  summary: string;
  decision: 'accept' | 'observe_only' | 'ignore';
  reason: string;
  policyVersion: number;
  ticketId?: string;
  createdAt: string;
}

export interface TicketToolStep {
  id: string;
  name: string;
  status: 'in_progress' | 'completed' | 'denied' | 'interrupted';
  category?: string;
  userLabelZh?: string;
  userLabelEn?: string;
  userDetail?: string;
  technicalDetail?: string;
  errorMessage?: string;
  inputPreview: string;
  outputPreview: string;
  timestamp: string;
}

export interface TicketMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  actorId: string;
  text: string;
  timestamp: string;
}

export interface SuperAgentTicket {
  id: string;
  chatKind?: 'main' | 'side';
  spaceId: string;
  argoSessionId: string;
  title: string;
  prompt: string;
  stage: TicketStage;
  outcome: TicketOutcome;
  mandate: TicketMandate;
  evalDecisionId: string;
  dshSessionId?: string;
  dshFingerprint?: string;
  workspacePath?: string;
  modelLabel?: string;
  activeRunId?: string;
  lastTraceId?: string;
  planItems: TodoPlanItem[];
  toolSteps: TicketToolStep[];
  thinkingText: string;
  responseText: string;
  messages: TicketMessage[];
  artifacts: WorkspaceArtifact[];
  attentionQuestion?: string;
  errorDetail?: string;
  /** Stable failure classification of `errorDetail` (see `ARGO_RUN_ERROR_CODES`). */
  errorCode?: ArgoRunErrorCode;
  contextUsed?: number;
  contextSize?: number;
  /** Node that owns execution; absent for tickets this host runs itself. */
  nodeId?: ArgoTargetNode;
  createdAt: string;
  updatedAt: string;
}

/** What a queued ticket needs when its slot opens; kept durable so a restart can still resume it. */
export interface TicketDispatchParams {
  docs: AuthorizedDocInput[];
  language: 'zh' | 'en';
}

export type DispatchLedgerStatus = 'pending' | 'done' | 'failed' | 'uncertain';

export interface DispatchLedgerEntry {
  idempotencyKey: string;
  targetNode: ArgoTargetNode;
  status: DispatchLedgerStatus;
  ticketId?: string;
  worker?: PoolWorkerNode;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Outcome of binding an idempotency key: `claimed` (first use, or retrying a `failed` / `uncertain`
 * attempt), `in_progress` (another dispatch holds the key), `done` (a finished dispatch holds it:
 * return `entry.worker`), or `target_mismatch` (the key is bound to another node).
 */
export type DispatchClaim =
  | { claimed: true; retryOf?: DispatchLedgerStatus }
  | { claimed: false; reason: 'in_progress' | 'target_mismatch' | 'done'; entry: DispatchLedgerEntry };

/** Upper bound on router evals retained, matching the former `superagent-evals.json` slice. */
const MAX_RETAINED_EVALS = 100;
const POLICY_KV_KEY = 'argo.superagent.policy';

export interface SuperAgentPolicy {
  version: number;
  acceptMode: AcceptMode;
  maxConcurrency: number;
  routerModel: string;
  workerModel: string;
  updatedAt: string;
}

/**
 * Tickets, router evals, accept policy and the dispatch ledger, persisted in the single SQLite database.
 * The in-memory maps mirror the tables and every mutation is written through before it returns.
 */
export class SuperAgentStateStore {
  private readonly db: ArgoDatabase;

  private policy: SuperAgentPolicy;
  private tickets = new Map<string, SuperAgentTicket>();
  private dispatchParams = new Map<string, TicketDispatchParams>();
  private evals: EvalDecision[] = [];

  constructor(dataDir: string) {
    this.db = openArgoDatabase(dataDir);

    this.policy = {
      version: 1,
      acceptMode: 'auto',
      maxConcurrency: 3,
      routerModel: 'deepseek-account/deepseek-flash',
      workerModel: 'deepseek-account/deepseek-flash',
      updatedAt: new Date().toISOString(),
    };
    this.load();
  }

  private load(): void {
    const policyRow = this.db.stmt('SELECT value FROM kv WHERE key = ?').get(POLICY_KV_KEY) as
      | { value: string }
      | undefined;
    if (policyRow) {
      try {
        this.policy = JSON.parse(policyRow.value) as SuperAgentPolicy;
      } catch {
        // keep default
      }
    }
    try {
      const rows = this.db.stmt('SELECT document, dispatch_json FROM tickets').all() as Array<{
        document: string;
        dispatch_json: string | null;
      }>;
      for (const row of rows) {
        const ticket = JSON.parse(row.document) as SuperAgentTicket;
        // If the process restarted while a worker was running, mark as blocked/recoverable
        if (ticket.stage === 'working') {
          ticket.stage = 'blocked';
          ticket.activeRunId = undefined;
          ticket.errorDetail = 'Runtime restarted while worker was running; send a reply to resume.';
          this.writeTicket(ticket);
        }
        this.tickets.set(ticket.id, ticket);
        if (row.dispatch_json) {
          try {
            this.dispatchParams.set(ticket.id, JSON.parse(row.dispatch_json) as TicketDispatchParams);
          } catch {
            // ignore malformed dispatch params; the ticket drains with no docs, as before
          }
        }
      }
    } catch {
      // ignore
    }
    try {
      const rows = this.db
        .stmt('SELECT document FROM eval_decisions ORDER BY created_at DESC, id ASC')
        .all() as Array<{ document: string }>;
      this.evals = rows.map((row) => JSON.parse(row.document) as EvalDecision);
    } catch {
      // ignore
    }
  }

  private writeTicket(ticket: SuperAgentTicket): void {
    const dispatch = this.dispatchParams.get(ticket.id);
    this.db
      .stmt(
        'INSERT INTO tickets (id, space_id, argo_session_id, stage, node_id, updated_at, document, dispatch_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ' +
          'ON CONFLICT(id) DO UPDATE SET space_id = excluded.space_id, argo_session_id = excluded.argo_session_id, ' +
          'stage = excluded.stage, node_id = excluded.node_id, updated_at = excluded.updated_at, ' +
          'document = excluded.document, dispatch_json = excluded.dispatch_json'
      )
      .run(
        ticket.id,
        ticket.spaceId,
        ticket.argoSessionId,
        ticket.stage,
        ticket.nodeId ?? null,
        ticket.updatedAt,
        JSON.stringify(ticket),
        dispatch ? JSON.stringify(dispatch) : null
      );
  }

  private deleteTicketRow(id: string): void {
    this.db.stmt('DELETE FROM tickets WHERE id = ?').run(id);
  }

  private persistEvals(): void {
    this.evals = this.evals.slice(0, MAX_RETAINED_EVALS);
    this.db.transaction(() => {
      this.db.stmt('DELETE FROM eval_decisions').run();
      const insert = this.db.stmt('INSERT INTO eval_decisions (id, created_at, document) VALUES (?, ?, ?)');
      for (const decision of this.evals) {
        insert.run(decision.id, decision.createdAt, JSON.stringify(decision));
      }
    });
  }

  private persistPolicy(): void {
    this.db
      .stmt(
        'INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?) ' +
          'ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
      )
      .run(POLICY_KV_KEY, JSON.stringify(this.policy), this.policy.updatedAt);
  }

  getPolicy(): SuperAgentPolicy {
    return { ...this.policy };
  }

  updatePolicy(patch: Partial<Pick<SuperAgentPolicy, 'acceptMode' | 'maxConcurrency' | 'routerModel' | 'workerModel'>>): SuperAgentPolicy {
    this.policy = {
      ...this.policy,
      ...patch,
      maxConcurrency: Math.max(1, Math.min(8, patch.maxConcurrency ?? this.policy.maxConcurrency)),
      version: this.policy.version + 1,
      updatedAt: new Date().toISOString(),
    };
    this.persistPolicy();
    return this.getPolicy();
  }

  /**
   * Router Eval Gate: evaluates an incoming trigger against the active Policy.
   * Explicit workbench commands are accepted unless mode is 'off' or 'observe'.
   */
  evaluateTrigger(input: {
    sourceKind: TicketMandate['sourceKind'];
    actorId: string;
    prompt: string;
    explicitMention?: boolean;
  }): EvalDecision {
    const triggerId = `TRG-${randomUUID().slice(0, 6).toUpperCase()}`;
    const mode = this.policy.acceptMode;
    const summary = input.prompt.trim().slice(0, 60);

    let decision: EvalDecision['decision'] = 'accept';
    let reason = 'Matched authorized Super-Agent policy (auto mode).';

    if (mode === 'off' && !input.explicitMention) {
      decision = 'ignore';
      reason = 'Policy acceptMode is "off"; inferred triggers are ignored.';
    } else if (mode === 'observe' && !input.explicitMention) {
      decision = 'observe_only';
      reason = 'Policy acceptMode is "observe"; evaluated and logged without spawning worker.';
    } else if (mode === 'observe' && input.sourceKind !== 'workbench') {
      decision = 'observe_only';
      reason = 'External source trigger recorded in observe mode.';
    }

    const evalRec: EvalDecision = {
      id: `EV-${randomUUID().slice(0, 6).toUpperCase()}`,
      triggerId,
      sourceKind: input.sourceKind,
      actorId: input.actorId,
      summary,
      decision,
      reason,
      policyVersion: this.policy.version,
      createdAt: new Date().toISOString(),
    };
    this.evals.unshift(evalRec);
    this.persistEvals();
    return evalRec;
  }

  ensureMainChat(spaceId: string, actorId: string): SuperAgentTicket {
    const id = `MAIN-${spaceId}`;
    const existing = this.tickets.get(id);
    if (existing) return existing;
    const now = new Date().toISOString();
    const ticket: SuperAgentTicket = {
      id,
      chatKind: 'main',
      spaceId,
      argoSessionId: `main-${spaceId}`,
      title: 'Main chat',
      prompt: '',
      stage: 'waiting',
      outcome: null,
      mandate: {
        policyVersion: this.policy.version,
        acceptMode: this.policy.acceptMode,
        scope: 'workspace-write + web + bash + subagent',
        sourceKind: 'workbench',
        actorId,
        matchedRule: 'Primary persistent Super-Agent Main chat',
        grantedAt: now,
      },
      evalDecisionId: 'MAIN',
      planItems: [],
      toolSteps: [],
      thinkingText: '',
      responseText: '',
      messages: [],
      artifacts: [],
      createdAt: now,
      updatedAt: now,
    };
    this.tickets.set(id, ticket);
    this.writeTicket(ticket);
    return ticket;
  }

  createTicket(params: {
    spaceId: string;
    actorId: string;
    title: string;
    prompt: string;
    sourceKind: TicketMandate['sourceKind'];
    evalDecision: EvalDecision;
    initialStage: TicketStage;
    chatKind?: 'main' | 'side';
  }): SuperAgentTicket {
    const id = params.chatKind === 'main' ? `MAIN-${params.spaceId}` : `TK-${randomUUID().slice(0, 6).toUpperCase()}`;
    const now = new Date().toISOString();
    const ticket: SuperAgentTicket = {
      id,
      chatKind: params.chatKind ?? 'side',
      spaceId: params.spaceId,
      argoSessionId: `worker-${id}`,
      title: params.title,
      prompt: params.prompt,
      stage: params.initialStage,
      outcome: null,
      mandate: {
        policyVersion: this.policy.version,
        acceptMode: this.policy.acceptMode,
        scope: 'workspace-write + web + bash + subagent',
        sourceKind: params.sourceKind,
        actorId: params.actorId,
        matchedRule: params.evalDecision.reason,
        grantedAt: now,
      },
      evalDecisionId: params.evalDecision.id,
      planItems: [],
      toolSteps: [],
      thinkingText: '',
      responseText: '',
      messages: [
        {
          id: `msg-${randomUUID().slice(0, 8)}`,
          role: 'user',
          actorId: params.actorId,
          text: params.prompt,
          timestamp: now,
        },
      ],
      artifacts: [],
      createdAt: now,
      updatedAt: now,
    };

    params.evalDecision.ticketId = id;
    this.persistEvals();

    this.tickets.set(id, ticket);
    this.writeTicket(ticket);
    return ticket;
  }

  getTicket(id: string): SuperAgentTicket | undefined {
    return this.tickets.get(id);
  }

  findTicketByRunId(runId: string): SuperAgentTicket | undefined {
    for (const t of this.tickets.values()) {
      if (t.activeRunId === runId) return t;
    }
    return undefined;
  }

  findTicketBySessionId(argoSessionId: string): SuperAgentTicket | undefined {
    for (const t of this.tickets.values()) {
      if (t.argoSessionId === argoSessionId) return t;
    }
    return undefined;
  }

  upsertTicket(ticket: SuperAgentTicket): void {
    ticket.updatedAt = new Date().toISOString();
    this.tickets.set(ticket.id, ticket);
    this.writeTicket(ticket);
  }

  renameTicket(id: string, title: string): SuperAgentTicket | undefined {
    const tk = this.tickets.get(id);
    if (!tk || !title.trim()) return undefined;
    tk.title = title.trim().slice(0, 60);
    this.upsertTicket(tk);
    return tk;
  }

  deleteTicket(id: string): boolean {
    const tk = this.tickets.get(id);
    if (!tk || tk.chatKind === 'main' || tk.id.startsWith('MAIN-')) return false;
    const ok = this.tickets.delete(id);
    if (ok) {
      this.dispatchParams.delete(id);
      this.deleteTicketRow(id);
    }
    return ok;
  }

  /** Durable copy of what a queued ticket must be dispatched with; survives a restart. */
  setDispatchParams(ticketId: string, params: TicketDispatchParams): void {
    this.dispatchParams.set(ticketId, params);
    const ticket = this.tickets.get(ticketId);
    if (ticket) this.writeTicket(ticket);
  }

  getDispatchParams(ticketId: string): TicketDispatchParams | undefined {
    return this.dispatchParams.get(ticketId);
  }

  clearDispatchParams(ticketId: string): void {
    if (!this.dispatchParams.delete(ticketId)) return;
    const ticket = this.tickets.get(ticketId);
    if (ticket) this.writeTicket(ticket);
  }

  // --- Dispatch ledger (idempotency keys for `pool.dispatch`) -------------------------------

  private readLedger(idempotencyKey: string): DispatchLedgerEntry | undefined {
    const row = this.db
      .stmt('SELECT idempotency_key, target_node, status, ticket_id, worker_json, error, created_at, updated_at FROM dispatches WHERE idempotency_key = ?')
      .get(idempotencyKey) as
      | {
          idempotency_key: string;
          target_node: ArgoTargetNode;
          status: DispatchLedgerStatus;
          ticket_id: string | null;
          worker_json: string | null;
          error: string | null;
          created_at: string;
          updated_at: string;
        }
      | undefined;
    if (!row) return undefined;
    let worker: PoolWorkerNode | undefined;
    if (row.worker_json) {
      try {
        worker = JSON.parse(row.worker_json) as PoolWorkerNode;
      } catch {
        worker = undefined;
      }
    }
    return {
      idempotencyKey: row.idempotency_key,
      targetNode: row.target_node,
      status: row.status,
      ticketId: row.ticket_id ?? undefined,
      worker,
      error: row.error ?? undefined,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  /**
   * Binds `idempotencyKey` to this dispatch. Only the first caller (or one retrying a `failed` /
   * `uncertain` attempt) is claimed; a concurrent duplicate is told the dispatch is in progress.
   */
  claimDispatchKey(idempotencyKey: string, targetNode: ArgoTargetNode): DispatchClaim {
    if (!idempotencyKey) return { claimed: true };
    const existing = this.readLedger(idempotencyKey);
    const now = new Date().toISOString();
    if (!existing) {
      this.db
        .stmt("INSERT INTO dispatches (idempotency_key, target_node, status, created_at, updated_at) VALUES (?, ?, 'pending', ?, ?)")
        .run(idempotencyKey, targetNode, now, now);
      return { claimed: true };
    }
    if (existing.targetNode !== targetNode || existing.status === 'pending') {
      return {
        claimed: false,
        reason: existing.targetNode === targetNode ? 'in_progress' : 'target_mismatch',
        entry: existing,
      };
    }
    if (existing.status === 'done') {
      return { claimed: false, reason: 'done', entry: existing };
    }
    this.db
      .stmt("UPDATE dispatches SET status = 'pending', target_node = ?, error = NULL, updated_at = ? WHERE idempotency_key = ?")
      .run(targetNode, now, idempotencyKey);
    return { claimed: true, retryOf: existing.status };
  }

  resolveDispatchKey(idempotencyKey: string, ticketId: string, worker: PoolWorkerNode): void {
    if (!idempotencyKey) return;
    this.db
      .stmt("UPDATE dispatches SET status = 'done', ticket_id = ?, worker_json = ?, error = NULL, updated_at = ? WHERE idempotency_key = ?")
      .run(ticketId, JSON.stringify(worker), new Date().toISOString(), idempotencyKey);
  }

  failDispatchKey(idempotencyKey: string, error: string): void {
    if (!idempotencyKey) return;
    this.db
      .stmt("UPDATE dispatches SET status = 'failed', error = ?, updated_at = ? WHERE idempotency_key = ?")
      .run(error, new Date().toISOString(), idempotencyKey);
  }

  /** The request left this host but its outcome is unknown (e.g. a timeout after send). */
  markDispatchUncertain(idempotencyKey: string, error: string): void {
    if (!idempotencyKey) return;
    this.db
      .stmt("UPDATE dispatches SET status = 'uncertain', error = ?, updated_at = ? WHERE idempotency_key = ?")
      .run(error, new Date().toISOString(), idempotencyKey);
  }

  getDispatchByKey(idempotencyKey: string): DispatchLedgerEntry | undefined {
    return idempotencyKey ? this.readLedger(idempotencyKey) : undefined;
  }

  /** At start: a `pending` row belongs to a dispatch no process is executing any more. */
  releaseInterruptedDispatches(): number {
    const result = this.db
      .stmt("UPDATE dispatches SET status = 'uncertain', error = 'interrupted_by_restart', updated_at = ? WHERE status = 'pending'")
      .run(new Date().toISOString());
    return Number(result.changes);
  }

  listTickets(spaceId?: string): SuperAgentTicket[] {
    const all = Array.from(this.tickets.values());
    const filtered = spaceId ? all.filter((t) => t.spaceId === spaceId) : all;
    return filtered.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  listEvals(limit = 30): EvalDecision[] {
    return this.evals.slice(0, limit);
  }

  activeWorkingCount(): number {
    let count = 0;
    for (const t of this.tickets.values()) {
      if (t.stage === 'working') count++;
    }
    return count;
  }

  nextQueuedTicket(): SuperAgentTicket | undefined {
    const queued = Array.from(this.tickets.values())
      .filter((t) => t.stage === 'queued')
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return queued[0];
  }

  overview(spaceId?: string) {
    const list = this.listTickets(spaceId);
    const attention = list.filter(
      (t) =>
        t.stage === 'awaiting_review' ||
        t.stage === 'awaiting_answer' ||
        t.stage === 'blocked'
    );
    const working = list.filter((t) => t.stage === 'working');
    const queued = list.filter((t) => t.stage === 'queued');
    const ended = list.filter((t) => t.stage === 'ended');

    return {
      policy: this.getPolicy(),
      slots: {
        used: this.activeWorkingCount(),
        max: this.policy.maxConcurrency,
        humanPrioritySlotFree: true,
      },
      counts: {
        attention: attention.length,
        awaitingReview: list.filter((t) => t.stage === 'awaiting_review').length,
        awaitingAnswer: list.filter((t) => t.stage === 'awaiting_answer').length,
        blocked: list.filter((t) => t.stage === 'blocked').length,
        working: working.length,
        queued: queued.length,
        ended: ended.length,
      },
      tickets: list,
      recentEvals: this.listEvals(20),
    };
  }
}
