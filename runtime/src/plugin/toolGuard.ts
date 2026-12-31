import { ToolApprovals } from '../kernel/approvals.js';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Context } from '@deepseek-ai/cordis';
import { humanizeApproval, humanizeToolCall } from '../humanizer.js';
import type { AgentIdentityStore } from '../identity.js';
import type { SessionRecordStore } from '../store/sessionStore.js';
import type { ArgoProtocolRouter } from '../kernel/router.js';
import type { RunSseEvent } from '../types.js';
import type { ActiveRun, LiveSessionEntry } from './runTypes.js';

const READ_ONLY_TOOL_ALLOWLIST = new Set([
  'read',
  'read_file',
  'glob',
  'grep',
  'ls',
  'list_dir',
  'find_files',
  'search_files',
]);

const PATH_ARG_KEYS = ['file_path', 'path', 'dir', 'directory', 'root', 'cwd', 'target_path'];

function isPathInsideWorkspace(candidatePath: string, workspacePath: string): boolean {
  const resolved = path.isAbsolute(candidatePath)
    ? path.resolve(candidatePath)
    : path.resolve(workspacePath, candidatePath);
  let canonical = resolved;
  try {
    if (fs.existsSync(resolved)) {
      canonical = fs.realpathSync(resolved);
    } else {
      const parent = path.dirname(resolved);
      if (fs.existsSync(parent)) {
        canonical = path.join(fs.realpathSync(parent), path.basename(resolved));
      }
    }
  } catch {
    return false;
  }
  const rel = path.relative(workspacePath, canonical);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

interface ToolGuardOptions {
  runtimeMode: 'superagent' | 'readonly';
  activeRunByDshId: ReadonlyMap<string, ActiveRun>;
  identity: AgentIdentityStore;
  emitRunEvent(run: ActiveRun, type: RunSseEvent['type'], payload: Record<string, unknown>): void;
  liveByDshId: ReadonlyMap<string, LiveSessionEntry>;
  store: SessionRecordStore;
  requireApproval: boolean;
  getRouter(): ArgoProtocolRouter;
}

export function installToolGuard(ctx: Context, options: ToolGuardOptions) {
  const { runtimeMode, liveByDshId, activeRunByDshId, identity, store, emitRunEvent, requireApproval } = options;
  const disposeGuard = ctx.tools.guard((execution) => {
    const toolName = execution.name.toLowerCase();
    const dshSessionId = execution.agent?.session.id;
    const entry = dshSessionId ? liveByDshId.get(dshSessionId) : undefined;
    const activeRun = dshSessionId ? activeRunByDshId.get(dshSessionId) : undefined;

    const deny = (reason: string) => {
      const apr = humanizeApproval(execution.name, execution.arguments, 'denied', reason);
      identity.recordApproval({
        title: apr.title,
        action: apr.action,
        target: apr.target,
        purpose: apr.purpose,
        detail: apr.detail,
        technicalDetail: apr.technicalDetail,
        scope: 'denied',
        kind: apr.kind,
      });
      if (activeRun) {
        emitRunEvent(activeRun, 'permission_denied', {
          toolName: execution.name,
          userTitle: apr.title,
          reason,
          technicalDetail: apr.technicalDetail,
        });
      }
      store.appendAudit({
        id: `aud-${randomUUID().slice(0, 8)}`,
        timestamp: new Date().toISOString(),
        spaceId: activeRun?.spaceId ?? 'unknown',
        actorId: activeRun?.actorId ?? 'system',
        argoSessionId: entry?.argoSessionId,
        dshSessionId,
        runId: activeRun?.runId,
        traceId: activeRun?.traceId,
        event: 'permission.denied',
        detail: `tool=${execution.name} reason=${reason}`,
      });
      return reason;
    };

    if (runtimeMode === 'readonly') {
      if (!READ_ONLY_TOOL_ALLOWLIST.has(toolName)) {
        return deny(`Argo read-only policy denies tool "${execution.name}".`);
      }
    }

    // In both superagent and readonly modes, keep file/path arguments inside the assigned workspace
    if (entry && execution.arguments && typeof execution.arguments === 'object') {
      const argsObj = execution.arguments as Record<string, unknown>;
      for (const key of PATH_ARG_KEYS) {
        const val = argsObj[key];
        if (typeof val === 'string' && val.trim().length > 0) {
          if (!isPathInsideWorkspace(val, entry.workspacePath)) {
            return deny(
              `Argo workspace containment denies access outside session workspace: ${val}`
            );
          }
        }
      }
    }

    return undefined;
  });

  const approvals = new ToolApprovals();
  // Only add a decision to calls the existing policy would allow. Workspace guards still run after a grant.
  if (requireApproval && runtimeMode === 'superagent') {
    ctx.on('tools/pre-execute', async (execution, next) => {
      const policy = await next();
      const name = execution.name.toLowerCase();
      if (policy.kind !== 'allow' || READ_ONLY_TOOL_ALLOWLIST.has(name) || name === 'todo_write') return policy;
      const step = humanizeToolCall(name, execution.arguments);
      return { kind: 'ask', reason: step.runningLabelZh };
    });
  }
  ctx.on('approval/request', async (req) => {
    const activeRun = activeRunByDshId.get(req.agent.session.id);
    if (runtimeMode === 'superagent') {
      if (!requireApproval || req.signal?.aborted) return 'rejected';
      const argoRouter = options.getRouter();
      if (!activeRun || !argoRouter) return 'rejected';
      const request = {
        approvalId: randomUUID(), runId: activeRun.runId, argoSessionId: activeRun.argoSessionId,
        action: req.toolName, purpose: req.reason || '',
      };
      const decision = approvals.wait(request, req.signal);
      argoRouter.emit('approval_request', request, {
        runId: activeRun.runId, argoSessionId: activeRun.argoSessionId, traceId: activeRun.traceId,
      });
      const result = await decision;
      argoRouter.emit('status', { approvalId: request.approvalId, decision: result }, {
        runId: activeRun.runId, argoSessionId: activeRun.argoSessionId, traceId: activeRun.traceId,
      });
      return result === 'allow' ? 'allowed-once' : 'rejected';
    }
    if (activeRun) {
      emitRunEvent(activeRun, 'permission_denied', {
        toolName: req.toolName,
        reason: req.reason || 'Argo read-only policy rejects interactive approval requests',
      });
    }
    return 'rejected';
  });

  return { disposeGuard, approvals };
}
