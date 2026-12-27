/**
 * BYOK (`apiKey` + `baseUrl`) provider configuration store — zero `~/.dsh` prerequisite.
 *
 * Designed so all 5 standalone Argo clients (macOS, iOS, Android, Windows, Web) work
 * out of the box with just an API key and Base URL (`dsh web`-style), supporting both:
 * - Anthropic Messages-compatible endpoints (e.g. `https://api.deepseek.com/anthropic`)
 * - OpenAI Chat Completions-compatible endpoints (e.g. `https://api.deepseek.com/v1`,
 *   `https://api.openai.com/v1`, OpenRouter, Ollama, vLLM, SiliconFlow, corporate gateways)
 *
 * Zero Node.js imports — uses injected `HostKvAdapter`, `HostSecretAdapter`, and `HostFetch`.
 */

import {
  ARGO_RPC_ERROR_CODES,
  ArgoRpcDomainError,
  type ArgoProviderConfigInput,
  type ArgoProviderConfigView,
  type ArgoProviderTestResult,
  type HostFetch,
  type HostKvAdapter,
  type HostSecretAdapter,
  type LlmWireProtocol,
} from '../protocol.js';

export const DEFAULT_DEEPSEEK_ANTHROPIC_BASE_URL = 'https://api.deepseek.com/anthropic';
export const DEFAULT_DEEPSEEK_MODEL = 'deepseek-chat';
export const DEFAULT_ANTHROPIC_VERSION = '2023-06-01';

const KV_KEY_CONFIG = 'argo.llm.config';
const SECRET_KEY_API_KEY = 'argo.llm.api_key';

const FORBIDDEN_CUSTOM_HEADERS = new Set([
  'authorization',
  'x-api-key',
  'api-key',
  'cookie',
  'set-cookie',
  'host',
  'proxy-authorization',
  'forwarded',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'connection',
  'transfer-encoding',
  'content-length',
]);

export function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

export function validateCustomHeaders(headers?: Record<string, string>): Record<string, string> | undefined {
  if (!headers) return undefined;
  const clean: Record<string, string> = {};
  for (const [rawKey, rawVal] of Object.entries(headers)) {
    const key = rawKey.trim();
    if (!key) continue;
    const lower = key.toLowerCase();
    if (FORBIDDEN_CUSTOM_HEADERS.has(lower)) {
      throw new ArgoRpcDomainError(
        ARGO_RPC_ERROR_CODES.CONFIG_INVALID,
        `Header "${key}" is not allowed in custom headers`
      );
    }
    if (/[\r\n]/u.test(key) || /[\r\n]/u.test(String(rawVal))) {
      throw new ArgoRpcDomainError(
        ARGO_RPC_ERROR_CODES.CONFIG_INVALID,
        `Header "${key}" contains invalid control characters`
      );
    }
    clean[key] = String(rawVal);
  }
  return clean;
}

export function stripSensitiveHeaders(headers?: Record<string, string>): Record<string, string> {
  if (!headers) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (!FORBIDDEN_CUSTOM_HEADERS.has(k.trim().toLowerCase())) {
      out[k] = v;
    }
  }
  return out;
}

interface StoredProviderMeta {
  baseUrl: string;
  protocol: LlmWireProtocol;
  model: string;
  headers?: Record<string, string>;
  availableModels?: string[];
  updatedAt: string;
}

export interface ResolvedProviderCredentials {
  configured: boolean;
  baseUrl: string;
  protocol: LlmWireProtocol;
  model: string;
  apiKey: string;
  headers: Record<string, string>;
  source: 'stored' | 'env' | 'unconfigured';
}

export function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new ArgoRpcDomainError(
      ARGO_RPC_ERROR_CODES.CONFIG_INVALID,
      'baseUrl is required and cannot be empty'
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ArgoRpcDomainError(
      ARGO_RPC_ERROR_CODES.CONFIG_INVALID,
      `Invalid baseUrl: ${trimmed}`
    );
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ArgoRpcDomainError(
      ARGO_RPC_ERROR_CODES.CONFIG_INVALID,
      'baseUrl must use http:// or https://'
    );
  }
  if (parsed.username || parsed.password || parsed.hash) {
    throw new ArgoRpcDomainError(
      ARGO_RPC_ERROR_CODES.CONFIG_INVALID,
      'baseUrl must not embed credentials or URL fragments'
    );
  }
  return parsed.toString().replace(/\/+$/u, '');
}

