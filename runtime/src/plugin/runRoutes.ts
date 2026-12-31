import { randomUUID } from 'node:crypto';
import type { AskSessionRequest, ExecuteTaskRequest, RunSseEvent, SuperAgentRunRequest } from '../types.js';
import { type GatewayRoute, readJsonBody, sendJson } from '../host-node/httpGateway.js';
import {
  type ActiveRun,
  type LiveSessionEntry,
  type EnsureSession,
  type StartRun,
  formatSse,
} from './runTypes.js';
import { buildSuperAgentPrompt, buildAskPrompt, buildTaskPrompt } from './runPrompts.js';

interface Dependencies {
  ensureSession: EnsureSession;
  startRun: StartRun;
  runsById: ReadonlyMap<string, ActiveRun>;
  emitRunEvent: (run: ActiveRun, type: RunSseEvent['type'], payload: Record<string, unknown>) => void;
  persistRun: (run: ActiveRun, note?: string) => void;
  liveByDshId: ReadonlyMap<string, LiveSessionEntry>;
}

export function createRunRoutes(deps: Dependencies): GatewayRoute {
  const { ensureSession, startRun, runsById, emitRunEvent, persistRun, liveByDshId } = deps;
  return async ({ req, res, pathname }) => {
    // POST /v1/runs/start — Muse-style Super Agent Mission Launcher
    if (req.method === 'POST' && pathname === '/v1/runs/start') {
      const body = await readJsonBody<SuperAgentRunRequest>(req);
      if (!body.prompt?.trim()) {
        sendJson(res, 400, { error: 'prompt is required' });
        return true;
      }
      const argoSessionId = body.argoSessionId || `SA-${randomUUID().slice(0, 6).toUpperCase()}`;
      const docs = body.docs ?? [];
      const { entry, record, resumeState } = await ensureSession({
        argoSessionId,
        spaceId: body.spaceId || 'default',
        ownerId: body.actorId || 'user',
        docs,
      });
      const promptText = buildSuperAgentPrompt(body, docs);
      const start = startRun({
        entry,
        record,
        resumeState,
        promptText,
        spaceId: body.spaceId || 'default',
        actorId: body.actorId || 'user',
      });
      sendJson(res, 200, start);
      return true;
    }

    // POST /v1/sessions/ask
    if (req.method === 'POST' && pathname === '/v1/sessions/ask') {
      const body = await readJsonBody<AskSessionRequest>(req);
      if (!body.question?.trim()) {
        sendJson(res, 400, { error: 'question is required' });
        return true;
      }
      const argoSessionId = body.argoSessionId || `PS-${randomUUID().slice(0, 6)}`;
      const docs = body.docs ?? [];
      const { entry, record, resumeState } = await ensureSession({
        argoSessionId,
        spaceId: body.spaceId || 'default',
        ownerId: body.actorId || 'user',
        docs,
      });
      const promptText = buildAskPrompt(body, docs);
      const start = startRun({
        entry,
        record,
        resumeState,
        promptText,
        spaceId: body.spaceId || 'default',
        actorId: body.actorId || 'user',
      });
      sendJson(res, 200, start);
      return true;
    }

    // POST /v1/tasks/:workId/:taskId/execute
    const taskMatch = pathname.match(/^\/v1\/tasks\/([^/]+)\/([^/]+)\/execute$/);
    if (req.method === 'POST' && taskMatch) {
      const workId = decodeURIComponent(taskMatch[1]);
      const taskId = decodeURIComponent(taskMatch[2]);
      const body = await readJsonBody<ExecuteTaskRequest>(req);
      if (!body.argoSessionId) {
        sendJson(res, 400, { error: 'argoSessionId is required' });
        return true;
      }
      const docs = body.docs ?? [];
      const { entry, record, resumeState } = await ensureSession({
        argoSessionId: body.argoSessionId,
        spaceId: body.spaceId || 'default',
        ownerId: body.actorId || 'user',
        workId,
        taskId,
        docs,
        forceNew: body.mode === 'new_session',
      });
      const promptText = buildTaskPrompt(body, docs);
      const start = startRun({
        entry,
        record,
        resumeState,
        promptText,
        spaceId: body.spaceId || 'default',
        actorId: body.actorId || 'user',
      });
      sendJson(res, 200, start);
      return true;
    }

    // GET /v1/runs/:runId/events (SSE)
    const eventsMatch = pathname.match(/^\/v1\/runs\/([^/]+)\/events$/);
    if (req.method === 'GET' && eventsMatch) {
      const runId = decodeURIComponent(eventsMatch[1]);
      const run = runsById.get(runId);
      if (!run) {
        sendJson(res, 404, { error: `Unknown runId: ${runId}` });
        return true;
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'Access-Control-Allow-Origin': '*',
      });
      res.flushHeaders();
      for (const ev of run.events) {
        res.write(formatSse(ev));
      }
      if (
        run.status === 'completed' ||
        run.status === 'stopped' ||
        run.status === 'uncertain' ||
        run.status === 'failed'
      ) {
        res.end();
        return true;
      }
      run.subscribers.add(res);
      res.once('close', () => {
        run.subscribers.delete(res);
      });
      return true;
    }

    // POST /v1/runs/:runId/cancel
    const cancelMatch = pathname.match(/^\/v1\/runs\/([^/]+)\/cancel$/);
    if (req.method === 'POST' && cancelMatch) {
      const runId = decodeURIComponent(cancelMatch[1]);
      const run = runsById.get(runId);
      if (!run) {
        sendJson(res, 404, { error: `Unknown runId: ${runId}` });
        return true;
      }
      run.cancelRequested = true;
      if (run.status === 'submitted' || run.status === 'running') {
        run.status = 'stopping';
        emitRunEvent(run, 'status', { status: 'stopping' });
        persistRun(run);
        const entry = liveByDshId.get(run.dshSessionId);
        entry?.handle.agent.cancel({ kind: 'user' });
      }
      sendJson(res, 200, { runId: run.runId, status: run.status });
      return true;
    }

    return false;
  };
}
