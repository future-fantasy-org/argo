/**
 * Transport-agnostic `Argo Protocol` (`argo-rpc`) JSON-RPC 2.0 router & monotonic `seq` event log.
 *
 * Identical wire semantics across:
 * - Node Host (`POST /v1/rpc` + `GET /v1/rpc/events` SSE / stdio)
 * - iOS `Headless WKWebView` (`WKScriptMessageHandlerWithReply`)
 * - Android `Headless WebView` (`WebMessagePort`)
 * - Browser `Dedicated Web Worker` (`MessagePort`)
 *
 * Zero Node.js imports.
 */

import {
  ARGO_RPC_ERROR_CODES,
  ArgoRpcDomainError,
  isRpcRequest,
  makeRpcError,
  makeRpcSuccess,
  type SessionReconcileResult,
  type ArgoNodeListResult,
  type ArgoNodeProbeResult,
  type ArgoNodeUpsertParams,
  type ArgoPluginInspectParams,
  type ArgoPluginInstallParams,
  type ArgoPluginManagerHandlers,
  type ArgoPluginUpdateParams,
  type ArgoProviderConfigInput,
  type ArgoProviderConfigView,
  type ArgoProviderTestResult,
  type ArgoRpcRequest,
  type ArgoRpcResponse,
  type ArgoStreamEvent,
  type ArgoStreamEventType,
  type ArgoTargetNode,
  type McpServerDescriptor,
  type MobileDeliveryView,
  type PluginDescriptor,
  type PoolDispatchParams,
  type PoolSnapshot,
  type PoolWorkerNode,
  type RuntimeHandshakeResult,
  type RuntimeVersionInfo,
  type TicketParams,
  type WorkspaceFileEntry,
  type WorkspaceReadResult,
  type WorkspaceWriteParams,
} from '../protocol.js';

export interface ArgoKernelHandlers {
  handshake(): Promise<RuntimeHandshakeResult>;
  health(): Promise<Record<string, unknown>>;
  runtimeVersion?(): Promise<RuntimeVersionInfo>;
  runtimeUpgradeCheck?(params: Record<string, unknown>): Promise<Record<string, unknown>>;
  runtimeUpgradeApply?(params: Record<string, unknown>): Promise<Record<string, unknown>>;
  runtimeUpgradeRollback?(): Promise<Record<string, unknown>>;
  configGet(): Promise<ArgoProviderConfigView>;
  configSet(input: ArgoProviderConfigInput): Promise<ArgoProviderConfigView>;
  configTest(override?: Partial<ArgoProviderConfigInput>): Promise<ArgoProviderTestResult>;

  /** Node routing layer: list/select the routing target and manage remote gateways. */
  nodesList?(): Promise<ArgoNodeListResult>;
  nodesSelect?(target: ArgoTargetNode): Promise<ArgoNodeListResult>;
  nodesUpsert?(params: ArgoNodeUpsertParams): Promise<ArgoNodeListResult>;
  nodesRemove?(id: string): Promise<ArgoNodeListResult>;
  nodesProbe?(id: string): Promise<ArgoNodeProbeResult>;

  poolOverview(spaceId?: string): Promise<PoolSnapshot>;
  poolList(spaceId?: string): Promise<PoolWorkerNode[]>;
  poolDispatch(params: PoolDispatchParams): Promise<PoolWorkerNode>;
  poolInspect(workerId: string): Promise<PoolWorkerNode>;
  poolSend(params: { workerId: string; message: string; actorId?: string }): Promise<Record<string, unknown>>;
  poolStop(params: { workerId: string; reason?: string }): Promise<PoolWorkerNode>;

  /** Mobile delivery tickets: non-blocking start, poll, and human sign-off of one deliverable. */
  ticketStart?(params: PoolDispatchParams): Promise<MobileDeliveryView>;
  ticketGet?(params: TicketParams): Promise<MobileDeliveryView>;
  ticketApprove?(params: TicketParams): Promise<MobileDeliveryView>;

