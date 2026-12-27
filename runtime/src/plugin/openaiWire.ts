/**
 * OpenAI Chat Completions wire serialization & SSE stream decoding for `argo-byok`.
 *
 * Security & protocol invariants:
 * - Strict origin check + `redirect: 'error'` so credentials never leave the configured host.
 * - Strips sensitive custom headers and never sends `x-api-key` onto OpenAI requests.
 * - Never includes raw upstream HTTP error bodies in thrown `LlmError` messages.
 * - Preserves `reasoning_content` on assistant tool-call turns (required by DeepSeek reasoning models
 *   in multi-turn tool calling).
 */

import { brandString } from '@deepseek-ai/dsh-brand';
import {
  LlmError,
  attributionHeaders,
  type ContentBlock,
  type FinishReason,
  type GenerateOptions,
  type StreamChunk,
  type ToolCallId,
} from '@deepseek-ai/dsh-llm';
import {
  DEFAULT_DEEPSEEK_MODEL,
  buildCompletionUrl,
  originOf,
  stripSensitiveHeaders,
  type ResolvedProviderCredentials,
} from '../kernel/config.js';

function extractTextFromContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const block of content) {
    if (block && typeof block === 'object') {
      const b = block as Record<string, unknown>;
      if (b.type === 'text' && typeof b.text === 'string') {
        parts.push(b.text);
      }
    }
  }
  return parts.join('');
}

export function serializeOpenAiMessages(options: GenerateOptions): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  if (options.system && options.system.trim()) {
    out.push({ role: 'system', content: options.system });
  }

  for (const msg of options.messages) {
    const role = (msg as { role: string }).role;
    const content = (msg as { content: unknown }).content;

    if (role === 'system' || role === 'developer') {
      const text = extractTextFromContent(content);
      if (text) out.push({ role: 'system', content: text });
      continue;
    }

    if (role === 'user') {
      out.push({ role: 'user', content: extractTextFromContent(content) });
      continue;
    }

    if (role === 'assistant') {
      const blocks = Array.isArray(content) ? (content as Array<Record<string, unknown>>) : [];
      const textParts: string[] = [];
      const reasoningParts: string[] = [];
      const toolCalls: Array<Record<string, unknown>> = [];
      for (const b of blocks) {
        if (b.type === 'text' && typeof b.text === 'string') {
          textParts.push(b.text);
        } else if (b.type === 'reasoning' && typeof b.text === 'string') {
          reasoningParts.push(b.text);
        } else if (b.type === 'tool-call') {
          toolCalls.push({
            id: String(b.id ?? ''),
            type: 'function',
            function: {
              name: String(b.name ?? ''),
              arguments:
                typeof b.arguments === 'string' ? b.arguments : JSON.stringify(b.arguments ?? {}),
            },
          });
        }
      }
      const entry: Record<string, unknown> = {
        role: 'assistant',
        content: textParts.join('') || (toolCalls.length > 0 ? null : ''),
      };
      if (reasoningParts.length > 0) {
        // DeepSeek OpenAI-compatible reasoning models require `reasoning_content` on assistant tool-call turns.
        entry.reasoning_content = reasoningParts.join('');
      }
      if (toolCalls.length > 0) {
        entry.tool_calls = toolCalls;
      }
      out.push(entry);
      continue;
    }

    if (role === 'tool') {
      const toolMsg = msg as unknown as {
        toolCallId?: string;
        callId?: string;
        content: unknown;
      };
      out.push({
        role: 'tool',
        tool_call_id: String(toolMsg.toolCallId ?? toolMsg.callId ?? ''),
        content: extractTextFromContent(toolMsg.content),
      });
    }
  }

  return out;
}

function mapOpenAiFinishReason(raw: string | null | undefined, hasToolCalls: boolean): FinishReason {
  if (raw === 'tool_calls' || (hasToolCalls && (!raw || raw === 'stop'))) {
    return { kind: 'tool-calls' };
  }
  if (raw === 'length') {
    return { kind: 'max-tokens' };
  }
  return { kind: 'stop' };
}

