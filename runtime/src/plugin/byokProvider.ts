/**
 * Dedicated DSH `LlmAdapter` for Argo's BYOK provider configuration (`PUT /v1/config`).
 *
 * Bridges `ArgoProviderConfigStore` (scoped to `dataDir`, zero `~/.dsh` prerequisite)
 * directly into DSH's `ctx.llm` registry under provider route `argo-byok`:
 * - `anthropic` wire protocol -> delegates to `@deepseek-ai/dsh-llm-deepseek`'s `DeepSeekAdapter`.
 * - `openai` wire protocol -> delegates to `./openaiWire.ts`.
 */

import type { Context } from '@deepseek-ai/cordis';
import { brandString } from '@deepseek-ai/dsh-brand';
import {
  LlmAdapter,
  LlmError,
  type GenerateOptions,
  type LlmModelInfo,
  type LlmProviderInfo,
  type StreamChunk,
} from '@deepseek-ai/dsh-llm';
import {
  DeepSeekAdapter,
  catalogModelInfo,
  resolveAdapterOptions,
} from '@deepseek-ai/dsh-llm-deepseek';
import {
  ArgoProviderConfigStore,
  DEFAULT_DEEPSEEK_MODEL,
  originOf,
  stripSensitiveHeaders,
  type ResolvedProviderCredentials,
} from '../kernel/config.js';
import { streamOpenAiCompletions } from './openaiWire.js';

export const ARGO_BYOK_PROVIDER = 'argo-byok';

const DEFAULT_CONTEXT_WINDOW = 128_000;
const DEFAULT_MAX_TOKENS = 8_192;

function makeMissingCredentialError(): LlmError {
  return new LlmError(
    'argo-byok: API key is not configured. Open Settings -> DSH Runtime & Model to save your API key.',
    'MISSING_CREDENTIAL'
  );
}

function toAnthropicConnection(resolved: ResolvedProviderCredentials) {
  const modelId = resolved.model || DEFAULT_DEEPSEEK_MODEL;
  const base = resolveAdapterOptions(
    {
      baseURL: resolved.baseUrl,
      models: [
        {
          id: modelId,
          name: modelId,
          contextWindow: DEFAULT_CONTEXT_WINDOW,
          maxTokens: DEFAULT_MAX_TOKENS,
          inputModalities: ['text'],
        },
      ],
    },
    undefined
  );
  return {
    ...base,
    offered: base.models,
    refusals: new Map(),
    badges: new Map(),
  };
}

class ArgoByokLlmAdapter extends LlmAdapter {
  private readonly providerConfig: ArgoProviderConfigStore;
  private latestSnapshot: ResolvedProviderCredentials | null = null;
  private readonly anthropicDelegate: DeepSeekAdapter;

  constructor(ctx: Context, providerConfig: ArgoProviderConfigStore) {
    super();
    this.providerConfig = providerConfig;

    const currentConnection = () => {
      const snap = this.latestSnapshot ?? {
        configured: false,
        baseUrl: 'https://api.deepseek.com/anthropic',
        protocol: 'anthropic' as const,
        model: DEFAULT_DEEPSEEK_MODEL,
        apiKey: '',
        headers: {},
        source: 'unconfigured' as const,
      };
      return toAnthropicConnection(snap);
    };

    this.anthropicDelegate = new DeepSeekAdapter({
      providerName: 'Argo BYOK',
      options: currentConnection,
      connect: async () => {
        const resolved = await this.providerConfig.resolve();
        this.latestSnapshot = resolved;
        return toAnthropicConnection(resolved);
      },
      resolveAuth: async (connection, endpoint) => {
        const resolved = await this.providerConfig.resolve();
        this.latestSnapshot = resolved;
        if (!resolved.configured || !resolved.apiKey) return undefined;
        const endpointOrigin = originOf(endpoint);
        if (!endpointOrigin || endpointOrigin !== originOf(connection.baseURL) || endpointOrigin !== originOf(resolved.baseUrl)) {
          return undefined;
        }
        return {
          headers: {
            ...stripSensitiveHeaders(resolved.headers),
            'x-api-key': resolved.apiKey,
          },
        };
      },
      missingCredential: () => makeMissingCredentialError(),
      discoverModels: async (provider) => {
        const resolved = await this.providerConfig.resolve();
        this.latestSnapshot = resolved;
        if (!resolved.configured) return [];
        return currentConnection().models.map((m) => catalogModelInfo(provider, m));
      },
      resolveUserId: () => brandString('argo-byok') as never,
      prepareExtensions: () =>
        Promise.resolve({
          fields: {},
          accept: () => Promise.resolve(),
        }),
      resolveAttachments: () => ctx.get('attachments' as never),
    });
  }

