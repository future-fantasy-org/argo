/**
 * Pure-JS BYOK LLM client supporting both Anthropic Messages and OpenAI Chat Completions.
 *
 * Zero Node.js imports — takes an injected `HostFetch` so:
 * - Node host uses `globalThis.fetch`
 * - iOS `Headless WKWebView` bridges to Swift `URLSession` (no CORS)
 * - Android `Headless WebView` bridges to Kotlin `OkHttp` (no CORS)
 * - Static Web Worker uses `fetch`
 */

import type { HostFetch } from '../protocol.js';
import {
  buildAuthHeaders,
  buildCompletionUrl,
  type ResolvedProviderCredentials,
} from './config.js';
import type { PoolToolDefinition } from './pool.js';

export interface LlmToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export type LlmMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls?: LlmToolCall[] }
  | { role: 'tool'; toolCallId: string; name: string; content: string };

export interface LlmTurnResult {
  text: string;
  toolCalls: LlmToolCall[];
  stopReason: 'end_turn' | 'tool_use' | 'max_tokens' | 'stop';
  usage?: { inputTokens?: number; outputTokens?: number };
}

export interface RunLlmTurnOptions {
  credentials: ResolvedProviderCredentials;
  messages: LlmMessage[];
  tools?: PoolToolDefinition[];
  modelOverride?: string;
  maxTokens?: number;
  signal?: AbortSignal;
  fetchImpl: HostFetch;
  onTextDelta?: (delta: string) => void;
}

function safeParseJsonObject(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return { raw };
    }
  }
  return {};
}

export async function runLlmTurn(opts: RunLlmTurnOptions): Promise<LlmTurnResult> {
  const { credentials, fetchImpl } = opts;
  if (!credentials.configured || !credentials.apiKey) {
    throw new Error('MISSING_CREDENTIAL: Configure apiKey and baseUrl first');
  }
  const model = opts.modelOverride?.trim() || credentials.model;
  const endpoint = buildCompletionUrl(credentials.baseUrl, credentials.protocol);
  const headers = buildAuthHeaders(credentials.protocol, credentials.apiKey, credentials.headers);

  if (credentials.protocol === 'anthropic') {
    return callAnthropicMessages({ ...opts, endpoint, headers, model, fetchImpl });
  }
  return callOpenAiChat({ ...opts, endpoint, headers, model, fetchImpl });
}

async function callAnthropicMessages(
  opts: RunLlmTurnOptions & {
    endpoint: string;
    headers: Record<string, string>;
    model: string;
  }
): Promise<LlmTurnResult> {
  const systemParts: string[] = [];
  const messages: Array<Record<string, unknown>> = [];

  for (const m of opts.messages) {
    if (m.role === 'system') {
      systemParts.push(m.content);
    } else if (m.role === 'user') {
      messages.push({ role: 'user', content: m.content });
    } else if (m.role === 'assistant') {
      const blocks: Array<Record<string, unknown>> = [];
      if (m.content) blocks.push({ type: 'text', text: m.content });
      for (const tc of m.toolCalls ?? []) {
        blocks.push({
          type: 'tool_use',
          id: tc.id,
          name: tc.name,
          input: tc.arguments,
        });
      }
      messages.push({ role: 'assistant', content: blocks.length > 0 ? blocks : '' });
    } else if (m.role === 'tool') {
      messages.push({
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: m.toolCallId,
            content: m.content,
          },
        ],
      });
    }
  }

  const body: Record<string, unknown> = {
    model: opts.model,
    max_tokens: opts.maxTokens ?? 4096,
    messages,
    stream: false,
  };
  if (systemParts.length > 0) {
    body.system = systemParts.join('\n\n');
  }
  if (opts.tools && opts.tools.length > 0) {
    body.tools = opts.tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.inputSchema,
    }));
  }

  const resp = await opts.fetchImpl(opts.endpoint, {
    method: 'POST',
    headers: opts.headers,
    body: JSON.stringify(body),
    signal: opts.signal,
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`LLM HTTP ${resp.status}: ${errText.slice(0, 300)}`);
  }

  const data = (await resp.json()) as {
    content?: Array<{
      type: string;
      text?: string;
      id?: string;
      name?: string;
      input?: unknown;
    }>;
    stop_reason?: string;
    usage?: { input_tokens?: number; output_tokens?: number };
  };

  let text = '';
  const toolCalls: LlmToolCall[] = [];
  for (const block of data.content ?? []) {
    if (block.type === 'text' && typeof block.text === 'string') {
      text += block.text;
    } else if (block.type === 'tool_use' && block.name) {
      toolCalls.push({
        id: block.id || `tc_${toolCalls.length + 1}`,
        name: block.name,
        arguments: safeParseJsonObject(block.input),
      });
    }
  }
  if (text && opts.onTextDelta) {
    opts.onTextDelta(text);
  }

  return {
    text,
    toolCalls,
    stopReason:
      data.stop_reason === 'tool_use' || toolCalls.length > 0
        ? 'tool_use'
        : data.stop_reason === 'max_tokens'
          ? 'max_tokens'
          : 'end_turn',
    usage: data.usage
      ? {
          inputTokens: data.usage.input_tokens,
          outputTokens: data.usage.output_tokens,
        }
      : undefined,
  };
}

