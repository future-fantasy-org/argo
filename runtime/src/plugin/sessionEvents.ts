import type { Context } from '@deepseek-ai/cordis';
import type { Agent, AgentStatus, AssistantStreamFrame } from '@deepseek-ai/dsh-agent';
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session';
import { humanizeApproval, humanizeToolCall } from '../humanizer.js';
import type { AgentIdentityStore } from '../identity.js';
import type { SuperAgentStateStore } from '../superagent.js';
import type { RunSseEvent, TodoPlanItem } from '../types.js';
import type { ActiveRun } from './runTypes.js';
import type { RunFailureDescriber } from './runFailure.js';

function previewString(val: unknown, maxLen = 280): string {
  if (val === undefined || val === null) return '';
  const str = typeof val === 'string' ? val : JSON.stringify(val);
  return str.length > maxLen ? str.slice(0, maxLen) + '…' : str;
}

function extractTodos(args: unknown): TodoPlanItem[] | null {
  if (!args || typeof args !== 'object') return null;
  const obj = args as Record<string, unknown>;
  const list = Array.isArray(obj.todos)
    ? obj.todos
    : Array.isArray(obj.items)
      ? obj.items
      : null;
  if (!list) return null;
  const out: TodoPlanItem[] = [];
  for (let i = 0; i < list.length; i++) {
    const raw = list[i];
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const content = String(item.content ?? item.title ?? item.text ?? '').trim();
    if (!content) continue;
    out.push({
      id: String(item.id ?? `todo-${i + 1}`),
      content,
      status: String(item.status ?? 'pending'),
    });
  }
  return out.length > 0 ? out : null;
}

interface SessionEventOptions {
  runtimeMode: 'superagent' | 'readonly';
  activeRunByDshId: ReadonlyMap<string, ActiveRun>;
  identity: AgentIdentityStore;
  emitRunEvent(run: ActiveRun, type: RunSseEvent['type'], payload: Record<string, unknown>): void;
  superagent: SuperAgentStateStore;
  runFailure: RunFailureDescriber;
  persistRun(run: ActiveRun, note?: string): void;
  emitArtifactsSnapshot(run: ActiveRun): void;
  finalizeRun(run: ActiveRun, status: 'completed' | 'stopped' | 'uncertain' | 'failed', payload: Record<string, unknown>): void;
}

