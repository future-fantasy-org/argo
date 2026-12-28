/**
 * Node routing layer for `argo-host-node`.
 *
 * Decides where a `pool` dispatch executes (`local`, or a registered remote `argo-host-node` gateway)
 * and speaks the Argo Protocol to those gateways: JSON-RPC 2.0 over HTTP(S) with a Bearer token.
 * Nothing here knows about tickets or workers; the bridge owns that and only asks for a target.
 */
import {
  ARGO_RPC_ERROR_CODES,
  ARGO_PROTOCOL_VERSION,
  ArgoRpcDomainError,
  type ArgoNodeDescriptor,
  type ArgoNodeListResult,
  type ArgoNodeProbeResult,
  type ArgoNodeUpsertParams,
  type ArgoRpcResponse,
  type ArgoTargetNode,
  type HostSecretAdapter,
  type PoolDispatchParams,
  type PoolWorkerNode,
  type RuntimeHandshakeResult,
} from '../protocol.js';
import { isLoopbackHost } from './listenPolicy.js';
import {
  LOCAL_NODE,
  type NodeRegistryStore,
  isRemoteNodeId,
  nodeTokenSecretKey,
  normalizeRemoteName,
  remoteName,
} from '../store/nodeStore.js';

export interface NodeRouterDeps {
  store: NodeRegistryStore;
  secrets: Pick<HostSecretAdapter, 'getSecret' | 'setSecret' | 'deleteSecret'>;
  /** Override for tests; the global `fetch` by default. */
  fetchImpl?: typeof fetch;
  /** Upper bound for one remote call. A dispatch that hits it is `uncertain`, not `failed`. */
  requestTimeoutMs?: number;
}

export type ResolvedTarget =
  | { kind: 'local'; id: 'local' }
  | {
      kind: 'remote';
      id: `remote:${string}`;
      name: string;
      url: string;
      token: string;
      descriptor: ArgoNodeDescriptor;
    };

export interface LocalNodeView {
  label: string;
}

