import { mobileTicket } from '../mobileTicket.js';
import http from 'node:http';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Context } from '@deepseek-ai/cordis';
import type { AgentHandle } from '@deepseek-ai/dsh-agent';
import { installModelSelection } from '@deepseek-ai/dsh-agent';
import { brandString } from '@deepseek-ai/dsh-brand';
import type {} from '@deepseek-ai/dsh-credentials';
import { createUserMessage } from '@deepseek-ai/dsh-llm';
import type { SessionId } from '@deepseek-ai/dsh-session';
import type {} from '@deepseek-ai/dsh-session-persistence';
import type {} from '@deepseek-ai/dsh-tools';
import type {} from '@deepseek-ai/dsh-user-approval';
import { getDshRuntimeVersion } from '@deepseek-ai/dsh-app-boot';
import { AgentIdentityStore, type ScopeQuery } from '../identity.js';
import { recoverInterruptedState } from '../kernel/recovery.js';
import { SqliteEventLog } from '../store/eventLog.js';
import { NodeRegistryStore } from '../store/nodeStore.js';
import { openArgoDatabase } from '../store/sqliteDatabase.js';
import { RunStore, SessionRecordStore } from '../store/sessionStore.js';
import { SuperAgentStateStore, type SuperAgentTicket } from '../superagent.js';
import { WorkspaceMaterializer } from '../workspace.js';
import {
  ARGO_PROTOCOL_VERSION,
  ARGO_RPC_ERROR_CODES,
  ARGO_RUNTIME_PLUGIN_NAME,
  ArgoRpcDomainError,
  type ArgoCapability,
  type HostSecretAdapter,
  type PoolDispatchParams,
  type PoolWorkerNode,
  type SessionReconcileResult,
} from '../protocol.js';
import { ArgoProviderConfigStore } from '../kernel/config.js';
import { createRunFailureDescriber } from './runFailure.js';
import { isSessionOwnedError, releaseSession, settleWithin } from './sessionTeardown.js';
import { WorkerPoolManager } from '../kernel/pool.js';
import { ArgoProtocolRouter } from '../kernel/router.js';
import { desktopSecrets } from '../host-node/desktopSecrets.js';
import { NodeRouter, RemoteNodeError } from '../host-node/nodeRouting.js';
import { resolveListenPolicy } from '../host-node/listenPolicy.js';
import { createNodeKvAdapter, createNodeSecretAdapter } from '../host-node/nodeAdapters.js';
import { describePackageManager } from '../host-node/packageManager.js';
import { registerArgoByokProvider } from './byokProvider.js';
import { PluginAuditLog } from './pluginAudit.js';
import { createPluginManagerBridge } from './pluginManagerBridge.js';
import { syncProviderApiKeyAtBoot, type HarnessCredentialBridgeTarget } from './credentialBridge.js';
import type {
  AuthorizedDocInput,
  DshSessionRecord,
  ResumeState,
  RunSseEvent,
  RunStartResponse,
} from '../types.js';
import { createHttpGateway } from '../host-node/httpGateway.js';
import { type ActiveRun, type LiveSessionEntry, formatSse } from './runTypes.js';
import { buildSuperAgentPrompt } from './runPrompts.js';
import { ticketToPoolNode } from './ticketProjection.js';
import { createRpcRoutes } from './rpcRoutes.js';
import { createRuntimeRoutes } from './runtimeRoutes.js';
import { createIdentityRoutes } from './identityRoutes.js';
import { createFeedRoutes } from './feedRoutes.js';
import { createTicketRoutes } from './ticketRoutes.js';
import { createRunRoutes } from './runRoutes.js';
import { createSessionRoutes } from './sessionRoutes.js';
import { installToolGuard } from './toolGuard.js';
import { installSessionEvents } from './sessionEvents.js';
import { createProviderService } from './providerService.js';

export const name = 'argo-bridge';

export const inject = ['agents', 'credentials', 'llm', 'sessionPersistence', 'sessions', 'tools'] as const;

export interface ArgoBridgeConfig {
  host?: string;
  port?: number;
  token?: string;
  dataDir?: string;
  provider?: string;
  model?: string;
  runtimeMode?: 'superagent' | 'readonly';
  /** PEM files; when both are set the gateway serves TLS instead of plain HTTP. */
  tlsCert?: string;
  tlsKey?: string;
}