async function callOpenAiChat(
  opts: RunLlmTurnOptions & {
    endpoint: string;
    headers: Record<string, string>;
    model: string;
  }
): Promise<LlmTurnResult> {
  const messages: Array<Record<string, unknown>> = [];

  for (const m of opts.messages) {
    if (m.role === 'system' || m.role === 'user') {
      messages.push({ role: m.role, content: m.content });
    } else if (m.role === 'assistant') {
      const entry: Record<string, unknown> = {
        role: 'assistant',
        content: m.content || null,
      };
      if (m.toolCalls && m.toolCalls.length > 0) {
        entry.tool_calls = m.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: {
            name: tc.name,
            arguments: JSON.stringify(tc.arguments),
          },
        }));
      }
      messages.push(entry);
    } else if (m.role === 'tool') {
      messages.push({
        role: 'tool',
        tool_call_id: m.toolCallId,
        content: m.content,
      });
    }
  }

  const body: Record<string, unknown> = {
    model: opts.model,
    max_tokens: opts.maxTokens ?? 4096,
    messages,
    stream: false,
  };
  if (opts.tools && opts.tools.length > 0) {
    body.tools = opts.tools.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: t.inputSchema,
      },
    }));
  }

  const resp = await opts.fetchImpl(opts.endpoint, {
    method: 'POST',
    headers: opts.headers,
    body: JSON.stringify(body),
    signal: opts.signal,
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`LLM HTTP ${resp.status}: ${errText.slice(0, 300)}`);
  }

  const data = (await resp.json()) as {
    choices?: Array<{
      finish_reason?: string;
      message?: {
        content?: string | null;
        tool_calls?: Array<{
          id?: string;
          function?: { name?: string; arguments?: string };
        }>;
      };
    }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };

  const choice = data.choices?.[0];
  const text = choice?.message?.content ?? '';
  const toolCalls: LlmToolCall[] = (choice?.message?.tool_calls ?? [])
    .filter((tc) => tc.function?.name)
    .map((tc, idx) => ({
      id: tc.id || `tc_${idx + 1}`,
      name: tc.function!.name!,
      arguments: safeParseJsonObject(tc.function!.arguments),
    }));

  if (text && opts.onTextDelta) {
    opts.onTextDelta(text);
  }

  return {
    text,
    toolCalls,
    stopReason:
      choice?.finish_reason === 'tool_calls' || toolCalls.length > 0
        ? 'tool_use'
        : choice?.finish_reason === 'length'
          ? 'max_tokens'
          : 'stop',
    usage: data.usage
      ? {
          inputTokens: data.usage.prompt_tokens,
          outputTokens: data.usage.completion_tokens,
        }
      : undefined,
  };
}
