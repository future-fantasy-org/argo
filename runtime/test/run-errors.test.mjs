import assert from 'node:assert/strict';
import test from 'node:test';
import { ARGO_RUN_ERROR_CODES, classifyRunError, redactSecrets } from '../dist/kernel/runErrors.js';

function llmError(message, code, options) {
  const err = new Error(message, options);
  err.name = 'LlmError';
  err.code = code;
  err.failure = { message, code, ...(options?.status === undefined ? {} : { status: options.status }) };
  return err;
}

test('ARGO_RUN_ERROR_CODES is a closed, deduplicated set of stable codes', () => {
  const values = Object.values(ARGO_RUN_ERROR_CODES);
  assert.deepEqual(new Set(values), new Set(values));
  for (const [key, value] of Object.entries(ARGO_RUN_ERROR_CODES)) {
    assert.equal(key, value, 'code keys and values must match so clients can mirror the const');
  }
});

test('classifyRunError trusts DSH machine codes before status or text', () => {
  assert.deepEqual(classifyRunError(llmError('argo-byok: API key is not configured.', 'MISSING_CREDENTIAL')), {
    code: 'MISSING_CREDENTIAL',
    detail: 'argo-byok: API key is not configured.',
  });
  assert.equal(classifyRunError(llmError('x', 'INVALID_CREDENTIAL')).code, 'INVALID_CREDENTIAL');
  assert.equal(classifyRunError(llmError('x', 'AUTH')).code, 'INVALID_CREDENTIAL');
  assert.equal(classifyRunError(llmError('x', 'ACCOUNT_TOKEN_INVALID')).code, 'INVALID_CREDENTIAL');
  assert.equal(classifyRunError(llmError('x', 'RATE_LIMIT')).code, 'QUOTA_OR_RATE_LIMIT');
  assert.equal(classifyRunError(llmError('x', 'QUOTA')).code, 'QUOTA_OR_RATE_LIMIT');
  assert.equal(classifyRunError(llmError('x', 'UNKNOWN_MODEL')).code, 'MODEL_OR_CONFIG');
  assert.equal(classifyRunError(llmError('x', 'INVALID_REQUEST')).code, 'MODEL_OR_CONFIG');
  assert.equal(classifyRunError(llmError('x', 'TRANSPORT')).code, 'NETWORK_UNAVAILABLE');
  assert.equal(classifyRunError(llmError('x', 'TIMEOUT')).code, 'NETWORK_UNAVAILABLE');
  assert.equal(classifyRunError(llmError('x', 'SERVER')).code, 'SERVER_ERROR');
  assert.equal(classifyRunError(llmError('x', 'CONTENT_REFUSED')).code, 'EXECUTION_ERROR');
});

test('classifyRunError falls back to the HTTP status of UNKNOWN failures', () => {
  assert.equal(classifyRunError(llmError('HTTP 401', 'UNKNOWN', { status: 401 })).code, 'INVALID_CREDENTIAL');
  assert.equal(classifyRunError(llmError('HTTP 403', 'UNKNOWN', { status: 403 })).code, 'INVALID_CREDENTIAL');
  assert.equal(classifyRunError(llmError('HTTP 429', 'UNKNOWN', { status: 429 })).code, 'QUOTA_OR_RATE_LIMIT');
  assert.equal(classifyRunError(llmError('HTTP 400', 'UNKNOWN', { status: 400 })).code, 'MODEL_OR_CONFIG');
  assert.equal(classifyRunError(llmError('HTTP 404', 'UNKNOWN', { status: 404 })).code, 'MODEL_OR_CONFIG');
  assert.equal(classifyRunError(llmError('HTTP 503', 'UNKNOWN', { status: 503 })).code, 'SERVER_ERROR');
});

test('classifyRunError walks the cause chain so wrapped provider failures still classify', () => {
  const cause = llmError('令牌已过期或验证不正确', 'INVALID_CREDENTIAL', { status: 401 });
  const wrapped = new Error('agent turn failed', { cause });
  assert.deepEqual(classifyRunError(wrapped), {
    code: 'INVALID_CREDENTIAL',
    detail: 'agent turn failed',
  });
  // Cycles in the cause chain must not hang
  const loop = new Error('loop');
  loop.cause = loop;
  assert.equal(classifyRunError(loop).code, 'EXECUTION_ERROR');
});

test('classifyRunError uses text heuristics only for foreign errors', () => {
  assert.equal(
    classifyRunError(new Error('no API key for provider route "deepseek-official"')).code,
    'MISSING_CREDENTIAL'
  );
  assert.equal(classifyRunError(new Error('MISSING_CREDENTIAL: apiKey is required')).code, 'MISSING_CREDENTIAL');
  assert.equal(classifyRunError(new Error('authentication_error: Invalid x-api-key')).code, 'INVALID_CREDENTIAL');
  assert.equal(classifyRunError(new Error('Rate limit reached for requests')).code, 'QUOTA_OR_RATE_LIMIT');
  assert.equal(classifyRunError(new Error('The model `gpt-9` does not exist')).code, 'MODEL_OR_CONFIG');
  assert.equal(classifyRunError(new Error('模型不存在，请检查模型代码。')).code, 'MODEL_OR_CONFIG');
  assert.equal(classifyRunError(new Error('fetch failed')).code, 'NETWORK_UNAVAILABLE');
  assert.equal(classifyRunError(new Error('connect ECONNREFUSED 127.0.0.1:9')).code, 'NETWORK_UNAVAILABLE');
  assert.equal(classifyRunError(new Error('Execution timed out; result status unverified.')).code, 'NETWORK_UNAVAILABLE');
  assert.equal(classifyRunError(new Error('OpenAI-compatible endpoint returned HTTP 500')).code, 'SERVER_ERROR');
  assert.equal(classifyRunError(new Error('tool write failed: EACCES')).code, 'EXECUTION_ERROR');
  assert.equal(classifyRunError('blocked').code, 'EXECUTION_ERROR');
  assert.equal(classifyRunError(undefined).code, 'EXECUTION_ERROR');
  assert.equal(classifyRunError({ message: 'invalid model', status: 400 }).detail, 'invalid model');
});

test('redactSecrets removes every known secret but keeps short or absent values untouched', () => {
  assert.equal(
    redactSecrets('Incorrect API key provided: sk-test-anthropic-1111 (sk-test-anthropic-1111)', ['sk-test-anthropic-1111']),
    'Incorrect API key provided: [REDACTED] ([REDACTED])'
  );
  assert.equal(redactSecrets('invalid bearer abc', ['abc']), 'invalid bearer abc', 'secrets shorter than 8 chars are not redacted');
  assert.equal(redactSecrets('nothing here', ['']), 'nothing here');
  assert.equal(
    redactSecrets('a sk-aaaaaaaaaaaa b sk-bbbbbbbbbbbb', ['sk-bbbbbbbbbbbb', 'sk-aaaaaaaaaaaa']),
    'a [REDACTED] b [REDACTED]'
  );
});
