/**
 * Embedded Argo Runtime (`@futurefantasy/argo-host-embedded`, Route A).
 *
 * Runs with ZERO Node.js imports inside:
 * - iOS `0x0 Headless WKWebView` (`WKScriptMessageHandlerWithReply` + `URLSession` fetch bridge)
 * - Android `Headless WebView` (`WebMessagePort` + `OkHttp` fetch bridge)
 * - Web `Dedicated Web Worker` (`MessagePort` + OPFS)
 *
 * Exposes the exact same `Argo Protocol` (`argo-rpc`) JSON-RPC 2.0 interface,
 * BYOK `apiKey` + `baseUrl` configuration, ETag-guarded isolated workspaces, and
 * Super-Agent + Worker Pool orchestration as `@futurefantasy/argo-host-node`.
 */

import {
  ARGO_PROTOCOL_VERSION,
  ARGO_RPC_ERROR_CODES,
  ARGO_RUNTIME_PLUGIN_NAME,
  ArgoRpcDomainError,
  type ArgoCapability,
  type ArgoRpcResponse,
  type ArgoStreamEvent,
  type HostAdapter,
  type HostFetch,
  type HostFsAdapter,
  type HostKvAdapter,
  type HostSecretAdapter,
  type McpServerDescriptor,
  type MobileDeliveryView,
  type PluginDescriptor,
  type PoolDispatchParams,
  type PoolWorkerNode,
  type WorkspaceFileEntry,
  type WorkspaceReadResult,
  type WorkspaceWriteParams,
} from '../protocol.js';
import { humanizeToolCall, type HumanizedStep } from '../humanizer.js';
import { ArgoProviderConfigStore } from '../kernel/config.js';
import { classifyRunError, redactSecrets } from '../kernel/runErrors.js';
import { runLlmTurn, type LlmMessage } from '../kernel/llmClient.js';
import {
  POOL_TOOL_DEFINITIONS,
  WorkerPoolManager,
  buildSupervisorPoolPrompt,
  type PoolToolDefinition,
} from '../kernel/pool.js';
import {
  ArgoProtocolRouter,
  computeContentEtag,
  type ArgoEventListener,
} from '../kernel/router.js';
import { projectWorkerDelivery, selectDeliverable } from './mobileDelivery.js';

const MAX_PREVIEW_BYTES = 256 * 1024;
const MAX_TOOL_LOOPS = 8;

const WORKER_TOOL_DEFINITIONS: PoolToolDefinition[] = [
  {
    name: 'workspace_list',
    description: 'List files inside this worker isolated workspace.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'workspace_read',
    description: 'Read a text file inside this worker isolated workspace.',
    inputSchema: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Relative path inside workspace.' } },
      required: ['path'],
    },
  },
  {
    name: 'workspace_write',
    description: 'Write a deliverable text file inside output/ of this worker workspace.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative path (e.g. output/report.md).' },
        content: { type: 'string', description: 'Full file contents.' },
      },
      required: ['path', 'content'],
    },
  },
];

function joinPath(base: string, rel: string): string {
  const cleanBase = base.replace(/\/+$/u, '');
  const cleanRel = rel.replace(/^\/+/u, '').replace(/\\/g, '/');
  if (!cleanRel || cleanRel.includes('..')) {
    throw new ArgoRpcDomainError(
      ARGO_RPC_ERROR_CODES.INVALID_PARAMS,
      `Path escapes workspace boundary: ${rel}`
    );
  }
  return `${cleanBase}/${cleanRel}`;
}