  sessionList?(spaceId?: string): Promise<unknown[]>;
  sessionReconcile?(argoSessionId: string): Promise<SessionReconcileResult>;
  sessionClose?(argoSessionId: string): Promise<Record<string, unknown>>;

  runStart?(params: Record<string, unknown>): Promise<Record<string, unknown>>;
  runCancel?(params: { runId: string }): Promise<Record<string, unknown>>;
  runAnswer?(params: { runId: string; answer: string }): Promise<Record<string, unknown>>;

  workspaceTree?(argoSessionId: string): Promise<{ argoSessionId: string; artifacts: WorkspaceFileEntry[] }>;
  workspaceRead?(params: { argoSessionId: string; path: string }): Promise<WorkspaceReadResult>;
  workspaceWrite?(params: WorkspaceWriteParams): Promise<WorkspaceReadResult>;

  approvalList?(): Promise<unknown[]>;
  approvalResolve?(params: { approvalId: string; decision: 'allow' | 'deny'; note?: string }): Promise<Record<string, unknown>>;

  identityProfile?(query: Record<string, string | undefined>): Promise<Record<string, unknown>>;
  identityAuditList?(limit?: number): Promise<unknown[]>;

  /** Real DSH plugin management (argo-host-node). Takes precedence over the legacy `plugin*` seams below. */
  pluginManager?: ArgoPluginManagerHandlers;
  pluginList?(): Promise<PluginDescriptor[]>;
  pluginInstall?(params: Record<string, unknown>): Promise<PluginDescriptor>;
  pluginSetEnabled?(params: { id: string; enabled: boolean }): Promise<PluginDescriptor>;
  pluginRemove?(params: { id: string }): Promise<{ ok: boolean; id: string }>;

  mcpList?(): Promise<McpServerDescriptor[]>;
  mcpConnect?(params: Record<string, unknown>): Promise<McpServerDescriptor>;
  mcpDisconnect?(params: { id: string }): Promise<{ ok: boolean; id: string }>;
  mcpTools?(params: { id?: string }): Promise<Array<{ serverId: string; name: string }>>;
}

export type ArgoEventListener = (event: ArgoStreamEvent) => void;

/**
 * Durable home of the monotonic `seq` event stream. The router only ever appends and asks for
 * `seq > fromSeq`; whether that is a process-local ring buffer or a database is the host's choice.
 */
export interface ArgoKernelEventLog {
  readonly latestSeq: number;
  append(event: ArgoStreamEvent): void;
  since(fromSeq: number): ArgoStreamEvent[];
}

/** Process-local bounded log: the default, and the only log `host-embedded` needs. */
export class MemoryEventLog implements ArgoKernelEventLog {
  private readonly events: ArgoStreamEvent[] = [];
  private readonly capacity: number;
  private seq = 0;

  constructor(capacity = 1000) {
    this.capacity = Math.max(50, capacity);
  }

  get latestSeq(): number {
    return this.seq;
  }

  append(event: ArgoStreamEvent): void {
    this.seq = Math.max(this.seq, event.seq);
    this.events.push(event);
    if (this.events.length > this.capacity) {
      this.events.splice(0, this.events.length - this.capacity);
    }
  }

  since(fromSeq: number): ArgoStreamEvent[] {
    return fromSeq <= 0 ? [...this.events] : this.events.filter((e) => e.seq > fromSeq);
  }
}

export interface ArgoProtocolRouterOptions {
  /** Retained events when the default in-memory log is used. */
  maxBufferSize?: number;
  /** Durable log (e.g. SQLite). `seq` continues from its `latestSeq`, never restarting at 1. */
  eventLog?: ArgoKernelEventLog;
}

export class ArgoProtocolRouter {
  private readonly handlers: ArgoKernelHandlers;
  private readonly eventLog: ArgoKernelEventLog;
  private readonly listeners = new Set<ArgoEventListener>();
  private seq: number;

