import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import test from 'node:test';

import {
  fetchRuntime,
  parseRemoteHandshake,
  probeRemoteNode,
} from '../dist/main/runtimeConnection.js';
import { DesktopBridgeError } from '../dist/shared/bridge.js';

const VALID_HANDSHAKE = {
  protocolVersion: '1.0',
  pluginName: 'argo-runtime',
  dshVersion: '0.3.0-rc.4',
  hostProfile: 'node',
  runtimeMode: 'superagent',
  capabilities: ['fs.workspace', 'bash'],
  provider: { configured: true },
  pool: { activeCount: 0, maxWorkers: 3 },
  latestSeq: 7,
};

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')));
  });
}

function startNodeServer(t, options = {}) {
  const seen = [];
  const server = http.createServer(async (req, res) => {
    const body = req.method === 'POST' ? await readJsonBody(req) : null;
    seen.push({ url: req.url, method: req.method, authorization: req.headers.authorization ?? null, body });
    res.setHeader('Content-Type', 'application/json');
    if (options.redirectTo) {
      res.writeHead(options.redirectStatus ?? 302, { Location: `${options.redirectTo}${req.url}` });
      res.end();
      return;
    }
    if (options.hang) return;
    if (options.token && req.headers.authorization !== `Bearer ${options.token}`) {
      res.writeHead(401);
      // Echo the presented credential so the test proves the probe redacts it from its result.
      res.end(JSON.stringify({ error: `Unauthorized for ${req.headers.authorization}` }));
      return;
    }
    if (req.method === 'GET' && req.url === '/v1/health') {
      res.end(JSON.stringify(options.health ?? { ok: true, hostProfile: 'node', protocolVersion: '1.0' }));
      return;
    }
    if (req.method === 'POST' && req.url === '/v1/rpc' && body?.method === 'runtime.handshake') {
      const result = options.handshake ?? VALID_HANDSHAKE;
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: options.fixedResponseId ?? body.id,
          ...(options.rpcError ? { error: options.rpcError } : { result }),
        })
      );
      return;
    }
    res.writeHead(404);
    res.end(JSON.stringify({ error: 'Not Found' }));
  });
  const baseUrl = listen(server);
  t.after(() => server.close());
  return { baseUrl, seen };
}

const PROBE = { id: 'qa', name: 'QA', baseUrl: '', token: 'probe-token-000000' };

test('probeRemoteNode accepts a full argo-host-node and reports verified handshake facts', async (t) => {
  const node = await startNodeServer(t);
  const result = await probeRemoteNode({ ...PROBE, baseUrl: await node.baseUrl });

  assert.equal(result.ok, true);
  assert.equal(result.nodeId, 'qa');
  assert.equal(result.hostProfile, 'node');
  assert.equal(result.protocolVersion, '1.0');
  assert.equal(result.dshVersion, '0.3.0-rc.4');
  assert.equal(result.runtimeMode, 'superagent');
  assert.equal(result.latestSeq, 7);
  assert.deepEqual(result.capabilities, ['fs.workspace', 'bash']);

  // The bearer token only ever travels in the Authorization header of the two probe requests.
  const seen = await node.seen;
  assert.deepEqual(
    seen.map((r) => `${r.method} ${r.url}`),
    ['GET /v1/health', 'POST /v1/rpc']
  );
  for (const request of seen) {
    assert.equal(request.authorization, `Bearer ${PROBE.token}`);
    assert.equal(request.url.includes(PROBE.token), false, 'token must never appear in a URL');
  }
  const probeId = seen[1].body.id;
  assert.notEqual(probeId, 'argo-desktop-probe', 'probe request id must not be a fixed constant');
});

test('probeRemoteNode rejects partial, embedded, foreign, and version-mismatched handshakes', async (t) => {
  const cases = [
    ['missing', {}, /missing|invalid/i],
    ['embedded', { hostProfile: 'embedded', protocolVersion: '1.0' }, /"embedded" host/],
    ['incompatible', { hostProfile: 'node', protocolVersion: '99.0' }, /Argo Protocol "99\.0"/],
    ['foreign plugin', { ...VALID_HANDSHAKE, pluginName: 'other-runtime' }, /plugin "other-runtime"/],
    ['bad runtimeMode', { ...VALID_HANDSHAKE, runtimeMode: 'yolo' }, /runtimeMode/],
    ['bad latestSeq', { ...VALID_HANDSHAKE, latestSeq: -1 }, /latestSeq/],
    ['bad capabilities', { ...VALID_HANDSHAKE, capabilities: 'all' }, /capabilities/],
    ['empty dshVersion', { ...VALID_HANDSHAKE, dshVersion: '' }, /dshVersion/],
  ];
  for (const [name, handshake, reason] of cases) {
    const node = await startNodeServer(t, { handshake });
    const result = await probeRemoteNode({ ...PROBE, baseUrl: await node.baseUrl });
    assert.equal(result.ok, false, `${name}: handshake must be refused`);
    assert.equal(result.errorCode, 'NODE_INCOMPATIBLE', `${name}: ${result.error}`);
    assert.match(result.error, reason, `${name}: unexpected reason`);
  }
});