/** Precise DSH failure code per HTTP status so retries and `errorCode` projection do not guess. */
function failureCodeForStatus(status: number): ConstructorParameters<typeof LlmError>[1] {
  if (status === 401 || status === 403) return 'INVALID_CREDENTIAL';
  if (status === 404) return 'UNKNOWN_MODEL';
  if (status === 429) return 'RATE_LIMIT';
  if (status >= 500) return 'SERVER';
  if (status === 400 || status === 422) return 'INVALID_REQUEST';
  return 'UNKNOWN';
}

export async function* streamOpenAiCompletions(
  options: GenerateOptions,
  resolved: ResolvedProviderCredentials,
  missingCredentialError: () => LlmError
): AsyncGenerator<StreamChunk, void, void> {
  if (!resolved.configured || !resolved.apiKey) {
    throw missingCredentialError();
  }

  const endpoint = buildCompletionUrl(resolved.baseUrl, 'openai');
  const baseOrigin = originOf(resolved.baseUrl);
  if (!baseOrigin || originOf(endpoint) !== baseOrigin) {
    throw new LlmError('argo-byok: completion endpoint origin mismatch', 'TRANSPORT');
  }

  const headers: Record<string, string> = {
    ...attributionHeaders(),
    'content-type': 'application/json',
    ...stripSensitiveHeaders(resolved.headers),
    authorization: `Bearer ${resolved.apiKey}`,
  };

  const effectiveModel =
    resolved.source === 'stored' && resolved.model
      ? resolved.model
      : options.model || resolved.model || DEFAULT_DEEPSEEK_MODEL;
  const body: Record<string, unknown> = {
    model: effectiveModel,
    messages: serializeOpenAiMessages(options),
    stream: true,
    stream_options: { include_usage: true },
  };
  if (options.temperature !== undefined) body.temperature = options.temperature;
  if (options.maxTokens !== undefined) body.max_tokens = options.maxTokens;
  if (options.stop?.length) body.stop = options.stop;
  if (options.tools?.length) {
    body.tools = options.tools.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      },
    }));
  }

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: options.signal,
      redirect: 'error',
    });
  } catch (err) {
    if (options.signal?.aborted) {
      throw new LlmError('OpenAI-compatible request aborted', 'ABORTED', { cause: err });
    }
    throw new LlmError('OpenAI-compatible transport failed', 'TRANSPORT', { cause: err });
  }

  if (!response.ok) {
    // Never include raw upstream error body (may reflect credentials or sensitive headers).
    throw new LlmError(
      `OpenAI-compatible endpoint returned HTTP ${response.status}`,
      failureCodeForStatus(response.status),
      { status: response.status }
    );
  }

  if (!response.body) {
    throw new LlmError('OpenAI-compatible endpoint returned empty response body', 'INVALID_RESPONSE');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let sseBuffer = '';

  let nextBlockIndex = 0;
  let textBlockIndex: number | null = null;
  let textAccum = '';
  let reasoningBlockIndex: number | null = null;
  let reasoningAccum = '';
  const toolBlocks = new Map<
    number,
    { blockIndex: number; id: ToolCallId; name: string; args: string }
  >();
  let rawFinishReason: string | null = null;
  let usage: { inputTokens: number; outputTokens: number; totalTokens?: number } | null = null;

  const closeReasoningIfOpen = function* (): Generator<StreamChunk, void, void> {
    if (reasoningBlockIndex !== null) {
      yield {
        type: 'block-end',
        index: reasoningBlockIndex,
        block: { type: 'reasoning', text: reasoningAccum },
      };
      reasoningBlockIndex = null;
      reasoningAccum = '';
    }
  };

  const closeTextIfOpen = function* (): Generator<StreamChunk, void, void> {
    if (textBlockIndex !== null) {
      yield {
        type: 'block-end',
        index: textBlockIndex,
        block: { type: 'text', text: textAccum },
      };
      textBlockIndex = null;
      textAccum = '';
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      sseBuffer += decoder.decode(value, { stream: true });

      const lines = sseBuffer.split(/\r?\n/);
      sseBuffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;

        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(payload) as Record<string, unknown>;
        } catch {
          continue;
        }

        if (parsed.usage && typeof parsed.usage === 'object') {
          const u = parsed.usage as Record<string, unknown>;
          const inputTokens = Number(u.prompt_tokens ?? u.input_tokens ?? 0);
          const outputTokens = Number(u.completion_tokens ?? u.output_tokens ?? 0);
          const totalTokens = u.total_tokens !== undefined ? Number(u.total_tokens) : undefined;
          usage = { inputTokens, outputTokens, ...(totalTokens !== undefined ? { totalTokens } : {}) };
        }

        const choices = Array.isArray(parsed.choices) ? parsed.choices : [];
        const choice = choices[0] as Record<string, unknown> | undefined;
        if (!choice) continue;

        if (typeof choice.finish_reason === 'string') {
          rawFinishReason = choice.finish_reason;
        }

        const delta = choice.delta as Record<string, unknown> | undefined;
        if (!delta) continue;

        const reasoningPiece =
          typeof delta.reasoning_content === 'string'
            ? delta.reasoning_content
            : typeof delta.reasoning === 'string'
              ? delta.reasoning
              : '';
        if (reasoningPiece) {
          if (reasoningBlockIndex === null) {
            reasoningBlockIndex = nextBlockIndex++;
            yield { type: 'block-start', index: reasoningBlockIndex, blockType: 'reasoning' };
          }
          reasoningAccum += reasoningPiece;
          yield { type: 'reasoning-delta', index: reasoningBlockIndex, text: reasoningPiece };
        }

        if (typeof delta.content === 'string' && delta.content.length > 0) {
          yield* closeReasoningIfOpen();
          if (textBlockIndex === null) {
            textBlockIndex = nextBlockIndex++;
            yield { type: 'block-start', index: textBlockIndex, blockType: 'text' };
          }
          textAccum += delta.content;
          yield { type: 'text-delta', index: textBlockIndex, text: delta.content };
        }

        const deltaTools = Array.isArray(delta.tool_calls) ? delta.tool_calls : [];
        for (const tcRaw of deltaTools) {
          if (!tcRaw || typeof tcRaw !== 'object') continue;
          const tc = tcRaw as Record<string, unknown>;
          const tcIdx = Number(tc.index ?? 0);
          const fn = (tc.function ?? {}) as Record<string, unknown>;
          let entry = toolBlocks.get(tcIdx);
          if (!entry) {
            yield* closeReasoningIfOpen();
            yield* closeTextIfOpen();
            const blockIndex = nextBlockIndex++;
            const id = brandString<ToolCallId>(
              typeof tc.id === 'string' && tc.id ? tc.id : `call_${blockIndex}_${Date.now()}`
            );
            const name = typeof fn.name === 'string' ? fn.name : '';
            entry = { blockIndex, id, name, args: '' };
            toolBlocks.set(tcIdx, entry);
            yield { type: 'block-start', index: blockIndex, blockType: 'tool-call' };
          } else {
            if (typeof tc.id === 'string' && tc.id) {
              entry.id = brandString<ToolCallId>(tc.id);
            }
            if (typeof fn.name === 'string' && fn.name) {
              entry.name += fn.name;
            }
          }
          const argsDelta = typeof fn.arguments === 'string' ? fn.arguments : '';
          if (argsDelta) {
            entry.args += argsDelta;
          }
          yield {
            type: 'tool-call-delta',
            index: entry.blockIndex,
            id: entry.id,
            ...(entry.name ? { name: entry.name } : {}),
            argumentsDelta: argsDelta,
          };
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  yield* closeReasoningIfOpen();
  yield* closeTextIfOpen();
  for (const entry of toolBlocks.values()) {
    const block: ContentBlock = {
      type: 'tool-call',
      id: entry.id,
      name: entry.name,
      arguments: entry.args || '{}',
    };
    yield { type: 'block-end', index: entry.blockIndex, block };
  }

  if (usage) {
    yield { type: 'usage', usage };
  }

  yield {
    type: 'finish',
    reason: mapOpenAiFinishReason(rawFinishReason, toolBlocks.size > 0),
  };
}
