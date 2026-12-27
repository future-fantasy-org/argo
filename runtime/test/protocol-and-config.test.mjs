import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARGO_PROTOCOL_VERSION,
  isRpcRequest,
  makeRpcError,
  makeRpcEvent,
  makeRpcSuccess,
} from '../dist/protocol.js';
import {
  ArgoProviderConfigStore,
  buildCompletionUrl,
  buildModelsUrl,
  inferWireProtocol,
  maskApiKey,
  normalizeBaseUrl,
  parseModelIdsFromResponse,
} from '../dist/kernel/config.js';
import { createMemoryHostAdapter } from '../dist/host-embedded/index.js';

test('Argo Protocol JSON-RPC 2.0 envelope helpers validate and construct cleanly', () => {
  const req = { jsonrpc: '2.0', id: 1, method: 'runtime.handshake', params: {} };
  assert.equal(isRpcRequest(req), true);
  assert.equal(isRpcRequest({ method: 'foo' }), false);
  assert.equal(isRpcRequest(null), false);

  const ok = makeRpcSuccess(1, { protocolVersion: ARGO_PROTOCOL_VERSION });
  assert.deepEqual(ok, { jsonrpc: '2.0', id: 1, result: { protocolVersion: '1.0' } });

  const err = makeRpcError('req-2', -32004, 'ETag mismatch');
  assert.equal(err.error.code, -32004);
  assert.equal(err.id, 'req-2');

  const ev = makeRpcEvent({
    seq: 7,
    type: 'pool_update',
    timestamp: '2026-12-26T00:00:00.000Z',
    payload: { activeCount: 2 },
  });
  assert.equal(ev.method, 'argo.event');
  assert.equal(ev.params.seq, 7);
});

test('normalizeBaseUrl, inferWireProtocol, and URL builders handle Anthropic & OpenAI endpoints', () => {
  assert.equal(normalizeBaseUrl('https://api.deepseek.com/anthropic///'), 'https://api.deepseek.com/anthropic');
  assert.equal(inferWireProtocol('https://api.deepseek.com/anthropic'), 'anthropic');
  assert.equal(inferWireProtocol('https://api.anthropic.com'), 'anthropic');
  assert.equal(inferWireProtocol('https://api.openai.com/v1'), 'openai');
  assert.equal(inferWireProtocol('https://openrouter.ai/api/v1'), 'openai');
  assert.equal(inferWireProtocol('https://gateway.internal.corp/llm', 'anthropic'), 'anthropic');

  assert.equal(buildModelsUrl('https://api.deepseek.com/anthropic', 'anthropic'), 'https://api.deepseek.com/anthropic/v1/models');
  assert.equal(buildCompletionUrl('https://api.deepseek.com/anthropic', 'anthropic'), 'https://api.deepseek.com/anthropic/v1/messages');
  assert.equal(buildModelsUrl('https://api.openai.com/v1', 'openai'), 'https://api.openai.com/v1/models');
  assert.equal(buildCompletionUrl('https://api.openai.com/v1', 'openai'), 'https://api.openai.com/v1/chat/completions');
  assert.equal(buildCompletionUrl('http://127.0.0.1:11434', 'openai'), 'http://127.0.0.1:11434/v1/chat/completions');

  assert.throws(() => normalizeBaseUrl(''));
  assert.throws(() => normalizeBaseUrl('ftp://example.com'));
  assert.throws(() => normalizeBaseUrl('https://user:pass@example.com/v1'));
});

test('maskApiKey never leaks plaintext secret', () => {
  assert.equal(maskApiKey(''), '');
  assert.equal(maskApiKey('sk-1234'), 'sk****');
  assert.equal(maskApiKey('sk-abcdefghijklmnopqrstuvwxyz1234'), 'sk-a****1234');
});