export function apply(ctx: Context, config: ArgoBridgeConfig = {}): void {
  const dshVersion = getDshRuntimeVersion();
  const host = config.host || process.env.ARGO_RUNTIME_HOST || '127.0.0.1';
  const port = Number.isFinite(config.port)
    ? Number(config.port)
    : Number(process.env.ARGO_RUNTIME_PORT || '4310');
  const authToken = config.token ?? process.env.ARGO_RUNTIME_TOKEN ?? '';
  const runtimeMode: 'superagent' | 'readonly' =
    config.runtimeMode === 'readonly' || process.env.ARGO_RUNTIME_MODE === 'readonly'
      ? 'readonly'
      : 'superagent';
  const dataDir =
    config.dataDir ||
    process.env.ARGO_RUNTIME_DATA_DIR ||
    path.join(os.homedir(), '.argo-runtime');

  const store = new SessionRecordStore(dataDir);
  const identity = new AgentIdentityStore(dataDir);
  const superagent = new SuperAgentStateStore(dataDir);
  const materializer = new WorkspaceMaterializer(dataDir);
  // Who may reach this gateway follows from the bind address (loopback vs network). The launcher
  // refuses to start on a violation; this guards a direct plugin load the same way.
  const listenPolicy = resolveListenPolicy(host, authToken);
  const cert = config.tlsCert || process.env.ARGO_RUNTIME_TLS_CERT;
  const key = config.tlsKey || process.env.ARGO_RUNTIME_TLS_KEY;
  if (Boolean(cert) !== Boolean(key)) throw new Error('Provide both ARGO_RUNTIME_TLS_CERT and ARGO_RUNTIME_TLS_KEY');
  const secrets = process.env.ARGO_DESKTOP_SECRETS === 'ipc' ? desktopSecrets() : createNodeSecretAdapter(dataDir);
  const providerConfig = new ArgoProviderConfigStore({
    kv: createNodeKvAdapter(dataDir),
    secrets,
    env: process.env,
  });
  const runStore = new RunStore(dataDir);
  // Remote node tokens go through the same secret adapter as the model key. The desktop IPC channel
  // only carries the LLM key today; a read it cannot serve means "no token stored", never a crash.
  const nodeSecrets: Pick<HostSecretAdapter, 'getSecret' | 'setSecret' | 'deleteSecret'> = {
    async getSecret(key) {
      try {
        return await secrets.getSecret(key);
      } catch {
        return undefined;
      }
    },
    setSecret: (key, value) => secrets.setSecret(key, value),
    deleteSecret: (key) => secrets.deleteSecret(key),
  };
  const nodeRouter = new NodeRouter(
    { store: new NodeRegistryStore(dataDir), secrets: nodeSecrets },
    { label: os.hostname() }
  );
  // Nothing recorded as running before this start can still be running: make that durable before
  // the first client connects, so `session.reconcile` and a replayed cursor both see the truth.
  const recovery = recoverInterruptedState({
    listNonTerminalRuns: () => runStore.listNonTerminal(),
    markRunInterrupted: (run) => runStore.markInterrupted(run),
    releaseDispatches: () => superagent.releaseInterruptedDispatches(),
  });
  registerArgoByokProvider(ctx, providerConfig);
  // Single choke point where provider/runtime errors become ticket text: classify + redact.
  const runFailure = createRunFailureDescriber();
  const harnessCredentials: HarnessCredentialBridgeTarget = { credentials: process.env.ARGO_DESKTOP_SECRETS === 'ipc' ? undefined : ctx.credentials, env: process.env };
  void providerConfig
    .resolve()
    .then((resolved) => {
      runFailure.rememberSecret(resolved.apiKey);
      // A key the harness never saw — saved by a build without the bridge, or into a fresh harness home — is handed
      // over now; later saves go through bridgeProviderApiKey in applyProviderConfigUpdate.
      return syncProviderApiKeyAtBoot(harnessCredentials, resolved);
    })
    .catch((err: unknown) => {
      // Without the hand-over a route that resolves credentials through the harness still fails every turn
      // with MISSING_CREDENTIAL.
      console.error(`[argo-bridge] harness credential sync failed: ${err instanceof Error ? err.message : String(err)}`);
    });

  // Real DSH plugin management exists only when the launcher booted a persistent profile (`profileContext`); the
  // manager itself is a sibling Loader entry, so the bridge resolves it per call instead of at mount time.
  const profileContext = runtimeMode === 'superagent' ? ctx.get('profileContext') : undefined;
  const pluginManager =
    profileContext &&
    createPluginManagerBridge({
      ctx,
      profile: {
        dir: profileContext.dir,
        dshVersion,
        packageManager: describePackageManager(profileContext.packageManager),
      },
      emit: (type, payload) => argoRouter.emit(type, payload),
      audit: new PluginAuditLog(dataDir),
    });

  // Routing is a property of the host, not of the permission mode: a read-only host can still
  // forward dispatches to a remote node that executes them.
  const nodeCapabilities: ArgoCapability[] = [
    'fs.workspace',
    'worker_pool',
    'byok.config',
    'local_node',
    'remote_node',
    ...(pluginManager ? ['dsh_plugins' as const] : []),
    ...(runtimeMode === 'readonly'
      ? []
      : (['exec.shell.native', 'exec.python', 'web.fetch', 'subagent', 'mcp'] as ArgoCapability[])),
  ];

  let argoRouter!: ArgoProtocolRouter;
  const workerPool = new WorkerPoolManager({
    maxWorkers: superagent.getPolicy().maxConcurrency,
    onChange: (snapshot, changed) => {
      if (argoRouter) {
        argoRouter.emit(
          'pool_update',
          { pool: snapshot, worker: changed },
          { workerId: changed?.id, argoSessionId: changed?.argoSessionId }
        );
      }
    },
  });

  function syncPoolFromTickets(spaceId?: string): void {
    for (const tk of superagent.listTickets(spaceId)) {
      workerPool.syncNode(ticketToPoolNode(tk));
    }
  }
  syncPoolFromTickets();

  const liveByArgoId = new Map<string, LiveSessionEntry>();
  const liveByDshId = new Map<string, LiveSessionEntry>();
  const runsById = new Map<string, ActiveRun>();
  const activeRunByDshId = new Map<string, ActiveRun>();

  async function releaseIdleSessions(): Promise<void> {
    // `dispose()` is async: it stops the loop, unregisters the agent and only then releases the
    // session's write handle. Resuming the same session before that completes fails with
    // SessionAlreadyOwnedError, so the next send waits for the teardown instead of racing it.
    const teardowns: Promise<void>[] = [];
    for (const [argoId, entry] of Array.from(liveByArgoId.entries())) {
      if (activeRunByDshId.has(entry.dshSessionId)) continue;
      liveByArgoId.delete(argoId);
      liveByDshId.delete(entry.dshSessionId);
      teardowns.push(releaseSession(entry.handle));
    }
    await settleWithin(teardowns, 5_000);
  }

  const { applyProviderConfigUpdate, discoverModels } = createProviderService(ctx, {
    config, providerConfig, harnessCredentials, runFailure, releaseIdleSessions,
    onUpdate: (provider) => argoRouter.emit('config_update', { provider }),
  });

  function emitRunEvent(
    run: ActiveRun,
    type: RunSseEvent['type'],
    payload: Record<string, unknown>
  ): void {
    const ev: RunSseEvent = {
      type,
      timestamp: new Date().toISOString(),
      runId: run.runId,
      traceId: run.traceId,
      argoSessionId: run.argoSessionId,
      dshSessionId: run.dshSessionId,
      payload,
    };
    run.events.push(ev);
    const frame = formatSse(ev);
    for (const res of run.subscribers) {
      try {
        res.write(frame);
      } catch {
        run.subscribers.delete(res);
      }
    }
    if (argoRouter) {
      const mappedType =
        type === 'tool' ? 'step_card' : type;
      argoRouter.emit(mappedType, payload, {
        runId: run.runId,
        traceId: run.traceId,
        argoSessionId: run.argoSessionId,
        dshSessionId: run.dshSessionId,
      });
    }
  }

  function emitArtifactsSnapshot(run: ActiveRun): void {
    const artifacts = materializer.listArtifacts(run.workspacePath);
    emitRunEvent(run, 'artifacts_update', { artifacts });
    const ticket = superagent.findTicketByRunId(run.runId);
    if (ticket) {
      ticket.artifacts = artifacts;
      superagent.upsertTicket(ticket);
    }
  }

  /**
   * Write-through of a run's lifecycle into the durable run log. Called at every status transition,
   * never per delta: it exists so `session.reconcile` and startup recovery can answer for a run whose
   * in-memory record died with the previous process.
   */
  function persistRun(run: ActiveRun, note?: string): void {
    runStore.upsert({
      runId: run.runId,
      traceId: run.traceId,
      argoSessionId: run.argoSessionId,
      dshSessionId: run.dshSessionId,
      workspacePath: run.workspacePath,
      spaceId: run.spaceId,
      actorId: run.actorId,
      status: run.status,
      accumulatedText: run.accumulatedText,
      contextUsed: run.contextUsed,
      contextSize: run.contextSize,
      createdAt: new Date(run.createdAt).toISOString(),
      updatedAt: new Date().toISOString(),
      note,
    });
  }

  /** One terminal `uncertain` event per run the previous process left in flight, replayed to resuming clients. */
  function replayInterruptedRuns(): void {
    for (const interrupted of recovery.interruptedRuns) {
      const artifacts = materializer.listArtifacts(interrupted.workspacePath);
      argoRouter.emit(
        'uncertain',
        {
          reason: 'Runtime restarted while the run was in flight; result status unverified. Reconcile before retrying.',
          interruptedByRestart: true,
          previousStatus: interrupted.status,
          text: '',
          artifacts,
        },
        {
          runId: interrupted.runId,
          traceId: interrupted.traceId,
          argoSessionId: interrupted.argoSessionId,
          dshSessionId: interrupted.dshSessionId,
        }
      );
    }
  }

  async function dispatchTicketWorker(
    ticket: SuperAgentTicket,
    promptText: string,
    docs: AuthorizedDocInput[]
  ): Promise<RunStartResponse> {
    const soul = identity.getSoul().content;
    const memory = identity.getMemory().content;
    const enrichedPrompt = [
      '<agent_soul>',
      soul.trim(),
      '</agent_soul>',
      '<agent_memory>',
      memory.trim(),
      '</agent_memory>',
      '',
      promptText,
    ].join('\n');

    const { entry, record, resumeState } = await ensureSession({
      argoSessionId: ticket.argoSessionId,
      spaceId: ticket.spaceId,
      ownerId: ticket.mandate.actorId,
      docs,
    });
    const start = startRun({
      entry,
      record,
      resumeState,
      promptText: enrichedPrompt,
      spaceId: ticket.spaceId,
      actorId: ticket.mandate.actorId,
    });
    ticket.stage = 'working';
    ticket.activeRunId = start.runId;
    ticket.lastTraceId = start.traceId;
    ticket.dshSessionId = start.dshSessionId;
    ticket.dshFingerprint = start.dshFingerprint;
    ticket.workspacePath = start.workspacePath;
    ticket.modelLabel = start.modelLabel;
    ticket.errorDetail = undefined;
    ticket.errorCode = undefined;
    superagent.upsertTicket(ticket);
    return start;
  }

  async function drainTicketQueue(): Promise<void> {
    const policy = superagent.getPolicy();
    while (superagent.activeWorkingCount() < policy.maxConcurrency) {
      const next = superagent.nextQueuedTicket();
      if (!next) break;
      // Durable, so a ticket queued before a restart still drains with the docs it was dispatched with.
      const queuedMeta = superagent.getDispatchParams(next.id);
      superagent.clearDispatchParams(next.id);
      const docs: AuthorizedDocInput[] = queuedMeta?.docs ?? [];
      const language = queuedMeta?.language ?? 'zh';
      const promptText = buildSuperAgentPrompt(
        {
          argoSessionId: next.argoSessionId,
          spaceId: next.spaceId,
          actorId: next.mandate.actorId,
          title: next.title,
          prompt: next.prompt,
          docs,
          language,
        },
        docs
      );
      try {
        await dispatchTicketWorker(next, promptText, docs);
      } catch (err) {
        const failure = runFailure.describe(err);
        next.stage = 'blocked';
        next.errorDetail = failure.detail;
        next.errorCode = failure.code;
        superagent.upsertTicket(next);
      }
    }
  }

  function finalizeRun(
    run: ActiveRun,
    finalStatus: 'completed' | 'stopped' | 'uncertain' | 'failed',
    payload: Record<string, unknown>
  ): void {
    if (
      run.status === 'completed' ||
      run.status === 'stopped' ||
      run.status === 'uncertain' ||
      run.status === 'failed'
    ) {
      return;
    }
    approvals.cancelRun(run.runId);
    if (run.timeoutHandle) {
      clearTimeout(run.timeoutHandle);
      run.timeoutHandle = undefined;
    }
    run.status = finalStatus;
    if (activeRunByDshId.get(run.dshSessionId)?.runId === run.runId) {
      activeRunByDshId.delete(run.dshSessionId);
    }
    persistRun(run, finalStatus === 'uncertain' && typeof payload.reason === 'string' ? payload.reason : undefined);

    const rec = store.get(run.argoSessionId);
    if (rec && rec.activeRunId === run.runId) {
      rec.activeRunId = undefined;
      if (run.contextUsed !== undefined) rec.lastContextUsed = run.contextUsed;
      if (run.contextSize !== undefined) rec.lastContextSize = run.contextSize;
      store.upsert(rec);
    }

    const artifacts = materializer.listArtifacts(run.workspacePath);
    emitRunEvent(run, 'artifacts_update', { artifacts });
    emitRunEvent(run, finalStatus, {
      ...payload,
      text: run.accumulatedText,
      artifacts,
      contextUsed: run.contextUsed,
      contextSize: run.contextSize,
    });

    // Synchronize Ticket stage & release worker slot (then drain next queued ticket)
    const ticket = superagent.findTicketByRunId(run.runId) ?? superagent.findTicketBySessionId(run.argoSessionId);
    if (ticket) {
      ticket.activeRunId = undefined;
      ticket.artifacts = artifacts;
      if (run.contextUsed !== undefined) ticket.contextUsed = run.contextUsed;
      if (run.contextSize !== undefined) ticket.contextSize = run.contextSize;
      if (run.accumulatedText.trim().length > 0) {
        ticket.responseText = run.accumulatedText;
        ticket.messages.push({
          id: `msg-${randomUUID().slice(0, 8)}`,
          role: 'assistant',
          actorId: 'argo-worker',
          text: run.accumulatedText,
          timestamp: new Date().toISOString(),
        });
      }
      // Reconcile any dangling in_progress tool steps so ended runs never falsely show "in progress"
      for (const step of ticket.toolSteps) {
        if (step.status === 'in_progress') {
          if (finalStatus === 'stopped') {
            step.status = 'interrupted';
            step.userLabelZh = step.userLabelZh
              ? step.userLabelZh.replace(/^正在/, '') + '（已中断）'
              : '该步骤已中断';
            step.userLabelEn = step.userLabelEn
              ? `Interrupted: ${step.userLabelEn.replace(/^(Completed|Failed|Interrupted):\s*/i, '')}`
              : 'Interrupted';
          } else if (finalStatus === 'completed') {
            step.status = 'interrupted';
            step.userLabelZh = step.userLabelZh
              ? step.userLabelZh.replace(/^正在/, '') + '（未收到完成回执）'
              : '未收到完成回执';
            step.userLabelEn = step.userLabelEn
              ? `Unconfirmed: ${step.userLabelEn.replace(/^(Completed|Failed|Interrupted):\s*/i, '')}`
              : 'Unconfirmed completion';
          } else {
            step.status = 'denied';
            step.userLabelZh = step.userLabelZh
              ? step.userLabelZh.replace(/^正在/, '') + '（执行中断）'
              : '执行中断';
            step.userLabelEn = step.userLabelEn
              ? `Failed: ${step.userLabelEn.replace(/^(Completed|Failed|Interrupted):\s*/i, '')}`
              : 'Failed';
          }
        }
      }
      if (finalStatus === 'completed') {
        ticket.stage = 'awaiting_review';
        ticket.errorDetail = undefined;
        ticket.errorCode = undefined;
        identity.recordActivity({
          title: ticket.title,
          subtitle: `Completed · ${artifacts.filter((a) => a.isOutput).length} outputs`,
          status: 'completed',
          outcome: 'completed',
          chatId: ticket.id,
          ticketId: ticket.id,
          runId: run.runId,
          spaceId: run.spaceId,
          actorId: run.actorId,
        });
      } else if (finalStatus === 'stopped') {
        ticket.stage = 'ended';
        ticket.outcome = 'stopped_by_person';
        ticket.mandate.withdrawnAt = new Date().toISOString();
        identity.recordActivity({
          title: ticket.title,
          subtitle: 'Interrupted',
          status: 'interrupted',
          outcome: 'stopped_by_person',
          chatId: ticket.id,
          ticketId: ticket.id,
          runId: run.runId,
          spaceId: run.spaceId,
          actorId: run.actorId,
        });
      } else {
        ticket.stage = 'blocked';
        const failure = runFailure.describeFailedRun(payload, String(payload.reason ?? finalStatus));
        ticket.errorDetail = failure.detail;
        ticket.errorCode = failure.code;
        identity.recordActivity({
          title: ticket.title,
          subtitle: ticket.errorDetail,
          status: 'failed',
          outcome: finalStatus,
          chatId: ticket.id,
          ticketId: ticket.id,
          runId: run.runId,
          spaceId: run.spaceId,
          actorId: run.actorId,
        });
      }
      superagent.upsertTicket(ticket);
      workerPool.syncNode(ticketToPoolNode(ticket));
      void drainTicketQueue();
    }

    store.appendAudit({
      id: `aud-${randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
      spaceId: run.spaceId,
      actorId: run.actorId,
      argoSessionId: run.argoSessionId,
      dshSessionId: run.dshSessionId,
      runId: run.runId,
      traceId: run.traceId,
      event: `run.${finalStatus}`,
      detail: `mode=${runtimeMode} chars=${run.accumulatedText.length} artifacts=${artifacts.length}`,
    });

    for (const res of run.subscribers) {
      try {
        res.end();
      } catch {
        // ignore
      }
    }
    run.subscribers.clear();
  }

  const requireApproval = process.env.ARGO_REQUIRE_APPROVAL === '1' ||
    !['127.0.0.1', '::1', 'localhost'].includes(host);
  const { disposeGuard, approvals } = installToolGuard(ctx, {
    runtimeMode, liveByDshId, activeRunByDshId, identity, store,
    emitRunEvent, requireApproval, getRouter: () => argoRouter,
  });
  installSessionEvents(ctx, {
    runtimeMode, activeRunByDshId, identity, emitRunEvent, superagent,
    runFailure, persistRun, emitArtifactsSnapshot, finalizeRun,
  });

  async function ensureSession(params: {
    argoSessionId: string;
    spaceId: string;
    ownerId: string;
    workId?: string;
    taskId?: string;
    docs: AuthorizedDocInput[];
    forceNew?: boolean;
  }): Promise<{ entry: LiveSessionEntry; record: DshSessionRecord; resumeState: ResumeState }> {
    const { route } = await discoverModels();
    const docIds = params.docs.map((d) => d.id).sort();
    const existingRecord = store.get(params.argoSessionId);

    if (existingRecord?.activeRunId) {
      const err = new Error(
        `SESSION_BUSY: session ${params.argoSessionId} already has an in-flight run`
      );
      (err as NodeJS.ErrnoException).code = 'SESSION_BUSY';
      throw err;
    }

    if (existingRecord && !params.forceNew) {
      if (existingRecord.ownerId !== params.ownerId) {
        const err = new Error('CONTEXT_ISOLATION_REQUIRED: session owner changed');
        (err as NodeJS.ErrnoException).code = 'CONTEXT_ISOLATION_REQUIRED';
        throw err;
      }
      const revoked = existingRecord.authorizedDocIds.filter((id) => !docIds.includes(id));
      if (revoked.length > 0) {
        const err = new Error(
          `CONTEXT_ISOLATION_REQUIRED: authorized docs narrowed (${revoked.join(',')})`
        );
        (err as NodeJS.ErrnoException).code = 'CONTEXT_ISOLATION_REQUIRED';
        throw err;
      }
      if (!materializer.exists(existingRecord.workspacePath)) {
        const err = new Error('WORKSPACE_MISSING: previous workspace no longer exists');
        (err as NodeJS.ErrnoException).code = 'WORKSPACE_MISSING';
        throw err;
      }

      const canonicalWs = materializer.materialize(
        params.spaceId,
        params.argoSessionId,
        params.docs
      );

      const syncAgentModelSelection = (targetHandle: AgentHandle) => {
        const currentSel = targetHandle.agent.model.current();
        if (!currentSel || currentSel.provider !== route[0] || currentSel.model !== route[1]) {
          targetHandle.agent.model.select({
            provider: route[0],
            model: route[1],
          });
        }
      };

      const live = liveByArgoId.get(params.argoSessionId);
      if (live && live.dshSessionId === existingRecord.dshSessionId) {
        syncAgentModelSelection(live.handle);
        existingRecord.authorizedDocIds = docIds;
        existingRecord.modelRoute = route;
        existingRecord.lastResumeState = 'resumed';
        store.upsert(existingRecord);
        return { entry: live, record: existingRecord, resumeState: 'resumed' };
      }

      let dshId = brandString<SessionId>(existingRecord.dshSessionId);
      let handle: AgentHandle;
      try {
        handle = await ctx.agents.resume({
          resumeSessionId: dshId,
          agentOptions: {
            provider: route[0],
            model: route[1],
          },
          setup: (agentCtx) => {
            installModelSelection(agentCtx);
          },
        });
        // Durable DSH session history may carry an older model/selection (e.g. deepseek-official/deepseek-v4-flash)
        // which takes precedence over agentOptions; explicitly select the newly resolved route while
        // preserving the original dshSessionId, conversation history, and workspace.
        syncAgentModelSelection(handle);
      } catch (resumeErr) {
        const errCode = (resumeErr as NodeJS.ErrnoException)?.code ?? '';
        const errMsg = resumeErr instanceof Error ? resumeErr.message : String(resumeErr);
        const isMissingPersistedSession =
          errCode === 'ENOENT' ||
          errCode === 'SESSION_NOT_FOUND' ||
          /session.*not found|no such file|cannot find.*session/i.test(errMsg);
        if (isSessionOwnedError(resumeErr)) {
          // Another live handle still owns the session (e.g. a teardown in flight). Ask the
          // caller to retry instead of surfacing an internal error.
          const busy = new Error(
            `SESSION_BUSY: DSH session ${existingRecord.dshFingerprint} is still being released; retry shortly`
          );
          (busy as NodeJS.ErrnoException).code = 'SESSION_BUSY';
          throw busy;
        }
        if (!isMissingPersistedSession) {
          throw resumeErr;
        }
        // Only recreate when the previous DSH session genuinely has no persisted history on disk.
        dshId = brandString<SessionId>(randomUUID());
        handle = await ctx.agents.create({
          sessionId: dshId,
          meta: { cwd: canonicalWs },
          agentOptions: {
            provider: route[0],
            model: route[1],
          },
          setup: (agentCtx) => {
            installModelSelection(agentCtx);
          },
        });
        existingRecord.dshSessionId = dshId;
        existingRecord.dshFingerprint = `dsh:${dshId.slice(0, 8)}`;
      }
      const entry: LiveSessionEntry = {
        argoSessionId: params.argoSessionId,
        dshSessionId: dshId,
        handle,
        workspacePath: canonicalWs,
      };
      liveByArgoId.set(params.argoSessionId, entry);
      liveByDshId.set(dshId, entry);
      existingRecord.authorizedDocIds = docIds;
      existingRecord.modelRoute = route;
      existingRecord.lastResumeState = 'resumed';
      store.upsert(existingRecord);
      return { entry, record: existingRecord, resumeState: 'resumed' };
    }

    const workspacePath = materializer.materialize(
      params.spaceId,
      params.argoSessionId,
      params.docs
    );
    const dshSessionId = brandString<SessionId>(randomUUID());
    const handle = await ctx.agents.create({
      sessionId: dshSessionId,
      meta: { cwd: workspacePath },
      agentOptions: {
        provider: route[0],
        model: route[1],
      },
      setup: (agentCtx) => {
        installModelSelection(agentCtx);
      },
    });
    const entry: LiveSessionEntry = {
      argoSessionId: params.argoSessionId,
      dshSessionId,
      handle,
      workspacePath,
    };
    liveByArgoId.set(params.argoSessionId, entry);
    liveByDshId.set(dshSessionId, entry);

    const resumeState: ResumeState = params.forceNew && existingRecord ? 'forked' : 'new';
    const record: DshSessionRecord = {
      argoSessionId: params.argoSessionId,
      spaceId: params.spaceId,
      ownerId: params.ownerId,
      workId: params.workId,
      taskId: params.taskId,
      dshSessionId,
      dshFingerprint: `dsh:${dshSessionId.slice(0, 8)}`,
      workspacePath,
      authorizedDocIds: docIds,
      modelRoute: route,
      lastResumeState: resumeState,
      updatedAt: new Date().toISOString(),
    };
    store.upsert(record);
    return { entry, record, resumeState };
  }

  function startRun(params: {
    entry: LiveSessionEntry;
    record: DshSessionRecord;
    resumeState: ResumeState;
    promptText: string;
    spaceId: string;
    actorId: string;
  }): RunStartResponse {
    const runId = `run-${randomUUID().slice(0, 8)}`;
    const traceId = `TR-${randomUUID().slice(0, 6).toUpperCase()}`;

    const run: ActiveRun = {
      runId,
      traceId,
      argoSessionId: params.record.argoSessionId,
      dshSessionId: params.record.dshSessionId,
      workspacePath: params.record.workspacePath,
      spaceId: params.spaceId,
      actorId: params.actorId,
      status: 'submitted',
      accumulatedText: '',
      events: [],
      subscribers: new Set(),
      createdAt: Date.now(),
      sawRunning: false,
      cancelRequested: false,
    };

    // Super Agent runs can take multi-step tool/web/script work (up to 10 min)
    run.timeoutHandle = setTimeout(() => {
      finalizeRun(run, 'uncertain', {
        reason: 'Execution timed out; result status unverified. Reconcile before retrying.',
      });
    }, 600_000);

    runsById.set(runId, run);
    activeRunByDshId.set(params.record.dshSessionId, run);
    persistRun(run);

    params.record.activeRunId = runId;
    params.record.lastTraceId = traceId;
    store.upsert(params.record);

    emitRunEvent(run, 'status', {
      status: 'submitted',
      resumeState: params.resumeState,
      dshFingerprint: params.record.dshFingerprint,
    });
    emitArtifactsSnapshot(run);

    const userMsg = createUserMessage({
      content: [{ type: 'text', text: params.promptText }],
      source: { kind: 'user' },
    });

    try {
      params.entry.handle.agent.followup(userMsg);
    } catch (err) {
      const failure = runFailure.describe(err);
      finalizeRun(run, 'failed', { error: failure.detail, errorCode: failure.code });
    }

    return {
      runId,
      traceId,
      argoSessionId: params.record.argoSessionId,
      dshSessionId: params.record.dshSessionId,
      dshFingerprint: params.record.dshFingerprint,
      resumeState: params.resumeState,
      workspacePath: params.record.workspacePath,
      modelLabel: `${params.record.modelRoute[0]}/${params.record.modelRoute[1]}`,
    };
  }

  // ---------------------------------------------------------------------------
  // 5. Unified Argo Protocol (`argo-rpc`) Router + HTTP/SSE Server
  // ---------------------------------------------------------------------------
  function projectNodeTicketDelivery(ticket: SuperAgentTicket) {
    const rec = store.get(ticket.argoSessionId);
    const review = ticket.stage === 'awaiting_review' || ticket.outcome === 'completed';
    const files = ticket.artifacts.filter((file) => file.isOutput && /^(md|txt|csv|json)$/i.test(file.ext));
    const chosen = review ? files.find((file) => file.ext === 'md') ?? files[0] : undefined;
    const base = mobileTicket(ticket, (relPath) => {
      if (!rec) return '';
      try {
        return materializer.readArtifact(rec.workspacePath, relPath).content;
      } catch {
        return '';
      }
    });
    return {
      ...base,
      workerId: ticket.id,
      argoSessionId: ticket.argoSessionId,
      artifactPath: chosen?.path ?? '',
    };
  }

  function approveTicketChecked(ticketId: string): SuperAgentTicket {
    const ticket = superagent.getTicket(ticketId);
    if (!ticket) {
      throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.NOT_FOUND, `Ticket not found: ${ticketId}`);
    }
    const hasActiveRun = Boolean(ticket.activeRunId && runsById.has(ticket.activeRunId));
    if (ticket.stage === 'working' || ticket.stage === 'queued' || hasActiveRun) {
      throw new ArgoRpcDomainError(
        ARGO_RPC_ERROR_CODES.SESSION_BUSY,
        `Ticket ${ticketId} is currently executing (stage: ${ticket.stage})`
      );
    }
    if (ticket.stage !== 'awaiting_review') {
      throw new ArgoRpcDomainError(
        ARGO_RPC_ERROR_CODES.INVALID_PARAMS,
        `Ticket ${ticketId} is not awaiting review (stage: ${ticket.stage})`
      );
    }
    ticket.stage = 'ended';
    ticket.outcome = 'completed';
    ticket.activeRunId = undefined;
    superagent.upsertTicket(ticket);
    const node = ticketToPoolNode(ticket);
    workerPool.syncNode(node);
    argoRouter.emit(
      'status',
      { status: 'completed', stage: 'ended', outcome: 'completed', signedOff: true },
      { workerId: node.id, argoSessionId: ticket.argoSessionId }
    );
    void drainTicketQueue();
    return ticket;
  }

  /**
   * `pool.dispatch`: routes to the requested (or selected) node and binds the idempotency key, so a
   * retried request gets the worker the first attempt created instead of starting another one.
   */
  async function dispatchPoolTicket(params: PoolDispatchParams): Promise<PoolWorkerNode> {
    const target = await nodeRouter.resolveTarget(params.targetNode);
    const key = params.idempotencyKey ?? '';
    const claim = superagent.claimDispatchKey(key, target.id);
    if (!claim.claimed) {
      if (claim.reason === 'done') {
        // Local tickets are live here and give the current status; remote ones are the stored mirror.
        const live = claim.entry.targetNode === 'local' ? superagent.getTicket(claim.entry.ticketId ?? '') : undefined;
        if (live) return ticketToPoolNode(live);
        if (claim.entry.worker) return claim.entry.worker;
      }
      throw new ArgoRpcDomainError(
        ARGO_RPC_ERROR_CODES.DISPATCH_IN_PROGRESS,
        claim.reason === 'target_mismatch'
          ? `Idempotency key is bound to node ${claim.entry.targetNode}`
          : `A dispatch with this idempotency key is already ${claim.entry.status === 'done' ? 'done' : 'in progress'}`,
        { node: claim.entry.targetNode, status: claim.entry.status }
      );
    }
    try {
      let node: PoolWorkerNode;
      if (target.kind === 'remote') {
        node = await nodeRouter.dispatchRemote(target, params, key || undefined);
        // A mirrored worker is owned by the remote host; one event lets clients learn it exists.
        argoRouter.emit(
          'pool_update',
          { pool: workerPool.snapshot(), worker: node },
          { workerId: node.id, argoSessionId: node.argoSessionId }
        );
      } else {
        node = await dispatchLocalTicket(params);
      }
      superagent.resolveDispatchKey(key, node.ticketId, node);
      return node;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // The request may have executed remotely: the key stays retryable, and the remote leg's own
      // ledger binds the retry to the worker it already created.
      if (err instanceof RemoteNodeError && err.uncertain) superagent.markDispatchUncertain(key, message);
      else superagent.failDispatchKey(key, message);
      throw err;
    }
  }

  async function dispatchLocalTicket(params: PoolDispatchParams): Promise<PoolWorkerNode> {
    const evalDecision = superagent.evaluateTrigger({
      sourceKind: 'workbench',
      actorId: params.actorId,
      prompt: params.prompt,
      explicitMention: true,
    });
    const policy = superagent.getPolicy();
    workerPool.setMaxWorkers(policy.maxConcurrency);
    const hasSlot = superagent.activeWorkingCount() < policy.maxConcurrency;
    const ticket = superagent.createTicket({
      spaceId: params.spaceId,
      actorId: params.actorId,
      title: params.title,
      prompt: params.prompt,
      sourceKind: 'workbench',
      evalDecision,
      initialStage: hasSlot ? 'working' : 'queued',
      chatKind: 'side',
    });
    const docs = params.docs ?? [];
    const language = params.language ?? 'zh';
    if (hasSlot) {
      const promptText = buildSuperAgentPrompt(
        {
          argoSessionId: ticket.argoSessionId,
          spaceId: ticket.spaceId,
          actorId: params.actorId,
          title: ticket.title,
          prompt: ticket.prompt,
          docs,
          language,
        },
        docs
      );
      try {
        await dispatchTicketWorker(ticket, promptText, docs);
      } catch (err) {
        const failure = runFailure.describe(err);
        ticket.stage = 'blocked';
        ticket.errorDetail = failure.detail;
        ticket.errorCode = failure.code;
        superagent.upsertTicket(ticket);
      }
    } else {
      superagent.setDispatchParams(ticket.id, { docs, language });
    }
    const node = ticketToPoolNode(superagent.getTicket(ticket.id) ?? ticket);
    workerPool.syncNode(node);
    return node;
  }

  const eventLog = new SqliteEventLog(openArgoDatabase(dataDir));
  argoRouter = new ArgoProtocolRouter({
    handshake: async () => {
      syncPoolFromTickets();
      const provider = await providerConfig.getView();
      const nodes = await nodeRouter.list();
      return {
        protocolVersion: ARGO_PROTOCOL_VERSION,
        pluginName: ARGO_RUNTIME_PLUGIN_NAME,
        dshVersion,
        hostProfile: 'node',
        runtimeMode,
        capabilities: nodeCapabilities,
        provider,
        pool: workerPool.snapshot(),
        latestSeq: argoRouter.latestSeq,
        eventLog: eventLog.bounds(),
        node: nodes.nodes.find((node) => node.id === 'local'),
        selectedNode: nodes.selected,
      };
    },
    health: async () => {
      syncPoolFromTickets();
      const { route, models } = await discoverModels();
      const provider = await providerConfig.getView();
      const poolSnap = workerPool.snapshot();
      return {
        ok: true,
        mode: 'native-cordis-plugin',
        protocolVersion: ARGO_PROTOCOL_VERSION,
        hostProfile: 'node',
        runtimeMode,
        dshVersion,
        permissionMode: runtimeMode === 'readonly' ? 'read-only' : 'workspace-write',
        providerConfigured: provider.configured || models.length > 0,
        capabilities: nodeCapabilities,
        defaultModel: provider.configured ? `${provider.protocol}/${provider.model}` : `${route[0]}/${route[1]}`,
        availableModels: models,
        activeSessions: liveByArgoId.size,
        workerPool: {
          active: poolSnap.activeCount,
          max: poolSnap.maxWorkers,
          queued: poolSnap.queuedCount,
          attention: poolSnap.attentionCount,
        },
        // What this start found left in flight by the previous process, and what it did about it.
        recovery: {
          interruptedRuns: recovery.interruptedRuns.map((run) => ({ runId: run.runId, argoSessionId: run.argoSessionId, traceId: run.traceId })),
          releasedDispatches: recovery.releasedDispatches,
        },
        persistence: {
          store: 'sqlite-wal',
          schemaVersion: openArgoDatabase(dataDir).schemaVersion(),
          eventLog: eventLog.bounds(),
        },
      };
    },
    // Node routing layer.
    nodesList: () => nodeRouter.list(),
    nodesSelect: (target) => nodeRouter.select(target),
    nodesUpsert: (params) => nodeRouter.upsert(params),
    nodesRemove: (id) => nodeRouter.remove(id),
    nodesProbe: (id) => nodeRouter.probe(id),
    configGet: () => providerConfig.getView(),
    configSet: (input) => applyProviderConfigUpdate(input, { emitEvent: false }),
    configTest: (override) => providerConfig.testConnection(globalThis.fetch, override),
    poolOverview: async (spaceId) => {
      syncPoolFromTickets(spaceId);
      return workerPool.snapshot(spaceId);
    },
    poolList: async (spaceId) => {
      syncPoolFromTickets(spaceId);
      return workerPool.list(spaceId);
    },
    poolDispatch: (params) => dispatchPoolTicket(params),
    poolInspect: async (workerId) => {
      const tk = superagent.getTicket(workerId);
      if (tk) {
        const node = ticketToPoolNode(tk);
        workerPool.syncNode(node);
        return node;
      }
      const existing = workerPool.get(workerId);
      if (!existing) throw new Error(`Unknown workerId: ${workerId}`);
      return existing;
    },
    poolSend: async ({ workerId, message, actorId }) => {
      const tk = superagent.getTicket(workerId);
      if (!tk) throw new Error(`Unknown workerId: ${workerId}`);
      tk.messages.push({
        id: `msg-${randomUUID().slice(0, 8)}`,
        role: 'user',
        actorId: actorId || tk.mandate.actorId,
        text: message,
        timestamp: new Date().toISOString(),
      });
      superagent.upsertTicket(tk);
      const start = await dispatchTicketWorker(tk, message, []);
      workerPool.syncNode(ticketToPoolNode(superagent.getTicket(tk.id) ?? tk));
      return { ok: true, workerId, run: start };
    },
    poolStop: async ({ workerId, reason }) => {
      const tk = superagent.getTicket(workerId);
      if (!tk) throw new Error(`Unknown workerId: ${workerId}`);
      if (tk.activeRunId) {
        const run = runsById.get(tk.activeRunId);
        if (run) {
          run.cancelRequested = true;
          liveByDshId.get(run.dshSessionId)?.handle.agent.cancel({ kind: 'user' });
        }
      }
      tk.stage = 'ended';
      tk.outcome = 'stopped_by_person';
      tk.errorDetail = reason || 'Stopped by user';
      tk.activeRunId = undefined;
      tk.mandate.withdrawnAt = new Date().toISOString();
      superagent.upsertTicket(tk);
      void drainTicketQueue();
      const node = ticketToPoolNode(tk);
      workerPool.syncNode(node);
      return node;
    },
    ticketStart: async (params) => {
      // ticket.get and ticket.approve always act on the connected host.
      const node = await dispatchPoolTicket({ ...params, targetNode: 'local' });
      const tk = superagent.getTicket(node.ticketId);
      if (!tk) {
        throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.NOT_FOUND, `Ticket not found: ${node.ticketId}`);
      }
      return projectNodeTicketDelivery(tk);
    },
    ticketGet: async ({ ticketId }) => {
      const tk = superagent.getTicket(ticketId);
      if (!tk) {
        throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.NOT_FOUND, `Ticket not found: ${ticketId}`);
      }
      return projectNodeTicketDelivery(tk);
    },
    ticketApprove: async ({ ticketId }) => {
      const approved = approveTicketChecked(ticketId);
      return projectNodeTicketDelivery(approved);
    },
    sessionReconcile: async (argoSessionId) => reconcileSession(argoSessionId),
    sessionList: async (spaceId) =>
      superagent.listTickets(spaceId).map((t) => ({
        argoSessionId: t.argoSessionId,
        dshSessionId: t.dshSessionId,
        ticketId: t.id,
        spaceId: t.spaceId,
        title: t.title,
        stage: t.stage,
      })),
    approvalList: async () => approvals.list(),
    approvalResolve: async ({ approvalId, decision }) => {
      if (!approvals.decide(approvalId, decision)) {
        throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.NOT_FOUND, 'Approval expired or already resolved');
      }
      return { ok: true, approvalId, decision };
    },
    workspaceTree: async (argoSessionId) => {
      const rec = store.get(argoSessionId);
      if (!rec) throw new Error(`WORKSPACE_MISSING: Session ${argoSessionId} not found`);
      return {
        argoSessionId,
        artifacts: materializer.listArtifacts(rec.workspacePath),
      };
    },
    workspaceRead: async ({ argoSessionId, path: relPath }) => {
      const rec = store.get(argoSessionId);
      if (!rec) throw new Error(`WORKSPACE_MISSING: Session ${argoSessionId} not found`);
      return materializer.readArtifact(rec.workspacePath, relPath);
    },
    workspaceWrite: async ({ argoSessionId, path: relPath, content, expectedEtag, sourceTruncated }) => {
      const rec = store.get(argoSessionId);
      if (!rec) throw new Error(`WORKSPACE_MISSING: Session ${argoSessionId} not found`);
      const saved = materializer.writeArtifactChecked(rec.workspacePath, relPath, content, {
        expectedEtag,
        sourceTruncated,
      });
      const tk = superagent.findTicketBySessionId(argoSessionId);
      if (tk) {
        tk.artifacts = materializer.listArtifacts(rec.workspacePath);
        superagent.upsertTicket(tk);
        workerPool.syncNode(ticketToPoolNode(tk));
      }
      return saved;
    },
    identityProfile: async (query) => identity.getProfile(query as ScopeQuery) as unknown as Record<string, unknown>,
    identityAuditList: async (limit = 50) => store.recentAudit(limit),
    ...(pluginManager ? { pluginManager: pluginManager.handlers } : {}),
  }, { eventLog });
  // Durable events: a client resuming from its pre-restart cursor sees how its run ended.
  replayInterruptedRuns();

  /**
   * Pull-side recovery: what a client that lost its run should do next, from durable state. Runs the
   * previous process left in flight were already marked `uncertain` at start, so they show up as
   * `verify_before_retry` rather than `still_running`.
   */
  function reconcileSession(argoSessionId: string): SessionReconcileResult {
    const latestSeq = argoRouter.latestSeq;
    const rec = store.get(argoSessionId);
    if (!rec) {
      return { argoSessionId, known: false, workspaceExists: false, recommendation: 'create_new_session', latestSeq };
    }
    const workspaceExists = materializer.exists(rec.workspacePath);
    const inFlight = rec.activeRunId ? runsById.get(rec.activeRunId) : undefined;
    const lastRun = runStore.latestBySession(argoSessionId);
    let recommendation: SessionReconcileResult['recommendation'];
    if (inFlight && (inFlight.status === 'submitted' || inFlight.status === 'running' || inFlight.status === 'stopping')) {
      recommendation = 'still_running';
    } else if (lastRun && (lastRun.status === 'uncertain' || !runStore.isTerminal(lastRun.status))) {
      // Ended by a restart or a timeout: the workspace may or may not carry the work.
      recommendation = 'verify_before_retry';
    } else if (!workspaceExists) {
      recommendation = 'new_session_required';
    } else {
      recommendation = 'safe_to_retry';
    }
    return {
      argoSessionId,
      known: true,
      dshSessionId: rec.dshSessionId,
      dshFingerprint: rec.dshFingerprint,
      workspaceExists,
      inFlightRunId: inFlight?.runId ?? null,
      ...(lastRun
        ? {
            lastRun: {
              runId: lastRun.runId,
              traceId: lastRun.traceId,
              status: lastRun.status,
              updatedAt: lastRun.updatedAt,
              ...(lastRun.note ? { note: lastRun.note } : {}),
            },
          }
        : {}),
      recommendation,
      latestSeq,
    };
  }

  const handleRequest = createHttpGateway(listenPolicy, authToken, [
    createRpcRoutes({ argoRouter }),
    createRuntimeRoutes({
      dshVersion,
      discoverModels,
      providerConfig,
      syncPoolFromTickets,
      workerPool,
      runtimeMode,
      liveByArgoId,
      applyProviderConfigUpdate,
      runFailure,
      dispatchPoolTicket,
    }),
    createIdentityRoutes({ identity, superagent, dispatchTicketWorker }),
    createFeedRoutes({ identity, superagent, ensureSession, startRun, runsById }),
    createTicketRoutes({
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
    }),
    createRunRoutes({ ensureSession, startRun, runsById, emitRunEvent, persistRun, liveByDshId }),
    createSessionRoutes({ store, materializer, superagent, liveByArgoId, liveByDshId, reconcileSession }),
  ]);

  const server = cert && key
    ? https.createServer({ cert: fs.readFileSync(cert), key: fs.readFileSync(key) }, handleRequest)
    : http.createServer(handleRequest);
  const listen = () => server.listen(port, host, () => {
    const addr = server.address();
    const actualPort = typeof addr === 'object' && addr ? addr.port : port;
    const handshake = {
      type: 'argo-runtime-ready',
      protocolVersion: ARGO_PROTOCOL_VERSION,
      hostProfile: 'node',
      host,
      port: actualPort,
      ...(listenPolicy.loopback ? { token: authToken } : {}),
      dshVersion,
      runtimeMode,
      permissionMode: runtimeMode === 'readonly' ? 'read-only' : 'workspace-write',
    };
    process.stdout.write(JSON.stringify(handshake) + '\n');
  });

  // The profile loader attaches HMR after mounting the bridge. Do not accept plugin
  // mutations until DSH has committed all services for this profile.
  const ready = ctx.get('appReady');
  const unsubscribe = ready?.onReady(listen);
  if (!ready) listen();

  ctx.effect(
    () => async () => {
      unsubscribe?.();
      disposeGuard();
      for (const run of runsById.values()) {
        if (run.timeoutHandle) clearTimeout(run.timeoutHandle);
        for (const res of run.subscribers) {
          try {
            res.end();
          } catch {
            // ignore
          }
        }
      }
      await Promise.allSettled(
        Array.from(liveByArgoId.values()).map((entry) => entry.handle.dispose())
      );
      await new Promise<void>((resolve) => server.close(() => resolve()));
      pluginManager?.dispose();
    },
    'argo.bridge'
  );
}
