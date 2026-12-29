import { AgentIdentityStore, type AgentGoalArtifactLink } from '../identity.js';
import { SuperAgentStateStore, type SuperAgentTicket } from '../superagent.js';
import type { AuthorizedDocInput, RunStartResponse } from '../types.js';
import { type GatewayRoute, readJsonBody, sendJson } from '../host-node/httpGateway.js';
import { buildSuperAgentPrompt } from './runPrompts.js';
import { queryScope } from './queryScope.js';

interface Dependencies {
  identity: AgentIdentityStore;
  superagent: SuperAgentStateStore;
  dispatchTicketWorker: (ticket: SuperAgentTicket, promptText: string, docs: AuthorizedDocInput[]) => Promise<RunStartResponse>;
}

export function createIdentityRoutes(deps: Dependencies): GatewayRoute {
  const { identity, superagent, dispatchTicketWorker } = deps;
  return async ({ req, res, url, pathname }) => {
    // GET /v1/agent/profile — Activity, Approvals, Identity (SOUL + MEMORY), Goals, Feed, Inbox
    if (req.method === 'GET' && pathname === '/v1/agent/profile') {
      sendJson(res, 200, identity.getProfile(queryScope(url)));
      return true;
    }

    // PUT /v1/agent/identity — update agent name / email / inboxEnabled
    if (req.method === 'PUT' && pathname === '/v1/agent/identity') {
      const body = await readJsonBody<{ name?: string; email?: string; inboxEnabled?: boolean }>(req);
      sendJson(res, 200, identity.updateIdentity(body));
      return true;
    }

    // PUT /v1/agent/soul — save org/space SOUL norm (or legacy SOUL.md when unscoped)
    if (req.method === 'PUT' && pathname === '/v1/agent/soul') {
      const body = await readJsonBody<{ content: string; orgId?: string; spaceId?: string; actorId?: string }>(req);
      sendJson(res, 200, identity.setSoul(body.content ?? '', queryScope(url, body)));
      return true;
    }

    // GET/POST /v1/agent/goals — list or create Goals
    if (pathname === '/v1/agent/goals') {
      if (req.method === 'GET') {
        sendJson(res, 200, { goals: identity.listGoals(queryScope(url)) });
        return true;
      }
      if (req.method === 'POST') {
        const body = await readJsonBody<{
          title: string;
          description?: string;
          category?: string;
          orgId?: string;
          spaceId?: string;
          ownerId?: string;
          linkedDocs?: Array<{ name: string; path: string; status: 'ACTIVE' | 'ARCHIVED'; version?: number }>;
          linkedRunIds?: string[];
          linkedArtifacts?: AgentGoalArtifactLink[];
          linkedWorkIds?: string[];
          subGoals?: Array<{ title: string; done?: boolean }>;
        }>(req);
        if (!body.title?.trim()) {
          sendJson(res, 400, { error: 'title is required' });
          return true;
        }
        sendJson(res, 200, identity.createGoal(body));
        return true;
      }
    }

    // POST /v1/agent/goals/:id/discussions — append discussion comment to a Goal
    const goalDiscussMatch = pathname.match(/^\/v1\/agent\/goals\/([^/]+)\/discussions$/);
    if (req.method === 'POST' && goalDiscussMatch) {
      const id = decodeURIComponent(goalDiscussMatch[1]);
      const body = await readJsonBody<{
        actorId?: string;
        text: string;
        orgId?: string;
        spaceId?: string;
      }>(req);
      if (!body.text?.trim()) {
        sendJson(res, 400, { error: 'text is required' });
        return true;
      }
      const updated = identity.addGoalDiscussion(id, body.actorId || 'user', body.text, queryScope(url, body));
      if (!updated) {
        sendJson(res, 404, { error: 'Goal not found' });
        return true;
      }
      sendJson(res, 200, updated);
      return true;
    }

    // PATCH /v1/agent/goals/:id — update Goal fields/subGoals/linkedRuns/linkedDocs/status
    const goalPatchMatch = pathname.match(/^\/v1\/agent\/goals\/([^/]+)$/);
    if (req.method === 'PATCH' && goalPatchMatch) {
      const id = decodeURIComponent(goalPatchMatch[1]);
      const body = await readJsonBody<Record<string, unknown>>(req);
      const scope = queryScope(url, {
        orgId: typeof body.orgId === 'string' ? body.orgId : undefined,
        spaceId: typeof body.spaceId === 'string' ? body.spaceId : undefined,
      });
      const updated = identity.updateGoal(id, body, scope);
      if (!updated) {
        sendJson(res, 404, { error: 'Goal not found' });
        return true;
      }
      sendJson(res, 200, updated);
      return true;
    }

    // PUT /v1/agent/memory — save personal memory (scoped per orgId+actorId, or legacy MEMORY.md when unscoped)
    if (req.method === 'PUT' && pathname === '/v1/agent/memory') {
      const body = await readJsonBody<{ content: string; orgId?: string; spaceId?: string; actorId?: string }>(req);
      sendJson(res, 200, identity.setMemory(body.content ?? '', queryScope(url, body)));
      return true;
    }

    // POST /v1/agent/scheduled-tasks/:id/toggle — enable/disable a scheduled task
    const schToggleMatch = pathname.match(/^\/v1\/agent\/scheduled-tasks\/([^/]+)\/toggle$/);
    if (req.method === 'POST' && schToggleMatch) {
      const id = decodeURIComponent(schToggleMatch[1]);
      const body = await readJsonBody<{ enabled?: boolean }>(req);
      const updated = identity.toggleScheduledTask(id, body.enabled);
      if (!updated) {
        sendJson(res, 404, { error: 'Scheduled task not found' });
        return true;
      }
      sendJson(res, 200, updated);
      return true;
    }

    // POST /v1/agent/scheduled-tasks/:id/run — trigger a scheduled task immediately as a Side chat
    const schRunMatch = pathname.match(/^\/v1\/agent\/scheduled-tasks\/([^/]+)\/run$/);
    if (req.method === 'POST' && schRunMatch) {
      const id = decodeURIComponent(schRunMatch[1]);
      const prof = identity.getProfile();
      const task = prof.scheduledTasks.find((t) => t.id === id);
      if (!task) {
        sendJson(res, 404, { error: 'Scheduled task not found' });
        return true;
      }
      const body = await readJsonBody<{ spaceId?: string; actorId?: string }>(req);
      const spaceId = body.spaceId || 'local';
      const actorId = body.actorId || 'owner';
      const evalDecision = superagent.evaluateTrigger({
        sourceKind: 'automation',
        actorId,
        prompt: task.title,
        explicitMention: true,
      });
      const ticket = superagent.createTicket({
        spaceId,
        actorId,
        title: task.title,
        prompt: `执行定时任务《${task.title}》（频率：${task.cadence}），请整理最新进展并在 output/ 目录生成结构化简报。`,
        sourceKind: 'automation',
        evalDecision,
        initialStage: 'working',
      });
      const promptText = buildSuperAgentPrompt(
        { argoSessionId: ticket.argoSessionId, spaceId, actorId, title: ticket.title, prompt: ticket.prompt, docs: [], language: 'zh' },
        []
      );
      const run = await dispatchTicketWorker(ticket, promptText, []);
      sendJson(res, 200, { ticket: superagent.getTicket(ticket.id), run });
      return true;
    }

    // POST /v1/agent/inbox/:id/read — mark inbound email as read
    const inboxReadMatch = pathname.match(/^\/v1\/agent\/inbox\/([^/]+)\/read$/);
    if (req.method === 'POST' && inboxReadMatch) {
      const id = decodeURIComponent(inboxReadMatch[1]);
      const updated = identity.markInboxRead(id);
      if (!updated) {
        sendJson(res, 404, { error: 'Inbox message not found' });
        return true;
      }
      sendJson(res, 200, updated);
      return true;
    }

    return false;
  };
}