function makeId(prefix: string): string {
  const raw =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 10)}`;
  return `${prefix}-${raw.slice(0, 8)}`;
}

export interface EmbeddedArgoRuntime {
  handleRpc(request: unknown): Promise<ArgoRpcResponse>;
  subscribeEvents(listener: ArgoEventListener, fromSeq?: number): () => void;
  eventsSince(fromSeq?: number): ArgoStreamEvent[];
  readonly router: ArgoProtocolRouter;
  readonly pool: WorkerPoolManager;
  readonly configStore: ArgoProviderConfigStore;
}

export interface EmbeddedRuntimeOptions {
  maxWorkers?: number;
  maxToolLoops?: number;
  dshVersion?: string;
}

export function createEmbeddedArgoRuntime(
  adapter: HostAdapter,
  options: EmbeddedRuntimeOptions = {}
): EmbeddedArgoRuntime {
  const kernelFetch: HostFetch = (url, init) => adapter.fetch(url, init, { caller: 'kernel' });
  const maxToolLoops = Math.max(1, options.maxToolLoops ?? MAX_TOOL_LOOPS);
  const configStore = new ArgoProviderConfigStore({
    kv: adapter.kv,
    secrets: adapter.secrets,
    env: adapter.env,
  });

  const sessionWorkspaces = new Map<string, string>();
  const workspaceFilesIndex = new Map<string, Set<string>>();
  const sessionMessages = new Map<string, LlmMessage[]>();
  const sessionAbort = new Map<string, AbortController>();
  const workerRunResults = new Map<string, string>();
  const workerSteps = new Map<string, HumanizedStep[]>();
  const auditEntries: Array<Record<string, unknown>> = [];

  let router!: ArgoProtocolRouter;

  function pushAudit(event: string, detail: string, workerId?: string): void {
    auditEntries.unshift({
      id: makeId('aud'),
      timestamp: new Date().toISOString(),
      event,
      detail,
      workerId,
    });
    if (auditEntries.length > 200) auditEntries.length = 200;
  }

  function ensureWorkspace(spaceId: string, argoSessionId: string): string {
    const existing = sessionWorkspaces.get(argoSessionId);
    if (existing) return existing;
    const ws = `${adapter.dataDir.replace(/\/+$/u, '')}/workspaces/${spaceId}/${argoSessionId}`;
    sessionWorkspaces.set(argoSessionId, ws);
    if (!workspaceFilesIndex.has(argoSessionId)) {
      workspaceFilesIndex.set(argoSessionId, new Set());
    }
    return ws;
  }

  async function writeWorkspaceFile(
    argoSessionId: string,
    relPath: string,
    content: string,
    opts?: { expectedEtag?: string; sourceTruncated?: boolean }
  ): Promise<WorkspaceReadResult> {
    if (opts?.sourceTruncated === true) {
      throw new ArgoRpcDomainError(
        ARGO_RPC_ERROR_CODES.TRUNCATED_WRITE_FORBIDDEN,
        'Cannot overwrite a file using truncated preview content'
      );
    }
    const ws = sessionWorkspaces.get(argoSessionId);
    if (!ws) {
      throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.WORKSPACE_MISSING, 'Workspace not found');
    }
    const abs = joinPath(ws, relPath);
    if (opts?.expectedEtag && (await adapter.fs.exists(abs))) {
      const existing = await adapter.fs.readText(abs);
      const currentEtag = computeContentEtag(existing);
      if (currentEtag !== opts.expectedEtag) {
        throw new ArgoRpcDomainError(
          ARGO_RPC_ERROR_CODES.ETAG_MISMATCH,
          `ETag mismatch for ${relPath}`,
          { expectedEtag: opts.expectedEtag, currentEtag }
        );
      }
    }
    const cleanRel = relPath.replace(/^\/+/u, '').replace(/\\/g, '/');
    const parentIdx = cleanRel.lastIndexOf('/');
    if (parentIdx > 0) {
      await adapter.fs.mkdir(`${ws}/${cleanRel.slice(0, parentIdx)}`);
    } else {
      await adapter.fs.mkdir(ws);
    }
    await adapter.fs.writeText(abs, content);
    const set = workspaceFilesIndex.get(argoSessionId) ?? new Set<string>();
    set.add(cleanRel);
    workspaceFilesIndex.set(argoSessionId, set);
    return {
      path: cleanRel,
      content,
      etag: computeContentEtag(content),
      sizeBytes: content.length,
      truncated: false,
    };
  }

  async function readWorkspaceFile(
    argoSessionId: string,
    relPath: string
  ): Promise<WorkspaceReadResult> {
    const ws = sessionWorkspaces.get(argoSessionId);
    if (!ws) {
      throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.WORKSPACE_MISSING, 'Workspace not found');
    }
    const cleanRel = relPath.replace(/^\/+/u, '').replace(/\\/g, '/');
    const abs = joinPath(ws, cleanRel);
    if (!(await adapter.fs.exists(abs))) {
      throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.NOT_FOUND, `File not found: ${cleanRel}`);
    }
    const full = await adapter.fs.readText(abs);
    const truncated = full.length > MAX_PREVIEW_BYTES;
    return {
      path: cleanRel,
      content: truncated ? full.slice(0, MAX_PREVIEW_BYTES) : full,
      etag: computeContentEtag(full),
      sizeBytes: full.length,
      truncated,
    };
  }

  async function listWorkspaceFiles(argoSessionId: string): Promise<WorkspaceFileEntry[]> {
    const files = Array.from(workspaceFilesIndex.get(argoSessionId) ?? []);
    const ws = sessionWorkspaces.get(argoSessionId);
    const entries: WorkspaceFileEntry[] = [];
    for (const rel of files) {
      const name = rel.split('/').pop() ?? rel;
      const dot = name.lastIndexOf('.');
      const ext = dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
      let sizeBytes = 0;
      if (ws && (await adapter.fs.exists(joinPath(ws, rel)))) {
        const text = await adapter.fs.readText(joinPath(ws, rel));
        sizeBytes = text.length;
      }
      entries.push({
        path: rel,
        name,
        sizeBytes,
        ext,
        isOutput: rel.startsWith('output/'),
        updatedAt: new Date().toISOString(),
      });
    }
    return entries;
  }

  async function executeWorkerTurn(
    worker: PoolWorkerNode,
    userPrompt: string,
    docs?: PoolDispatchParams['docs']
  ): Promise<void> {
    const runId = makeId('run');
    const traceId = makeId('trc');
    const ws = ensureWorkspace(worker.spaceId, worker.argoSessionId);
    await adapter.fs.mkdir(ws);

    if (docs && docs.length > 0) {
      for (const doc of docs) {
        const safeName = doc.name.replace(/[^a-zA-Z0-9._\u4e00-\u9fa5-]/g, '_');
        await writeWorkspaceFile(worker.argoSessionId, `docs/${doc.id}-${safeName}.md`, doc.body);
      }
    }

    const abort = new AbortController();
    sessionAbort.set(worker.argoSessionId, abort);

    pool.updateStatus(worker.id, {
      status: 'working',
      activeRunId: runId,
      workspacePath: ws,
      currentStepLabel: worker.role === 'supervisor' ? '正在协调任务池…' : '正在分析任务…',
      errorDetail: undefined,
      errorCode: undefined,
    });
    router.emit('status', { status: 'working', role: worker.role }, { runId, traceId, workerId: worker.id, argoSessionId: worker.argoSessionId });

    try {
      const credentials = await configStore.resolve();
      if (!credentials.configured) {
        throw new Error('MISSING_CREDENTIAL: Configure apiKey and baseUrl first');
      }

      const history = sessionMessages.get(worker.argoSessionId) ?? [];
      if (history.length === 0) {
        history.push({
          role: 'system',
          content:
            worker.role === 'supervisor'
              ? buildSupervisorPoolPrompt(pool.snapshot(worker.spaceId))
              : 'You are an isolated Argo worker node. Complete the assigned task cleanly using workspace_list, workspace_read, and workspace_write (saving deliverables into output/).',
        });
      } else if (worker.role === 'supervisor') {
        history[0] = { role: 'system', content: buildSupervisorPoolPrompt(pool.snapshot(worker.spaceId)) };
      }
      history.push({ role: 'user', content: userPrompt });
      sessionMessages.set(worker.argoSessionId, history);

      const tools = worker.role === 'supervisor' ? POOL_TOOL_DEFINITIONS : WORKER_TOOL_DEFINITIONS;
      let finalText = '';

      for (let step = 0; step < maxToolLoops; step++) {
        if (abort.signal.aborted) {
          throw new Error('ABORTED');
        }
        const turn = await runLlmTurn({
          credentials,
          messages: history,
          tools,
          modelOverride: worker.modelLabel,
          signal: abort.signal,
          fetchImpl: kernelFetch,
          onTextDelta: (delta) => {
            router.emit(
              'text_delta',
              { delta },
              { runId, traceId, workerId: worker.id, argoSessionId: worker.argoSessionId }
            );
          },
        });

        history.push({
          role: 'assistant',
          content: turn.text,
          toolCalls: turn.toolCalls.length > 0 ? turn.toolCalls : undefined,
        });
        if (turn.text) finalText = turn.text;

        if (turn.toolCalls.length === 0) break;

        for (const tc of turn.toolCalls) {
          router.emit(
            'step_card',
            { id: tc.id, name: tc.name, status: 'in_progress' },
            { runId, traceId, workerId: worker.id, argoSessionId: worker.argoSessionId }
          );
          let toolResult = '';
          try {
            if (worker.role === 'supervisor') {
              toolResult = await handleSupervisorTool(worker, tc.name, tc.arguments);
            } else {
              toolResult = await handleWorkerTool(worker.argoSessionId, tc.name, tc.arguments);
            }
            workerSteps.set(worker.id, [...(workerSteps.get(worker.id) ?? []), humanizeToolCall(tc.name, tc.arguments)]);
            router.emit(
              'step_card',
              { id: tc.id, name: tc.name, status: 'completed' },
              { runId, traceId, workerId: worker.id, argoSessionId: worker.argoSessionId }
            );
          } catch (toolErr) {
            const msg = toolErr instanceof Error ? toolErr.message : String(toolErr);
            toolResult = JSON.stringify({ error: msg });
            router.emit(
              'step_card',
              { id: tc.id, name: tc.name, status: 'denied', errorMessage: msg },
              { runId, traceId, workerId: worker.id, argoSessionId: worker.argoSessionId }
            );
          }
          history.push({
            role: 'tool',
            toolCallId: tc.id,
            name: tc.name,
            content: toolResult,
          });
        }
      }

      const artifacts = await listWorkspaceFiles(worker.argoSessionId);
      workerRunResults.set(worker.id, finalText);
      pool.updateStatus(worker.id, {
        status: worker.role === 'supervisor' ? 'idle' : 'awaiting_review',
        activeRunId: undefined,
        artifactCount: artifacts.length,
        currentStepLabel: worker.role === 'supervisor' ? '待命中' : '等待验收',
      });
      router.emit(
        'artifacts_update',
        { artifacts },
        { runId, traceId, workerId: worker.id, argoSessionId: worker.argoSessionId }
      );
      router.emit(
        'completed',
        { text: finalText, artifacts },
        { runId, traceId, workerId: worker.id, argoSessionId: worker.argoSessionId }
      );
      pushAudit('run.completed', `worker=${worker.id} artifacts=${artifacts.length}`, worker.id);
    } catch (err) {
      if (abort.signal.aborted) {
        pool.updateStatus(worker.id, { status: 'stopped', activeRunId: undefined });
        router.emit(
          'stopped',
          { reason: 'Stopped by user' },
          { runId, traceId, workerId: worker.id, argoSessionId: worker.argoSessionId }
        );
        pushAudit('run.stopped', `worker=${worker.id}`, worker.id);
      } else {
        // Same stable `errorCode` as the node host; the saved key never reaches projected text.
        const failure = classifyRunError(err);
        const used = await configStore.resolve().catch(() => null);
        const msg = redactSecrets(failure.detail, [used?.apiKey ?? '']);
        pool.updateStatus(worker.id, {
          status: 'blocked',
          activeRunId: undefined,
          errorDetail: msg,
          errorCode: failure.code,
        });
        router.emit(
          'failed',
          { error: msg, errorCode: failure.code },
          { runId, traceId, workerId: worker.id, argoSessionId: worker.argoSessionId }
        );
        pushAudit('run.failed', `worker=${worker.id} error=${msg}`, worker.id);
      }
    } finally {
      sessionAbort.delete(worker.argoSessionId);
    }
  }

  async function handleSupervisorTool(
    supervisor: PoolWorkerNode,
    name: string,
    args: Record<string, unknown>
  ): Promise<string> {
    switch (name) {
      case 'pool_dispatch': {
        const dispatched = await pool.dispatch({
          spaceId: supervisor.spaceId,
          actorId: supervisor.actorId,
          title: String(args.title ?? 'Subtask'),
          prompt: String(args.prompt ?? ''),
          parentWorkerId: supervisor.id,
          model: typeof args.model === 'string' ? args.model : undefined,
        });
        return JSON.stringify(dispatched);
      }
      case 'pool_list_workers':
        return JSON.stringify(pool.snapshot(typeof args.spaceId === 'string' ? args.spaceId : supervisor.spaceId));
      case 'pool_inspect_worker': {
        const id = String(args.workerId ?? '');
        const node = pool.get(id);
        if (!node) return JSON.stringify({ error: `Unknown workerId: ${id}` });
        const artifacts = await listWorkspaceFiles(node.argoSessionId);
        return JSON.stringify({
          worker: node,
          latestResponse: workerRunResults.get(id) ?? '',
          artifacts,
        });
      }
      case 'pool_send_worker': {
        const id = String(args.workerId ?? '');
        const node = pool.get(id);
        if (!node) return JSON.stringify({ error: `Unknown workerId: ${id}` });
        await executeWorkerTurn(node, String(args.message ?? ''));
        return JSON.stringify({ ok: true, worker: pool.get(id) });
      }
      case 'pool_stop_worker': {
        const stopped = await pool.stop(String(args.workerId ?? ''), String(args.reason ?? 'Stopped by supervisor'));
        return JSON.stringify(stopped);
      }
      default:
        return JSON.stringify({ error: `Unknown supervisor tool: ${name}` });
    }
  }

  async function handleWorkerTool(
    argoSessionId: string,
    name: string,
    args: Record<string, unknown>
  ): Promise<string> {
    switch (name) {
      case 'workspace_list':
        return JSON.stringify(await listWorkspaceFiles(argoSessionId));
      case 'workspace_read':
        return JSON.stringify(await readWorkspaceFile(argoSessionId, String(args.path ?? '')));
      case 'workspace_write':
        return JSON.stringify(
          await writeWorkspaceFile(
            argoSessionId,
            String(args.path ?? 'output/note.md'),
            String(args.content ?? '')
          )
        );
      default:
        return JSON.stringify({ error: `Unknown worker tool: ${name}` });
    }
  }

  function requireTicket(ticketId: string): PoolWorkerNode {
    const node = pool.findByTicketId(ticketId);
    if (!node || node.role !== 'worker') {
      throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.NOT_FOUND, `Unknown ticketId: ${ticketId}`);
    }
    return node;
  }

  /** Project one worker node as the phone-facing delivery view, reading its first deliverable. */
  async function projectTicket(
    node: PoolWorkerNode,
    language: 'zh' | 'en'
  ): Promise<MobileDeliveryView> {
    let deliverable: { entry: WorkspaceFileEntry; body: string } | undefined;
    const entry = selectDeliverable(node.status, await listWorkspaceFiles(node.argoSessionId));
    if (entry) {
      deliverable = {
        entry,
        body: (await readWorkspaceFile(node.argoSessionId, entry.path)).content,
      };
    }
    return projectWorkerDelivery({
      node,
      responseText: workerRunResults.get(node.id) ?? '',
      steps: workerSteps.get(node.id) ?? [],
      language,
      deliverable,
    });
  }

  const pool = new WorkerPoolManager({
    maxWorkers: options.maxWorkers ?? 3,
    onStartWorker: async (worker, params) => {
      pushAudit('pool.dispatch', `worker=${worker.id} title=${worker.title}`, worker.id);
      await executeWorkerTurn(worker, params.prompt, params.docs);
    },
    onStopWorker: (worker) => {
      sessionAbort.get(worker.argoSessionId)?.abort();
    },
    onChange: (snapshot, changed) => {
      if (router) {
        router.emit('pool_update', { pool: snapshot, worker: changed }, { workerId: changed?.id, argoSessionId: changed?.argoSessionId });
      }
    },
  });

  const capabilities: ArgoCapability[] = Array.from(
    new Set<ArgoCapability>([
      ...adapter.capabilities,
      'worker_pool',
      'byok.config',
      'fs.workspace',
      'runtime.upgrade',
      'plugin.skill',
      'plugin.js',
      'mcp.http',
    ])
  );

  const pluginsDir = (adapter.pluginsDir ?? `${adapter.dataDir.replace(/\/+$/u, '')}/plugins`).replace(/\/+$/u, '');
  const KV_PLUGINS = 'argo.plugins.registry';
  const KV_MCP = 'argo.mcp.registry';

  async function loadPlugins(): Promise<PluginDescriptor[]> {
    const raw = await adapter.kv.get(KV_PLUGINS);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as PluginDescriptor[]) : [];
    } catch {
      return [];
    }
  }

  async function savePlugins(list: PluginDescriptor[]): Promise<void> {
    await adapter.kv.set(KV_PLUGINS, JSON.stringify(list));
  }

  async function loadMcpServers(): Promise<McpServerDescriptor[]> {
    const raw = await adapter.kv.get(KV_MCP);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as McpServerDescriptor[]) : [];
    } catch {
      return [];
    }
  }

  async function saveMcpServers(list: McpServerDescriptor[]): Promise<void> {
    await adapter.kv.set(KV_MCP, JSON.stringify(list));
  }

  router = new ArgoProtocolRouter({
    handshake: async () => {
      const provider = await configStore.getView();
      return {
        protocolVersion: ARGO_PROTOCOL_VERSION,
        pluginName: ARGO_RUNTIME_PLUGIN_NAME,
        dshVersion: options.dshVersion ?? '0.3.0-rc.4',
        hostProfile: adapter.profile,
        runtimeMode: 'superagent',
        capabilities,
        provider,
        pool: pool.snapshot(),
        latestSeq: router.latestSeq,
      };
    },
    health: async () => {
      const provider = await configStore.getView();
      const snapshot = pool.snapshot();
      return {
        ok: true,
        protocolVersion: ARGO_PROTOCOL_VERSION,
        hostProfile: adapter.profile,
        runtimeVersion: adapter.runtimeVersion ?? '0.2.2',
        bundleSource: adapter.bundleSource ?? 'bundled',
        dshVersion: options.dshVersion ?? '0.3.0-rc.4',
        providerConfigured: provider.configured,
        defaultModel: provider.model,
        capabilities,
        workerPool: {
          active: snapshot.activeCount,
          max: snapshot.maxWorkers,
          queued: snapshot.queuedCount,
          attention: snapshot.attentionCount,
        },
      };
    },
    runtimeVersion: async () => ({
      runtimeVersion: adapter.runtimeVersion ?? '0.2.2',
      dshVersion: options.dshVersion ?? '0.3.0-rc.4',
      protocolVersion: ARGO_PROTOCOL_VERSION,
      hostProfile: adapter.profile,
      bundleSource: adapter.bundleSource ?? 'bundled',
      activeSha256: adapter.activeSha256,
      capabilities,
    }),
    runtimeUpgradeCheck: async (params) => ({
      supported: capabilities.includes('runtime.upgrade'),
      currentVersion: adapter.runtimeVersion ?? '0.2.2',
      bundleSource: adapter.bundleSource ?? 'bundled',
      targetVersion: typeof params.targetVersion === 'string' ? params.targetVersion : undefined,
      managedByNativeResolver: true,
    }),
    runtimeUpgradeApply: async () => ({
      ok: false,
      managedByNativeResolver: true,
      message: 'Stage and activate verified bundles via native RuntimeBundleResolver',
    }),
    runtimeUpgradeRollback: async () => ({
      ok: false,
      managedByNativeResolver: true,
      message: 'Trigger rollback via native RuntimeBundleResolver',
    }),
    configGet: () => configStore.getView(),
    configSet: (input) => configStore.update(input),
    configTest: (override) => configStore.testConnection(kernelFetch, override),

    poolOverview: async (spaceId) => pool.snapshot(spaceId),
    poolList: async (spaceId) => pool.list(spaceId),
    poolDispatch: async (params) => {
      pool.ensureSupervisor(params.spaceId, params.actorId);
      return pool.dispatch(params);
    },
    poolInspect: async (workerId) => {
      const found = pool.get(workerId);
      if (!found) {
        throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.WORKER_NOT_FOUND, `Unknown workerId: ${workerId}`);
      }
      return found;
    },
    poolSend: async ({ workerId, message }) => {
      const node = pool.get(workerId);
      if (!node) {
        throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.WORKER_NOT_FOUND, `Unknown workerId: ${workerId}`);
      }
      await executeWorkerTurn(node, message);
      return { ok: true, worker: pool.get(workerId), response: workerRunResults.get(workerId) ?? '' };
    },
    poolStop: ({ workerId, reason }) => pool.stop(workerId, reason),

    ticketStart: async (params) => {
      const node = pool.startDispatch(params);
      pushAudit('ticket.started', `worker=${node.id} title=${node.title}`, node.id);
      return projectTicket(node, params.language ?? 'zh');
    },
    ticketGet: async ({ ticketId, language }) => projectTicket(requireTicket(ticketId), language),
    ticketApprove: async ({ ticketId, language }) => {
      const node = requireTicket(ticketId);
      if (node.status !== 'awaiting_review') {
        throw new ArgoRpcDomainError(
          ARGO_RPC_ERROR_CODES.INVALID_PARAMS,
          `Ticket ${ticketId} is not awaiting review (status: ${node.status})`
        );
      }
      const completed = pool.updateStatus(node.id, { status: 'completed' });
      router.emit(
        'status',
        { status: 'completed', role: 'worker', signedOff: true },
        { workerId: node.id, argoSessionId: node.argoSessionId }
      );
      pushAudit('ticket.signed_off', `worker=${node.id}`, node.id);
      return projectTicket(completed, language);
    },

    runStart: async (params) => {
      const spaceId = typeof params.spaceId === 'string' ? params.spaceId : 'default';
      const actorId = typeof params.actorId === 'string' ? params.actorId : 'user';
      const prompt = typeof params.prompt === 'string' ? params.prompt : '';
      const role = params.role === 'worker' ? 'worker' : 'supervisor';
      if (!prompt.trim()) {
        throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.INVALID_PARAMS, 'run.start requires prompt');
      }
      if (role === 'supervisor') {
        const sup = pool.ensureSupervisor(spaceId, actorId);
        await executeWorkerTurn(sup, prompt);
        return {
          workerId: sup.id,
          argoSessionId: sup.argoSessionId,
          response: workerRunResults.get(sup.id) ?? '',
          pool: pool.snapshot(spaceId),
        };
      }
      const worker = await pool.dispatch({
        spaceId,
        actorId,
        title: typeof params.title === 'string' ? params.title : prompt.slice(0, 48),
        prompt,
      });
      return {
        workerId: worker.id,
        argoSessionId: worker.argoSessionId,
        response: workerRunResults.get(worker.id) ?? '',
        pool: pool.snapshot(spaceId),
      };
    },
    runCancel: async ({ runId }) => {
      const target = pool.list().find((w) => w.activeRunId === runId);
      if (target) {
        await pool.stop(target.id, 'Cancelled by run.cancel');
        return { ok: true, runId, status: 'stopped' };
      }
      return { ok: false, runId, status: 'not_found' };
    },

    workspaceTree: async (argoSessionId) => ({
      argoSessionId,
      artifacts: await listWorkspaceFiles(argoSessionId),
    }),
    workspaceRead: ({ argoSessionId, path }) => readWorkspaceFile(argoSessionId, path),
    workspaceWrite: ({ argoSessionId, path, content, expectedEtag, sourceTruncated }) =>
      writeWorkspaceFile(argoSessionId, path, content, { expectedEtag, sourceTruncated }),

    identityAuditList: async (limit = 50) => auditEntries.slice(0, limit),

    pluginList: () => loadPlugins(),
    pluginInstall: async (params) => {
      const id = typeof params.id === 'string' ? params.id.trim() : '';
      if (!id || !/^[a-zA-Z0-9._-]+$/u.test(id)) {
        throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.INVALID_PARAMS, 'Invalid plugin id');
      }
      const kind =
        params.kind === 'skill' || params.kind === 'js-tool' || params.kind === 'wasm-tool'
          ? params.kind
          : 'skill';
      const version = typeof params.version === 'string' && params.version.trim() ? params.version.trim() : '1.0.0';
      const name = typeof params.name === 'string' && params.name.trim() ? params.name.trim() : id;
      const entry = typeof params.entry === 'string' && params.entry.trim() ? params.entry.trim() : 'SKILL.md';
      const content = typeof params.content === 'string' ? params.content : undefined;
      const permissions =
        params.permissions && typeof params.permissions === 'object'
          ? (params.permissions as PluginDescriptor['permissions'])
          : { workspace: 'read' as const, networkDomains: [], requiresApprovalFor: [] };

      if (content !== undefined) {
        const pluginFolder = `${pluginsDir}/${id}`;
        await adapter.fs.mkdir(pluginFolder);
        await adapter.fs.writeText(joinPath(pluginFolder, entry), content);
      }
      const descriptor: PluginDescriptor = {
        id,
        version,
        kind,
        name,
        description: typeof params.description === 'string' ? params.description : undefined,
        entry,
        sha256: typeof params.sha256 === 'string' ? params.sha256 : undefined,
        enabled: true,
        permissions,
        installedAt: new Date().toISOString(),
      };
      const existing = (await loadPlugins()).filter((p) => p.id !== id);
      existing.push(descriptor);
      await savePlugins(existing);
      pushAudit('plugin.install', `Installed ${kind} plugin ${id}@${version}`);
      return descriptor;
    },
    pluginSetEnabled: async ({ id, enabled }) => {
      const list = await loadPlugins();
      const target = list.find((p) => p.id === id);
      if (!target) {
        throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.NOT_FOUND, `Plugin not found: ${id}`);
      }
      target.enabled = enabled;
      await savePlugins(list);
      pushAudit(enabled ? 'plugin.enable' : 'plugin.disable', `${id} -> ${enabled}`);
      return target;
    },
    pluginRemove: async ({ id }) => {
      const list = await loadPlugins();
      const filtered = list.filter((p) => p.id !== id);
      if (filtered.length === list.length) {
        throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.NOT_FOUND, `Plugin not found: ${id}`);
      }
      await savePlugins(filtered);
      pushAudit('plugin.remove', `Removed plugin ${id}`);
      return { ok: true, id };
    },

    mcpList: () => loadMcpServers(),
    mcpConnect: async (params) => {
      const id = typeof params.id === 'string' ? params.id.trim() : '';
      const url = typeof params.url === 'string' ? params.url.trim() : '';
      const transport = params.transport === 'sse' || params.transport === 'stdio' ? params.transport : 'http';
      if (!id || !/^[a-zA-Z0-9._-]+$/u.test(id)) {
        throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.INVALID_PARAMS, 'Invalid MCP server id');
      }
      if (transport === 'stdio' && !capabilities.includes('mcp.stdio')) {
        throw new ArgoRpcDomainError(
          ARGO_RPC_ERROR_CODES.INVALID_PARAMS,
          'Local stdio MCP servers are not supported on embedded host; use HTTP/SSE MCP'
        );
      }
      if ((transport === 'http' || transport === 'sse') && !/^https?:\/\//iu.test(url)) {
        throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.INVALID_PARAMS, 'HTTP/SSE MCP requires http(s) url');
      }
      const server: McpServerDescriptor = {
        id,
        name: typeof params.name === 'string' && params.name.trim() ? params.name.trim() : id,
        transport,
        url: url || undefined,
        command: typeof params.command === 'string' ? params.command : undefined,
        enabled: true,
        connected: true,
        toolNames: Array.isArray(params.toolNames)
          ? params.toolNames.filter((x): x is string => typeof x === 'string')
          : [],
        updatedAt: new Date().toISOString(),
      };
      const existing = (await loadMcpServers()).filter((s) => s.id !== id);
      existing.push(server);
      await saveMcpServers(existing);
      pushAudit('mcp.connect', `Connected MCP server ${id} (${transport})`);
      return server;
    },
    mcpDisconnect: async ({ id }) => {
      const list = await loadMcpServers();
      const filtered = list.filter((s) => s.id !== id);
      if (filtered.length === list.length) {
        throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.NOT_FOUND, `MCP server not found: ${id}`);
      }
      await saveMcpServers(filtered);
      pushAudit('mcp.disconnect', `Disconnected MCP server ${id}`);
      return { ok: true, id };
    },
    mcpTools: async ({ id }) => {
      const list = await loadMcpServers();
      const scoped = id ? list.filter((s) => s.id === id) : list.filter((s) => s.enabled && s.connected);
      return scoped.flatMap((s) => s.toolNames.map((name) => ({ serverId: s.id, name })));
    },
  });

  return {
    handleRpc: (req) => router.dispatch(req),
    subscribeEvents: (listener, fromSeq) => router.subscribe(listener, fromSeq),
    eventsSince: (fromSeq) => router.eventsSince(fromSeq),
    router,
    pool,
    configStore,
  };
}

/**
 * Pure in-memory `HostAdapter` for unit tests, replay verification, and sandboxed previews.
 */
export function createMemoryHostAdapter(overrides: {
  fetch?: HostAdapter['fetch'];
  env?: Record<string, string | undefined>;
  capabilities?: ArgoCapability[];
  dataDir?: string;
} = {}): HostAdapter {
  const kvMap = new Map<string, string>();
  const secretMap = new Map<string, string>();
  const files = new Map<string, string>();
  const dirs = new Set<string>(['/memory']);

  const kv: HostKvAdapter = {
    get: async (k) => kvMap.get(k),
    set: async (k, v) => {
      kvMap.set(k, v);
    },
    delete: async (k) => {
      kvMap.delete(k);
    },
  };

  const secrets: HostSecretAdapter = {
    getSecret: async (k) => secretMap.get(k),
    setSecret: async (k, v) => {
      secretMap.set(k, v);
    },
    deleteSecret: async (k) => {
      secretMap.delete(k);
    },
  };

  const fs: HostFsAdapter = {
    exists: async (p) => files.has(p) || dirs.has(p),
    mkdir: async (p) => {
      dirs.add(p);
    },
    readText: async (p) => {
      const val = files.get(p);
      if (val === undefined) throw new Error(`ENOENT: ${p}`);
      return val;
    },
    writeText: async (p, content) => {
      files.set(p, content);
    },
    listDir: async (p) => {
      const prefix = p.endsWith('/') ? p : `${p}/`;
      const out: Array<{ name: string; isDir: boolean; sizeBytes: number; updatedAt: string }> = [];
      for (const [key, val] of files.entries()) {
        if (key.startsWith(prefix)) {
          const rest = key.slice(prefix.length);
          if (!rest.includes('/')) {
            out.push({ name: rest, isDir: false, sizeBytes: val.length, updatedAt: new Date().toISOString() });
          }
        }
      }
      return out;
    },
  };

  return {
    profile: 'embedded',
    capabilities: overrides.capabilities ?? ['fs.workspace', 'exec.shell.virtual', 'web.fetch', 'subagent'],
    dataDir: overrides.dataDir ?? '/memory',
    kv,
    secrets,
    fs,
    fetch: overrides.fetch ?? ((url, init) => globalThis.fetch(url, init)),
    env: overrides.env ?? {},
  };
}
