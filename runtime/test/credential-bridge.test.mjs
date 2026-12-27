import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Context } from '@deepseek-ai/cordis';
import { credentialRef, credentialRefConfigured, resolveCredentialRef } from '@deepseek-ai/dsh-credentials';
import LocalCredentialProvider from '@deepseek-ai/dsh-credentials-local';
import { PUBLIC_BASE_URL } from '@deepseek-ai/dsh-llm-deepseek';
import { createMemoryHostAdapter } from '../dist/host-embedded/index.js';
import { ArgoProviderConfigStore } from '../dist/kernel/config.js';
import {
  HARNESS_DEEPSEEK_API_KEY,
  bridgeProviderApiKey,
  isHarnessRouteFor,
  syncProviderApiKeyAtBoot,
} from '../dist/plugin/credentialBridge.js';

// Never a real credential: these tests assert where a key is *visible*, never that it is valid.
const SAVED_KEY = 'sk-argo-test-0000000000000000000000000000';
const REKEYED = 'sk-argo-test-1111111111111111111111111111';
const HARNESS_MANAGED_KEY = 'sk-dsh-models-page-22222222222222222';
const OFFICIAL = new URL(PUBLIC_BASE_URL).origin + '/anthropic';
const OTHER_VENDOR = 'https://api.openai.com/v1';

/**
 * Mount the harness's real file-backed credentials service (`dsh-credentials-local`, the store DSH's
 * Models page writes) against a throwaway DSH home. Assertions go through DSH's own
 * `resolveCredentialRef` — the function `deepseekAuth.authorize` calls for the `deepseek-official` route.
 */
async function mountHarnessCredentials(t) {
  const dshHome = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-credentials-home-'));
  const ctx = new Context();
  const fiber = ctx.plugin(LocalCredentialProvider, { dshHome, watch: false });
  await fiber.await();
  t.after(async () => {
    await fiber.dispose();
    fs.rmSync(dshHome, { recursive: true, force: true });
  });
  return ctx;
}

function argoProviderStore() {
  const adapter = createMemoryHostAdapter();
  return new ArgoProviderConfigStore({ kv: adapter.kv, secrets: adapter.secrets, env: {} });
}

test('regression: a key saved through Argo provider config is resolvable by the harness credential lookup', async (t) => {
  const ctx = await mountHarnessCredentials(t);
  // What DSH's `llm-deepseek-api-key` route asks `deepseekAuth` for on every turn.
  const routeRef = credentialRef('DEEPSEEK_API_KEY');
  assert.equal(HARNESS_DEEPSEEK_API_KEY, routeRef, 'bridge must write the reference the route reads');
  assert.equal(await resolveCredentialRef(ctx, routeRef), undefined, 'precondition: a fresh harness has no key');

  // PUT /v1/config, in the handler's order: hand the key to the harness, then persist Argo's config.
  const input = { baseUrl: OFFICIAL, apiKey: SAVED_KEY, protocol: 'anthropic' };
  const outcome = await bridgeProviderApiKey({ credentials: ctx.credentials, env: {} }, input);
  const view = await argoProviderStore().update(input);

  assert.equal(outcome, 'stored');
  assert.equal(view.configured, true, 'settings page reports the provider as configured');
  assert.equal(await credentialRefConfigured(ctx, routeRef), true);
  assert.equal(await resolveCredentialRef(ctx, routeRef), SAVED_KEY, 'the harness must see the key Argo saved');
});

test('the harness resolves per call, so a re-saved key reaches the next turn without a restart', async (t) => {
  const ctx = await mountHarnessCredentials(t);
  const target = { credentials: ctx.credentials, env: {} };

  await bridgeProviderApiKey(target, { baseUrl: OFFICIAL, apiKey: SAVED_KEY });
  await bridgeProviderApiKey(target, { baseUrl: OFFICIAL, apiKey: REKEYED });

  assert.equal(await resolveCredentialRef(ctx, HARNESS_DEEPSEEK_API_KEY), REKEYED);
});