  override providerInfo(provider: string): LlmProviderInfo {
    return { id: provider, name: 'Argo BYOK' };
  }

  override async listModels(provider: string): Promise<LlmModelInfo[]> {
    const resolved = await this.providerConfig.resolve();
    this.latestSnapshot = resolved;
    if (!resolved.configured) return [];
    const modelId = resolved.model || DEFAULT_DEEPSEEK_MODEL;
    return [
      {
        provider,
        id: modelId,
        name: modelId,
        inputModalities: ['text'],
      },
    ];
  }

  override async resolveModel(provider: string, model: string, signal?: AbortSignal) {
    const resolved = await this.providerConfig.resolve();
    this.latestSnapshot = resolved;
    if (resolved.protocol === 'anthropic') {
      return this.anthropicDelegate.resolveModel(provider, model, signal);
    }
    return {
      provider,
      id: model,
      name: model,
      context: { contextWindow: DEFAULT_CONTEXT_WINDOW },
      defaultMaxTokens: DEFAULT_MAX_TOKENS,
    };
  }

  override async prepareCall(provider: string, model: string, signal?: AbortSignal) {
    const resolved = await this.providerConfig.resolve();
    this.latestSnapshot = resolved;
    if (!resolved.configured || !resolved.apiKey) {
      throw makeMissingCredentialError();
    }
    const effectiveModel =
      resolved.source === 'stored' && resolved.model
        ? resolved.model
        : model || resolved.model || DEFAULT_DEEPSEEK_MODEL;
    if (resolved.protocol === 'anthropic') {
      const prepared = await this.anthropicDelegate.prepareCall(provider, model, signal);
      return {
        model: { ...prepared.model, id: model },
        stream: (options: GenerateOptions) => prepared.stream({ ...options, model: effectiveModel }),
      };
    }
    const snapshot = { ...resolved, headers: stripSensitiveHeaders(resolved.headers) };
    return {
      model: await this.resolveModel(provider, model, signal),
      stream: (options: GenerateOptions) =>
        streamOpenAiCompletions({ ...options, model: effectiveModel }, snapshot, makeMissingCredentialError),
    };
  }

  override stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    const self = this;
    return (async function* () {
      const resolved = await self.providerConfig.resolve();
      self.latestSnapshot = resolved;
      if (!resolved.configured || !resolved.apiKey) {
        throw makeMissingCredentialError();
      }
      const effectiveModel =
        resolved.source === 'stored' && resolved.model
          ? resolved.model
          : options.model || resolved.model || DEFAULT_DEEPSEEK_MODEL;
      const nextOptions = { ...options, model: effectiveModel };
      if (resolved.protocol === 'anthropic') {
        yield* self.anthropicDelegate.stream(nextOptions);
        return;
      }
      yield* streamOpenAiCompletions(nextOptions, resolved, makeMissingCredentialError);
    })();
  }
}

export function registerArgoByokProvider(
  ctx: Context,
  providerConfig: ArgoProviderConfigStore
): void {
  const adapter = new ArgoByokLlmAdapter(ctx, providerConfig);
  ctx.llm.registerAdapter([ARGO_BYOK_PROVIDER], adapter);
}