export function installSessionEvents(ctx: Context, options: SessionEventOptions): void {
  const {
    runtimeMode, activeRunByDshId, identity, emitRunEvent, superagent,
    runFailure, persistRun, emitArtifactsSnapshot, finalizeRun,
  } = options;

  ctx.on(
    'agent/assistant-stream',
    ({ agent, frame }: { agent: Agent; frame: AssistantStreamFrame }) => {
      const run = activeRunByDshId.get(agent.session.id);
      if (!run || run.cancelRequested || run.status === 'stopped' || run.status === 'uncertain') {
        return;
      }
      if (frame.type === 'start') {
        run.turn = frame.turn;
        if (!run.sawRunning) {
          run.sawRunning = true;
          run.status = 'running';
          emitRunEvent(run, 'status', { status: 'running' });
          persistRun(run);
        }
        return;
      }
      if (frame.type === 'chunk') {
        const chunk = frame.chunk;
        if (chunk.type === 'text-delta' && chunk.text.length > 0) {
          if (!run.sawRunning) {
            run.sawRunning = true;
            run.status = 'running';
            emitRunEvent(run, 'status', { status: 'running' });
          }
          run.accumulatedText += chunk.text;
          emitRunEvent(run, 'text_delta', { text: chunk.text });
          const ticket = superagent.findTicketByRunId(run.runId);
          if (ticket) {
            ticket.responseText = run.accumulatedText;
          }
        } else if (chunk.type === 'reasoning-delta' && chunk.text.length > 0) {
          if (runtimeMode === 'superagent') {
            emitRunEvent(run, 'reasoning_delta', { text: chunk.text });
            const ticket = superagent.findTicketByRunId(run.runId);
            if (ticket) {
              ticket.thinkingText += chunk.text;
            }
          }
        } else if (chunk.type === 'usage') {
          const usage = chunk.usage as unknown as Record<string, unknown>;
          const total =
            typeof usage.totalTokens === 'number'
              ? usage.totalTokens
              : typeof usage.inputTokens === 'number' && typeof usage.outputTokens === 'number'
                ? usage.inputTokens + usage.outputTokens
                : undefined;
          if (total !== undefined) {
            run.contextUsed = total;
            emitRunEvent(run, 'usage', { used: total, size: run.contextSize ?? 1048576 });
          }
        }
      }
    }
  );

  // ---------------------------------------------------------------------------
  // Durable Session Events: Tool Cards, Todo Plan, Artifacts, Turn End
  // ---------------------------------------------------------------------------
  ctx.on('session/event', (session: Session, event: SessionEvent) => {
    const run = activeRunByDshId.get(session.header.id);
    if (!run) return;
    if (event.type === 'tool/call') {
      const data = event.data as unknown as Record<string, unknown>;
      const toolName = String(data.name ?? 'tool');
      const args = data.arguments ?? data.input ?? data.args;
      if (toolName.toLowerCase().includes('todo')) {
        const todos = extractTodos(args);
        if (todos) {
          emitRunEvent(run, 'todo_update', { items: todos });
          const ticket = superagent.findTicketByRunId(run.runId);
          if (ticket) {
            ticket.planItems = todos;
            superagent.upsertTicket(ticket);
          }
        }
      }
      const callId = String(data.callId ?? data.id ?? '');
      const inputPreview = previewString(args, 260);
      const human = humanizeToolCall(toolName, args);
      emitRunEvent(run, 'tool', {
        callId,
        name: toolName,
        status: 'in_progress',
        category: human.category,
        userLabelZh: human.runningLabelZh,
        userLabelEn: human.runningLabelEn,
        mascotActionZh: human.mascotActionZh,
        mascotActionEn: human.mascotActionEn,
        userDetail: human.userDetail,
        technicalDetail: human.technicalDetail,
        inputPreview,
      });
      // Record human-readable approvals for web, shell, and write operations
      const lowerTool = toolName.toLowerCase();
      if (
        lowerTool.includes('web') ||
        lowerTool.includes('fetch') ||
        lowerTool.includes('search') ||
        lowerTool.includes('bash') ||
        lowerTool.includes('shell') ||
        lowerTool.includes('write') ||
        lowerTool.includes('edit')
      ) {
        const scope =
          lowerTool.includes('write') || lowerTool.includes('edit')
            ? 'always_allowed'
            : 'allowed_once';
        const apr = humanizeApproval(toolName, args, scope);
        const ticketForApr = superagent.findTicketByRunId(run.runId);
        identity.recordApproval({
          title: apr.title,
          action: apr.action,
          target: apr.target,
          purpose: apr.purpose,
          detail: apr.detail,
          technicalDetail: apr.technicalDetail,
          scope,
          kind: apr.kind,
          ticketId: ticketForApr?.id,
          runId: run.runId,
          spaceId: run.spaceId,
          actorId: run.actorId,
        });
      }
      const ticketOnCall = superagent.findTicketByRunId(run.runId);
      if (ticketOnCall) {
        ticketOnCall.toolSteps.push({
          id: callId || `step-${ticketOnCall.toolSteps.length + 1}`,
          name: toolName,
          status: 'in_progress',
          category: human.category,
          userLabelZh: human.runningLabelZh,
          userLabelEn: human.runningLabelEn,
          userDetail: human.userDetail,
          technicalDetail: human.technicalDetail,
          inputPreview,
          outputPreview: '',
          timestamp: new Date().toISOString(),
        });
        superagent.upsertTicket(ticketOnCall);
      }
    } else if (event.type === 'tool/result') {
      const data = event.data as unknown as Record<string, unknown>;
      const toolName = String(data.name ?? 'tool');
      const callId = String(data.callId ?? data.toolCallId ?? data.id ?? '');
      const status = data.isError ? 'denied' : 'completed';
      const outputPreview = previewString(data.content ?? data.output ?? data.result, 260);
      const ticketOnResult = superagent.findTicketByRunId(run.runId);
      const existingStep = ticketOnResult
        ? (callId ? ticketOnResult.toolSteps.find((s) => s.id === callId) : undefined) ??
          ticketOnResult.toolSteps.find((s) => s.status === 'in_progress' && s.name === toolName) ??
          ticketOnResult.toolSteps.find((s) => s.status === 'in_progress')
        : undefined;
      const human = humanizeToolCall(toolName, undefined);
      const baseZh = existingStep?.userLabelZh?.replace(/^正在/, '').replace(/^已/, '') ?? '';
      const finalZh =
        status === 'completed'
          ? (baseZh ? `已${baseZh}` : human.doneLabelZh)
          : (baseZh ? `${baseZh}未成功` : human.errorLabelZh);
      const baseEn = existingStep?.userLabelEn?.replace(/^(Completed|Failed|Interrupted):\s*/i, '') ?? '';
      const finalEn =
        status === 'completed'
          ? (baseEn ? `Completed: ${baseEn}` : human.doneLabelEn)
          : (baseEn ? `Failed: ${baseEn}` : human.errorLabelEn);
      const errorMsg = status === 'denied' ? outputPreview : undefined;

      emitRunEvent(run, 'tool', {
        callId,
        name: toolName,
        status,
        category: existingStep?.category ?? human.category,
        userLabelZh: finalZh,
        userLabelEn: finalEn,
        userDetail: existingStep?.userDetail ?? '',
        technicalDetail: existingStep?.technicalDetail ?? `${toolName}\n${outputPreview}`,
        errorMessage: errorMsg,
        outputPreview,
      });
      if (ticketOnResult && existingStep) {
        existingStep.status = status;
        existingStep.userLabelZh = finalZh;
        existingStep.userLabelEn = finalEn;
        existingStep.outputPreview = outputPreview;
        if (errorMsg) existingStep.errorMessage = errorMsg;
        if (existingStep.technicalDetail && outputPreview) {
          existingStep.technicalDetail = `${existingStep.technicalDetail}\n--- result ---\n${outputPreview}`;
        }
        superagent.upsertTicket(ticketOnResult);
      }
      // Refresh live workspace artifacts whenever a tool completes
      emitArtifactsSnapshot(run);
    } else if (event.type === 'turn/end') {
      const data = event.data as unknown as Record<string, unknown>;
      const reason = String(data.reason ?? 'end_turn');
      if (run.cancelRequested || reason === 'cancelled' || reason === 'aborted') {
        finalizeRun(run, 'stopped', { stopReason: reason });
      } else {
        finalizeRun(run, 'completed', { stopReason: reason });
      }
    }
  });

  ctx.on('agent/status', ({ agent, status }: { agent: Agent; status: AgentStatus }) => {
    const run = activeRunByDshId.get(agent.session.id);
    if (!run) return;
    if (status === 'running' && !run.sawRunning) {
      run.sawRunning = true;
      run.status = 'running';
      emitRunEvent(run, 'status', { status: 'running' });
      persistRun(run);
    } else if (status === 'idle' && run.sawRunning) {
      if (run.cancelRequested) {
        finalizeRun(run, 'stopped', { stopReason: 'cancelled' });
      } else {
        finalizeRun(run, 'completed', { stopReason: 'end_turn' });
      }
    }
  });

  ctx.on('agent/error', ({ agent, error }: { agent: Agent; error: unknown }) => {
    const run = activeRunByDshId.get(agent.session.id);
    if (!run) return;
    const failure = runFailure.describe(error);
    finalizeRun(run, 'failed', { error: failure.detail, errorCode: failure.code });
  });
}
