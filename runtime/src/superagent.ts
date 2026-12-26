import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { TodoPlanItem, WorkspaceArtifact } from './types.js';

export type AcceptMode = 'auto' | 'observe' | 'off';

/**
 * DeepSeek Super-Agent Ticket stages ordered by "who is it waiting for" (003-execution.md):
 * - Person stages (Attention): awaiting_answer, awaiting_review, blocked
 * - Automated stages: queued, working, waiting
 * - Terminal stage: ended
 */
export type TicketStage =
  | 'awaiting_answer'
  | 'awaiting_review'
  | 'blocked'
  | 'queued'
  | 'working'
  | 'waiting'
  | 'ended';

export type TicketOutcome = 'completed' | 'stopped_by_person' | 'dropped' | null;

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
  contextUsed?: number;
  contextSize?: number;
  createdAt: string;
  updatedAt: string;
}

export interface SuperAgentPolicy {
  version: number;
  acceptMode: AcceptMode;
  maxConcurrency: number;
  routerModel: string;
  workerModel: string;
  updatedAt: string;
}

export class SuperAgentStateStore {
  private readonly ticketsFile: string;
  private readonly evalsFile: string;
  private readonly policyFile: string;

  private policy: SuperAgentPolicy;
  private tickets = new Map<string, SuperAgentTicket>();
  private evals: EvalDecision[] = [];

  constructor(dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.ticketsFile = path.join(dataDir, 'superagent-tickets.json');
    this.evalsFile = path.join(dataDir, 'superagent-evals.json');
    this.policyFile = path.join(dataDir, 'superagent-policy.json');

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
    try {
      if (fs.existsSync(this.policyFile)) {
        this.policy = JSON.parse(fs.readFileSync(this.policyFile, 'utf8')) as SuperAgentPolicy;
      }
    } catch {
      // keep default
    }
    try {
      if (fs.existsSync(this.ticketsFile)) {
        const list = JSON.parse(fs.readFileSync(this.ticketsFile, 'utf8')) as SuperAgentTicket[];
        for (const t of list) {
          // If the process restarted while a worker was running, mark as blocked/recoverable
          if (t.stage === 'working') {
            t.stage = 'blocked';
            t.activeRunId = undefined;
            t.errorDetail = 'Runtime restarted while worker was running; send a reply to resume.';
          }
          this.tickets.set(t.id, t);
        }
      }
    } catch {
      // ignore
    }
    try {
      if (fs.existsSync(this.evalsFile)) {
        this.evals = JSON.parse(fs.readFileSync(this.evalsFile, 'utf8')) as EvalDecision[];
      }
    } catch {
      // ignore
    }
  }

  private persistTickets(): void {
    const tmp = `${this.ticketsFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(Array.from(this.tickets.values()), null, 2), 'utf8');
    fs.renameSync(tmp, this.ticketsFile);
  }

  private persistEvals(): void {
    const tmp = `${this.evalsFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.evals.slice(0, 100), null, 2), 'utf8');
    fs.renameSync(tmp, this.evalsFile);
  }

  private persistPolicy(): void {
    const tmp = `${this.policyFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.policy, null, 2), 'utf8');
    fs.renameSync(tmp, this.policyFile);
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
    this.persistTickets();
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
    this.persistTickets();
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
    this.persistTickets();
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
    if (ok) this.persistTickets();
    return ok;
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
