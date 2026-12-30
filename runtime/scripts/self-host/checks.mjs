import { setTimeout as sleep } from 'node:timers/promises';
import { getHealth, preview, rpc } from './transport.mjs';

/** Upper bound on a dispatched run reaching a terminal state (no model is ever called). */
const SETTLE_TIMEOUT_MS = 90_000;
const POLL_INTERVAL_MS = 500;
/** Capabilities a self-hosted node must advertise on top of a bare embedded host. */
const NODE_CAPABILITIES = ['local_node', 'remote_node', 'worker_pool', 'byok.config', 'dsh_plugins'];

function assertHandshake(result, label) {
  const problems = [];
  const expect = (ok, message) => {
    if (!ok) problems.push(message);
  };
  expect(result?.protocolVersion === '1.0', `protocolVersion ${result?.protocolVersion}`);
  expect(result?.pluginName === 'argo-runtime', `pluginName ${result?.pluginName}`);
  expect(result?.hostProfile === 'node', `hostProfile ${result?.hostProfile}`);
  expect(typeof result?.dshVersion === 'string' && result.dshVersion.length > 0, 'dshVersion missing');
  expect(result?.runtimeMode === 'superagent', `runtimeMode ${result?.runtimeMode}`);
  for (const capability of NODE_CAPABILITIES) {
    expect(Array.isArray(result?.capabilities) && result.capabilities.includes(capability), `capability ${capability} missing`);
  }
  expect(
    result?.provider?.configured === false && result.provider.apiKeySet === false && result.provider.apiKeyMasked === '',
    'provider must be unconfigured: no real model key exists in this run'
  );
  expect(
    Number.isInteger(result?.pool?.maxWorkers) && result.pool.maxWorkers >= 1 && Array.isArray(result.pool.workers),
    'pool snapshot missing'
  );
  expect(Number.isSafeInteger(result?.latestSeq) && result.latestSeq >= 0, `latestSeq ${result?.latestSeq}`);
  expect(
    result?.eventLog && result.eventLog.latestSeq === result.latestSeq && result.eventLog.earliestSeq <= result.latestSeq,
    `eventLog bounds ${JSON.stringify(result?.eventLog)}`
  );
  expect(result?.node?.id === 'local' && result.node.kind === 'local', 'own node descriptor missing');
  expect(typeof result?.selectedNode === 'string', 'selectedNode missing');
  if (problems.length) throw new Error(`${label}: ${problems.join('; ')}: ${preview(JSON.stringify(result))}`);
}

async function assertHealthy() {
  const health = await rpc('runtime.health');
  const problems = [];
  if (health?.ok !== true || health.hostProfile !== 'node' || health.protocolVersion !== '1.0') problems.push('envelope');
  if (health?.persistence?.store !== 'sqlite-wal' || !(health.persistence.schemaVersion >= 1)) {
    problems.push(`persistence ${JSON.stringify(health?.persistence)}`);
  }
  // Every run this probe starts is terminal before the container is stopped: nothing may look interrupted.
  if (!Array.isArray(health?.recovery?.interruptedRuns) || health.recovery.interruptedRuns.length > 0) {
    problems.push(`interrupted runs ${JSON.stringify(health?.recovery?.interruptedRuns)}`);
  }
  if (health?.recovery?.releasedDispatches !== 0) problems.push(`released dispatches ${health?.recovery?.releasedDispatches}`);
  const http = await getHealth();
  if (http.ok !== true || http.hostProfile !== 'node') problems.push('GET /v1/health');
  if (problems.length) throw new Error(`health: ${problems.join('; ')}: ${preview(JSON.stringify(health))}`);
}

/** Polls the worker until its run is over; the dispatch is key-less, so the run can only fail. */
async function waitSettled(workerId) {
  const deadline = Date.now() + SETTLE_TIMEOUT_MS;
  let worker = await rpc('pool.inspect', { workerId });
  while (worker.activeRunId || worker.status === 'working' || worker.status === 'queued') {
    if (Date.now() > deadline) {
      throw new Error(`worker ${workerId} did not settle within ${SETTLE_TIMEOUT_MS / 1000}s: ${preview(JSON.stringify(worker))}`);
    }
    await sleep(POLL_INTERVAL_MS);
    worker = await rpc('pool.inspect', { workerId });
  }
  return worker;
}

function assertProviderView(view, provider) {
  if (
    view?.baseUrl !== provider.baseUrl ||
    view.model !== provider.model ||
    view.protocol !== provider.protocol ||
    view.source !== 'stored' ||
    view.configured !== false ||
    view.apiKeySet !== false ||
    view.apiKeyMasked !== ''
  ) {
    throw new Error(`unexpected provider view: ${preview(JSON.stringify(view))}`);
  }
}

export { assertHandshake, assertHealthy, assertProviderView, waitSettled };