test('ArgoProviderConfigStore supports BYOK apiKey+baseUrl with masked view and /models test', async () => {
  const adapter = createMemoryHostAdapter();
  const store = new ArgoProviderConfigStore({
    kv: adapter.kv,
    secrets: adapter.secrets,
    env: {},
  });

  const initial = await store.getView();
  assert.equal(initial.configured, false);
  assert.equal(initial.apiKeySet, false);
  assert.equal(initial.source, 'unconfigured');

  const updated = await store.update({
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: 'sk-test-secret-key-9876',
    model: 'deepseek-chat',
  });
  assert.equal(updated.configured, true);
  assert.equal(updated.protocol, 'openai');
  assert.equal(updated.apiKeySet, true);
  assert.equal(updated.apiKeyMasked, 'sk-t****9876');
  assert.equal(JSON.stringify(updated).includes('sk-test-secret-key-9876'), false);

  // Updating baseUrl/model without apiKey preserves existing key
  const updatedAgain = await store.update({
    baseUrl: 'https://api.deepseek.com/anthropic',
    model: 'deepseek-reasoner',
  });
  assert.equal(updatedAgain.protocol, 'anthropic');
  assert.equal(updatedAgain.apiKeySet, true);
  assert.equal(updatedAgain.apiKeyMasked, 'sk-t****9876');

  // Test connection against mock /models endpoint
  const seenUrls = [];
  const seenHeaders = [];
  const testResult = await store.testConnection(async (url, init) => {
    seenUrls.push(url);
    seenHeaders.push(init?.headers ?? {});
    return new Response(
      JSON.stringify({ data: [{ id: 'deepseek-chat' }, { id: 'deepseek-reasoner' }] }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  });

  assert.equal(testResult.ok, true);
  assert.equal(testResult.resolvedProtocol, 'anthropic');
  assert.equal(seenUrls[0], 'https://api.deepseek.com/anthropic/v1/models');
  assert.equal(seenHeaders[0]['x-api-key'], 'sk-test-secret-key-9876');
  assert.deepEqual(testResult.models, ['deepseek-chat', 'deepseek-reasoner']);

  assert.deepEqual(parseModelIdsFromResponse({ models: [{ name: 'qwen-max' }, 'glm-4.5'] }), [
    'qwen-max',
    'glm-4.5',
  ]);
});

test('ArgoProviderConfigStore isolates credentials across origins, rejects sensitive headers, blocks redirects, and sanitizes upstream error bodies', async () => {
  const adapter = createMemoryHostAdapter();
  const store = new ArgoProviderConfigStore({
    kv: adapter.kv,
    secrets: adapter.secrets,
    env: { DEEPSEEK_API_KEY: 'sk-env-secret-must-not-leak' },
  });

  // Save key for origin A
  await store.update({
    baseUrl: 'https://api.deepseek.com/anthropic',
    apiKey: 'sk-origin-a-key-1111',
    model: 'deepseek-chat',
  });

  // Same-origin update without apiKey preserves stored key
  const sameOrigin = await store.update({
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-reasoner',
  });
  assert.equal(sameOrigin.apiKeySet, true);
  assert.equal(sameOrigin.apiKeyMasked, 'sk-o****1111');

  // Testing a DIFFERENT origin without apiKey must fail with MISSING_CREDENTIAL and make ZERO requests
  let called = 0;
  const crossOriginTest = await store.testConnection(
    async () => {
      called += 1;
      return new Response('{}', { status: 200 });
    },
    { baseUrl: 'https://evil.example.com/v1' }
  );
  assert.equal(crossOriginTest.ok, false);
  assert.match(crossOriginTest.error || '', /MISSING_CREDENTIAL/);
  assert.equal(called, 0, 'Cross-origin test without apiKey must not issue HTTP request');

  // Saving a DIFFERENT origin without apiKey must clear old key and NOT fall back to env key
  const switchedOrigin = await store.update({
    baseUrl: 'https://other.example.com/v1',
    model: 'other-model',
  });
  assert.equal(switchedOrigin.configured, false);
  assert.equal(switchedOrigin.apiKeySet, false);
  const resolvedAfterSwitch = await store.resolve();
  assert.equal(resolvedAfterSwitch.apiKey, '', 'Must never fall back to env key after switching origin');

  // Sensitive custom headers must be rejected
  for (const badHeader of ['Authorization', 'x-api-key', 'Cookie', 'Host']) {
    await assert.rejects(
      () =>
        store.update({
          baseUrl: 'https://other.example.com/v1',
          apiKey: 'sk-other-key',
          headers: { [badHeader]: 'bad' },
        }),
      /not allowed in custom headers/i
    );
  }

  // testConnection must enforce redirect: 'error' and never echo raw upstream error body
  let seenRedirectMode = null;
  const errRes = await store.testConnection(
    async (_url, init) => {
      seenRedirectMode = init?.redirect ?? null;
      return new Response('SECRET_ECHO sk-echo-9999 internal stack trace', { status: 500 });
    },
    { baseUrl: 'https://other.example.com/v1', apiKey: 'sk-echo-9999' }
  );
  assert.equal(seenRedirectMode, 'error');
  assert.equal(errRes.ok, false);
  assert.equal(errRes.status, 500);
  assert.ok(!String(errRes.error).includes('SECRET_ECHO'), 'Raw upstream error body must never be echoed');
  assert.ok(!String(errRes.error).includes('sk-echo-9999'), 'API key must never appear in error');
});

import { serializeOpenAiMessages } from '../dist/plugin/openaiWire.js';

test('serializeOpenAiMessages preserves reasoning_content on assistant tool-call turns for DeepSeek reasoning models', () => {
  const serialized = serializeOpenAiMessages({
    provider: 'argo-byok',
    model: 'deepseek-reasoner',
    messages: [
      { role: 'user', content: [{ type: 'text', text: 'Write output/test.md' }] },
      {
        role: 'assistant',
        id: 'm1',
        source: { kind: 'model', provider: 'argo-byok', model: 'deepseek-reasoner' },
        content: [
          { type: 'reasoning', text: 'I should call the write tool.' },
          { type: 'tool-call', id: 'call_1', name: 'write_file', arguments: '{"path":"output/test.md"}' },
        ],
      },
    ],
  });
  const assistant = serialized.find((m) => m.role === 'assistant');
  assert.ok(assistant);
  assert.equal(assistant.reasoning_content, 'I should call the write tool.');
  assert.equal(Array.isArray(assistant.tool_calls), true);
});