  constructor(handlers: ArgoKernelHandlers, options: ArgoProtocolRouterOptions = {}) {
    this.handlers = handlers;
    this.eventLog = options.eventLog ?? new MemoryEventLog(options.maxBufferSize);
    // Resume after the last persisted event so a replaying client never sees a `seq` twice.
    this.seq = this.eventLog.latestSeq;
  }

  get latestSeq(): number {
    return this.seq;
  }

  emit(
    type: ArgoStreamEventType,
    payload: Record<string, unknown>,
    meta: Omit<ArgoStreamEvent, 'seq' | 'type' | 'timestamp' | 'payload'> = {}
  ): ArgoStreamEvent {
    const event: ArgoStreamEvent = {
      seq: ++this.seq,
      type,
      timestamp: new Date().toISOString(),
      ...meta,
      payload,
    };
    this.eventLog.append(event);
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Isolate subscriber faults
      }
    }
    return event;
  }

  eventsSince(fromSeq = 0): ArgoStreamEvent[] {
    return this.eventLog.since(fromSeq);
  }

  subscribe(listener: ArgoEventListener, fromSeq?: number): () => void {
    if (fromSeq !== undefined) {
      for (const ev of this.eventsSince(fromSeq)) {
        try {
          listener(ev);
        } catch {
          // ignore
        }
      }
    }
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async dispatch(raw: unknown): Promise<ArgoRpcResponse> {
    if (!isRpcRequest(raw)) {
      const id =
        raw && typeof raw === 'object' && ('id' in raw)
          ? ((raw as { id?: string | number | null }).id ?? null)
          : null;
      return makeRpcError(id, ARGO_RPC_ERROR_CODES.INVALID_REQUEST, 'Invalid JSON-RPC 2.0 request');
    }

    const req = raw as ArgoRpcRequest<Record<string, unknown>>;
    const params = (req.params ?? {}) as Record<string, unknown>;

    try {
      const result = await this.routeMethod(req.method, params);
      return makeRpcSuccess(req.id, result);
    } catch (err) {
      if (err instanceof ArgoRpcDomainError) {
        return makeRpcError(req.id, err.code, err.message, err.data);
      }
      const errnoCode = (err as { code?: string })?.code;
      const message = err instanceof Error ? err.message : String(err);
      if (errnoCode === 'SESSION_BUSY') {
        return makeRpcError(req.id, ARGO_RPC_ERROR_CODES.SESSION_BUSY, message);
      }
      if (errnoCode === 'CONTEXT_ISOLATION_REQUIRED') {
        return makeRpcError(req.id, ARGO_RPC_ERROR_CODES.CONTEXT_ISOLATION_REQUIRED, message);
      }
      if (errnoCode === 'WORKSPACE_MISSING') {
        return makeRpcError(req.id, ARGO_RPC_ERROR_CODES.WORKSPACE_MISSING, message);
      }
      return makeRpcError(req.id, ARGO_RPC_ERROR_CODES.INTERNAL_ERROR, message);
    }
  }

  private async routeMethod(method: string, params: Record<string, unknown>): Promise<unknown> {
    switch (method) {
      case 'runtime.handshake':
        return this.handlers.handshake();
      case 'runtime.health':
        return this.handlers.health();
      case 'runtime.version':
        if (!this.handlers.runtimeVersion) break;
        return this.handlers.runtimeVersion();
      case 'runtime.upgrade.check':
        if (!this.handlers.runtimeUpgradeCheck) break;
        return this.handlers.runtimeUpgradeCheck(params);
      case 'runtime.upgrade.apply':
        if (!this.handlers.runtimeUpgradeApply) break;
        return this.handlers.runtimeUpgradeApply(params);
      case 'runtime.upgrade.rollback':
        if (!this.handlers.runtimeUpgradeRollback) break;
        return this.handlers.runtimeUpgradeRollback();
      case 'runtime.config.get':
        return this.handlers.configGet();
      case 'runtime.config.set': {
        if (typeof params.baseUrl !== 'string') {
          throw new ArgoRpcDomainError(
            ARGO_RPC_ERROR_CODES.INVALID_PARAMS,
            'runtime.config.set requires baseUrl string'
          );
        }
        const updated = await this.handlers.configSet(params as unknown as ArgoProviderConfigInput);
        this.emit('config_update', { provider: updated });
        return updated;
      }
      case 'runtime.config.test':
        return this.handlers.configTest(
          Object.keys(params).length > 0
            ? (params as Partial<ArgoProviderConfigInput>)
            : undefined
        );

      case 'runtime.nodes.list':
        if (!this.handlers.nodesList) break;
        return this.handlers.nodesList();
      case 'runtime.nodes.select': {
        if (!this.handlers.nodesSelect) break;
        const target = parseTargetNode(params.target, 'runtime.nodes.select requires target');
        return this.handlers.nodesSelect(target);
      }
      case 'runtime.nodes.upsert': {
        if (!this.handlers.nodesUpsert) break;
        if (typeof params.id !== 'string' || typeof params.url !== 'string') {
          throw new ArgoRpcDomainError(
            ARGO_RPC_ERROR_CODES.INVALID_PARAMS,
            'runtime.nodes.upsert requires id and url'
          );
        }
        return this.handlers.nodesUpsert({
          id: params.id,
          url: params.url,
          label: typeof params.label === 'string' ? params.label : undefined,
          token: typeof params.token === 'string' ? params.token : undefined,
        });
      }
      case 'runtime.nodes.remove':
        if (!this.handlers.nodesRemove) break;
        if (typeof params.id !== 'string' || !params.id.trim()) {
          throw new ArgoRpcDomainError(
            ARGO_RPC_ERROR_CODES.INVALID_PARAMS,
            'runtime.nodes.remove requires id'
          );
        }
        return this.handlers.nodesRemove(params.id);
      case 'runtime.nodes.probe':
        if (!this.handlers.nodesProbe) break;
        if (typeof params.id !== 'string' || !params.id.trim()) {
          throw new ArgoRpcDomainError(
            ARGO_RPC_ERROR_CODES.INVALID_PARAMS,
            'runtime.nodes.probe requires id'
          );
        }
        return this.handlers.nodesProbe(params.id);

      case 'pool.overview':
        return this.handlers.poolOverview(
          typeof params.spaceId === 'string' ? params.spaceId : undefined
        );
      case 'pool.list':
        return {
          workers: await this.handlers.poolList(
            typeof params.spaceId === 'string' ? params.spaceId : undefined
          ),
        };
      case 'pool.dispatch': {
        if (typeof params.prompt !== 'string' || !params.prompt.trim()) {
          throw new ArgoRpcDomainError(
            ARGO_RPC_ERROR_CODES.INVALID_PARAMS,
            'pool.dispatch requires non-empty prompt'
          );
        }
        return this.handlers.poolDispatch(parseDispatchParams(params));
      }
      case 'pool.inspect': {
        if (typeof params.workerId !== 'string') {
          throw new ArgoRpcDomainError(
            ARGO_RPC_ERROR_CODES.INVALID_PARAMS,
            'pool.inspect requires workerId'
          );
        }
        return this.handlers.poolInspect(params.workerId);
      }
      case 'pool.send': {
        if (typeof params.workerId !== 'string' || typeof params.message !== 'string') {
          throw new ArgoRpcDomainError(
            ARGO_RPC_ERROR_CODES.INVALID_PARAMS,
            'pool.send requires workerId and message'
          );
        }
        return this.handlers.poolSend({
          workerId: params.workerId,
          message: params.message,
          actorId: typeof params.actorId === 'string' ? params.actorId : undefined,
        });
      }
      case 'pool.stop': {
        if (typeof params.workerId !== 'string') {
          throw new ArgoRpcDomainError(
            ARGO_RPC_ERROR_CODES.INVALID_PARAMS,
            'pool.stop requires workerId'
          );
        }
        return this.handlers.poolStop({
          workerId: params.workerId,
          reason: typeof params.reason === 'string' ? params.reason : undefined,
        });
      }

      case 'ticket.start': {
        if (!this.handlers.ticketStart) break;
        if (typeof params.prompt !== 'string' || !params.prompt.trim()) {
          throw new ArgoRpcDomainError(
            ARGO_RPC_ERROR_CODES.INVALID_PARAMS,
            'ticket.start requires non-empty prompt'
          );
        }
        return this.handlers.ticketStart(parseDispatchParams(params));
      }
      case 'ticket.get':
        if (!this.handlers.ticketGet) break;
        return this.handlers.ticketGet(parseTicketParams(params, 'ticket.get'));
      case 'ticket.approve':
        if (!this.handlers.ticketApprove) break;
        return this.handlers.ticketApprove(parseTicketParams(params, 'ticket.approve'));

      case 'session.list':
        if (!this.handlers.sessionList) break;
        return {
          sessions: await this.handlers.sessionList(
            typeof params.spaceId === 'string' ? params.spaceId : undefined
          ),
        };
      case 'session.reconcile':
        if (!this.handlers.sessionReconcile) break;
        if (typeof params.argoSessionId !== 'string') {
          throw new ArgoRpcDomainError(
            ARGO_RPC_ERROR_CODES.INVALID_PARAMS,
            'session.reconcile requires argoSessionId'
          );
        }
        return this.handlers.sessionReconcile(params.argoSessionId);
      case 'session.close':
        if (!this.handlers.sessionClose) break;
        if (typeof params.argoSessionId !== 'string') {
          throw new ArgoRpcDomainError(
            ARGO_RPC_ERROR_CODES.INVALID_PARAMS,
            'session.close requires argoSessionId'
          );
        }
        return this.handlers.sessionClose(params.argoSessionId);

      case 'run.start':
        if (!this.handlers.runStart) break;
        return this.handlers.runStart(params);
      case 'run.cancel':
        if (!this.handlers.runCancel) break;
        if (typeof params.runId !== 'string') {
          throw new ArgoRpcDomainError(
            ARGO_RPC_ERROR_CODES.INVALID_PARAMS,
            'run.cancel requires runId'
          );
        }
        return this.handlers.runCancel({ runId: params.runId });
      case 'run.answer':
        if (!this.handlers.runAnswer) break;
        if (typeof params.runId !== 'string' || typeof params.answer !== 'string') {
          throw new ArgoRpcDomainError(
            ARGO_RPC_ERROR_CODES.INVALID_PARAMS,
            'run.answer requires runId and answer'
          );
        }
        return this.handlers.runAnswer({ runId: params.runId, answer: params.answer });

      case 'workspace.tree':
        if (!this.handlers.workspaceTree) break;
        if (typeof params.argoSessionId !== 'string') {
          throw new ArgoRpcDomainError(
            ARGO_RPC_ERROR_CODES.INVALID_PARAMS,
            'workspace.tree requires argoSessionId'
          );
        }
        return this.handlers.workspaceTree(params.argoSessionId);
      case 'workspace.read':
        if (!this.handlers.workspaceRead) break;
        if (typeof params.argoSessionId !== 'string' || typeof params.path !== 'string') {
          throw new ArgoRpcDomainError(
            ARGO_RPC_ERROR_CODES.INVALID_PARAMS,
            'workspace.read requires argoSessionId and path'
          );
        }
        return this.handlers.workspaceRead({
          argoSessionId: params.argoSessionId,
          path: params.path,
        });
      case 'workspace.write': {
        if (!this.handlers.workspaceWrite) break;
        if (
          typeof params.argoSessionId !== 'string' ||
          typeof params.path !== 'string' ||
          typeof params.content !== 'string'
        ) {
          throw new ArgoRpcDomainError(
            ARGO_RPC_ERROR_CODES.INVALID_PARAMS,
            'workspace.write requires argoSessionId, path, and content'
          );
        }
        // Protocol-level guard: refuse overwriting a file from a truncated preview.
        if (params.sourceTruncated === true) {
          throw new ArgoRpcDomainError(
            ARGO_RPC_ERROR_CODES.TRUNCATED_WRITE_FORBIDDEN,
            'Cannot overwrite a file using truncated preview content'
          );
        }
        return this.handlers.workspaceWrite(params as unknown as WorkspaceWriteParams);
      }

      case 'approval.list':
        if (!this.handlers.approvalList) break;
        return { approvals: await this.handlers.approvalList() };
      case 'approval.resolve':
        if (!this.handlers.approvalResolve) break;
        if (
          typeof params.approvalId !== 'string' ||
          (params.decision !== 'allow' && params.decision !== 'deny')
        ) {
          throw new ArgoRpcDomainError(
            ARGO_RPC_ERROR_CODES.INVALID_PARAMS,
            'approval.resolve requires approvalId and decision (allow | deny)'
          );
        }
        return this.handlers.approvalResolve({
          approvalId: params.approvalId,
          decision: params.decision,
          note: typeof params.note === 'string' ? params.note : undefined,
        });

      case 'identity.profile':
        if (!this.handlers.identityProfile) break;
        return this.handlers.identityProfile(params as Record<string, string | undefined>);
      case 'identity.audit.list':
        if (!this.handlers.identityAuditList) break;
        return {
          entries: await this.handlers.identityAuditList(
            typeof params.limit === 'number' ? params.limit : 50
          ),
        };

      case 'plugin.list':
        if (this.handlers.pluginManager) return this.handlers.pluginManager.list();
        if (!this.handlers.pluginList) break;
        return { plugins: await this.handlers.pluginList() };
      case 'plugin.inspect':
        return this.pluginManager().inspect(parseInspectParams(params));
      case 'plugin.install':
        if (this.handlers.pluginManager) return this.handlers.pluginManager.install(parseInstallParams(params));
        if (!this.handlers.pluginInstall) break;
        return this.handlers.pluginInstall(params);
      case 'plugin.update':
        return this.pluginManager().update(parseUpdateParams(params));
      case 'plugin.enable':
      case 'plugin.disable': {
        if (this.handlers.pluginManager) {
          return this.handlers.pluginManager.setEnabled({
            id: requireString(params, 'id', method),
            enabled: method === 'plugin.enable',
            actorId: optionalString(params.actorId),
          });
        }
        if (!this.handlers.pluginSetEnabled) break;
        if (typeof params.id !== 'string' || !params.id.trim()) {
          throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.INVALID_PARAMS, `${method} requires id`);
        }
        return this.handlers.pluginSetEnabled({ id: params.id, enabled: method === 'plugin.enable' });
      }
      case 'plugin.remove':
        if (this.handlers.pluginManager) {
          return this.handlers.pluginManager.remove({
            name: requireBundleName(params, 'plugin.remove'),
            actorId: optionalString(params.actorId),
          });
        }
        if (!this.handlers.pluginRemove) break;
        if (typeof params.id !== 'string' || !params.id.trim()) {
          throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.INVALID_PARAMS, 'plugin.remove requires id');
        }
        return this.handlers.pluginRemove({ id: params.id });
      case 'plugin.cancelInstall':
        return this.pluginManager().cancelInstall({
          requestId: requireString(params, 'requestId', 'plugin.cancelInstall'),
        });
      case 'plugin.waitInstall':
        return this.pluginManager().waitInstall({
          requestId: requireString(params, 'requestId', 'plugin.waitInstall'),
        });
      case 'plugin.listVersions':
        return this.pluginManager().listVersions({
          name: requireString(params, 'name', 'plugin.listVersions'),
          registry: parseRegistry(params.registry),
        });
      case 'plugin.audit.list':
        return {
          entries: await this.pluginManager().auditList(
            typeof params.limit === 'number' ? params.limit : 50
          ),
        };
      case 'plugin.approval.resolve': {
        if (
          typeof params.approvalId !== 'string' ||
          (params.decision !== 'allow' && params.decision !== 'deny')
        ) {
          throw new ArgoRpcDomainError(
            ARGO_RPC_ERROR_CODES.INVALID_PARAMS,
            'plugin.approval.resolve requires approvalId and decision (allow | deny)'
          );
        }
        return this.pluginManager().resolveBuildApproval({
          approvalId: params.approvalId,
          decision: params.decision,
          note: typeof params.note === 'string' ? params.note : undefined,
          actorId: typeof params.actorId === 'string' && params.actorId.trim() ? params.actorId.trim() : undefined,
        });
      }

      case 'mcp.list':
        if (!this.handlers.mcpList) break;
        return { servers: await this.handlers.mcpList() };
      case 'mcp.connect':
        if (!this.handlers.mcpConnect) break;
        return this.handlers.mcpConnect(params);
      case 'mcp.disconnect':
        if (!this.handlers.mcpDisconnect) break;
        if (typeof params.id !== 'string' || !params.id.trim()) {
          throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.INVALID_PARAMS, 'mcp.disconnect requires id');
        }
        return this.handlers.mcpDisconnect({ id: params.id });
      case 'mcp.tools':
        if (!this.handlers.mcpTools) break;
        return {
          tools: await this.handlers.mcpTools({
            id: typeof params.id === 'string' ? params.id : undefined,
          }),
        };
      default:
        break;
    }

    throw new ArgoRpcDomainError(
      ARGO_RPC_ERROR_CODES.METHOD_NOT_FOUND,
      `Unknown or unsupported method: ${method}`
    );
  }

  /** The real DSH plugin manager, or the domain error a host without one reports. */
  private pluginManager(): ArgoPluginManagerHandlers {
    if (!this.handlers.pluginManager) {
      throw new ArgoRpcDomainError(
        ARGO_RPC_ERROR_CODES.PLUGIN_MANAGER_UNAVAILABLE,
        'DSH plugin management needs an argo-host-node runtime booted with a persistent profile'
      );
    }
    return this.handlers.pluginManager;
  }
}

