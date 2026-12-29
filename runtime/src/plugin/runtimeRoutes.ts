import type { ProviderService } from './providerService.js';
import {
  ARGO_PROTOCOL_VERSION,
  type ArgoProviderConfigInput,
  type PoolDispatchParams,
  type PoolWorkerNode,
} from '../protocol.js';
import type { ArgoProviderConfigStore } from '../kernel/config.js';
import type { WorkerPoolManager } from '../kernel/pool.js';
import type { AuthorizedDocInput } from '../types.js';
import { type GatewayRoute, readJsonBody, sendJson } from '../host-node/httpGateway.js';
import type { LiveSessionEntry } from './runTypes.js';
import type { RunFailureDescriber } from './runFailure.js';

interface Dependencies {
  dshVersion: string;
  discoverModels: ProviderService['discoverModels'];
  providerConfig: Pick<ArgoProviderConfigStore, 'getView' | 'testConnection'>;
  syncPoolFromTickets: (spaceId?: string) => void;
  workerPool: Pick<WorkerPoolManager, 'snapshot'>;
  runtimeMode: 'superagent' | 'readonly';
  liveByArgoId: ReadonlyMap<string, LiveSessionEntry>;
  applyProviderConfigUpdate: (input: ArgoProviderConfigInput) => ReturnType<ArgoProviderConfigStore['update']>;
  runFailure: RunFailureDescriber;
  dispatchPoolTicket: (params: PoolDispatchParams) => Promise<PoolWorkerNode>;
}

export function createRuntimeRoutes(deps: Dependencies): GatewayRoute {
  const {
    discoverModels,
    providerConfig,
    syncPoolFromTickets,
    workerPool,
    runtimeMode,
    liveByArgoId,
    applyProviderConfigUpdate,
    runFailure,
    dispatchPoolTicket,
  } = deps;
  return async ({ req, res, url, pathname }) => {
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
        dshVersion: deps.dshVersion,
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
      return true;
    }

    // GET/PUT /v1/config — BYOK apiKey + baseUrl config (dsh web style)
    if (pathname === '/v1/config' && (req.method === 'GET' || req.method === 'PUT')) {
      if (req.method === 'PUT') {
        const body = await readJsonBody<ArgoProviderConfigInput>(req);
        const updated = await applyProviderConfigUpdate(body);
        sendJson(res, 200, updated);
        return true;
      }
      sendJson(res, 200, await providerConfig.getView());
      return true;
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
      return true;
    }

    // GET /v1/pool/overview — Super-Agent worker pool snapshot + Starboat aggregate
    if (req.method === 'GET' && pathname === '/v1/pool/overview') {
      const spaceId = url.searchParams.get('spaceId') || undefined;
      syncPoolFromTickets(spaceId);
      sendJson(res, 200, workerPool.snapshot(spaceId));
      return true;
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
        return true;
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
      return true;
    }

    return false;
  };
}
