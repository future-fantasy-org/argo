#!/usr/bin/env node
/**
 * TEST-ONLY local Anthropic Messages API test double for CI / acceptance runs
 * where no real external LLM credentials are available.
 *
 * Security & architecture invariants:
 * - Strictly binds to loopback (127.0.0.1) on an ephemeral random port (0).
 *   Refuses any non-loopback host configuration.
 * - ONLY mocks the external Anthropic Messages HTTP/SSE layer.
 * - NEVER writes workspace files, NEVER creates tickets, NEVER bypasses DSH.
 * - ONLY handles the fixed 913 + 246 acceptance prompt by emitting a standard
 *   Anthropic `tool_use` SSE block targeting DSH's own declared file-write tool,
 *   so the real bundled DSH executes its native tool, writes `output/check9win.md`,
 *   updates artifacts, and transitions the ticket to awaiting_review.
 */
import { once } from 'node:events';
import http from 'node:http';

const host = process.env.ARGO_TEST_MODEL_HOST || '127.0.0.1';
const requestedPort = Number(process.env.ARGO_TEST_MODEL_PORT || '0');
// Only the Electron premature-signoff test starts this fixture with an IPC channel.
let holdFirstTurn = process.env.ARGO_TEST_MODEL_HOLD_FIRST_TURN === '1' && Boolean(process.send);

if (host !== '127.0.0.1' && host !== '::1' && host !== 'localhost') {
  console.error(`[test-anthropic-model] REFUSED: non-loopback host "${host}" is forbidden.`);
  process.exit(1);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 4 * 1024 * 1024) {
        reject(new Error('Request body too large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function flattenText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((block) => {
      if (typeof block === 'string') return block;
      if (block && typeof block.text === 'string') return block.text;
      if (block && typeof block.content === 'string') return block.content;
      if (block && Array.isArray(block.content)) return flattenText(block.content);
      return '';
    })
    .join('\n');
}

function hasToolResult(messages) {
  if (!Array.isArray(messages)) return false;
  return messages.some(
    (m) =>
      Array.isArray(m?.content) &&
      m.content.some((block) => block && block.type === 'tool_result'),
  );
}

function hasToolResultError(messages) {
  if (!Array.isArray(messages)) return false;
  return messages.some(
    (m) =>
      Array.isArray(m?.content) &&
      m.content.some((block) => block && block.type === 'tool_result' && block.is_error === true),
  );
}

function findWriteTool(tools) {
  if (!Array.isArray(tools) || tools.length === 0) return null;
  const preferred = tools.find((t) =>
    /^(write|write_file|create_file|file_write|writefile)$/i.test(String(t?.name || '')),
  );
  if (preferred) return preferred;
  return (
    tools.find((t) => {
      const name = String(t?.name || '').toLowerCase();
      const props = Object.keys(t?.input_schema?.properties || {}).map((k) => k.toLowerCase());
      return (
        name.includes('write') &&
        props.some((p) => p.includes('path') || p === 'file') &&
        props.some((p) => p.includes('content') || p.includes('text'))
      );
    }) || null
  );
}

function buildWriteToolInput(tool, targetPath, fileContent) {
  const props = Object.keys(tool?.input_schema?.properties || {});
  const pathKey =
    props.find((k) => /^file_?path$/i.test(k)) ||
    props.find((k) => /^path$/i.test(k)) ||
    props.find((k) => k.toLowerCase().includes('path')) ||
    'file_path';
  const contentKey =
    props.find((k) => /^content$/i.test(k)) ||
    props.find((k) => k.toLowerCase().includes('content') || k.toLowerCase().includes('text')) ||
    'content';
  return { [pathKey]: targetPath, [contentKey]: fileContent };
}

function extractTargetPath(promptText) {
  const match = promptText.match(/output\/[A-Za-z0-9._-]+\.md/);
  return match ? match[0] : 'output/check9win.md';
}

function sendSseEvent(res, eventName, payload) {
  res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
}

