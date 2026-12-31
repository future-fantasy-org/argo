import type { Context } from '@deepseek-ai/cordis';
import type { ArgoProviderConfigInput } from '../protocol.js';
import { ArgoProviderConfigStore, DEFAULT_DEEPSEEK_MODEL, normalizeBaseUrl } from '../kernel/config.js';
import { ARGO_BYOK_PROVIDER } from './byokProvider.js';
import { bridgeProviderApiKey, type HarnessCredentialBridgeTarget } from './credentialBridge.js';
import type { RunFailureDescriber } from './runFailure.js';

export type ProviderService = ReturnType<typeof createProviderService>;

interface ProviderOptions {
  config: { model?: string; provider?: string };
  providerConfig: ArgoProviderConfigStore;
  harnessCredentials: HarnessCredentialBridgeTarget;
  runFailure: RunFailureDescriber;
  releaseIdleSessions(): Promise<void>;
  onUpdate(provider: Awaited<ReturnType<ArgoProviderConfigStore['update']>>): void;
}

export function createProviderService(ctx: Context, deps: ProviderOptions) {
  const { config, providerConfig, harnessCredentials, runFailure, releaseIdleSessions, onUpdate } = deps;

  async function applyProviderConfigUpdate(
    input: ArgoProviderConfigInput,
    options: { emitEvent?: boolean } = {}
  ): Promise<Awaited<ReturnType<ArgoProviderConfigStore['update']>>> {
    runFailure.rememberSecret(input.apiKey);
    // Routes the harness executes through its own credential lookup (`deepseek-official`) do not read Argo's
    // config store: hand the key over before Argo's config reports the provider as configured, so a store
    // failure surfaces here instead of on the next turn.
    await bridgeProviderApiKey(harnessCredentials, {
      baseUrl: normalizeBaseUrl(input.baseUrl),
      apiKey: input.apiKey,
    });
    const updated = await providerConfig.update(input);
    await releaseIdleSessions();
    if (options.emitEvent !== false) onUpdate(updated);
    try {
      ctx.events.emit('llm/models-updated', ARGO_BYOK_PROVIDER);
    } catch {
      // non-fatal notification
    }
    return updated;
  }

  async function discoverModels(): Promise<{
    route: [string, string];
    models: Array<{ provider: string; model: string; name: string }>;
  }> {
    const models: Array<{ provider: string; model: string; name: string }> = [];
    for (const provider of ctx.llm.listProviders()) {
      try {
        const list = await ctx.llm.listModels(provider.id);
        for (const m of list) {
          models.push({ provider: provider.id, model: m.id, name: m.name || m.id });
        }
      } catch {
        // provider catalog unavailable
      }
    }

    const byok = await providerConfig.resolve();
    if (byok.source === 'stored' && byok.configured) {
      return { route: [ARGO_BYOK_PROVIDER, byok.model || DEFAULT_DEEPSEEK_MODEL], models };
    }

    const envProvider = config.provider || process.env.ARGO_DSH_PROVIDER || '';
    const envModel = config.model || process.env.ARGO_DSH_MODEL || '';
    if (envProvider && envModel) {
      return { route: [envProvider, envModel], models };
    }

    const accountFlash = models.find(
      (m) => m.provider === 'deepseek-account' && m.model.includes('flash')
    );
    if (accountFlash) {
      return { route: [accountFlash.provider, accountFlash.model], models };
    }
    const accountAny = models.find((m) => m.provider === 'deepseek-account');
    if (accountAny) {
      return { route: [accountAny.provider, accountAny.model], models };
    }
    const officialAny = models.find((m) => m.provider === 'deepseek-official');
    if (officialAny) {
      return { route: [officialAny.provider, officialAny.model], models };
    }
    if (byok.source === 'env' && byok.configured) {
      return { route: [ARGO_BYOK_PROVIDER, byok.model || DEFAULT_DEEPSEEK_MODEL], models };
    }
    if (models.length > 0) {
      return { route: [models[0].provider, models[0].model], models };
    }

    return { route: [ARGO_BYOK_PROVIDER, DEFAULT_DEEPSEEK_MODEL], models };
  }

  return { applyProviderConfigUpdate, discoverModels };
}
