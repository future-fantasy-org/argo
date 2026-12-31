import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';

async function startGateway(t, token) {
  const root = await mkdtemp(join(tmpdir(), 'argo-gateway-contract-'));
  const child = spawn(process.execPath, ['dist/launcher.js'], {
    cwd: new URL('..', import.meta.url),
    stdio: ['ignore', 'pipe', 'ignore'],
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      HOME: root,
      USERPROFILE: root,
      DSH_HOME: join(root, 'dsh'),
      ARGO_RUNTIME_HOST: '127.0.0.1',
      ARGO_RUNTIME_PORT: '0',
      ARGO_RUNTIME_TOKEN: token,
      ARGO_RUNTIME_DATA_DIR: join(root, 'data'),
    },
  });
  t.after(async () => {
    try {
      if (child.exitCode === null && child.signalCode === null) {
        const exited = once(child, 'exit');
        child.kill('SIGTERM');
        const force = setTimeout(() => child.kill('SIGKILL'), 5000);
        await exited.finally(() => clearTimeout(force));
      }
    } finally {
      await rm(root, { recursive: true, force: true, maxRetries: 3 });
    }
  });

  // Launcher stdout contains the private handshake. Never forward it to test output.
  const lines = createInterface({ input: child.stdout, signal: AbortSignal.timeout(30_000) });
  for await (const line of lines) {
    if (!line.startsWith('{')) continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      continue;
    }
    if (message.type === 'argo-runtime-ready' && message.port) {
      child.stdout.resume();
      return `http://127.0.0.1:${message.port}`;
    }
  }
  throw new Error('Gateway exited or timed out before readiness');
}

async function readEvents(response, count, checkSecrets) {
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /^text\/event-stream/i);
  const events = [];
  let buffer = '';
  // Breaking out of the async iterator cancels the HTTP stream before reconnecting.
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    const frames = (buffer + chunk).split(/\r?\n\r?\n/);
    buffer = frames.pop();
    for (const frame of frames) {
      checkSecrets(frame);
      const data = frame.match(/^data: *(.*)$/m);
      if (!data) continue;
      const { jsonrpc, method, params } = JSON.parse(data[1]);
      assert.equal(jsonrpc, '2.0');
      assert.equal(method, 'argo.event');
      assert.ok(Number.isSafeInteger(params.seq));
      assert.equal(frame.match(/^id: *(\d+)$/m)?.[1], String(params.seq));
      assert.equal(params.type, 'config_update');
      events.push({ seq: params.seq, model: params.payload.provider.model });
      if (events.length === count) return events;
    }
  }
  assert.fail('SSE stream closed before all expected events arrived');
}