function requireString(params: Record<string, unknown>, key: string, method: string): string {
  const value = params[key];
  if (typeof value !== 'string' || !value.trim()) {
    throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.INVALID_PARAMS, `${method} requires ${key}`);
  }
  return value.trim();
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function rejectBuildOverrides(params: Record<string, unknown>): void {
  if (params.approvedBuilds !== undefined) {
    throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.INVALID_PARAMS, 'Use plugin.approval.resolve to approve pending builds');
  }
}

/** `plugin.remove` addresses a bundle by `name` or by the legacy `id` alias. */
function requireBundleName(params: Record<string, unknown>, method: string): string {
  if (typeof params.name === 'string' && params.name.trim()) return params.name.trim();
  return requireString(params, 'id', method);
}

/** Exactly one of `spec` (free spec) or `name` (a `plugin.list` bundle) is required. */
function parseSpecOrName(params: Record<string, unknown>, method: string): { spec?: string; name?: string } {
  const spec = optionalString(params.spec);
  if (spec && (/:\/\/[^/]*@/.test(spec) || /[?#]/.test(spec))) {
    throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.INVALID_PARAMS, 'Plugin sources may not contain credentials, queries or fragments');
  }
  const name = optionalString(params.name);
  if ((spec === undefined) === (name === undefined)) {
    throw new ArgoRpcDomainError(
      ARGO_RPC_ERROR_CODES.INVALID_PARAMS,
      `${method} requires exactly one of spec or name`
    );
  }
  return spec === undefined ? { name } : { spec };
}

function parseRegistry(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  const registry = optionalString(value);
  const url = registry && URL.canParse(registry) ? new URL(registry) : undefined;
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.INVALID_PARAMS, 'Expected a credential-free HTTPS registry');
  }
  return url.href;
}

