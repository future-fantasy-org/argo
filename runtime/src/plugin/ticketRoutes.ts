import type { ProviderService } from './providerService.js';
import { mobileTicket } from '../mobileTicket.js';
import { randomUUID } from 'node:crypto';
import type { SessionRecordStore } from '../store/sessionStore.js';
import {
  SuperAgentStateStore,
  type AcceptMode,
  type SuperAgentTicket,
  type TicketMandate,
} from '../superagent.js';
import type { WorkspaceMaterializer } from '../workspace.js';
import { ARGO_RPC_ERROR_CODES, ArgoRpcDomainError } from '../protocol.js';
import type { AuthorizedDocInput, RunStartResponse } from '../types.js';
import { type GatewayRoute, readJsonBody, sendJson } from '../host-node/httpGateway.js';
import type { ActiveRun, LiveSessionEntry } from './runTypes.js';
import { buildSuperAgentPrompt } from './runPrompts.js';
import type { RunFailureDescriber } from './runFailure.js';

interface Dependencies {
  superagent: SuperAgentStateStore;
  discoverModels: ProviderService['discoverModels'];
  runtimeMode: 'superagent' | 'readonly';
  drainTicketQueue: () => Promise<void>;
  dispatchTicketWorker: (ticket: SuperAgentTicket, promptText: string, docs: AuthorizedDocInput[]) => Promise<RunStartResponse>;
  store: SessionRecordStore;
  materializer: WorkspaceMaterializer;
  runFailure: RunFailureDescriber;
  approveTicketChecked: (ticketId: string) => SuperAgentTicket;
  runsById: ReadonlyMap<string, ActiveRun>;
  liveByDshId: ReadonlyMap<string, LiveSessionEntry>;
}