export function inferWireProtocol(baseUrl: string, explicit?: LlmWireProtocol): LlmWireProtocol {
  if (explicit === 'anthropic' || explicit === 'openai') return explicit;
  const lower = baseUrl.toLowerCase();
  if (lower.includes('anthropic') || lower.endsWith('/messages')) {
    return 'anthropic';
  }
  return 'openai';
}

export function maskApiKey(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) {
    return `${trimmed.slice(0, 2)}****`;
  }
  return `${trimmed.slice(0, 4)}****${trimmed.slice(-4)}`;
}

/**
 * Derive the `/models` listing URL for either Anthropic- or OpenAI-compatible roots.
 */
export function buildModelsUrl(baseUrl: string, protocol: LlmWireProtocol): string {
  const root = baseUrl.replace(/\/+$/u, '');
  if (protocol === 'anthropic') {
    if (root.endsWith('/v1')) return `${root}/models`;
    if (root.endsWith('/anthropic')) return `${root}/v1/models`;
    return `${root}/v1/models`;
  }
  if (root.endsWith('/v1') || /\/v\d+$/u.test(root)) {
    return `${root}/models`;
  }
  return `${root}/v1/models`;
}

/**
 * Derive the chat/messages completion endpoint URL.
 */
export function buildCompletionUrl(baseUrl: string, protocol: LlmWireProtocol): string {
  const root = baseUrl.replace(/\/+$/u, '');
  if (protocol === 'anthropic') {
    if (root.endsWith('/messages')) return root;
    if (root.endsWith('/v1')) return `${root}/messages`;
    if (root.endsWith('/anthropic')) return `${root}/v1/messages`;
    return `${root}/v1/messages`;
  }
  if (root.endsWith('/chat/completions')) return root;
  if (root.endsWith('/v1') || /\/v\d+$/u.test(root)) {
    return `${root}/chat/completions`;
  }
  return `${root}/v1/chat/completions`;
}

export function buildAuthHeaders(
  protocol: LlmWireProtocol,
  apiKey: string,
  extra?: Record<string, string>
): Record<string, string> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    ...stripSensitiveHeaders(extra),
  };
  if (apiKey) {
    if (protocol === 'anthropic') {
      headers['x-api-key'] = apiKey;
      headers['anthropic-version'] = headers['anthropic-version'] ?? DEFAULT_ANTHROPIC_VERSION;
    } else {
      headers['authorization'] = `Bearer ${apiKey}`;
    }
  }
  return headers;
}

export function parseModelIdsFromResponse(body: unknown): string[] {
  if (!body || typeof body !== 'object') return [];
  const obj = body as Record<string, unknown>;
  const list = Array.isArray(obj.data)
    ? obj.data
    : Array.isArray(obj.models)
      ? obj.models
      : [];
  const ids: string[] = [];
  for (const item of list) {
    if (typeof item === 'string' && item.trim()) {
      ids.push(item.trim());
    } else if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      const id = String(rec.id ?? rec.name ?? '').trim();
      if (id) ids.push(id);
    }
  }
  return Array.from(new Set(ids));
}

export class ArgoProviderConfigStore {
  private readonly kv: HostKvAdapter;
  private readonly secrets: HostSecretAdapter;
  private readonly env: Record<string, string | undefined>;
  private cachedMeta: StoredProviderMeta | null = null;
  private cachedKey: string | undefined;
  private loaded = false;

  constructor(params: {
    kv: HostKvAdapter;
    secrets: HostSecretAdapter;
    env?: Record<string, string | undefined>;
  }) {
    this.kv = params.kv;
    this.secrets = params.secrets;
    this.env = params.env ?? {};
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    const rawMeta = await this.kv.get(KV_KEY_CONFIG);
    if (rawMeta) {
      try {
        this.cachedMeta = JSON.parse(rawMeta) as StoredProviderMeta;
      } catch {
        this.cachedMeta = null;
      }
    }
    this.cachedKey = await this.secrets.getSecret(SECRET_KEY_API_KEY);
    this.loaded = true;
  }