function parseInspectParams(params: Record<string, unknown>): ArgoPluginInspectParams {
  return {
    ...parseSpecOrName(params, 'plugin.inspect'),
    registry: parseRegistry(params.registry),
  };
}

function parseInstallParams(params: Record<string, unknown>): ArgoPluginInstallParams {
  rejectBuildOverrides(params);
  return {
    ...parseSpecOrName(params, 'plugin.install'),
    enabled: typeof params.enabled === 'boolean' ? params.enabled : undefined,
    requestId: optionalString(params.requestId),
    registry: parseRegistry(params.registry),
    saveExact: params.saveExact === true ? true : undefined,
    acceptRisk: params.acceptRisk === true,
    actorId: optionalString(params.actorId),
  };
}

function parseUpdateParams(params: Record<string, unknown>): ArgoPluginUpdateParams {
  rejectBuildOverrides(params);
  return {
    name: requireString(params, 'name', 'plugin.update'),
    version: requireString(params, 'version', 'plugin.update'),
    spec: optionalString(params.spec),
    requestId: optionalString(params.requestId),
    registry: parseRegistry(params.registry),
    actorId: optionalString(params.actorId),
  };
}

function parseDispatchParams(params: Record<string, unknown>): PoolDispatchParams {
  const idempotencyKey =
    typeof params.idempotencyKey === 'string' ? params.idempotencyKey.trim() : '';
  return {
    spaceId: typeof params.spaceId === 'string' ? params.spaceId : 'default',
    actorId: typeof params.actorId === 'string' ? params.actorId : 'user',
    title: typeof params.title === 'string' ? params.title : (params.prompt as string).slice(0, 48),
    prompt: params.prompt as string,
    parentWorkerId:
      typeof params.parentWorkerId === 'string' ? params.parentWorkerId : undefined,
    model: typeof params.model === 'string' ? params.model : undefined,
    docs: Array.isArray(params.docs)
      ? (params.docs as PoolDispatchParams['docs'])
      : undefined,
    language: params.language === 'en' ? 'en' : 'zh',
    targetNode:
      params.targetNode === undefined
        ? undefined
        : parseTargetNode(params.targetNode, 'pool.dispatch has an invalid targetNode'),
    idempotencyKey: idempotencyKey || undefined,
  };
}