test('Argo gateway HTTP/SSE contract', { timeout: 60_000 }, async (t) => {
  const token = randomUUID();
  const wrongToken = randomUUID();
  const apiKey = randomUUID();
  const baseUrl = await startGateway(t, token);

  function checkSecrets(text) {
    for (const secret of [token, wrongToken, apiKey]) {
      assert.ok(!text.includes(secret), 'Gateway exposed a credential');
    }
  }

  function request(path, bearer, method = 'GET', body) {
    const headers = {};
    if (bearer) headers.authorization = `Bearer ${bearer}`;
    if (body) headers['content-type'] = 'application/json';
    return fetch(baseUrl + path, {
      method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
    });
  }

  const handshake = (bearer) => request('/v1/rpc', bearer, 'POST', {
    jsonrpc: '2.0', id: 1, method: 'runtime.handshake', params: {},
  });
  const subscribe = (bearer, seq) => request(`/v1/rpc/events?fromSeq=${seq}`, bearer);

  async function readJson(response) {
    assert.equal(response.status, 200);
    const text = await response.text();
    checkSecrets(text);
    return JSON.parse(text);
  }

  async function update(model) {
    const view = await readJson(await request('/v1/config', token, 'PUT', {
      baseUrl: 'http://127.0.0.1:1/v1', model, apiKey,
    }));
    assert.equal(view.model, model);
  }

  await t.test('rejects missing and wrong Bearer credentials on both transports', async () => {
    for (const bearer of [undefined, wrongToken]) {
      for (const send of [handshake, (value) => subscribe(value, 0)]) {
        const response = await send(bearer);
        checkSecrets(await response.text());
        assert.equal(response.status, 401);
      }
    }
  });

  await t.test('idle SSE opens without waiting for the first event', async () => {
    const { result } = await readJson(await handshake(token));
    const health = await readJson(await request('/v1/health', token));
    const { result: node } = await readJson(await request('/v1/rpc', token, 'POST', {
      jsonrpc: '2.0', id: 2, method: 'runtime.health', params: {},
    }));
    assert.equal(node.persistence.store, 'sqlite-wal');
    assert.deepEqual(health.workerPool, node.workerPool);
    assert.equal(health.providerConfigured, node.providerConfigured);
    assert.equal(health.dshVersion, node.dshVersion);
    assert.ok(health.capabilities.includes('workspace-write'));
    assert.ok(node.capabilities.includes('worker_pool'));
    assert.ok(health.dshVersion);
    assert.equal(health.dshVersion, result.dshVersion);
    const idle = await subscribe(token, result.latestSeq);
    await update('live-after-idle');
    const [event] = await readEvents(idle, 1, checkSecrets);
    assert.equal(event.model, 'live-after-idle');
    assert.ok(event.seq > result.latestSeq);
  });

  await t.test('replays only missed events in order after disconnect', async () => {
    const { jsonrpc, id, result } = await readJson(await handshake(token));
    assert.equal(jsonrpc, '2.0');
    assert.equal(id, 1);
    assert.equal(result.hostProfile, 'node');
    assert.ok(Number.isSafeInteger(result.latestSeq) && result.latestSeq >= 0);

    await update('before-disconnect');
    const [first] = await readEvents(await subscribe(token, result.latestSeq), 1, checkSecrets);
    assert.equal(first.model, 'before-disconnect');
    assert.ok(first.seq > result.latestSeq);

    await update('missed-one');
    await update('missed-two');
    const replay = await readEvents(await subscribe(token, first.seq), 2, checkSecrets);
    assert.deepEqual(replay.map((event) => event.model), ['missed-one', 'missed-two']);
    assert.ok(first.seq < replay[0].seq && replay[0].seq < replay[1].seq);
    const final = await readJson(await handshake(token));
    assert.equal(final.result.latestSeq, replay[1].seq);
  });
});

test('HTTP route groups preserve scoped writes and reject unknown paths', { timeout: 60_000 }, async (t) => {
  const token = randomUUID();
  const baseUrl = await startGateway(t, token);
  async function request(path, method = 'GET', body, expected = 200) {
    const response = await fetch(baseUrl + path, {
      method,
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(response.status, expected, method + ' ' + path);
    return response.json();
  }

  const goal = await request('/v1/agent/goals', 'POST', {
    orgId: 'alpha', spaceId: 'work', title: 'Initial',
  });
  const target = '/v1/agent/goals/' + encodeURIComponent(goal.id);
  await request(target + '?orgId=alpha&spaceId=other', 'PATCH', { title: 'Blocked' }, 404);
  const updated = await request(target + '?orgId=beta&spaceId=work', 'PATCH', {
    orgId: 'alpha', title: 'Updated',
  });
  assert.equal(updated.title, 'Updated');
  const instructions = '/v1/agent/feed-instructions?orgId=alpha&spaceId=work&actorId=';
  await request(instructions + 'first', 'PUT', { actorId: 'second', instructions: 'Private' });
  assert.equal((await request(instructions + 'first')).instructions, '');
  assert.equal((await request(instructions + 'second')).instructions, 'Private');
  for (const path of ['/v1/runs/start', '/v1/sessions/ask', '/v1/superagent/tickets']) {
    await request(path, 'POST', {}, 400);
  }
  await request('/v1/sessions/unknown/files', 'GET', undefined, 404);
  assert.deepEqual(await request('/v1/unknown', 'GET', undefined, 404), { error: 'Not found' });
});