  private readEnvDefaults(): {
    baseUrl?: string;
    apiKey?: string;
    model?: string;
    protocol?: LlmWireProtocol;
  } {
    const apiKey =
      this.env.ARGO_LLM_API_KEY ||
      this.env.DEEPSEEK_API_KEY ||
      this.env.OPENAI_API_KEY ||
      undefined;
    const rawBaseUrl =
      this.env.ARGO_LLM_BASE_URL ||
      this.env.DEEPSEEK_BASE_URL ||
      this.env.OPENAI_BASE_URL ||
      undefined;
    const model =
      this.env.ARGO_LLM_MODEL ||
      this.env.ARGO_DSH_MODEL ||
      undefined;
    const rawProto = this.env.ARGO_LLM_PROTOCOL;
    const protocol: LlmWireProtocol | undefined =
      rawProto === 'anthropic' || rawProto === 'openai' ? rawProto : undefined;
    return {
      baseUrl: rawBaseUrl?.trim() || undefined,
      apiKey: apiKey?.trim() || undefined,
      model: model?.trim() || undefined,
      protocol,
    };
  }

  async resolve(): Promise<ResolvedProviderCredentials> {
    await this.ensureLoaded();
    const env = this.readEnvDefaults();
    const stored = this.cachedMeta;

    if (stored) {
      // Never fall back to env.apiKey for a stored baseUrl: prevents leaking an env credential
      // onto an arbitrary user-entered origin.
      const apiKey = (this.cachedKey ?? '').trim();
      const baseUrl = stored.baseUrl;
      const protocol = inferWireProtocol(baseUrl, stored.protocol);
      return {
        configured: Boolean(baseUrl && apiKey),
        baseUrl,
        protocol,
        model: stored.model || env.model || DEFAULT_DEEPSEEK_MODEL,
        apiKey,
        headers: stripSensitiveHeaders(stored.headers),
        source: 'stored',
      };
    }

    if (env.baseUrl || env.apiKey) {
      const baseUrl = env.baseUrl
        ? normalizeBaseUrl(env.baseUrl)
        : this.env.OPENAI_API_KEY && !this.env.DEEPSEEK_API_KEY
          ? 'https://api.openai.com/v1'
          : DEFAULT_DEEPSEEK_ANTHROPIC_BASE_URL;
      const protocol = inferWireProtocol(baseUrl, env.protocol);
      return {
        configured: Boolean(baseUrl && env.apiKey),
        baseUrl,
        protocol,
        model: env.model || DEFAULT_DEEPSEEK_MODEL,
        apiKey: env.apiKey ?? '',
        headers: {},
        source: 'env',
      };
    }

    return {
      configured: false,
      baseUrl: DEFAULT_DEEPSEEK_ANTHROPIC_BASE_URL,
      protocol: 'anthropic',
      model: DEFAULT_DEEPSEEK_MODEL,
      apiKey: '',
      headers: {},
      source: 'unconfigured',
    };
  }

  async getView(): Promise<ArgoProviderConfigView> {
    const resolved = await this.resolve();
    return {
      configured: resolved.configured,
      baseUrl: resolved.baseUrl,
      protocol: resolved.protocol,
      model: resolved.model,
      apiKeySet: Boolean(resolved.apiKey),
      apiKeyMasked: maskApiKey(resolved.apiKey),
      availableModels: this.cachedMeta?.availableModels ?? [],
      source: resolved.source,
      updatedAt: this.cachedMeta?.updatedAt ?? new Date(0).toISOString(),
    };
  }

  async update(input: ArgoProviderConfigInput): Promise<ArgoProviderConfigView> {
    await this.ensureLoaded();
    const baseUrl = normalizeBaseUrl(input.baseUrl);
    const protocol = inferWireProtocol(baseUrl, input.protocol);
    const model = (input.model ?? this.cachedMeta?.model ?? DEFAULT_DEEPSEEK_MODEL).trim();
    const validatedHeaders = validateCustomHeaders(input.headers);
    const prevOrigin = this.cachedMeta ? originOf(this.cachedMeta.baseUrl) : null;
    const nextOrigin = originOf(baseUrl);
    const originChanged = Boolean(prevOrigin && nextOrigin && prevOrigin !== nextOrigin);

    if (input.apiKey !== undefined) {
      const trimmedKey = input.apiKey.trim();
      if (trimmedKey) {
        await this.secrets.setSecret(SECRET_KEY_API_KEY, trimmedKey);
        this.cachedKey = trimmedKey;
      } else {
        await this.secrets.deleteSecret(SECRET_KEY_API_KEY);
        this.cachedKey = undefined;
      }
    } else if (originChanged) {
      // Changing endpoint origin without providing a new apiKey must NEVER reuse the old origin's key.
      await this.secrets.deleteSecret(SECRET_KEY_API_KEY);
      this.cachedKey = undefined;
    }

    const meta: StoredProviderMeta = {
      baseUrl,
      protocol,
      model: model || DEFAULT_DEEPSEEK_MODEL,
      headers: validatedHeaders ?? (originChanged ? undefined : this.cachedMeta?.headers),
      availableModels: originChanged ? undefined : this.cachedMeta?.availableModels,
      updatedAt: new Date().toISOString(),
    };
    this.cachedMeta = meta;
    await this.kv.set(KV_KEY_CONFIG, JSON.stringify(meta));
    return this.getView();
  }