test('clearing the saved key removes the harness entry so ambient fallbacks apply again', async (t) => {
  const ctx = await mountHarnessCredentials(t);
  const target = { credentials: ctx.credentials, env: {} };

  await bridgeProviderApiKey(target, { baseUrl: OFFICIAL, apiKey: SAVED_KEY });
  const outcome = await bridgeProviderApiKey(target, { baseUrl: OFFICIAL, apiKey: '   ' });

  assert.equal(outcome, 'cleared');
  assert.equal(await resolveCredentialRef(ctx, HARNESS_DEEPSEEK_API_KEY), undefined);
});

test('a config update that carries no apiKey leaves the harness credential untouched', async (t) => {
  const ctx = await mountHarnessCredentials(t);
  const target = { credentials: ctx.credentials, env: {} };

  await bridgeProviderApiKey(target, { baseUrl: OFFICIAL, apiKey: SAVED_KEY });
  const outcome = await bridgeProviderApiKey(target, { baseUrl: OFFICIAL, apiKey: undefined });

  assert.equal(outcome, 'skipped');
  assert.equal(await resolveCredentialRef(ctx, HARNESS_DEEPSEEK_API_KEY), SAVED_KEY);
});

test('a key is never handed to a deployment other than the one the deepseek-official route targets', async (t) => {
  const ctx = await mountHarnessCredentials(t);
  // An OpenAI-compatible endpoint with a third-party key: the route would still call DeepSeek.
  const outcome = await bridgeProviderApiKey(
    { credentials: ctx.credentials, env: {} },
    { baseUrl: OTHER_VENDOR, apiKey: SAVED_KEY },
  );

  assert.equal(outcome, 'skipped');
  assert.equal(await resolveCredentialRef(ctx, HARNESS_DEEPSEEK_API_KEY), undefined, 'foreign key must not reach DeepSeek');
});

test('isHarnessRouteFor follows the official deployment and the DEEPSEEK_BASE_URL redirect', () => {
  assert.equal(isHarnessRouteFor(OFFICIAL, {}), true);
  assert.equal(isHarnessRouteFor(new URL(PUBLIC_BASE_URL).origin + '/v1', {}), true, 'same deployment, other protocol path');
  assert.equal(isHarnessRouteFor(OTHER_VENDOR, {}), false);
  assert.equal(isHarnessRouteFor('not a url', {}), false);
  // `$DEEPSEEK_BASE_URL` moves the route to another deployment; only that origin's key belongs there.
  const gateway = 'https://llm.gateway.example/anthropic';
  assert.equal(isHarnessRouteFor(gateway, { DEEPSEEK_BASE_URL: gateway }), true);
  assert.equal(isHarnessRouteFor(OFFICIAL, { DEEPSEEK_BASE_URL: gateway }), false);
});

test('boot sync stores an already-saved key only while the harness has none of its own', async (t) => {
  const ctx = await mountHarnessCredentials(t);
  const target = { credentials: ctx.credentials, env: {} };
  const store = argoProviderStore();

  assert.equal(await syncProviderApiKeyAtBoot(target, await store.resolve()), 'skipped', 'nothing saved in Argo yet');

  await store.update({ baseUrl: OFFICIAL, apiKey: SAVED_KEY });
  // The upgrade path: the key was saved by a build without the bridge, so the harness never saw it.
  assert.equal(await syncProviderApiKeyAtBoot(target, await store.resolve()), 'stored');
  assert.equal(await resolveCredentialRef(ctx, HARNESS_DEEPSEEK_API_KEY), SAVED_KEY);

  // A credential the harness already holds (e.g. written by DSH's own Models page) is never replaced at boot.
  await ctx.credentials.set(HARNESS_DEEPSEEK_API_KEY, HARNESS_MANAGED_KEY);
  assert.equal(await syncProviderApiKeyAtBoot(target, await store.resolve()), 'kept-harness');
  assert.equal(await resolveCredentialRef(ctx, HARNESS_DEEPSEEK_API_KEY), HARNESS_MANAGED_KEY);
});

test('without a harness credentials service the bridge reports unavailable instead of throwing', async () => {
  assert.equal(await bridgeProviderApiKey({ credentials: undefined, env: {} }, { baseUrl: OFFICIAL, apiKey: SAVED_KEY }), 'unavailable');
  const store = argoProviderStore();
  await store.update({ baseUrl: OFFICIAL, apiKey: SAVED_KEY });
  assert.equal(await syncProviderApiKeyAtBoot({ credentials: undefined, env: {} }, await store.resolve()), 'unavailable');
});
