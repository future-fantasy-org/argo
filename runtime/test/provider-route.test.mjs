import test from 'node:test';
import assert from 'node:assert/strict';
import { createProviderService } from '../dist/plugin/providerService.js';

const ACCOUNT_MODELS = [
  { id: 'deepseek-flash', name: 'DeepSeek Flash' },
  { id: 'deepseek-pro', name: 'DeepSeek Pro' },
];

function fakeCtx() {
  return {
    llm: {
      // discoverModels iterates this synchronously (`for ... of ctx.llm.listProviders()`), so it must not be async.
      listProviders: () => [{ id: 'deepseek-account' }, { id: 'argo-byok' }],
      listModels: async (id) => (id === 'deepseek-account' ? ACCOUNT_MODELS : []),
    },
    events: { emit() {} },
  };
}

function fakeProviderConfig({ source, model }) {
  return {
    resolve: async () => ({
      source,
      configured: true,
      baseUrl: 'http://127.0.0.1:1/anthropic',
      protocol: 'anthropic',
      model,
      apiKey: 'sk-test-not-real',
      headers: {},
    }),
  };
}

// Env overrides are process-global; restore the previous values so sibling tests are unaffected.
async function routeFor({ env = {}, config = {}, source = 'env', model = '' }) {
  const keys = ['ARGO_DSH_PROVIDER', 'ARGO_DSH_MODEL'];
  const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  for (const key of keys) delete process.env[key];
  Object.assign(process.env, env);
  try {
    const service = createProviderService(fakeCtx(), {
      config,
      providerConfig: fakeProviderConfig({ source, model }),
      harnessCredentials: {},
      runFailure: { rememberSecret() {} },
      releaseIdleSessions: async () => {},
      onUpdate: () => {},
    });
    return await service.discoverModels();
  } finally {
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

test('without an env pin a signed-in deepseek-account wins with its first flash model', async () => {
  const { route } = await routeFor({ source: 'env', model: 'deepseek-chat' });
  assert.deepEqual(route, ['deepseek-account', 'deepseek-flash']);
});

test('ARGO_DSH_PROVIDER and ARGO_DSH_MODEL together pin the route ahead of the signed-in account', async () => {
  // DesktopUI acceptance relies on this order: the loopback fake must beat the developer's real
  // account, otherwise local runs silently spend real model quota.
  const { route, models } = await routeFor({
    env: { ARGO_DSH_PROVIDER: 'argo-byok', ARGO_DSH_MODEL: 'deepseek-chat' },
    source: 'env',
    model: 'deepseek-chat',
  });
  assert.deepEqual(route, ['argo-byok', 'deepseek-chat']);
  assert.deepEqual(models, [
    { provider: 'deepseek-account', model: 'deepseek-flash', name: 'DeepSeek Flash' },
    { provider: 'deepseek-account', model: 'deepseek-pro', name: 'DeepSeek Pro' },
  ]);
});

test('a lone ARGO_DSH_PROVIDER without ARGO_DSH_MODEL falls through to the signed-in account', async () => {
  // Both halves are required: a half pin does not protect.
  const { route } = await routeFor({
    env: { ARGO_DSH_PROVIDER: 'argo-byok' },
    source: 'env',
    model: 'deepseek-chat',
  });
  assert.deepEqual(route, ['deepseek-account', 'deepseek-flash']);
});

test('an explicit config.provider and config.model also beat the signed-in account', async () => {
  const { route } = await routeFor({
    config: { provider: 'argo-byok', model: 'deepseek-chat' },
    source: 'env',
    model: 'deepseek-chat',
  });
  assert.deepEqual(route, ['argo-byok', 'deepseek-chat']);
});

test('a stored provider config outranks the env pin so saved settings keep controlling the route', async () => {
  // This is why the acceptance test uses a fresh data directory: a saved settings config wins.
  const { route } = await routeFor({
    env: { ARGO_DSH_PROVIDER: 'argo-byok', ARGO_DSH_MODEL: 'deepseek-chat' },
    source: 'stored',
    model: 'deepseek-stored',
  });
  assert.deepEqual(route, ['argo-byok', 'deepseek-stored']);
});
