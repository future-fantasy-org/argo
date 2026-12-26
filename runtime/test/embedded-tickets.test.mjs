import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {
  createEmbeddedArgoRuntime,
  createMemoryHostAdapter,
} from '../dist/host-embedded/index.js';
import { ARGO_RPC_ERROR_CODES } from '../dist/protocol.js';

const rpc = (rt, id, method, params) => rt.handleRpc({ jsonrpc: '2.0', id, method, params });

const chat = (message) =>
  new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message }] }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

/** OpenAI-compatible stub whose first completion is held until `release()` is called. */
function stubLlm(firstTurn) {
  const calls = [];
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url: String(url), body });
    if (calls.length === 1) {
      await gate;
      return firstTurn;
    }
    return chat({ role: 'assistant', content: 'Saved the result to output/9a.md.' });
  };
  return { calls, fetch, release };
}

const writeToolCall = new Response(
  JSON.stringify({
    choices: [
      {
        finish_reason: 'tool_calls',
        message: {
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id: 'call_write_1',
              type: 'function',
              function: {
                name: 'workspace_write',
                arguments: JSON.stringify({ path: 'output/9a.md', content: '1159' }),
              },
            },
          ],
        },
      },
    ],
  }),
  { status: 200, headers: { 'content-type': 'application/json' } }
);

