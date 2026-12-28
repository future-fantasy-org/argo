import { ToolApprovals } from '../kernel/approvals.js';
import { mobileTicket } from '../mobileTicket.js';
import http from 'node:http';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Context } from '@deepseek-ai/cordis';
import type { Agent, AgentHandle, AgentStatus, AssistantStreamFrame } from '@deepseek-ai/dsh-agent';
import { installModelSelection } from '@deepseek-ai/dsh-agent';
import { brandString } from '@deepseek-ai/dsh-brand';
import type {} from '@deepseek-ai/dsh-credentials';
import { createUserMessage } from '@deepseek-ai/dsh-llm';
import type { Session, SessionEvent, SessionId } from '@deepseek-ai/dsh-session';
import type {} from '@deepseek-ai/dsh-session-persistence';
import type {} from '@deepseek-ai/dsh-tools';
import type {} from '@deepseek-ai/dsh-user-approval';
import { getDshRuntimeVersion } from '@deepseek-ai/dsh-app-boot';
import { humanizeApproval, humanizeToolCall } from '../humanizer.js';
import {
  AgentIdentityStore,
  type AgentFeedSourceRef,
  type AgentGoalArtifactLink,
  type ScopeQuery,
} from '../identity.js';
import { recoverInterruptedState, type RecoveryReport } from '../kernel/recovery.js';
import { SqliteEventLog } from '../store/eventLog.js';
import { NodeRegistryStore } from '../store/nodeStore.js';
import { openArgoDatabase } from '../store/sqliteDatabase.js';
import { RunStore, SessionRecordStore } from '../store/sessionStore.js';
import {
  SuperAgentStateStore,
  type AcceptMode,
  type SuperAgentTicket,
  type TicketMandate,
} from '../superagent.js';
import { WorkspaceMaterializer } from '../workspace.js';
import {
  ARGO_PROTOCOL_VERSION,
  ARGO_RPC_ERROR_CODES,
  ARGO_RUNTIME_PLUGIN_NAME,
  ArgoRpcDomainError,
  type ArgoCapability,
  type ArgoNodeListResult,
  type ArgoNodeProbeResult,
  type ArgoNodeUpsertParams,
  type ArgoProviderConfigInput,
  type ArgoTargetNode,
  type HostSecretAdapter,
  type PoolDispatchParams,
  type PoolWorkerNode,
  type PoolWorkerStatus,
  type SessionReconcileResult,
} from '../protocol.js';
import { ArgoProviderConfigStore, DEFAULT_DEEPSEEK_MODEL, normalizeBaseUrl } from '../kernel/config.js';
import { createRunFailureDescriber } from './runFailure.js';
import { isSessionOwnedError, releaseSession, settleWithin } from './sessionTeardown.js';
import { WorkerPoolManager } from '../kernel/pool.js';
import { ArgoProtocolRouter } from '../kernel/router.js';
import { desktopSecrets } from '../host-node/desktopSecrets.js';
import { NodeRouter, RemoteNodeError } from '../host-node/nodeRouting.js';
import { credentialMatches, queryTokenAllowed, resolveListenPolicy } from '../host-node/listenPolicy.js';
import { createNodeKvAdapter, createNodeSecretAdapter } from '../host-node/nodeAdapters.js';
import { describePackageManager } from '../host-node/packageManager.js';
import { ARGO_BYOK_PROVIDER, registerArgoByokProvider } from './byokProvider.js';
import { PluginAuditLog } from './pluginAudit.js';
import { createPluginManagerBridge } from './pluginManagerBridge.js';
import {
  bridgeProviderApiKey,
  syncProviderApiKeyAtBoot,
  type HarnessCredentialBridgeTarget,
} from './credentialBridge.js';
import type {
  AskSessionRequest,
  AuthorizedDocInput,
  DshSessionRecord,
  ExecuteTaskRequest,
  ResumeState,
  RunSseEvent,
  RunStartResponse,
  RunStatus,
  SuperAgentRunRequest,
  TodoPlanItem,
} from '../types.js';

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

interface LiveSessionEntry {
  argoSessionId: string;
  dshSessionId: SessionId;
  handle: AgentHandle;
  workspacePath: string;
}

interface ActiveRun {
  runId: string;
  traceId: string;
  argoSessionId: string;
  dshSessionId: string;
  workspacePath: string;
  spaceId: string;
  actorId: string;
  status: RunStatus;
  accumulatedText: string;
  events: RunSseEvent[];
  subscribers: Set<http.ServerResponse>;
  createdAt: number;
  sawRunning: boolean;
  cancelRequested: boolean;
  timeoutHandle?: NodeJS.Timeout;
  turn?: number;
  contextUsed?: number;
  contextSize?: number;
}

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

function readJsonBody<T>(req: http.IncomingMessage): Promise<T> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve((raw ? JSON.parse(raw) : {}) as T);
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  });
  res.end(data);
}

function formatSse(ev: RunSseEvent): string {
  return `event: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`;
}

function buildSuperAgentPrompt(req: SuperAgentRunRequest, docs: AuthorizedDocInput[]): string {
  const langLine =
    req.language === 'en'
      ? 'Respond and write deliverables in English.'
      : '请使用简体中文汇报与生成交付产物。';
  const docSection =
    docs.length > 0
      ? [
          '工作区 `docs/` 中已放入以下参考资料（同时见 `MANIFEST.md`）：',
          ...docs.map((d) => `- 《${d.name}》 v${d.version}`),
        ].join('\n')
      : '工作区 `docs/` 暂无附加资料，可按需联网检索、编写脚本或直接生成交付文件。';

  return [
    '[Argo Super Agent 任务]',
    langLine,
    '请按以下工作流自主完成目标：',
    '1. 先调用 `todo_write` 拆解清晰的执行计划，并在推进中更新状态；',
    '2. 自主读取 `docs/` 资料、必要时联网搜索/抓网页、运行脚本做整理或分析；',
    '3. 将最终交付产物写入工作区 `output/` 目录（如 `.md` 报告、`.html` 可视化页面、`.csv` 表格等）；',
    '4. 完成后输出结构化的执行总结，并列出你在 `output/` 中产出的文件名。',
    '',
    docSection,
    '',
    `用户目标：${req.prompt}`,
  ].join('\n');
}

