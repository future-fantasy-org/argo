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