  async saveAvailableModels(models: string[]): Promise<void> {
    await this.ensureLoaded();
    if (!this.cachedMeta) return;
    this.cachedMeta = {
      ...this.cachedMeta,
      availableModels: models,
      updatedAt: new Date().toISOString(),
    };
    await this.kv.set(KV_KEY_CONFIG, JSON.stringify(this.cachedMeta));
  }

  async testConnection(
    fetchImpl: HostFetch,
    override?: Partial<ArgoProviderConfigInput>
  ): Promise<ArgoProviderTestResult> {
    const current = await this.resolve();
    const startedAt = Date.now();

    let baseUrl: string;
    let validatedHeaders: Record<string, string> | undefined;
    try {
      baseUrl = override?.baseUrl ? normalizeBaseUrl(override.baseUrl) : current.baseUrl;
      validatedHeaders = validateCustomHeaders(override?.headers);
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - startedAt,
        resolvedProtocol: override?.protocol ?? current.protocol,
        endpoint: override?.baseUrl ?? current.baseUrl,
        models: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }

    const protocol = inferWireProtocol(baseUrl, override?.protocol ?? current.protocol);
    const currentOrigin = originOf(current.baseUrl);
    const targetOrigin = originOf(baseUrl);
    const isDifferentOrigin = Boolean(
      override?.baseUrl && currentOrigin && targetOrigin && currentOrigin !== targetOrigin
    );
    const apiKey = (
      override?.apiKey !== undefined
        ? override.apiKey
        : isDifferentOrigin
          ? ''
          : current.apiKey
    ).trim();
    const endpoint = buildModelsUrl(baseUrl, protocol);

    if (!apiKey) {
      return {
        ok: false,
        latencyMs: Date.now() - startedAt,
        resolvedProtocol: protocol,
        endpoint,
        models: [],
        error: isDifferentOrigin
          ? 'MISSING_CREDENTIAL: apiKey is required when testing a different endpoint origin'
          : 'MISSING_CREDENTIAL: apiKey is required',
      };
    }

    try {
      const resp = await fetchImpl(endpoint, {
        method: 'GET',
        headers: buildAuthHeaders(
          protocol,
          apiKey,
          validatedHeaders ?? (isDifferentOrigin ? undefined : current.headers)
        ),
        redirect: 'error',
      });
      const latencyMs = Date.now() - startedAt;
      if (!resp.ok) {
        // Never include raw upstream response body in errors (may reflect credentials).
        const reason =
          resp.status === 401 || resp.status === 403
            ? 'authentication rejected'
            : resp.status === 404
              ? 'endpoint not found'
              : resp.status >= 500
                ? 'upstream server error'
                : 'request rejected';
        return {
          ok: false,
          status: resp.status,
          latencyMs,
          resolvedProtocol: protocol,
          endpoint,
          models: [],
          error: `HTTP ${resp.status} (${reason})`,
        };
      }
      const data = await resp.json().catch(() => ({}));
      const models = parseModelIdsFromResponse(data);
      if (models.length > 0 && !override?.baseUrl) {
        await this.saveAvailableModels(models);
      }
      return {
        ok: true,
        status: resp.status,
        latencyMs,
        resolvedProtocol: protocol,
        endpoint,
        models,
      };
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      const safeMsg = apiKey ? rawMsg.split(apiKey).join('[REDACTED]') : rawMsg;
      return {
        ok: false,
        latencyMs: Date.now() - startedAt,
        resolvedProtocol: protocol,
        endpoint,
        models: [],
        error: safeMsg,
      };
    }
  }
}
