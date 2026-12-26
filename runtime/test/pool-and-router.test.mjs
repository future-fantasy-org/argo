import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARGO_RPC_ERROR_CODES,
  ArgoRpcDomainError,
} from '../dist/protocol.js';
import { WorkerPoolManager, buildSupervisorPoolPrompt } from '../dist/kernel/pool.js';
import { ArgoProtocolRouter, computeContentEtag } from '../dist/kernel/router.js';

test('WorkerPoolManager bounds concurrency, queues overflow, drains on completion/stop, and aggregates Starboat', async () => {
  const started = [];
  const stopped = [];
  const pool = new WorkerPoolManager({
    maxWorkers: 2,
    onStartWorker: async (worker) => {
      started.push(worker.id);
    },
    onStopWorker: async (worker, reason) => {
      stopped.push({ id: worker.id, reason });
    },
  });

  pool.ensureSupervisor('qingyu', 'lin');
  const w1 = await pool.dispatch({ spaceId: 'qingyu', actorId: 'lin', title: 'Task 1', prompt: 'p1' });
  const w2 = await pool.dispatch({ spaceId: 'qingyu', actorId: 'lin', title: 'Task 2', prompt: 'p2' });
  const w3 = await pool.dispatch({ spaceId: 'qingyu', actorId: 'lin', title: 'Task 3', prompt: 'p3' });

  assert.equal(w1.status, 'working');
  assert.equal(w2.status, 'working');
  assert.equal(w3.status, 'queued');
  assert.deepEqual(started, [w1.id, w2.id]);

  let snap = pool.snapshot('qingyu');
  assert.equal(snap.activeCount, 2);
  assert.equal(snap.queuedCount, 1);
  assert.equal(snap.idleCapacity, 0);
  assert.equal(snap.starboat.state, 'working');

  const prompt = buildSupervisorPoolPrompt(snap);
  assert.match(prompt, /pool_dispatch/);
  assert.match(prompt, /Task 3/);

  // Complete w1 -> w3 automatically drains into working slot
  pool.updateStatus(w1.id, { status: 'awaiting_review', artifactCount: 1 });
  // allow microtask drain
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(pool.get(w3.id)?.status, 'working');
  assert.equal(started.includes(w3.id), true);

  snap = pool.snapshot('qingyu');
  assert.equal(snap.attentionCount, 1);
  assert.equal(snap.starboat.state, 'needs_attention');

  // Stop w2
  await pool.stop(w2.id, 'Superseded');
  assert.equal(pool.get(w2.id)?.status, 'stopped');
  assert.equal(stopped[0].id, w2.id);
});

test('ArgoProtocolRouter enforces monotonic seq replay, truncated write guard, and unknown method errors', async () => {
  const router = new ArgoProtocolRouter({
    handshake: async () => ({
      protocolVersion: '1.0',
      pluginName: 'argo-runtime',
      dshVersion: '0.3.0-rc.4',
      hostProfile: 'embedded',
      runtimeMode: 'superagent',
      capabilities: ['fs.workspace', 'worker_pool', 'byok.config'],
      provider: {
        configured: false,
        baseUrl: 'https://api.deepseek.com/anthropic',
        protocol: 'anthropic',
        model: 'deepseek-chat',
        apiKeySet: false,
        apiKeyMasked: '',
        availableModels: [],
        source: 'unconfigured',
        updatedAt: new Date(0).toISOString(),
      },
      pool: new WorkerPoolManager().snapshot(),
      latestSeq: 0,
    }),
    health: async () => ({ ok: true }),
    configGet: async () => ({
      configured: false,
      baseUrl: '',
      protocol: 'openai',
      model: '',
      apiKeySet: false,
      apiKeyMasked: '',
      availableModels: [],
      source: 'unconfigured',
      updatedAt: new Date(0).toISOString(),
    }),
    configSet: async (input) => ({
      configured: true,
      baseUrl: input.baseUrl,
      protocol: 'openai',
      model: input.model ?? 'gpt-4.1',
      apiKeySet: true,
      apiKeyMasked: 'sk-1****9999',
      availableModels: [],
      source: 'stored',
      updatedAt: new Date().toISOString(),
    }),
    configTest: async () => ({
      ok: true,
      latencyMs: 12,
      resolvedProtocol: 'openai',
      endpoint: 'https://example.com/v1/models',
      models: ['m1'],
    }),
    poolOverview: async () => new WorkerPoolManager().snapshot(),
    poolList: async () => [],
    poolDispatch: async () => {
      throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.POOL_FULL, 'Pool is full');
    },
    poolInspect: async () => {
      throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.WORKER_NOT_FOUND, 'Not found');
    },
    poolSend: async () => ({ ok: true }),
    poolStop: async () => {
      throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.WORKER_NOT_FOUND, 'Not found');
    },
    workspaceWrite: async ({ path, content }) => ({
      path,
      content,
      etag: computeContentEtag(content),
      sizeBytes: content.length,
      truncated: false,
    }),
  });

  const seen = [];
  router.subscribe((ev) => seen.push(ev.seq));
  router.emit('status', { status: 'working' });
  router.emit('text_delta', { delta: 'hi' });
  router.emit('completed', { text: 'hi' });

  assert.deepEqual(seen, [1, 2, 3]);
  assert.deepEqual(
    router.eventsSince(1).map((e) => e.seq),
    [2, 3]
  );

  // Truncated preview overwrite rejected at protocol boundary
  const truncErr = await router.dispatch({
    jsonrpc: '2.0',
    id: 10,
    method: 'workspace.write',
    params: {
      argoSessionId: 's1',
      path: 'output/report.md',
      content: 'partial',
      sourceTruncated: true,
    },
  });
  assert.equal(truncErr.error.code, ARGO_RPC_ERROR_CODES.TRUNCATED_WRITE_FORBIDDEN);

  // Unknown method
  const unknown = await router.dispatch({
    jsonrpc: '2.0',
    id: 11,
    method: 'does.not.exist',
  });
  assert.equal(unknown.error.code, ARGO_RPC_ERROR_CODES.METHOD_NOT_FOUND);

  // ETag deterministic check
  assert.equal(computeContentEtag('hello'), computeContentEtag('hello'));
  assert.notEqual(computeContentEtag('hello'), computeContentEtag('hello!'));
});