export function createTicketRoutes(deps: Dependencies): GatewayRoute {
  const {
    superagent,
    discoverModels,
    runtimeMode,
    drainTicketQueue,
    dispatchTicketWorker,
    store,
    materializer,
    runFailure,
    approveTicketChecked,
    runsById,
    liveByDshId,
  } = deps;
  return async ({ req, res, url, pathname }) => {
    // PATCH/DELETE /v1/superagent/tickets/:ticketId — rename or remove a Side chat
    const ticketMutateMatch = pathname.match(/^\/v1\/superagent\/tickets\/([^/]+)$/);
    if ((req.method === 'PATCH' || req.method === 'DELETE') && ticketMutateMatch) {
      const ticketId = decodeURIComponent(ticketMutateMatch[1]);
      if (req.method === 'PATCH') {
        const body = await readJsonBody<{ title: string }>(req);
        const updated = superagent.renameTicket(ticketId, body.title ?? '');
        if (!updated) {
          sendJson(res, 404, { error: 'Ticket not found or invalid title' });
          return true;
        }
        sendJson(res, 200, updated);
        return true;
      }
      const deleted = superagent.deleteTicket(ticketId);
      if (!deleted) {
        sendJson(res, 400, { error: 'Cannot delete Main chat or unknown ticket' });
        return true;
      }
      sendJson(res, 200, { deleted: true, id: ticketId });
      return true;
    }

    // POST /v1/superagent/main-chat — ensure Main chat exists for space
    if (req.method === 'POST' && pathname === '/v1/superagent/main-chat') {
      const body = await readJsonBody<{ spaceId?: string; actorId?: string }>(req);
      const mainTicket = superagent.ensureMainChat(body.spaceId || 'local', body.actorId || 'owner');
      sendJson(res, 200, mainTicket);
      return true;
    }

    // GET /v1/superagent/overview — DeepSeek Super-Agent Panel (Attention + Slots + Tickets + Evals)
    if (req.method === 'GET' && pathname === '/v1/superagent/overview') {
      const spaceId = url.searchParams.get('spaceId') || 'local';
      superagent.ensureMainChat(spaceId, 'owner');
      const { route } = await discoverModels();
      const overview = superagent.overview(spaceId);
      sendJson(res, 200, {
        ...overview,
        defaultModel: `${route[0]}/${route[1]}`,
        runtimeMode,
      });
      return true;
    }

    // POST /v1/superagent/policy — update acceptMode (auto/observe/off) & maxConcurrency
    if (req.method === 'POST' && pathname === '/v1/superagent/policy') {
      const body = await readJsonBody<{
        acceptMode?: AcceptMode;
        maxConcurrency?: number;
      }>(req);
      const updated = superagent.updatePolicy(body);
      void drainTicketQueue();
      sendJson(res, 200, updated);
      return true;
    }

    // GET /v1/superagent/tickets
    if (req.method === 'GET' && pathname === '/v1/superagent/tickets') {
      const spaceId = url.searchParams.get('spaceId') || undefined;
      sendJson(res, 200, { tickets: superagent.listTickets(spaceId) });
      return true;
    }

    // POST /v1/superagent/tickets — Trigger -> Router Eval -> Ticket -> Worker Slot
    if (req.method === 'POST' && pathname === '/v1/superagent/tickets') {
      const body = await readJsonBody<{
        spaceId?: string;
        actorId?: string;
        title?: string;
        prompt: string;
        sourceKind?: TicketMandate['sourceKind'];
        explicitMention?: boolean;
        docs?: AuthorizedDocInput[];
        language?: 'zh' | 'en';
      }>(req);
      if (!body.prompt?.trim()) {
        sendJson(res, 400, { error: 'prompt is required' });
        return true;
      }
      const sourceKind = body.sourceKind ?? 'workbench';
      const actorId = body.actorId || 'owner';
      const spaceId = body.spaceId || 'local';
      const docs = body.docs ?? [];
      const language = body.language ?? 'zh';

      const evalDecision = superagent.evaluateTrigger({
        sourceKind,
        actorId,
        prompt: body.prompt,
        explicitMention: body.explicitMention ?? sourceKind === 'workbench',
      });

      if (evalDecision.decision !== 'accept') {
        sendJson(res, 200, {
          accepted: false,
          evalDecision,
          ticket: null,
          run: null,
        });
        return true;
      }

      const policy = superagent.getPolicy();
      const hasSlot = superagent.activeWorkingCount() < policy.maxConcurrency;
      const ticket = superagent.createTicket({
        spaceId,
        actorId,
        title: (body.title?.trim() || body.prompt.trim()).slice(0, 36),
        prompt: body.prompt.trim(),
        sourceKind,
        evalDecision,
        initialStage: hasSlot ? 'working' : 'queued',
      });

      if (!hasSlot) {
        superagent.setDispatchParams(ticket.id, { docs, language });
        sendJson(res, 200, {
          accepted: true,
          evalDecision,
          ticket,
          run: null,
        });
        return true;
      }

      const promptText = buildSuperAgentPrompt(
        {
          argoSessionId: ticket.argoSessionId,
          spaceId,
          actorId,
          title: ticket.title,
          prompt: ticket.prompt,
          docs,
          language,
        },
        docs
      );
      const run = await dispatchTicketWorker(ticket, promptText, docs);
      sendJson(res, 200, {
        accepted: true,
        evalDecision,
        ticket: superagent.getTicket(ticket.id),
        run,
      });
      return true;
    }

    // GET /v1/superagent/tickets/:ticketId
    const ticketDetailMatch = pathname.match(/^\/v1\/superagent\/tickets\/([^/]+)$/);
    if (req.method === 'GET' && ticketDetailMatch) {
      const ticketId = decodeURIComponent(ticketDetailMatch[1]);
      const ticket = superagent.getTicket(ticketId);
      if (!ticket) {
        sendJson(res, 404, { error: 'Ticket not found' });
        return true;
      }
      if (url.searchParams.get('view') === 'mobile') {
        const view = mobileTicket(ticket, path => {
          const session = store.get(ticket.argoSessionId);
          if (!session) throw new Error('WORKSPACE_MISSING');
          const file = materializer.readArtifact(session.workspacePath, path);
          if (file.truncated) throw new Error('ARTIFACT_TOO_LARGE');
          return file.content;
        });
        sendJson(res, 200, view);
        return true;
      }
      sendJson(res, 200, ticket);
      return true;
    }

    // POST /v1/superagent/tickets/:ticketId/reply — subscribed thread follow-up (reserved human slot, bypasses Router)
    const ticketReplyMatch = pathname.match(/^\/v1\/superagent\/tickets\/([^/]+)\/reply$/);
    if (req.method === 'POST' && ticketReplyMatch) {
      const ticketId = decodeURIComponent(ticketReplyMatch[1]);
      const ticket = superagent.getTicket(ticketId);
      if (!ticket) {
        sendJson(res, 404, { error: 'Ticket not found' });
        return true;
      }
      const body = await readJsonBody<{
        actorId?: string;
        message: string;
        docs?: AuthorizedDocInput[];
      }>(req);
      if (!body.message?.trim()) {
        sendJson(res, 400, { error: 'message is required' });
        return true;
      }
      const trimmedMessage = body.message.trim();
      const lastMsg = ticket.messages[ticket.messages.length - 1];
      const isDuplicateFailedRetry =
        ticket.stage === 'blocked' &&
        lastMsg?.role === 'user' &&
        lastMsg.text.trim() === trimmedMessage;
      if (!isDuplicateFailedRetry) {
        ticket.messages.push({
          id: `msg-${randomUUID().slice(0, 8)}`,
          role: 'user',
          actorId: body.actorId || ticket.mandate.actorId,
          text: trimmedMessage,
          timestamp: new Date().toISOString(),
        });
      }
      ticket.outcome = null;
      ticket.attentionQuestion = undefined;
      superagent.upsertTicket(ticket);

      // Human reply uses the reserved priority slot directly on the existing worker session.
      // The previous error stays on the ticket until the dispatch has actually started, so a
      // blocked ticket always says why.
      let run: RunStartResponse;
      try {
        run = await dispatchTicketWorker(
          ticket,
          `[人类在订阅线程中的最新回复]\n${trimmedMessage}\n\n请继续在当前工作区推进，如有更新产物请写入 output/ 目录并总结。`,
          body.docs ?? []
        );
      } catch (err) {
        const failure = runFailure.describe(err);
        ticket.stage = 'blocked';
        ticket.errorDetail = failure.detail;
        ticket.errorCode = failure.code;
        superagent.upsertTicket(ticket);
        throw err;
      }
      sendJson(res, 200, {
        ticket: superagent.getTicket(ticket.id),
        run,
      });
      return true;
    }

    // POST /v1/superagent/tickets/:ticketId/approve — human sign-off -> ended/completed
    const ticketApproveMatch = pathname.match(/^\/v1\/superagent\/tickets\/([^/]+)\/approve$/);
    if (req.method === 'POST' && ticketApproveMatch) {
      const ticketId = decodeURIComponent(ticketApproveMatch[1]);
      try {
        const approved = approveTicketChecked(ticketId);
        sendJson(res, 200, approved);
      } catch (err) {
        if (err instanceof ArgoRpcDomainError) {
          const status =
            err.code === ARGO_RPC_ERROR_CODES.NOT_FOUND
              ? 404
              : err.code === ARGO_RPC_ERROR_CODES.SESSION_BUSY || err.code === ARGO_RPC_ERROR_CODES.INVALID_PARAMS
                ? 409
                : 400;
          sendJson(res, status, { error: err.message, code: err.code });
          return true;
        }
        throw err;
      }
      return true;
    }

    // POST /v1/superagent/tickets/:ticketId/stop — human stop -> cancels worker & withdraws Mandate
    const ticketStopMatch = pathname.match(/^\/v1\/superagent\/tickets\/([^/]+)\/stop$/);
    if (req.method === 'POST' && ticketStopMatch) {
      const ticketId = decodeURIComponent(ticketStopMatch[1]);
      const ticket = superagent.getTicket(ticketId);
      if (!ticket) {
        sendJson(res, 404, { error: 'Ticket not found' });
        return true;
      }
      if (ticket.activeRunId) {
        const run = runsById.get(ticket.activeRunId);
        if (run) {
          run.cancelRequested = true;
          const entry = liveByDshId.get(run.dshSessionId);
          entry?.handle.agent.cancel({ kind: 'user' });
        }
      }
      ticket.stage = 'ended';
      ticket.outcome = 'stopped_by_person';
      ticket.mandate.withdrawnAt = new Date().toISOString();
      ticket.activeRunId = undefined;
      superagent.upsertTicket(ticket);
      void drainTicketQueue();
      sendJson(res, 200, ticket);
      return true;
    }

    return false;
  };
}