test('probeRemoteNode rejects mismatched ids, JSON-RPC errors, and degraded health', async (t) => {
  // A canned response with a fixed id cannot pass as the reply to our unique request.
  const canned = await startNodeServer(t, { fixedResponseId: 'argo-desktop-probe' });
  const cannedResult = await probeRemoteNode({ ...PROBE, baseUrl: await canned.baseUrl });
  assert.equal(cannedResult.ok, false);
  assert.equal(cannedResult.errorCode, 'NODE_INCOMPATIBLE');
  assert.match(cannedResult.error, /id does not match/);

  const errored = await startNodeServer(t, { rpcError: { code: -32601, message: 'Method not found' } });
  const erroredResult = await probeRemoteNode({ ...PROBE, baseUrl: await errored.baseUrl });
  assert.equal(erroredResult.ok, false);
  assert.equal(erroredResult.errorCode, 'NODE_INCOMPATIBLE');
  assert.match(erroredResult.error, /-32601/);

  const embeddedHealth = await startNodeServer(t, { health: { ok: true, hostProfile: 'embedded' } });
  const embeddedResult = await probeRemoteNode({ ...PROBE, baseUrl: await embeddedHealth.baseUrl });
  assert.equal(embeddedResult.ok, false);
  assert.equal(embeddedResult.errorCode, 'NODE_INCOMPATIBLE');
  assert.match(embeddedResult.error, /"embedded" host/);

  const notOk = await startNodeServer(t, { health: { ok: false } });
  const notOkResult = await probeRemoteNode({ ...PROBE, baseUrl: await notOk.baseUrl });
  assert.equal(notOkResult.ok, false);
  assert.equal(notOkResult.errorCode, 'NODE_UNREACHABLE');
});

test('probeRemoteNode reports auth failures without leaking the token that the node echoed back', async (t) => {
  const node = await startNodeServer(t, { token: 'correct-token-111111' });
  const baseUrl = await node.baseUrl;

  const wrong = await probeRemoteNode({ ...PROBE, baseUrl });
  assert.equal(wrong.ok, false);
  assert.equal(wrong.errorCode, 'NODE_AUTH_FAILED');
  assert.equal(wrong.error.includes(PROBE.token), false, 'presented token must be redacted from the error');
  assert.match(wrong.error, /HTTP 401/);

  const missing = await probeRemoteNode({ ...PROBE, baseUrl, token: '' });
  assert.equal(missing.ok, false);
  assert.equal(missing.errorCode, 'NODE_AUTH_FAILED');

  const right = await probeRemoteNode({ ...PROBE, baseUrl, token: 'correct-token-111111' });
  assert.equal(right.ok, true);
  assert.equal(JSON.stringify(right).includes('correct-token-111111'), false);
});

test('authenticated requests refuse redirects and never forward the bearer token to the target', async (t) => {
  const target = http.createServer((req, res) => {
    targetRequests.push({ url: req.url, authorization: req.headers.authorization ?? null });
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: true, hostProfile: 'node' }));
  });
  const targetRequests = [];
  const targetUrl = await listen(target);
  t.after(() => target.close());

  for (const status of [301, 302, 303, 307, 308]) {
    const redirector = await startNodeServer(t, { redirectTo: targetUrl, redirectStatus: status });
    const endpoint = { kind: 'remote', id: 'qa', name: 'QA', baseUrl: await redirector.baseUrl, token: PROBE.token };

    await assert.rejects(
      // `redirect: 'follow'` in the caller's init must not be able to re-enable following.
      fetchRuntime(endpoint, '/v1/health', { method: 'GET', redirect: 'follow' }),
      (err) => err instanceof DesktopBridgeError && err.code === 'NODE_UNREACHABLE' && new RegExp(`redirected with HTTP ${status}`).test(err.message)
    );

    const probed = await probeRemoteNode({ ...PROBE, baseUrl: endpoint.baseUrl });
    assert.equal(probed.ok, false, `HTTP ${status}`);
    assert.equal(probed.errorCode, 'NODE_UNREACHABLE');
    assert.match(probed.error, /redirect/i);
  }

  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(targetRequests, [], 'the redirect target must never be contacted with the token');
});

test('probeRemoteNode turns a silent node into an explicit timeout', async (t) => {
  const node = await startNodeServer(t, { hang: true });
  const result = await probeRemoteNode({ ...PROBE, baseUrl: await node.baseUrl }, 200);
  assert.equal(result.ok, false);
  assert.equal(result.errorCode, 'NODE_UNREACHABLE');
  assert.match(result.error, /did not answer within 200ms/);
  assert.equal(result.error.includes(PROBE.token), false);
});

test('parseRemoteHandshake is strict about the envelope shape', () => {
  assert.equal(parseRemoteHandshake(null, 'id').ok, false);
  assert.equal(parseRemoteHandshake([], 'id').ok, false);
  assert.equal(parseRemoteHandshake({ jsonrpc: '1.0', id: 'id', result: VALID_HANDSHAKE }, 'id').ok, false);
  assert.equal(parseRemoteHandshake({ jsonrpc: '2.0', id: 'other', result: VALID_HANDSHAKE }, 'id').ok, false);
  assert.deepEqual(parseRemoteHandshake({ jsonrpc: '2.0', id: 'id', result: VALID_HANDSHAKE }, 'id'), {
    ok: true,
    facts: {
      protocolVersion: '1.0',
      dshVersion: '0.3.0-rc.4',
      runtimeMode: 'superagent',
      latestSeq: 7,
      capabilities: ['fs.workspace', 'bash'],
    },
  });
});