async function handleMessages(req, res, body) {
  const model = typeof body?.model === 'string' && body.model ? body.model : 'deepseek-chat';
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  const allUserText = messages
    .filter((m) => m?.role === 'user')
    .map((m) => flattenText(m?.content))
    .join('\n');

  const isFixedAcceptancePrompt = allUserText.includes('913') && allUserText.includes('246');
  if (!isFixedAcceptancePrompt) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        type: 'error',
        error: {
          type: 'invalid_request_error',
          message:
            'Local test-only Anthropic model double only accepts the fixed 913 + 246 acceptance prompt.',
        },
      }),
    );
    return;
  }

  const targetPath = extractTargetPath(allUserText);
  const alreadyWrote = hasToolResult(messages);
  const msgId = `msg_test_${Date.now().toString(36)}`;

  if (!alreadyWrote) {
    const writeTool = findWriteTool(body?.tools);
    if (!writeTool) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          type: 'error',
          error: {
            type: 'invalid_request_error',
            message:
              'Local test-only Anthropic model double requires DSH to declare a file-write tool; refusing plain-text fallback.',
          },
        }),
      );
      return;
    }

    if (holdFirstTurn) {
      holdFirstTurn = false;
      const release = once(process, 'message', { signal: AbortSignal.timeout(15_000) });
      process.send({ type: 'test-model-turn-paused' });
      const [event] = await release;
      if (event.type !== 'release-turn') throw new Error('Unexpected test fixture message');
      if (res.writableEnded || res.destroyed) return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });

    const toolInput = buildWriteToolInput(writeTool, targetPath, '1159\n');
    const toolCallId = `toolu_test_${Date.now().toString(36)}`;

    sendSseEvent(res, 'message_start', {
      type: 'message_start',
      message: {
        id: msgId,
        type: 'message',
        role: 'assistant',
        model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 48, output_tokens: 1 },
      },
    });
    sendSseEvent(res, 'content_block_start', {
      type: 'content_block_start',
      index: 0,
      content_block: {
        type: 'tool_use',
        id: toolCallId,
        name: writeTool.name,
        input: {},
      },
    });
    sendSseEvent(res, 'content_block_delta', {
      type: 'content_block_delta',
      index: 0,
      delta: {
        type: 'input_json_delta',
        partial_json: JSON.stringify(toolInput),
      },
    });
    sendSseEvent(res, 'content_block_stop', { type: 'content_block_stop', index: 0 });
    sendSseEvent(res, 'message_delta', {
      type: 'message_delta',
      delta: { stop_reason: 'tool_use', stop_sequence: null },
      usage: { output_tokens: 28 },
    });
    sendSseEvent(res, 'message_stop', { type: 'message_stop' });
    res.end();
    return;
  }

  // Turn 2 (after DSH executed its own file-write tool and returned tool_result)
  if (hasToolResultError(messages)) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        type: 'error',
        error: {
          type: 'invalid_request_error',
          message:
            'DSH file-write tool returned is_error=true; local test double refuses to report success.',
        },
      }),
    );
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  const finalText = `已计算 913 + 246 = 1159，并通过 DSH 工具写入 ${targetPath}。（测试替身模型）`;
  sendSseEvent(res, 'message_start', {
    type: 'message_start',
    message: {
      id: msgId,
      type: 'message',
      role: 'assistant',
      model,
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 64, output_tokens: 1 },
    },
  });
  sendSseEvent(res, 'content_block_start', {
    type: 'content_block_start',
    index: 0,
    content_block: { type: 'text', text: '' },
  });
  sendSseEvent(res, 'content_block_delta', {
    type: 'content_block_delta',
    index: 0,
    delta: { type: 'text_delta', text: finalText },
  });
  sendSseEvent(res, 'content_block_stop', { type: 'content_block_stop', index: 0 });
  sendSseEvent(res, 'message_delta', {
    type: 'message_delta',
    delta: { stop_reason: 'end_turn', stop_sequence: null },
    usage: { output_tokens: 24 },
  });
  sendSseEvent(res, 'message_stop', { type: 'message_stop' });
  res.end();
}

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (req.method === 'GET' && urlPath === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, mode: 'test-anthropic-model-double' }));
    return;
  }

  if (req.method === 'GET' && (urlPath === '/models' || urlPath === '/v1/models' || urlPath === '/anthropic/v1/models')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        object: 'list',
        data: [
          {
            id: 'deepseek-chat',
            name: 'DeepSeek Test Model Double',
            context_window: 131072,
            api_capabilities: { anthropic_messages: {} },
          },
        ],
      }),
    );
    return;
  }

  if (req.method === 'POST' && (urlPath === '/v1/messages' || urlPath === '/messages' || urlPath === '/anthropic/v1/messages')) {
    try {
      const body = await readJsonBody(req);
      await handleMessages(req, res, body);
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          type: 'error',
          error: { type: 'invalid_request_error', message: String(err) },
        }),
      );
    }
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ type: 'error', error: { type: 'not_found_error', message: urlPath } }));
});

server.listen(requestedPort, host, () => {
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : requestedPort;
  const baseUrl = `http://${host}:${port}`;
  console.log(
    JSON.stringify({
      type: 'test-model-ready',
      host,
      port,
      baseUrl,
      note: 'LOCAL TEST DOUBLE ONLY - NOT REAL LLM INFERENCE',
    }),
  );
});

process.on('SIGTERM', () => server.close(() => process.exit(0)));
process.on('SIGINT', () => server.close(() => process.exit(0)));