/** Normalizes a gateway base URL; rejects anything that could smuggle a credential into the database. */
export function normalizeGatewayUrl(input: string): string {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.INVALID_PARAMS, 'runtime.nodes.upsert url is not a valid URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ArgoRpcDomainError(
      ARGO_RPC_ERROR_CODES.INVALID_PARAMS,
      'runtime.nodes.upsert url must start with http:// or https://'
    );
  }
  if (url.protocol === 'http:' && !isLoopbackHost(url.hostname)) {
    throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.INVALID_PARAMS, 'Remote gateways require HTTPS outside loopback');
  }
  if (!url.hostname || url.username || url.password || url.search || url.hash) {
    throw new ArgoRpcDomainError(
      ARGO_RPC_ERROR_CODES.INVALID_PARAMS,
      'runtime.nodes.upsert url must be a bare base URL (no credentials, query or fragment)'
    );
  }
  return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, '')}`;
}

/**
 * Outcome of a remote call that did not produce a result. `uncertain` means the request may have
 * been delivered and executed (e.g. timed out after send); the dispatch ledger keeps that distinction.
 */
export class RemoteNodeError extends ArgoRpcDomainError {
  readonly uncertain: boolean;
  readonly status?: number;

  constructor(message: string, options: { uncertain: boolean; status?: number; code?: number; data?: Record<string, unknown> }) {
    super(options.code ?? ARGO_RPC_ERROR_CODES.NODE_UNREACHABLE, message, {
      ...options.data,
      ...(options.uncertain ? { uncertain: true } : {}),
    });
    this.uncertain = options.uncertain;
    this.status = options.status;
  }
}

/** `cause.code` values that prove the request never reached the remote gateway. */
const NOT_SENT_CODES = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'CERT_HAS_EXPIRED',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'ERR_SSL_CERT_HAS_EXPIRED',
  'EPROTO',
]);

interface RemoteReply {
  status: number;
  body: ArgoRpcResponse | undefined;
}

function redactUrl(url: string): string {
  // URLs are validated to carry no credentials; still never echo more than origin + path.
  return url.replace(/\/\/[^@/]*@/, '//');
}

export class NodeRouter {
  private readonly deps: NodeRouterDeps;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly local: ArgoNodeDescriptor;

  constructor(deps: NodeRouterDeps, local: LocalNodeView = { label: 'local' }) {
    this.deps = deps;
    this.fetchImpl = deps.fetchImpl ?? fetch;
    this.timeoutMs = deps.requestTimeoutMs ?? 15_000;
    this.local = { id: LOCAL_NODE, kind: 'local', label: local.label, reachable: true, updatedAt: new Date().toISOString() };
  }

  async list(): Promise<ArgoNodeListResult> {
    const nodes: ArgoNodeDescriptor[] = [this.local];
    for (const node of this.deps.store.list()) {
      nodes.push({ ...node, tokenSet: Boolean(await this.tokenOf(node.id)) });
    }
    return { selected: this.deps.store.getSelected(), nodes };
  }

  async select(target: ArgoTargetNode): Promise<ArgoNodeListResult> {
    const id = target === LOCAL_NODE ? LOCAL_NODE : this.existingId(target);
    this.deps.store.setSelected(id);
    return this.list();
  }

  async upsert(params: ArgoNodeUpsertParams): Promise<ArgoNodeListResult> {
    let name: string;
    try {
      name = normalizeRemoteName(params.id);
    } catch (err) {
      throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.INVALID_PARAMS, (err as Error).message);
    }
    const url = normalizeGatewayUrl(params.url);
    const id = `remote:${name}` as ArgoTargetNode;
    const existing = this.deps.store.get(id);
    if (params.token !== undefined || (existing && existing.url !== url)) {
      const key = nodeTokenSecretKey(name);
      if (params.token?.trim()) await this.deps.secrets.setSecret(key, params.token.trim());
      else await this.deps.secrets.deleteSecret(key);
    }
    // A probe result only describes the URL it probed; a changed URL starts over.
    const sameEndpoint = existing?.url === url;
    const node: ArgoNodeDescriptor = {
      id,
      kind: 'remote',
      label: params.label?.trim() || existing?.label || name,
      url,
      updatedAt: new Date().toISOString(),
      ...(sameEndpoint && existing
        ? {
            reachable: existing.reachable,
            latencyMs: existing.latencyMs,
            lastProbeAt: existing.lastProbeAt,
            lastError: existing.lastError,
            protocolVersion: existing.protocolVersion,
            remoteNodeId: existing.remoteNodeId,
          }
        : {}),
    };
    this.deps.store.upsert(node);
    return this.list();
  }

  async remove(input: string): Promise<ArgoNodeListResult> {
    const id = this.existingId(input);
    this.deps.store.remove(id);
    await this.deps.secrets.deleteSecret(nodeTokenSecretKey(remoteName(id)));
    return this.list();
  }

  async probe(input: string): Promise<ArgoNodeProbeResult> {
    if (input === LOCAL_NODE) {
      return { ...this.local, ok: true };
    }
    const id = this.existingId(input);
    const node = this.deps.store.get(id)!;
    const started = Date.now();
    let reply: RemoteReply;
    try {
      reply = await this.call(node.url!, await this.tokenOf(id), 'runtime.handshake', {});
    } catch (err) {
      return this.recordProbeFailure(node, started, err instanceof RemoteNodeError ? err : networkFailure(err, node.url!));
    }
    if (reply.body && 'result' in reply.body && reply.body.result) {
      const handshake = reply.body.result as RuntimeHandshakeResult;
      if (handshake.hostProfile !== 'node' || handshake.protocolVersion !== ARGO_PROTOCOL_VERSION) {
        return this.recordProbeFailure(node, started, new RemoteNodeError('Incompatible gateway', { uncertain: false }));
      }
      const probed: ArgoNodeProbeResult = {
        ...node,
        reachable: true,
        latencyMs: Date.now() - started,
        remoteNodeId: handshake.node?.id ?? 'local',
        protocolVersion: handshake.protocolVersion,
        lastProbeAt: new Date().toISOString(),
        lastError: undefined,
        ok: true,
        status: reply.status,
      };
      this.deps.store.upsert(probed);
      return probed;
    }
    return this.recordProbeFailure(node, started, describeRemoteFailure(reply, node.url!, id));
  }

  /** The node a dispatch naming `target` (or the routing default) executes on. */
  async resolveTarget(target?: ArgoTargetNode): Promise<ResolvedTarget> {
    const id = target ?? this.deps.store.getSelected();
    if (id === LOCAL_NODE) return { kind: 'local', id: LOCAL_NODE };
    if (!this.deps.store.get(id)) {
      throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.NODE_NOT_FOUND, `Node ${id} is not registered`, {
        node: id,
      });
    }
    const descriptor = this.deps.store.get(id)!;
    return {
      kind: 'remote',
      id,
      name: remoteName(id),
      url: descriptor.url!,
      token: (await this.tokenOf(id)) ?? '',
      descriptor,
    };
  }

  /**
   * Forwards a dispatch to a remote gateway. The remote leg is pinned to `local` (no chaining) and
   * carries the same idempotency key, so a retry after an `uncertain` attempt binds to the worker the
   * remote already created instead of starting another.
   */
  async dispatchRemote(
    target: Extract<ResolvedTarget, { kind: 'remote' }>,
    params: PoolDispatchParams,
    idempotencyKey?: string
  ): Promise<PoolWorkerNode> {
    const remoteParams: Record<string, unknown> = { ...params, targetNode: LOCAL_NODE };
    delete remoteParams.idempotencyKey;
    if (idempotencyKey) remoteParams.idempotencyKey = idempotencyKey;
    const reply = await this.call(target.url, target.token, 'pool.dispatch', remoteParams);
    if (reply.body && 'result' in reply.body && reply.body.result) {
      const worker = reply.body.result as PoolWorkerNode;
      return { ...worker, nodeId: target.id };
    }
    const rpc = reply.body && 'error' in reply.body ? reply.body.error : undefined;
    if (rpc) {
      throw new RemoteNodeError(`Node ${target.id} rejected dispatch (${rpc.code})`, {
        uncertain: false,
        status: reply.status,
        code: rpc.code,
        data: { node: target.id },
      });
    }
    throw describeRemoteFailure(reply, target.url, target.id);
  }

  private recordProbeFailure(node: ArgoNodeDescriptor, started: number, failure: RemoteNodeError): ArgoNodeProbeResult {
    const failed: ArgoNodeProbeResult = {
      ...node,
      reachable: false,
      latencyMs: Date.now() - started,
      lastProbeAt: new Date().toISOString(),
      lastError: failure.message,
      ok: false,
      status: failure.status,
    };
    this.deps.store.upsert(failed);
    return failed;
  }

  private async tokenOf(id: ArgoTargetNode): Promise<string | undefined> {
    if (!isRemoteNodeId(id)) return undefined;
    const token = await this.deps.secrets.getSecret(nodeTokenSecretKey(remoteName(id)));
    return token || undefined;
  }

  /** `NODE_NOT_FOUND` for a remote id that is not registered; `local` and `remote:local` pass through. */
  private existingId(input: string): ArgoTargetNode {
    if (input === LOCAL_NODE) return LOCAL_NODE;
    const id = `remote:${normalizeRemoteName(input)}` as ArgoTargetNode;
    if (!this.deps.store.get(id)) {
      throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.NODE_NOT_FOUND, `Node ${id} is not registered`, {
        node: id,
      });
    }
    return id;
  }

  private async call(url: string, token: string | undefined, method: string, params: unknown): Promise<RemoteReply> {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (token) headers.authorization = `Bearer ${token}`;
    let response: Response;
    try {
      response = await this.fetchImpl(`${url}/v1/rpc`, {
        method: 'POST',
        redirect: 'error',
        headers,
        body: JSON.stringify({ jsonrpc: '2.0', id: `node-route-${Date.now()}`, method, params }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw networkFailure(err, url);
    }
    if (response.status === 401 || response.status === 403) {
      // Never read the body: a gateway may echo the rejected credential.
      return { status: response.status, body: undefined };
    }
    if (response.status !== 200) {
      return { status: response.status, body: undefined };
    }
    try {
      return { status: response.status, body: (await response.json()) as ArgoRpcResponse };
    } catch {
      return { status: response.status, body: undefined };
    }
  }
}

function networkFailure(err: unknown, url: string): RemoteNodeError {
  const code = (err as { cause?: { code?: string } })?.cause?.code ?? (err as { code?: string })?.code;
  const timedOut = (err as Error)?.name === 'TimeoutError' || (err as Error)?.name === 'AbortError';
  const uncertain = timedOut || !NOT_SENT_CODES.has(String(code));
  const what = timedOut ? `timed out after ${url}` : `could not be reached (${code ?? (err as Error)?.name ?? 'network error'})`;
  return new RemoteNodeError(`Node at ${redactUrl(url)} ${what}`, { uncertain });
}

function describeRemoteFailure(reply: RemoteReply, url: string, node?: string): RemoteNodeError {
  const where = node ? `Node ${node}` : `Node at ${redactUrl(url)}`;
  if (reply.status === 401 || reply.status === 403) {
    return new RemoteNodeError(
      `${where} rejected the bearer token (HTTP ${reply.status}). Update the node's token.`,
      { uncertain: false, status: reply.status }
    );
  }
  if (reply.body === undefined) {
    // 5xx (proxy, crash mid-request) may still have executed the dispatch; 4xx did not.
    return new RemoteNodeError(`${where} answered HTTP ${reply.status} without a JSON-RPC body`, {
      uncertain: reply.status >= 500,
      status: reply.status,
    });
  }
  return new RemoteNodeError(`${where} answered with an unreadable JSON-RPC body`, {
    uncertain: false,
    status: reply.status,
  });
}
