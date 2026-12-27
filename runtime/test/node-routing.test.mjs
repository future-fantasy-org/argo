import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { test } from 'node:test';
import { launchNode } from './helpers/node-host.mjs';
import { resolveListenPolicy } from '../dist/host-node/listenPolicy.js';
import { closeArgoDatabase } from '../dist/store/sqliteDatabase.js';
import { RunStore, SessionRecordStore } from '../dist/store/sessionStore.js';

test('non-loopback bindings require an explicit bearer credential', () => {
  assert.throws(() => resolveListenPolicy('0.0.0.0', ''));
  assert.throws(() => resolveListenPolicy('::', 'short'));
  assert.equal(resolveListenPolicy('127.0.0.1', '').loopback, true);
});

test('two hosts route explicitly and by default, with durable deduplication', { timeout: 90_000 }, async t => {
  const local = await launchNode(t);
  const peer = await launchNode(t);
  const target = 'remote:b';
  const config = { id: 'b', url: peer.url, token: peer.token };
  const registry = await local.rpc('runtime.nodes.upsert', config);
  assert.equal(JSON.stringify(registry).includes(peer.token), false);
  assert.equal((await local.rpc('runtime.nodes.probe', { id: 'b' })).ok, true);
  await local.rpc('runtime.nodes.select', { target });
  const work = { prompt: 'return 1', idempotencyKey: randomUUID() };
  const remote = await local.rpc('pool.dispatch', work);
  assert.equal(remote.nodeId, target);
  assert.ok(remote.ticketId);
  const here = await local.rpc('pool.dispatch', { ...work, targetNode: 'local', idempotencyKey: randomUUID() });
  assert.ok(here.ticketId);
  const workers = await peer.rpc('pool.list');
  assert.ok(JSON.stringify(workers).includes(remote.ticketId));
  assert.ok(!JSON.stringify(workers).includes(here.ticketId));
  await local.restart();
  assert.equal((await local.rpc('runtime.nodes.list')).selected, target);
  assert.equal((await local.rpc('pool.dispatch', work)).ticketId, remote.ticketId);
  await assert.rejects(local.rpc('pool.dispatch', { ...work, targetNode: 'local' }));
  await assert.rejects(local.rpc('runtime.nodes.upsert', { id: 'b', url: 'http://worker.example' }));
  const edited = await local.rpc('runtime.nodes.upsert', { id: 'b', url: 'https://worker.example' });
  assert.equal(edited.nodes.find(node => node.id === target).tokenSet, false);
});

test('restart reconciles a durable in-flight run without executing it again', { timeout: 60_000 }, async t => {
  const host = await launchNode(t);
  const dir = join(host.root, 'data');
  const session = { argoSessionId: 'demo', dshSessionId: 'ds', workspacePath: host.root, spaceId: 'space', ownerId: 'user' };
  const now = new Date().toISOString();
  new SessionRecordStore(dir).upsert({ ...session, activeRunId: 'run' });
  new RunStore(dir).upsert({
    ...session, runId: 'run', traceId: 'trace', status: 'running', createdAt: now, updatedAt: now,
  });
  closeArgoDatabase(dir);
  await host.restart();
  const params = { argoSessionId: session.argoSessionId };
  const result = await host.rpc('session.reconcile', params);
  assert.equal(result.recommendation, 'verify_before_retry');
  assert.equal(result.lastRun.status, 'uncertain');
  assert.equal(result.inFlightRunId, null);
  const response = await fetch(host.url + '/v1/rpc/events?fromSeq=0', {
    headers: { Authorization: 'Bearer ' + host.token }, signal: AbortSignal.timeout(5000),
  });
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let data = '';
  while (!data.includes('\n\n')) {
    const chunk = await reader.read();
    assert.equal(chunk.done, false);
    data += chunk.value;
  }
  await reader.cancel();
  const event = JSON.parse(data.match(/^data: (.*)$/m)[1]).params;
  assert.equal(event.runId, 'run');
  assert.equal(event.type, 'uncertain');
  assert.equal(event.seq, result.latestSeq);
});