/** Accepts `local` or `remote:<name>`; the name is lowercase letters, digits and dashes. */
export function parseTargetNode(value: unknown, message: string): ArgoTargetNode {
  if (value === 'local') return 'local';
  if (typeof value === 'string' && /^remote:[a-z0-9][a-z0-9-]{0,31}$/.test(value)) {
    return value as ArgoTargetNode;
  }
  throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.INVALID_PARAMS, message);
}

function parseTicketParams(params: Record<string, unknown>, method: string): TicketParams {
  if (typeof params.ticketId !== 'string' || !params.ticketId.trim()) {
    throw new ArgoRpcDomainError(
      ARGO_RPC_ERROR_CODES.INVALID_PARAMS,
      `${method} requires ticketId`
    );
  }
  return { ticketId: params.ticketId, language: params.language === 'en' ? 'en' : 'zh' };
}

/**
 * Pure-JS fast deterministic content ETag (FNV-1a 64-bit hex + byte length).
 * Safe in Node, browsers, WKWebView, and Android WebView without `node:crypto`.
 */
export function computeContentEtag(content: string): string {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < content.length; i++) {
    hash ^= BigInt(content.charCodeAt(i));
    hash = (hash * prime) & mask;
  }
  return `"${content.length.toString(16)}-${hash.toString(16).padStart(16, '0')}"`;
}