async function waitFor(fn, predicate, attempts = 100) {
  for (let i = 0; i < attempts; i++) {
    const value = await fn();
    if (predicate(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('Condition was not met in time');
}

test('ticket.start returns before the model answers, polls to awaiting_review with its deliverable, and signs off', async () => {
  const llm = stubLlm(writeToolCall);
  const adapter = createMemoryHostAdapter({ fetch: llm.fetch });
  const rt = createEmbeddedArgoRuntime(adapter);

  const configured = await rpc(rt, 1, 'runtime.config.set', {
    baseUrl: 'https://llm.example/v1',
    apiKey: 'sk-test-1234567890',
    model: 'test-model',
  });
  assert.equal(configured.result.configured, true);
  assert.equal(configured.result.apiKeyMasked, 'sk-t****7890');

  const started = await Promise.race([
    rpc(rt, 2, 'ticket.start', { spaceId: 's1', actorId: 'u1', prompt: 'Compute 913+246', language: 'zh' }),
    new Promise((_, reject) => setTimeout(() => reject(new Error('ticket.start blocked on the turn')), 500)),
  ]);
  assert.ok(started.result, JSON.stringify(started));
  const ticketId = started.result.id;
  assert.match(ticketId, /^TK-/);
  assert.equal(started.result.workerId.length > 0, true);
  const view = (id, language) => rpc(rt, id, 'ticket.get', { ticketId, language });
  assert.equal(started.result.stage, 'working');
  assert.equal(started.result.pending, true);
  assert.equal(started.result.responseText, '执行中');
  assert.equal(started.result.artifactBody, '');

  const working = await view(3, 'zh');
  assert.equal(working.result.pending, true);
  assert.equal(working.result.allowedActions.length, 0);
  assert.equal((await rpc(rt, 4, 'ticket.approve', { ticketId })).error.code, ARGO_RPC_ERROR_CODES.INVALID_PARAMS);

  llm.release();
  const review = (await waitFor(() => view(5, 'zh'), (r) => !r.result.pending)).result;
  assert.equal(review.stage, 'awaiting_review');
  assert.equal(review.outcome, null);
  assert.equal(review.statusBadge.zh, '待验收');
  assert.equal(review.boatState, 'NeedsAttention');
  assert.deepEqual(review.allowedActions, ['open_canvas', 'sign_off', 'link_goal']);
  assert.equal(review.signedOff, false);
  assert.equal(review.responseText, 'Saved the result to output/9a.md.');
  assert.deepEqual(review.stepSummary, ['已生成 9a.md']);
  assert.equal(review.artifactTitle, '9a.md');
  assert.equal(review.artifactExt, 'MD');
  assert.equal(review.artifactPath, 'output/9a.md');
  assert.equal(review.artifactBody, '1159');
  // The deliverable is a real file in the isolated on-device workspace.
  assert.equal(
    await adapter.fs.readText(`/memory/workspaces/s1/${review.argoSessionId}/output/9a.md`),
    '1159'
  );

  const english = (await view(6, 'en')).result;
  assert.equal(english.statusBadge.en, 'Awaiting review');
  assert.deepEqual(english.stepSummary, ['Saved 9a.md']);

  const signed = await rpc(rt, 7, 'ticket.approve', { ticketId, language: 'zh' });
  assert.equal(signed.result.stage, 'ended');
  assert.equal(signed.result.outcome, 'completed');
  assert.equal(signed.result.signedOff, true);
  assert.equal(signed.result.statusBadge.zh, '已完成');
  assert.equal(signed.result.boatState, 'Completed');
  assert.deepEqual(signed.result.allowedActions, ['open_canvas', 'link_goal']);
  assert.equal(signed.result.artifactBody, '1159');
  assert.equal((await view(8, 'zh')).result.signedOff, true);
  assert.equal(
    (await rpc(rt, 9, 'ticket.approve', { ticketId })).error.code,
    ARGO_RPC_ERROR_CODES.INVALID_PARAMS
  );

  const pool = await rpc(rt, 10, 'pool.overview', { spaceId: 's1' });
  assert.equal(pool.result.workers.find((w) => w.id === review.workerId).status, 'completed');
  assert.equal(pool.result.starboat.state, 'completed');
  assert.equal(llm.calls.length, 2);
  assert.ok(llm.calls[0].url.endsWith('/v1/chat/completions'));
  assert.equal(llm.calls[0].body.stream, false);
});

test('Tickets fail honestly: unknown ids, missing credentials, and provider errors become blocked', async () => {
  const unauthorized = new Response('{"error":"invalid api key"}', { status: 401 });
  const llm = stubLlm(unauthorized);
  const rt = createEmbeddedArgoRuntime(createMemoryHostAdapter({ fetch: llm.fetch }));

  assert.equal(
    (await rpc(rt, 1, 'ticket.get', { ticketId: 'TK-NOPE' })).error.code,
    ARGO_RPC_ERROR_CODES.NOT_FOUND
  );
  assert.equal(
    (await rpc(rt, 2, 'ticket.start', { spaceId: 's1', prompt: '   ' })).error.code,
    ARGO_RPC_ERROR_CODES.INVALID_PARAMS
  );
  assert.equal(
    (await rpc(rt, 3, 'ticket.approve', {})).error.code,
    ARGO_RPC_ERROR_CODES.INVALID_PARAMS
  );

  // No BYOK config yet: the ticket must block instead of pretending to succeed.
  const missing = (await rpc(rt, 4, 'ticket.start', { spaceId: 's1', prompt: 'do work' })).result;
  const blocked = await waitFor(
    () => rpc(rt, 5, 'ticket.get', { ticketId: missing.id }),
    (r) => !r.result.pending
  );
  assert.equal(blocked.result.stage, 'blocked');
  assert.equal(blocked.result.signedOff, false);
  assert.equal(blocked.result.boatState, 'NeedsAttention');
  assert.match(blocked.result.responseText, /MISSING_CREDENTIAL/);
  assert.equal(llm.calls.length, 0);

  // Configured, but the provider rejects the key: surface the provider failure verbatim.
  await rpc(rt, 6, 'runtime.config.set', { baseUrl: 'https://llm.example/v1', apiKey: 'sk-bad' });
  llm.release();
  const failing = (await rpc(rt, 7, 'ticket.start', { spaceId: 's1', prompt: 'do work' })).result;
  const failed = await waitFor(
    () => rpc(rt, 8, 'ticket.get', { ticketId: failing.id }),
    (r) => !r.result.pending
  );
  assert.equal(failed.result.stage, 'blocked');
  assert.match(failed.result.responseText, /LLM HTTP 401/);
});

test('The embedded browser bundle boots without Node.js and exposes the runtime global', () => {
  const src = fs.readFileSync(new URL('../dist/embedded/argo-embedded.js', import.meta.url), 'utf8');
  assert.ok(src.length > 10_000, 'bundle should contain the embedded runtime');
  // Quoted `node:` specifiers only — minified `{node: t}` shorthands are not imports.
  assert.doesNotMatch(src, /["']node:[a-z_/]+["']/);
  assert.doesNotMatch(src, /\brequire\(\s*["']/);

  const sandbox = {};
  vm.runInNewContext(src, sandbox);
  assert.equal(typeof sandbox.ArgoEmbeddedRuntime.createRuntime, 'function');
  assert.equal(sandbox.ArgoEmbeddedRuntime.protocolVersion, '1.0');
  assert.equal(typeof sandbox.ArgoEmbeddedRuntime.createMemoryHostAdapter, 'function');
});