function buildAskPrompt(req: AskSessionRequest, docs: AuthorizedDocInput[]): string {
  const langLine =
    req.language === 'en' ? 'Please respond in English.' : '请使用简体中文回答。';
  if (docs.length === 0) {
    return [
      `[Argo 会话]`,
      langLine,
      '如果问题需要联网调研、运行脚本或在 output/ 中生成交付文件，可以直接调用工具自主完成。',
      '',
      `用户输入：${req.question}`,
    ].join('\n');
  }
  const docList = docs.map((d) => `- 《${d.name}》 v${d.version}（已放在工作区 docs/ 目录）`).join('\n');
  return [
    `[Argo 会话]`,
    langLine,
    '请先读取工作区中的 MANIFEST.md 和 docs/ 内对应文件，依据资料作答并在结论中标明引用的文件名与版本号；如需产出报告或表格可写入 output/ 目录。',
    '本次参考资料：',
    docList,
    '',
    `用户输入：${req.question}`,
  ].join('\n');
}

function buildTaskPrompt(req: ExecuteTaskRequest, docs: AuthorizedDocInput[]): string {
  const langLine =
    req.outputLanguage === 'en'
      ? 'Output language requirement: English (strictly follow this deliverable language).'
      : '交付语言要求：简体中文（严格遵守交付语言要求）。';
  const docList =
    docs.length > 0
      ? docs.map((d) => `- 《${d.name}》 v${d.version}（工作区 docs/ 目录）`).join('\n')
      : '- 无附加资料';

  if (req.mode === 'revision') {
    return [
      `[Argo 正式任务返工修改]`,
      `任务标题：${req.taskTitle}`,
      `事项背景：${req.goal}`,
      langLine,
      '请先阅读工作区 MANIFEST.md 与 docs/ 下的授权资料，结合以下验收退回意见与补充指令，输出完整修订后的正文（同时可将完整版本保存到 output/ 目录，并在最终回复中直接输出可交付文本）：',
      req.reviewNote ? `验收退回意见：${req.reviewNote}` : '',
      req.instruction ? `经办人补充指令：${req.instruction}` : '',
      req.previousDeliverable ? `上一版交付正文参考：\n${req.previousDeliverable}` : '',
      '授权资料列表：',
      docList,
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  return [
    `[Argo 正式任务首稿起草]`,
    `任务标题：${req.taskTitle}`,
    `事项背景：${req.goal}`,
    langLine,
    '请先阅读工作区 MANIFEST.md 与 docs/ 下的授权资料，起草完整可交付正文（直接输出交付文本，标明关键依据来源）：',
    req.instruction ? `经办人说明：${req.instruction}` : '',
    '授权资料列表：',
    docList,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function apply(ctx: Context, config: ArgoBridgeConfig = {}): void {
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
        dshVersion: getDshRuntimeVersion(),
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

  function mapTicketStageToPoolStatus(ticket: SuperAgentTicket): PoolWorkerStatus {
    if (ticket.stage === 'ended') {
      return ticket.outcome === 'stopped_by_person' ? 'stopped' : 'completed';
    }
    if (ticket.stage === 'waiting') return 'idle';
    return ticket.stage;
  }

  function ticketToPoolNode(ticket: SuperAgentTicket): PoolWorkerNode {
    const isMain = ticket.chatKind === 'main' || ticket.id.startsWith('MAIN-');
    const latestStep = ticket.toolSteps[ticket.toolSteps.length - 1];
    return {
      id: ticket.id,
      role: isMain ? 'supervisor' : 'worker',
      spaceId: ticket.spaceId,
      actorId: ticket.mandate.actorId,
      ticketId: ticket.id,
      argoSessionId: ticket.argoSessionId,
      dshSessionId: ticket.dshSessionId,
      dshFingerprint: ticket.dshFingerprint,
      workspacePath: ticket.workspacePath,
      title: ticket.title,
      prompt: ticket.prompt,
      status: mapTicketStageToPoolStatus(ticket),
      activeRunId: ticket.activeRunId,
      modelLabel: ticket.modelLabel,
      currentStepLabel: latestStep?.userLabelZh || latestStep?.name,
      attentionQuestion: ticket.attentionQuestion,
      errorDetail: ticket.errorDetail,
      errorCode: ticket.errorCode,
      artifactCount: ticket.artifacts.length,
      contextUsed: ticket.contextUsed,
      contextSize: ticket.contextSize,
      lastHeartbeatAt: ticket.updatedAt,
      createdAt: ticket.createdAt,
      updatedAt: ticket.updatedAt,
    };
  }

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

  let resolvedModelRoute: [string, string] | null = null;

  async function applyProviderConfigUpdate(
    input: ArgoProviderConfigInput,
    options: { emitEvent?: boolean } = {}
  ): Promise<Awaited<ReturnType<ArgoProviderConfigStore['update']>>> {
    runFailure.rememberSecret(input.apiKey);
    // Routes the harness executes through its own credential lookup (`deepseek-official`) do not read Argo's
    // config store: hand the key over before Argo's config reports the provider as configured, so a store
    // failure surfaces here instead of on the next turn.
    await bridgeProviderApiKey(harnessCredentials, {
      baseUrl: normalizeBaseUrl(input.baseUrl),
      apiKey: input.apiKey,
    });
    const updated = await providerConfig.update(input);
    resolvedModelRoute = null;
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
    if (options.emitEvent !== false) {
      argoRouter.emit('config_update', { provider: updated });
    }
    try {
      ctx.events.emit('llm/models-updated', ARGO_BYOK_PROVIDER);
    } catch {
      // non-fatal notification
    }
    return updated;
  }

  async function discoverModels(): Promise<{
    route: [string, string];
    models: Array<{ provider: string; model: string; name: string }>;
  }> {
    const models: Array<{ provider: string; model: string; name: string }> = [];
    for (const provider of ctx.llm.listProviders()) {
      try {
        const list = await ctx.llm.listModels(provider.id);
        for (const m of list) {
          models.push({ provider: provider.id, model: m.id, name: m.name || m.id });
        }
      } catch {
        // provider catalog unavailable
      }
    }

    const byok = await providerConfig.resolve();
    if (byok.source === 'stored' && byok.configured) {
      resolvedModelRoute = [ARGO_BYOK_PROVIDER, byok.model || DEFAULT_DEEPSEEK_MODEL];
      return { route: resolvedModelRoute, models };
    }

    const envProvider = config.provider || process.env.ARGO_DSH_PROVIDER || '';
    const envModel = config.model || process.env.ARGO_DSH_MODEL || '';
    if (envProvider && envModel) {
      resolvedModelRoute = [envProvider, envModel];
      return { route: resolvedModelRoute, models };
    }

    const accountFlash = models.find(
      (m) => m.provider === 'deepseek-account' && m.model.includes('flash')
    );
    if (accountFlash) {
      resolvedModelRoute = [accountFlash.provider, accountFlash.model];
      return { route: resolvedModelRoute, models };
    }
    const accountAny = models.find((m) => m.provider === 'deepseek-account');
    if (accountAny) {
      resolvedModelRoute = [accountAny.provider, accountAny.model];
      return { route: resolvedModelRoute, models };
    }
    const officialAny = models.find((m) => m.provider === 'deepseek-official');
    if (officialAny) {
      resolvedModelRoute = [officialAny.provider, officialAny.model];
      return { route: resolvedModelRoute, models };
    }
    if (byok.source === 'env' && byok.configured) {
      resolvedModelRoute = [ARGO_BYOK_PROVIDER, byok.model || DEFAULT_DEEPSEEK_MODEL];
      return { route: resolvedModelRoute, models };
    }
    if (models.length > 0) {
      resolvedModelRoute = [models[0].provider, models[0].model];
      return { route: resolvedModelRoute, models };
    }

    resolvedModelRoute = [ARGO_BYOK_PROVIDER, DEFAULT_DEEPSEEK_MODEL];
    return { route: resolvedModelRoute, models };
  }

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

  // ---------------------------------------------------------------------------
  // 1. Native Tool Guard (workspace-contained Super Agent OR strict read-only)
  // ---------------------------------------------------------------------------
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
  const requireApproval = process.env.ARGO_REQUIRE_APPROVAL === '1' ||
    !['127.0.0.1', '::1', 'localhost'].includes(host);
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

  // ---------------------------------------------------------------------------
  // 2. Live Assistant Token Streaming (text-delta + optional reasoning-delta)
  // ---------------------------------------------------------------------------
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
  // 3. Durable Session Events: Tool Cards, Todo Plan, Artifacts, Turn End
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

  // ---------------------------------------------------------------------------
  // 4. Session Lifecycle Helpers
  // ---------------------------------------------------------------------------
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
        dshVersion: '0.3.0-rc.4',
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
        dshVersion: '0.3.0-rc.4',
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

  const handleRequest = async (req: http.IncomingMessage, res: http.ServerResponse) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      });
      res.end();
      return;
    }

    const url = new URL(req.url || '/', 'http://localhost');
    const pathname = url.pathname;

    if (listenPolicy.tokenRequired || authToken) {
      // Header always; `?token=` only where a browser `EventSource` cannot set one (SSE routes on a
      // network bind, anything on loopback). A missing token on a network bind never reaches here:
      // the host refuses to start without one.
      const bearer = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : '';
      const queryToken = queryTokenAllowed(listenPolicy, req.method ?? '', pathname) ? url.searchParams.get('token') || '' : '';
      if (!credentialMatches(bearer, authToken) && !credentialMatches(queryToken, authToken)) {
        sendJson(res, 401, { error: 'Unauthorized' });
        return;
      }
    }

    try {
      // GET /v1/health
      if (req.method === 'GET' && pathname === '/v1/health') {
        const { route, models } = await discoverModels();
        const providerView = await providerConfig.getView();
        syncPoolFromTickets();
        const poolSnap = workerPool.snapshot();
        sendJson(res, 200, {
          ok: true,
          mode: 'native-cordis-plugin',
          protocolVersion: ARGO_PROTOCOL_VERSION,
          hostProfile: 'node',
          runtimeMode,
          dshVersion: '0.3.0-rc.4',
          permissionMode: runtimeMode === 'readonly' ? 'read-only' : 'workspace-write',
          providerConfigured: providerView.configured || models.length > 0,
          capabilities:
            runtimeMode === 'readonly'
              ? ['read']
              : ['workspace-write', 'bash', 'web', 'todo', 'subagent', 'artifacts', 'worker_pool', 'byok.config'],
          defaultModel: `${route[0]}/${route[1]}`,
          availableModels: models,
          activeSessions: liveByArgoId.size,
          workerPool: {
            active: poolSnap.activeCount,
            max: poolSnap.maxWorkers,
            queued: poolSnap.queuedCount,
            attention: poolSnap.attentionCount,
          },
        });
        return;
      }

      // POST /v1/rpc — Unified Argo Protocol (JSON-RPC 2.0) endpoint
      if (req.method === 'POST' && pathname === '/v1/rpc') {
        const rpcBody = await readJsonBody<unknown>(req);
        const rpcResp = await argoRouter.dispatch(rpcBody);
        sendJson(res, 200, rpcResp);
        return;
      }

      // GET /v1/rpc/events?fromSeq=<n> — monotonic seq SSE stream for Argo Protocol
      if (req.method === 'GET' && pathname === '/v1/rpc/events') {
        const fromSeq = Number(url.searchParams.get('fromSeq') || '0');
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'Access-Control-Allow-Origin': '*',
        });
        const unsubscribe = argoRouter.subscribe(
          (ev) => {
            try {
              res.write(`id: ${ev.seq}\ndata: ${JSON.stringify({ jsonrpc: '2.0', method: 'argo.event', params: ev })}\n\n`);
            } catch {
              unsubscribe();
            }
          },
          Number.isFinite(fromSeq) ? fromSeq : 0
        );
        req.on('close', () => {
          unsubscribe();
        });
        return;
      }

      // GET/PUT /v1/config — BYOK apiKey + baseUrl config (dsh web style)
      if (pathname === '/v1/config' && (req.method === 'GET' || req.method === 'PUT')) {
        if (req.method === 'PUT') {
          const body = await readJsonBody<ArgoProviderConfigInput>(req);
          const updated = await applyProviderConfigUpdate(body);
          sendJson(res, 200, updated);
          return;
        }
        sendJson(res, 200, await providerConfig.getView());
        return;
      }

      // POST /v1/config/test — probe configured (or candidate) apiKey + baseUrl against /models
      if (req.method === 'POST' && pathname === '/v1/config/test') {
        const body = await readJsonBody<Partial<ArgoProviderConfigInput>>(req);
        runFailure.rememberSecret(body.apiKey);
        const result = await providerConfig.testConnection(
          globalThis.fetch,
          Object.keys(body).length > 0 ? body : undefined
        );
        sendJson(res, result.ok ? 200 : 400, result);
        return;
      }

      // GET /v1/pool/overview — Super-Agent worker pool snapshot + Starboat aggregate
      if (req.method === 'GET' && pathname === '/v1/pool/overview') {
        const spaceId = url.searchParams.get('spaceId') || undefined;
        syncPoolFromTickets(spaceId);
        sendJson(res, 200, workerPool.snapshot(spaceId));
        return;
      }

      // POST /v1/pool/dispatch — Dispatch an isolated worker node into the pool
      if (req.method === 'POST' && pathname === '/v1/pool/dispatch') {
        const body = await readJsonBody<{
          spaceId?: string;
          actorId?: string;
          title?: string;
          prompt?: string;
          docs?: AuthorizedDocInput[];
          language?: 'zh' | 'en';
        }>(req);
        if (!body.prompt?.trim()) {
          sendJson(res, 400, { error: 'prompt is required' });
          return;
        }
        const worker = await dispatchPoolTicket({
          spaceId: body.spaceId || 'local',
          actorId: body.actorId || 'owner',
          title: body.title || body.prompt.slice(0, 48),
          prompt: body.prompt,
          docs: body.docs,
          language: body.language,
        });
        sendJson(res, 200, { worker, pool: workerPool.snapshot(body.spaceId || 'local') });
        return;
      }

      const queryScope = (body?: { orgId?: string; spaceId?: string; actorId?: string }): ScopeQuery => {
        const orgId = body?.orgId || url.searchParams.get('orgId') || undefined;
        const spaceId = body?.spaceId || url.searchParams.get('spaceId') || undefined;
        const actorId = body?.actorId || url.searchParams.get('actorId') || undefined;
        return { orgId, spaceId, actorId };
      };

      // GET /v1/agent/profile — Activity, Approvals, Identity (SOUL + MEMORY), Goals, Feed, Inbox
      if (req.method === 'GET' && pathname === '/v1/agent/profile') {
        sendJson(res, 200, identity.getProfile(queryScope()));
        return;
      }

      // PUT /v1/agent/identity — update agent name / email / inboxEnabled
      if (req.method === 'PUT' && pathname === '/v1/agent/identity') {
        const body = await readJsonBody<{ name?: string; email?: string; inboxEnabled?: boolean }>(req);
        sendJson(res, 200, identity.updateIdentity(body));
        return;
      }

      // PUT /v1/agent/soul — save org/space SOUL norm (or legacy SOUL.md when unscoped)
      if (req.method === 'PUT' && pathname === '/v1/agent/soul') {
        const body = await readJsonBody<{ content: string; orgId?: string; spaceId?: string; actorId?: string }>(req);
        sendJson(res, 200, identity.setSoul(body.content ?? '', queryScope(body)));
        return;
      }

      // GET/PUT /v1/agent/feed-instructions — persist scoped instructions guiding future Ideas generation
      if (pathname === '/v1/agent/feed-instructions') {
        if (req.method === 'GET') {
          const text = identity.getFeedInstructions(queryScope());
          sendJson(res, 200, { feedInstructions: text, instructions: text });
          return;
        }
        if (req.method === 'PUT') {
          const body = await readJsonBody<{
            feedInstructions?: string;
            instructions?: string;
            orgId?: string;
            spaceId?: string;
            actorId?: string;
          }>(req);
          const text = body.feedInstructions ?? body.instructions ?? '';
          const saved = identity.setFeedInstructions(text, queryScope(body));
          sendJson(res, 200, { ...saved, instructions: saved.feedInstructions });
          return;
        }
      }

      // GET /v1/agent/feed — list real generated Feed & Ideas items (empty until generated)
      if (req.method === 'GET' && pathname === '/v1/agent/feed') {
        const scope = queryScope();
        sendJson(res, 200, {
          feedInstructions: identity.getFeedInstructions(scope),
          items: identity.listFeedItems(scope),
          isolationMode: scope.orgId && scope.spaceId ? 'local_demo_isolation_no_server_auth' : 'legacy_unscoped',
        });
        return;
      }

      // POST /v1/agent/feed/generate — run a real DSH turn to generate sourced Feed & Ideas from authorized workspace context
      if (req.method === 'POST' && pathname === '/v1/agent/feed/generate') {
        const body = await readJsonBody<{
          orgId?: string;
          spaceId?: string;
          actorId?: string;
          docs?: AuthorizedDocInput[];
        }>(req);
        const scope = queryScope(body);
        const spaceId = scope.spaceId || 'local';
        const actorId = scope.actorId || 'owner';
        const docs = body.docs ?? [];
        const instructions = identity.getFeedInstructions(scope);
        const scopedGoals = identity.listGoals(scope).filter((g) => g.status !== 'completed');
        const scopedRuns = superagent
          .listTickets(spaceId)
          .filter((tk) => tk.chatKind !== 'main' && (tk.responseText.trim().length > 0 || tk.artifacts.length > 0))
          .slice(0, 6);

        // Honest empty state: never fabricate Feed/Ideas when no authorized workspace sources exist
        if (docs.length === 0 && scopedGoals.length === 0 && scopedRuns.length === 0) {
          sendJson(res, 200, {
            generated: 0,
            items: [],
            allItems: identity.listFeedItems(scope),
            reason: 'no_authorized_sources',
          });
          return;
        }

        // Build verified source registry so generated items can ONLY cite real authorized sources
        const validSources = new Map<string, AgentFeedSourceRef>();
        for (const d of docs) {
          validSources.set(`doc:${d.id}`, {
            kind: 'doc',
            id: d.id,
            label: `${d.name} v${d.version}`,
            version: d.version,
          });
        }
        for (const g of scopedGoals) {
          validSources.set(`goal:${g.id}`, {
            kind: 'goal',
            id: g.id,
            label: g.title,
            timestamp: g.updatedAt,
          });
        }
        for (const r of scopedRuns) {
          validSources.set(`run:${r.id}`, {
            kind: 'run',
            id: r.id,
            label: r.title,
            timestamp: r.updatedAt,
          });
        }

        const goalsSummary = scopedGoals
          .map((g) => `- [goal:${g.id}] [${g.category}] ${g.title}: ${g.description}`)
          .join('\n');
        const runsSummary = scopedRuns
          .map((r) => `- [run:${r.id}] ${r.title} (${r.stage}, updated ${r.updatedAt})`)
          .join('\n');
        const docsSummary = docs
          .map((d) => `- [doc:${d.id}] ${d.name} v${d.version}`)
          .join('\n');
        const feedbackSummary = identity
          .listFeedItems(scope)
          .filter((it) => it.feedback)
          .slice(0, 10)
          .map((it) => `- ${it.title}: ${it.feedback}`)
          .join('\n');

        // Note: intentionally NEVER injects personal MEMORY.md into Feed/Ideas generation
        const orgNorm = identity.getSoul(scope).content;

        const genSessionId = `FEED-${scope.orgId || 'legacy'}-${spaceId}-${actorId}`;
        const { entry, record, resumeState } = await ensureSession({
          argoSessionId: genSessionId,
          spaceId,
          ownerId: actorId,
          docs,
        });

        const prompt = [
          '请仅基于以下当前用户已授权的工作空间规范、目标、运行记录与 docs/ 资料，生成最多 3 条可执行企业建议（kind 固定为 "idea"）。不要生成泛资讯或无行动价值的 Feed 动态。',
          '严禁编造不存在的资料、指标或外部消息；如果没有足够依据，请返回空数组 []。',
          orgNorm ? `当前组织/空间规范：\n${orgNorm}` : '',
          instructions ? `用户自定义的建议生成指令（务必遵守）：\n${instructions}` : '',
          docsSummary ? `已授权文档（引用时使用 sourceIds）：\n${docsSummary}` : '',
          goalsSummary ? `当前空间活跃目标（引用时使用 sourceIds）：\n${goalsSummary}` : '',
          runsSummary ? `当前空间近期运行（引用时使用 sourceIds）：\n${runsSummary}` : '',
          feedbackSummary ? `当前用户历史偏好反馈：\n${feedbackSummary}` : '',
          '请严格输出一个纯 JSON 数组，每项必须包含字段：kind ("idea"), category (中文类别), title, summary, rationale (明确的推荐理由), sourceIds (字符串数组，每项必须严格来自上方 [doc:...] / [goal:...] / [run:...] 中的真实标识), suggestedPrompt (给用户审阅后再决定是否执行的草稿提示词)。',
        ]
          .filter(Boolean)
          .join('\n\n');

        const start = startRun({
          entry,
          record,
          resumeState,
          promptText: prompt,
          spaceId,
          actorId,
        });

        const finalText = await new Promise<string>((resolve) => {
          const run = runsById.get(start.runId);
          if (!run) return resolve('');
          const check = setInterval(() => {
            if (run.status === 'completed' || run.status === 'failed' || run.status === 'stopped' || run.status === 'uncertain') {
              clearInterval(check);
              resolve(run.accumulatedText);
            }
          }, 300);
          setTimeout(() => {
            clearInterval(check);
            resolve(run.accumulatedText);
          }, 60_000);
        });

        let parsedItems: Array<{
          kind: 'feed' | 'idea';
          category: string;
          title: string;
          summary: string;
          rationale: string;
          sources: AgentFeedSourceRef[];
          suggestedPrompt?: string;
        }> = [];
        try {
          const jsonMatch = finalText.match(/\[[\s\S]*\]/);
          if (jsonMatch) {
            const raw = JSON.parse(jsonMatch[0]) as Array<Record<string, unknown>>;
            parsedItems = raw
              .filter((r) => typeof r.title === 'string' && typeof r.summary === 'string')
              .map((r) => {
                const rawIds = Array.isArray(r.sourceIds)
                  ? r.sourceIds.filter((s): s is string => typeof s === 'string')
                  : [];
                const verified = rawIds
                  .map((sid) => validSources.get(sid))
                  .filter((ref): ref is AgentFeedSourceRef => Boolean(ref));
                const promptText =
                  typeof r.suggestedPrompt === 'string'
                    ? r.suggestedPrompt
                    : typeof r.actionPrompt === 'string'
                      ? r.actionPrompt
                      : undefined;
                return {
                  kind: 'idea' as const,
                  category: String(r.category || '企业建议'),
                  title: String(r.title),
                  summary: String(r.summary),
                  rationale: typeof r.rationale === 'string' && r.rationale.trim() ? r.rationale.trim() : '',
                  sources: verified,
                  suggestedPrompt: promptText,
                };
              })
              // Reject unsourced items to prevent fabricated cards
              .filter((item) => item.sources.length > 0 && item.rationale.length > 0);
          }
        } catch {
          // If model didn't return strict JSON, do NOT invent fake items
        }

        const saved = parsedItems.length > 0 ? identity.appendFeedItems(parsedItems, scope) : [];
        sendJson(res, 200, {
          generated: saved.length,
          items: saved,
          allItems: identity.listFeedItems(scope),
          reason: saved.length === 0 ? 'no_verified_sourced_items' : undefined,
        });
        return;
      }

      // POST /v1/agent/feed/:id/like
      const feedLikeMatch = pathname.match(/^\/v1\/agent\/feed\/([^/]+)\/like$/);
      if (req.method === 'POST' && feedLikeMatch) {
        const body = await readJsonBody<{ orgId?: string; spaceId?: string; actorId?: string }>(req);
        const updated = identity.toggleFeedLike(decodeURIComponent(feedLikeMatch[1]), queryScope(body));
        if (!updated) {
          sendJson(res, 404, { error: 'Feed item not found' });
          return;
        }
        sendJson(res, 200, updated);
        return;
      }

      // POST /v1/agent/feed/:id/feedback
      const feedFbMatch = pathname.match(/^\/v1\/agent\/feed\/([^/]+)\/feedback$/);
      if (req.method === 'POST' && feedFbMatch) {
        const body = await readJsonBody<{
          feedback: 'more_like_this' | 'not_interested';
          orgId?: string;
          spaceId?: string;
          actorId?: string;
        }>(req);
        const updated = identity.setFeedFeedback(
          decodeURIComponent(feedFbMatch[1]),
          body.feedback,
          queryScope(body)
        );
        if (!updated) {
          sendJson(res, 404, { error: 'Feed item not found' });
          return;
        }
        sendJson(res, 200, updated);
        return;
      }

      // POST /v1/agent/feed/:id/adopt — record user-confirmed draft/adoption state (NEVER auto-executes)
      const feedAdoptMatch = pathname.match(/^\/v1\/agent\/feed\/([^/]+)\/adopt$/);
      if (req.method === 'POST' && feedAdoptMatch) {
        const body = await readJsonBody<{
          adoptionState: 'none' | 'drafted' | 'adopted';
          adoptedRunId?: string;
          orgId?: string;
          spaceId?: string;
          actorId?: string;
        }>(req);
        const updated = identity.setFeedAdoption(
          decodeURIComponent(feedAdoptMatch[1]),
          body.adoptionState ?? 'drafted',
          body.adoptedRunId,
          queryScope(body)
        );
        if (!updated) {
          sendJson(res, 404, { error: 'Feed item not found' });
          return;
        }
        sendJson(res, 200, updated);
        return;
      }

      // GET/POST /v1/agent/goals — list or create Goals
      if (pathname === '/v1/agent/goals') {
        if (req.method === 'GET') {
          sendJson(res, 200, { goals: identity.listGoals(queryScope()) });
          return;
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
            return;
          }
          sendJson(res, 200, identity.createGoal(body));
          return;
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
          return;
        }
        const updated = identity.addGoalDiscussion(id, body.actorId || 'user', body.text, queryScope(body));
        if (!updated) {
          sendJson(res, 404, { error: 'Goal not found' });
          return;
        }
        sendJson(res, 200, updated);
        return;
      }

      // PATCH /v1/agent/goals/:id — update Goal fields/subGoals/linkedRuns/linkedDocs/status
      const goalPatchMatch = pathname.match(/^\/v1\/agent\/goals\/([^/]+)$/);
      if (req.method === 'PATCH' && goalPatchMatch) {
        const id = decodeURIComponent(goalPatchMatch[1]);
        const body = await readJsonBody<Record<string, unknown>>(req);
        const scope = queryScope({
          orgId: typeof body.orgId === 'string' ? body.orgId : undefined,
          spaceId: typeof body.spaceId === 'string' ? body.spaceId : undefined,
        });
        const updated = identity.updateGoal(id, body, scope);
        if (!updated) {
          sendJson(res, 404, { error: 'Goal not found' });
          return;
        }
        sendJson(res, 200, updated);
        return;
      }

      // PUT /v1/agent/memory — save personal memory (scoped per orgId+actorId, or legacy MEMORY.md when unscoped)
      if (req.method === 'PUT' && pathname === '/v1/agent/memory') {
        const body = await readJsonBody<{ content: string; orgId?: string; spaceId?: string; actorId?: string }>(req);
        sendJson(res, 200, identity.setMemory(body.content ?? '', queryScope(body)));
        return;
      }

      // POST /v1/agent/scheduled-tasks/:id/toggle — enable/disable a scheduled task
      const schToggleMatch = pathname.match(/^\/v1\/agent\/scheduled-tasks\/([^/]+)\/toggle$/);
      if (req.method === 'POST' && schToggleMatch) {
        const id = decodeURIComponent(schToggleMatch[1]);
        const body = await readJsonBody<{ enabled?: boolean }>(req);
        const updated = identity.toggleScheduledTask(id, body.enabled);
        if (!updated) {
          sendJson(res, 404, { error: 'Scheduled task not found' });
          return;
        }
        sendJson(res, 200, updated);
        return;
      }

      // POST /v1/agent/scheduled-tasks/:id/run — trigger a scheduled task immediately as a Side chat
      const schRunMatch = pathname.match(/^\/v1\/agent\/scheduled-tasks\/([^/]+)\/run$/);
      if (req.method === 'POST' && schRunMatch) {
        const id = decodeURIComponent(schRunMatch[1]);
        const prof = identity.getProfile();
        const task = prof.scheduledTasks.find((t) => t.id === id);
        if (!task) {
          sendJson(res, 404, { error: 'Scheduled task not found' });
          return;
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
        return;
      }

      // POST /v1/agent/inbox/:id/read — mark inbound email as read
      const inboxReadMatch = pathname.match(/^\/v1\/agent\/inbox\/([^/]+)\/read$/);
      if (req.method === 'POST' && inboxReadMatch) {
        const id = decodeURIComponent(inboxReadMatch[1]);
        const updated = identity.markInboxRead(id);
        if (!updated) {
          sendJson(res, 404, { error: 'Inbox message not found' });
          return;
        }
        sendJson(res, 200, updated);
        return;
      }

      // PATCH/DELETE /v1/superagent/tickets/:ticketId — rename or remove a Side chat
      const ticketMutateMatch = pathname.match(/^\/v1\/superagent\/tickets\/([^/]+)$/);
      if ((req.method === 'PATCH' || req.method === 'DELETE') && ticketMutateMatch) {
        const ticketId = decodeURIComponent(ticketMutateMatch[1]);
        if (req.method === 'PATCH') {
          const body = await readJsonBody<{ title: string }>(req);
          const updated = superagent.renameTicket(ticketId, body.title ?? '');
          if (!updated) {
            sendJson(res, 404, { error: 'Ticket not found or invalid title' });
            return;
          }
          sendJson(res, 200, updated);
          return;
        }
        const deleted = superagent.deleteTicket(ticketId);
        if (!deleted) {
          sendJson(res, 400, { error: 'Cannot delete Main chat or unknown ticket' });
          return;
        }
        sendJson(res, 200, { deleted: true, id: ticketId });
        return;
      }

      // POST /v1/superagent/main-chat — ensure Main chat exists for space
      if (req.method === 'POST' && pathname === '/v1/superagent/main-chat') {
        const body = await readJsonBody<{ spaceId?: string; actorId?: string }>(req);
        const mainTicket = superagent.ensureMainChat(body.spaceId || 'local', body.actorId || 'owner');
        sendJson(res, 200, mainTicket);
        return;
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
        return;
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
        return;
      }

      // GET /v1/superagent/tickets
      if (req.method === 'GET' && pathname === '/v1/superagent/tickets') {
        const spaceId = url.searchParams.get('spaceId') || undefined;
        sendJson(res, 200, { tickets: superagent.listTickets(spaceId) });
        return;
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
          return;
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
          return;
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
          return;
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
        return;
      }

      // GET /v1/superagent/tickets/:ticketId
      const ticketDetailMatch = pathname.match(/^\/v1\/superagent\/tickets\/([^/]+)$/);
      if (req.method === 'GET' && ticketDetailMatch) {
        const ticketId = decodeURIComponent(ticketDetailMatch[1]);
        const ticket = superagent.getTicket(ticketId);
        if (!ticket) {
          sendJson(res, 404, { error: 'Ticket not found' });
          return;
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
          return;
        }
        sendJson(res, 200, ticket);
        return;
      }

      // POST /v1/superagent/tickets/:ticketId/reply — subscribed thread follow-up (reserved human slot, bypasses Router)
      const ticketReplyMatch = pathname.match(/^\/v1\/superagent\/tickets\/([^/]+)\/reply$/);
      if (req.method === 'POST' && ticketReplyMatch) {
        const ticketId = decodeURIComponent(ticketReplyMatch[1]);
        const ticket = superagent.getTicket(ticketId);
        if (!ticket) {
          sendJson(res, 404, { error: 'Ticket not found' });
          return;
        }
        const body = await readJsonBody<{
          actorId?: string;
          message: string;
          docs?: AuthorizedDocInput[];
        }>(req);
        if (!body.message?.trim()) {
          sendJson(res, 400, { error: 'message is required' });
          return;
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
        return;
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
            return;
          }
          throw err;
        }
        return;
      }

      // POST /v1/superagent/tickets/:ticketId/stop — human stop -> cancels worker & withdraws Mandate
      const ticketStopMatch = pathname.match(/^\/v1\/superagent\/tickets\/([^/]+)\/stop$/);
      if (req.method === 'POST' && ticketStopMatch) {
        const ticketId = decodeURIComponent(ticketStopMatch[1]);
        const ticket = superagent.getTicket(ticketId);
        if (!ticket) {
          sendJson(res, 404, { error: 'Ticket not found' });
          return;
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
        return;
      }

      // POST /v1/runs/start — Muse-style Super Agent Mission Launcher
      if (req.method === 'POST' && pathname === '/v1/runs/start') {
        const body = await readJsonBody<SuperAgentRunRequest>(req);
        if (!body.prompt?.trim()) {
          sendJson(res, 400, { error: 'prompt is required' });
          return;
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
        return;
      }

      // POST /v1/sessions/ask
      if (req.method === 'POST' && pathname === '/v1/sessions/ask') {
        const body = await readJsonBody<AskSessionRequest>(req);
        if (!body.question?.trim()) {
          sendJson(res, 400, { error: 'question is required' });
          return;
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
        return;
      }

      // POST /v1/tasks/:workId/:taskId/execute
      const taskMatch = pathname.match(/^\/v1\/tasks\/([^/]+)\/([^/]+)\/execute$/);
      if (req.method === 'POST' && taskMatch) {
        const workId = decodeURIComponent(taskMatch[1]);
        const taskId = decodeURIComponent(taskMatch[2]);
        const body = await readJsonBody<ExecuteTaskRequest>(req);
        if (!body.argoSessionId) {
          sendJson(res, 400, { error: 'argoSessionId is required' });
          return;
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
        return;
      }

      // GET /v1/runs/:runId/events (SSE)
      const eventsMatch = pathname.match(/^\/v1\/runs\/([^/]+)\/events$/);
      if (req.method === 'GET' && eventsMatch) {
        const runId = decodeURIComponent(eventsMatch[1]);
        const run = runsById.get(runId);
        if (!run) {
          sendJson(res, 404, { error: `Unknown runId: ${runId}` });
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'Access-Control-Allow-Origin': '*',
        });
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
          return;
        }
        run.subscribers.add(res);
        req.on('close', () => {
          run.subscribers.delete(res);
        });
        return;
      }

      // POST /v1/runs/:runId/cancel
      const cancelMatch = pathname.match(/^\/v1\/runs\/([^/]+)\/cancel$/);
      if (req.method === 'POST' && cancelMatch) {
        const runId = decodeURIComponent(cancelMatch[1]);
        const run = runsById.get(runId);
        if (!run) {
          sendJson(res, 404, { error: `Unknown runId: ${runId}` });
          return;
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
        return;
      }

      // GET /v1/sessions/:argoSessionId/files — list workspace files/artifacts
      const filesListMatch = pathname.match(/^\/v1\/sessions\/([^/]+)\/files$/);
      if (req.method === 'GET' && filesListMatch) {
        const argoSessionId = decodeURIComponent(filesListMatch[1]);
        const rec = store.get(argoSessionId);
        if (!rec) {
          sendJson(res, 404, { error: 'Session not found' });
          return;
        }
        sendJson(res, 200, {
          argoSessionId,
          workspacePath: rec.workspacePath,
          artifacts: materializer.listArtifacts(rec.workspacePath),
        });
        return;
      }

      // GET/PUT /v1/sessions/:argoSessionId/files/content?path=... — read or save artifact content
      const fileContentMatch = pathname.match(/^\/v1\/sessions\/([^/]+)\/files\/content$/);
      if ((req.method === 'GET' || req.method === 'PUT') && fileContentMatch) {
        const argoSessionId = decodeURIComponent(fileContentMatch[1]);
        const relPath = url.searchParams.get('path') || '';
        const rec = store.get(argoSessionId);
        if (!rec) {
          sendJson(res, 404, { error: 'Session not found' });
          return;
        }
        if (!relPath) {
          sendJson(res, 400, { error: 'path query parameter is required' });
          return;
        }
        if (req.method === 'PUT') {
          const body = await readJsonBody<{
            content: string;
            expectedEtag?: string;
            sourceTruncated?: boolean;
          }>(req);
          try {
            const saved = materializer.writeArtifactChecked(rec.workspacePath, relPath, body.content ?? '', {
              expectedEtag: body.expectedEtag,
              sourceTruncated: body.sourceTruncated,
            });
            const ticket = superagent.findTicketBySessionId(argoSessionId);
            if (ticket) {
              ticket.artifacts = materializer.listArtifacts(rec.workspacePath);
              superagent.upsertTicket(ticket);
            }
            sendJson(res, 200, saved);
          } catch (err) {
            if (err instanceof ArgoRpcDomainError) {
              const status =
                err.code === ARGO_RPC_ERROR_CODES.ETAG_MISMATCH
                  ? 409
                  : err.code === ARGO_RPC_ERROR_CODES.TRUNCATED_WRITE_FORBIDDEN
                    ? 422
                    : 400;
              sendJson(res, status, { error: err.message, code: err.code });
              return;
            }
            throw err;
          }
          return;
        }
        const file = materializer.readArtifact(rec.workspacePath, relPath);
        sendJson(res, 200, file);
        return;
      }

      // POST /v1/sessions/:argoSessionId/close
      const closeMatch = pathname.match(/^\/v1\/sessions\/([^/]+)\/close$/);
      if (req.method === 'POST' && closeMatch) {
        const argoSessionId = decodeURIComponent(closeMatch[1]);
        const entry = liveByArgoId.get(argoSessionId);
        if (entry) {
          liveByArgoId.delete(argoSessionId);
          liveByDshId.delete(entry.dshSessionId);
          await entry.handle.dispose();
        }
        sendJson(res, 200, { argoSessionId, closed: Boolean(entry) });
        return;
      }

      // POST /v1/sessions/:argoSessionId/reconcile
      const reconcileMatch = pathname.match(/^\/v1\/sessions\/([^/]+)\/reconcile$/);
      if (req.method === 'POST' && reconcileMatch) {
        const argoSessionId = decodeURIComponent(reconcileMatch[1]);
        sendJson(res, 200, reconcileSession(argoSessionId));
        return;
      }

      // GET /v1/sessions/:argoSessionId
      const sessionMatch = pathname.match(/^\/v1\/sessions\/([^/]+)$/);
      if (req.method === 'GET' && sessionMatch) {
        const argoSessionId = decodeURIComponent(sessionMatch[1]);
        const rec = store.get(argoSessionId);
        if (!rec) {
          sendJson(res, 404, { error: 'Session not bound to DSH yet' });
          return;
        }
        sendJson(res, 200, rec);
        return;
      }

      // GET /v1/audit
      if (req.method === 'GET' && pathname === '/v1/audit') {
        sendJson(res, 200, { entries: store.recentAudit(50) });
        return;
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      if (err instanceof ArgoRpcDomainError) {
        const status =
          err.code === ARGO_RPC_ERROR_CODES.CONFIG_INVALID ||
          err.code === ARGO_RPC_ERROR_CODES.INVALID_PARAMS
            ? 400
            : err.code === ARGO_RPC_ERROR_CODES.NOT_FOUND ||
                err.code === ARGO_RPC_ERROR_CODES.WORKER_NOT_FOUND
              ? 404
              : 409;
        sendJson(res, status, { code: err.code, error: err.message, data: err.data });
        return;
      }
      const code = (err as NodeJS.ErrnoException)?.code;
      const message = err instanceof Error ? err.message : String(err);
      if (
        code === 'SESSION_BUSY' ||
        code === 'CONTEXT_ISOLATION_REQUIRED' ||
        code === 'WORKSPACE_MISSING'
      ) {
        sendJson(res, 409, { code, error: message });
        return;
      }
      sendJson(res, 500, { error: message });
    }
  };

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
      dshVersion: '0.3.0-rc.4',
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
