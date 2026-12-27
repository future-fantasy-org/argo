import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const runtimeRoot = path.resolve(__dirname, '..');
const launcherPath = path.join(runtimeRoot, 'dist', 'launcher.js');

function startLoopbackModelServer(openAiKey = 'sk-test-openai-2222') {
  const requests = [];

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      let parsed = {};
      try {
        parsed = rawBody ? JSON.parse(rawBody) : {};
      } catch {
        parsed = {};
      }

      const record = {
        method: req.method,
        url: req.url,
        headers: { ...req.headers },
        body: parsed,
      };
      requests.push(record);

      // Anthropic Messages SSE
      if (req.method === 'POST' && req.url?.startsWith('/anthropic/v1/messages')) {
        const apiKey = req.headers['x-api-key'];
        if (apiKey !== 'sk-test-anthropic-1111') {
          res.writeHead(401, { 'content-type': 'application/json' });
          // Some providers echo the rejected credential in the error body; Argo must never project it.
          res.end(
            JSON.stringify({
              type: 'error',
              error: { type: 'authentication_error', message: `Incorrect API key provided: ${apiKey}` },
            })
          );
          return;
        }
        const model = String(parsed.model || 'unknown');
        if (model === 'unknown-model-xyz') {
          res.writeHead(404, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ type: 'error', error: { type: 'not_found_error', message: 'model not found' } }));
          return;
        }
        const reply = `ANTHROPIC_OK:${model}`;
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache',
          connection: 'keep-alive',
        });
        const send = (event, data) => {
          res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        };
        send('message_start', {
          type: 'message_start',
          message: {
            id: `msg_${Date.now()}`,
            type: 'message',
            role: 'assistant',
            model,
            content: [],
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 12, output_tokens: 1 },
          },
        });
        send('content_block_start', {
          type: 'content_block_start',
          index: 0,
          content_block: { type: 'text', text: '' },
        });
        send('content_block_delta', {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'text_delta', text: reply },
        });
        send('content_block_stop', { type: 'content_block_stop', index: 0 });
        send('message_delta', {
          type: 'message_delta',
          delta: { stop_reason: 'end_turn', stop_sequence: null },
          usage: { output_tokens: 8 },
        });
        send('message_stop', { type: 'message_stop' });
        res.end();
        return;
      }

      // OpenAI Chat Completions SSE (supports multi-turn tool calling with reasoning_content + 500 secret-echo test)
      if (req.method === 'POST' && req.url?.startsWith('/v1/chat/completions')) {
        const auth = req.headers['authorization'];
        if (auth !== 'Bearer ' + openAiKey) {
          res.writeHead(401, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'Invalid bearer token', type: 'invalid_request_error' } }));
          return;
        }
        const model = String(parsed.model || 'unknown');
        if (model === 'unknown-model-xyz') {
          res.writeHead(404, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'model not found', type: 'invalid_request_error', code: 'model_not_found' } }));
          return;
        }
        const messages = Array.isArray(parsed.messages) ? parsed.messages : [];
        const allUserText = messages
          .filter((m) => m.role === 'user')
          .map((m) => String(m.content || ''))
          .join('\n');

        // Simulated 500 error that echoes the secret key in raw response body (must NOT leak!)
        if (allUserText.includes('TRIGGER_RAW_500_ECHO')) {
          res.writeHead(500, { 'content-type': 'text/plain' });
          res.end('RAW_BACKEND_SECRET_ECHO sk-test-openai-2222');
          return;
        }

        // Multi-turn tool call with reasoning_content -> real DSH file write tool
        if (allUserText.includes('WRITE_BYOK_TOOL_1159')) {
          const hasToolResult = messages.some((m) => m.role === 'tool');
          res.writeHead(200, {
            'content-type': 'text/event-stream; charset=utf-8',
            'cache-control': 'no-cache',
            connection: 'keep-alive',
          });
          if (!hasToolResult) {
            const tools = Array.isArray(parsed.tools) ? parsed.tools : [];
            const writeTool = tools.find((t) => {
              const name = String(t?.function?.name || '');
              return !/todo/i.test(name) && /(write|create)_?file|^write$/i.test(name);
            });
            assert.ok(writeTool, `Expected real file-write tool in OpenAI tools list, got: ${tools.map((t) => t?.function?.name).join(', ')}`);
            const toolName = writeTool.function.name;
            const propNames = Object.keys(writeTool.function.parameters?.properties || {});
            const pathKey = propNames.find((k) => /path|file/i.test(k)) || 'path';
            const contentKey = propNames.find((k) => /content|text|body/i.test(k)) || 'content';
            const args = JSON.stringify({ [pathKey]: 'output/byok-openai-write.md', [contentKey]: '1159\n' });

            res.write(
              `data: ${JSON.stringify({
                id: `chatcmpl_${Date.now()}`,
                object: 'chat.completion.chunk',
                created: Math.floor(Date.now() / 1000),
                model,
                choices: [
                  {
                    index: 0,
                    delta: { role: 'assistant', reasoning_content: 'Planning to write 1159 to output/byok-openai-write.md' },
                    finish_reason: null,
                  },
                ],
              })}\n\n`
            );
            res.write(
              `data: ${JSON.stringify({
                id: `chatcmpl_${Date.now()}`,
                object: 'chat.completion.chunk',
                created: Math.floor(Date.now() / 1000),
                model,
                choices: [
                  {
                    index: 0,
                    delta: {
                      tool_calls: [
                        { index: 0, id: 'call_byok_write_1', type: 'function', function: { name: toolName, arguments: args } },
                      ],
                    },
                    finish_reason: null,
                  },
                ],
              })}\n\n`
            );
            res.write(
              `data: ${JSON.stringify({
                id: `chatcmpl_${Date.now()}`,
                object: 'chat.completion.chunk',
                created: Math.floor(Date.now() / 1000),
                model,
                choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
              })}\n\n`
            );
            res.write('data: [DONE]\n\n');
            res.end();
            return;
          }

          // Turn 2: verify reasoning_content was preserved on assistant tool-call turn!
          const prevAssistant = messages.find((m) => m.role === 'assistant' && Array.isArray(m.tool_calls));
          if (!prevAssistant || prevAssistant.reasoning_content !== 'Planning to write 1159 to output/byok-openai-write.md') {
            res.writeHead(400, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: { message: 'Missing reasoning_content on assistant tool_calls turn' } }));
            return;
          }
          res.write(
            `data: ${JSON.stringify({
              id: `chatcmpl_${Date.now()}`,
              object: 'chat.completion.chunk',
              created: Math.floor(Date.now() / 1000),
              model,
              choices: [{ index: 0, delta: { role: 'assistant', content: 'OPENAI_TOOL_WRITE_DONE:1159' }, finish_reason: null }],
            })}\n\n`
          );
          res.write(
            `data: ${JSON.stringify({
              id: `chatcmpl_${Date.now()}`,
              object: 'chat.completion.chunk',
              created: Math.floor(Date.now() / 1000),
              model,
              choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
            })}\n\n`
          );
          res.write('data: [DONE]\n\n');
          res.end();
          return;
        }

        const reply = `OPENAI_OK:${model}`;
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache',
          connection: 'keep-alive',
        });
        const chunk1 = {
          id: `chatcmpl_${Date.now()}`,
          object: 'chat.completion.chunk',
          created: Math.floor(Date.now() / 1000),
          model,
          choices: [{ index: 0, delta: { role: 'assistant', content: reply }, finish_reason: null }],
        };
        const chunk2 = {
          id: `chatcmpl_${Date.now()}`,
          object: 'chat.completion.chunk',
          created: Math.floor(Date.now() / 1000),
          model,
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
          usage: { prompt_tokens: 15, completion_tokens: 6, total_tokens: 21 },
        };
        res.write(`data: ${JSON.stringify(chunk1)}\n\n`);
        res.write(`data: ${JSON.stringify(chunk2)}\n\n`);
        res.write('data: [DONE]\n\n');
        res.end();
        return;
      }

      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: `Unhandled route: ${req.method} ${req.url}` }));
    });
  });

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        port: addr.port,
        requests,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

async function launchRealRuntime({ dataDir, dshHome, extraEnv = {} }) {
  const token = `argo-test-${Date.now()}`;
  const cleanEnv = { ...process.env };
  for (const key of [
    'DEEPSEEK_API_KEY',
    'DEEPSEEK_BASE_URL',
    'OPENAI_API_KEY',
    'OPENAI_BASE_URL',
    'ARGO_LLM_API_KEY',
    'ARGO_LLM_BASE_URL',
    'ARGO_LLM_MODEL',
    'ARGO_LLM_PROTOCOL',
    'ARGO_DSH_PROVIDER',
    'ARGO_DSH_MODEL',
  ]) {
    delete cleanEnv[key];
  }
  cleanEnv.ARGO_RUNTIME_HOST = '127.0.0.1';
  cleanEnv.ARGO_RUNTIME_PORT = '0';
  cleanEnv.ARGO_RUNTIME_TOKEN = token;
  cleanEnv.ARGO_RUNTIME_DATA_DIR = dataDir;
  cleanEnv.DSH_HOME = dshHome;
  Object.assign(cleanEnv, extraEnv);

  const child = spawn(process.execPath, [launcherPath], {
    cwd: runtimeRoot,
    env: cleanEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdoutLog = '';
  let stderrLog = '';

  const ready = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`launcher timed out waiting for ready.\nstdout:\n${stdoutLog}\nstderr:\n${stderrLog}`));
    }, 30000);

    let buf = '';
    child.stdout.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      stdoutLog += text;
      buf += text;
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('{')) continue;
        try {
          const parsed = JSON.parse(trimmed);
          if (parsed.type === 'argo-runtime-ready' && parsed.port) {
            clearTimeout(timer);
            resolve({ baseUrl: `http://${parsed.host}:${parsed.port}`, token: parsed.token || token });
          }
        } catch {
          // ignore non-JSON lines
        }
      }
    });
    child.stderr.on('data', (chunk) => {
      stderrLog += chunk.toString('utf8');
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`launcher exited early with code ${code}.\nstdout:\n${stdoutLog}\nstderr:\n${stderrLog}`));
    });
  });

  const stop = async () => {
    if (child.exitCode === null) {
      child.kill('SIGTERM');
      await new Promise((resolve) => {
        const t = setTimeout(() => {
          if (child.exitCode === null) child.kill('SIGKILL');
          resolve();
        }, 5000);
        child.once('exit', () => {
          clearTimeout(t);
          resolve();
        });
      });
    }
  };

  return {
    ...ready,
    stop,
    getLogs: () => `${stdoutLog}\n${stderrLog}`,
  };
}

async function apiJson(runtime, method, pathname, body) {
  const res = await fetch(`${runtime.baseUrl}${pathname}`, {
    method,
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${runtime.token}`,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, body: json, raw: text };
}

async function waitForTicketStage(runtime, ticketId, predicate, timeoutMs = 25000, pollMs = 150) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    const res = await apiJson(runtime, 'GET', '/v1/superagent/overview?spaceId=local');
    const ticket = res.body?.tickets?.find((t) => t.id === ticketId);
    if (ticket) {
      last = ticket;
      if (predicate(ticket)) return ticket;
    }
    await new Promise((r) => setTimeout(r, pollMs));
  }
  throw new Error(`Timed out waiting for ticket ${ticketId}; last state: ${JSON.stringify(last)}`);
}

test('real launcher + DSH uses PUT /v1/config BYOK across first send, failed-session retry, protocol switch, restart, and clear', { timeout: 90000 }, async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-byok-real-'));
  const dataDir = path.join(tmpDir, 'data');
  const dshHome = path.join(tmpDir, 'dsh-home');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(dshHome, { recursive: true });

  const modelServer = await startLoopbackModelServer();
  let rt = null;

  try {
    rt = await launchRealRuntime({ dataDir, dshHome });

    // 1. Unconfigured initial send fails cleanly with missing-credential error (never hangs)
    const initialCreate = await apiJson(rt, 'POST', '/v1/superagent/tickets', {
      spaceId: 'local',
      ownerId: 'owner',
      chatKind: 'main',
      title: 'Initial unconfigured',
      prompt: 'hello before config',
    });
    assert.equal(initialCreate.status, 200, `Expected ticket creation 200, got ${initialCreate.status}: ${initialCreate.raw}`);
    const mainTicketId = initialCreate.body.ticket.id;
    const failedMain = await waitForTicketStage(rt, mainTicketId, (t) => t.stage === 'blocked');
    assert.match(failedMain.errorDetail || '', /API key|MISSING_CREDENTIAL|configured/i);
    assert.equal(failedMain.errorCode, 'MISSING_CREDENTIAL', 'Unconfigured send must project a typed errorCode');
    assert.equal(modelServer.requests.length, 0, 'Unconfigured request must not hit model server');

    // 2. Save Anthropic BYOK via PUT /v1/config -> verify masked view -> retry EXISTING failed Main ticket
    const putAnthropic = await apiJson(rt, 'PUT', '/v1/config', {
      baseUrl: `http://127.0.0.1:${modelServer.port}/anthropic`,
      protocol: 'anthropic',
      model: 'deepseek-chat',
      apiKey: 'sk-test-anthropic-1111',
    });
    assert.equal(putAnthropic.status, 200);
    assert.equal(putAnthropic.body.configured, true);
    assert.equal(putAnthropic.body.apiKeySet, true);
    assert.ok(!putAnthropic.raw.includes('sk-test-anthropic-1111'), 'Plaintext API key must never be echoed');

    const retryMain = await apiJson(rt, 'POST', `/v1/superagent/tickets/${encodeURIComponent(mainTicketId)}/reply`, {
      message: 'retry after saving anthropic key',
    });
    assert.equal(retryMain.status, 200, `Retry reply failed: ${retryMain.status} ${retryMain.raw}`);
    const retriedMain = await waitForTicketStage(
      rt,
      mainTicketId,
      (t) => t.stage === 'awaiting_review' && (t.responseText || '').includes('ANTHROPIC_OK:deepseek-chat')
    );
    assert.match(retriedMain.responseText, /ANTHROPIC_OK:deepseek-chat/);
    assert.ok(
      modelServer.requests.some(
        (r) =>
          r.url?.startsWith('/anthropic/v1/messages') &&
          r.headers['x-api-key'] === 'sk-test-anthropic-1111' &&
          r.body?.model === 'deepseek-chat'
      ),
      'Real DSH must call loopback Anthropic endpoint with saved key and model'
    );

    // 2b. Wrong key / unknown model on the Anthropic wire -> typed errorCode, never the credential
    await apiJson(rt, 'PUT', '/v1/config', {
      baseUrl: `http://127.0.0.1:${modelServer.port}/anthropic`,
      protocol: 'anthropic',
      model: 'deepseek-chat',
      apiKey: 'sk-wrong-anthropic-0000',
    });
    assert.equal(
      (await apiJson(rt, 'POST', `/v1/superagent/tickets/${encodeURIComponent(mainTicketId)}/reply`, {
        message: 'reply with a wrong anthropic key',
      })).status,
      200
    );
    const wrongKeyMain = await waitForTicketStage(rt, mainTicketId, (t) => t.stage === 'blocked');
    assert.equal(wrongKeyMain.errorCode, 'INVALID_CREDENTIAL');
    assert.ok(
      !(wrongKeyMain.errorDetail || '').includes('sk-wrong-anthropic-0000'),
      'Rejected credential echoed by upstream must be redacted from ticket.errorDetail'
    );

    await apiJson(rt, 'PUT', '/v1/config', {
      baseUrl: `http://127.0.0.1:${modelServer.port}/anthropic`,
      protocol: 'anthropic',
      model: 'unknown-model-xyz',
      apiKey: 'sk-test-anthropic-1111',
    });
    assert.equal(
      (await apiJson(rt, 'POST', `/v1/superagent/tickets/${encodeURIComponent(mainTicketId)}/reply`, {
        message: 'reply with an unknown model',
      })).status,
      200
    );
    const unknownModelMain = await waitForTicketStage(rt, mainTicketId, (t) => t.stage === 'blocked');
    assert.equal(unknownModelMain.errorCode, 'MODEL_OR_CONFIG');

    // 3. Switch to OpenAI protocol + new model + new key via PUT /v1/config and reuse existing Main ticket
    const putOpenAi = await apiJson(rt, 'PUT', '/v1/config', {
      baseUrl: `http://127.0.0.1:${modelServer.port}/v1`,
      protocol: 'openai',
      model: 'custom-openai-model',
      apiKey: 'sk-test-openai-2222',
    });
    assert.equal(putOpenAi.status, 200);
    assert.equal(putOpenAi.body.protocol, 'openai');
    assert.equal(putOpenAi.body.model, 'custom-openai-model');

    const replyOpenAi = await apiJson(rt, 'POST', `/v1/superagent/tickets/${encodeURIComponent(mainTicketId)}/reply`, {
      message: 'now use openai protocol',
    });
    assert.equal(replyOpenAi.status, 200, `OpenAI reply failed: ${replyOpenAi.status} ${replyOpenAi.raw}`);
    const openaiMain = await waitForTicketStage(
      rt,
      mainTicketId,
      (t) => t.stage === 'awaiting_review' && (t.responseText || '').includes('OPENAI_OK:custom-openai-model')
    );
    assert.match(openaiMain.responseText, /OPENAI_OK:custom-openai-model/);
    const openaiReq = modelServer.requests.find((r) => r.url?.startsWith('/v1/chat/completions'));
    assert.ok(openaiReq, 'Real DSH must call loopback OpenAI endpoint after protocol switch');
    assert.equal(openaiReq.headers['authorization'], 'Bearer sk-test-openai-2222');
    assert.equal(openaiReq.headers['x-api-key'], undefined, 'Anthropic key must never leak to OpenAI request');
    assert.equal(openaiReq.body?.model, 'custom-openai-model');

    // 3b. Same typed codes on the OpenAI wire, then restore the good config
    await apiJson(rt, 'PUT', '/v1/config', {
      baseUrl: `http://127.0.0.1:${modelServer.port}/v1`,
      protocol: 'openai',
      model: 'custom-openai-model',
      apiKey: 'sk-wrong-openai-3333',
    });
    assert.equal(
      (await apiJson(rt, 'POST', `/v1/superagent/tickets/${encodeURIComponent(mainTicketId)}/reply`, {
        message: 'reply with a wrong openai key',
      })).status,
      200
    );
    const wrongOpenAiMain = await waitForTicketStage(rt, mainTicketId, (t) => t.stage === 'blocked');
    assert.equal(wrongOpenAiMain.errorCode, 'INVALID_CREDENTIAL');

    await apiJson(rt, 'PUT', '/v1/config', {
      baseUrl: `http://127.0.0.1:${modelServer.port}/v1`,
      protocol: 'openai',
      model: 'unknown-model-xyz',
      apiKey: 'sk-test-openai-2222',
    });
    assert.equal(
      (await apiJson(rt, 'POST', `/v1/superagent/tickets/${encodeURIComponent(mainTicketId)}/reply`, {
        message: 'reply with an unknown openai model',
      })).status,
      200
    );
    const unknownOpenAiModel = await waitForTicketStage(rt, mainTicketId, (t) => t.stage === 'blocked');
    assert.equal(unknownOpenAiModel.errorCode, 'MODEL_OR_CONFIG');

    await apiJson(rt, 'PUT', '/v1/config', {
      baseUrl: `http://127.0.0.1:${modelServer.port}/v1`,
      protocol: 'openai',
      model: 'custom-openai-model',
      apiKey: 'sk-test-openai-2222',
    });

    // 4. Restart launcher with the SAME dataDir -> persisted BYOK must work immediately without re-PUT
    const logsBeforeRestart = rt.getLogs();
    assert.ok(!logsBeforeRestart.includes('sk-test-anthropic-1111'), 'Anthropic key must never appear in logs');
    assert.ok(!logsBeforeRestart.includes('sk-test-openai-2222'), 'OpenAI key must never appear in logs');
    await rt.stop();
    rt = await launchRealRuntime({ dataDir, dshHome });

    const cfgAfterRestart = await apiJson(rt, 'GET', '/v1/config');
    assert.equal(cfgAfterRestart.body.configured, true);
    assert.equal(cfgAfterRestart.body.protocol, 'openai');
    assert.equal(cfgAfterRestart.body.model, 'custom-openai-model');

    const sideAfterRestart = await apiJson(rt, 'POST', '/v1/superagent/tickets', {
      spaceId: 'local',
      ownerId: 'owner',
      chatKind: 'side',
      title: 'After restart side',
      prompt: 'verify persisted byok after restart',
    });
    assert.equal(sideAfterRestart.status, 200);
    const restartedSide = await waitForTicketStage(
      rt,
      sideAfterRestart.body.ticket.id,
      (t) => t.stage === 'awaiting_review' && (t.responseText || '').includes('OPENAI_OK:custom-openai-model')
    );
    assert.match(restartedSide.responseText, /OPENAI_OK:custom-openai-model/);

    // 4b. Multi-turn OpenAI tool write with reasoning_content -> real DSH writes output/byok-openai-write.md
    const toolWriteSide = await apiJson(rt, 'POST', '/v1/superagent/tickets', {
      spaceId: 'local',
      ownerId: 'owner',
      chatKind: 'side',
      title: 'OpenAI tool write',
      prompt: 'WRITE_BYOK_TOOL_1159',
    });
    assert.equal(toolWriteSide.status, 200);
    const writtenTicket = await waitForTicketStage(
      rt,
      toolWriteSide.body.ticket.id,
      (t) => t.stage === 'awaiting_review' && (t.responseText || '').includes('OPENAI_TOOL_WRITE_DONE:1159')
    );
    const writtenFilePath = path.join(writtenTicket.workspacePath, 'output', 'byok-openai-write.md');
    assert.equal(fs.readFileSync(writtenFilePath, 'utf8').trim(), '1159', 'Real DSH must write 1159 via OpenAI tool_calls');

    // 4c. Upstream 500 echoing secret body must NEVER leak raw response body or key into ticket.errorDetail
    const echo500Side = await apiJson(rt, 'POST', '/v1/superagent/tickets', {
      spaceId: 'local',
      ownerId: 'owner',
      chatKind: 'side',
      title: 'Upstream 500 echo',
      prompt: 'TRIGGER_RAW_500_ECHO',
    });
    assert.equal(echo500Side.status, 200);
    const blocked500 = await waitForTicketStage(rt, echo500Side.body.ticket.id, (t) => t.stage === 'blocked', 60000);
    assert.equal(blocked500.errorCode, 'SERVER_ERROR', 'Upstream 5xx must project SERVER_ERROR');
    assert.ok(
      !(blocked500.errorDetail || '').includes('RAW_BACKEND_SECRET_ECHO'),
      'Raw upstream 500 body must never leak into ticket.errorDetail'
    );
    assert.ok(
      !(blocked500.errorDetail || '').includes('sk-test-openai-2222'),
      'API key must never leak into ticket.errorDetail'
    );

    // 5. Clear BYOK key via PUT /v1/config -> next send must fail cleanly without sending stale key
    const reqCountBeforeClear = modelServer.requests.length;
    const clearCfg = await apiJson(rt, 'PUT', '/v1/config', {
      baseUrl: `http://127.0.0.1:${modelServer.port}/v1`,
      protocol: 'openai',
      model: 'custom-openai-model',
      apiKey: '',
    });
    assert.equal(clearCfg.status, 200);
    assert.equal(clearCfg.body.configured, false);
    assert.equal(clearCfg.body.apiKeySet, false);

    const sideAfterClear = await apiJson(rt, 'POST', '/v1/superagent/tickets', {
      spaceId: 'local',
      ownerId: 'owner',
      chatKind: 'side',
      title: 'After clear side',
      prompt: 'should fail after key cleared',
    });
    assert.equal(sideAfterClear.status, 200);
    const clearedSide = await waitForTicketStage(rt, sideAfterClear.body.ticket.id, (t) => t.stage === 'blocked');
    assert.match(clearedSide.errorDetail || '', /API key|MISSING_CREDENTIAL|configured/i);
    assert.equal(clearedSide.errorCode, 'MISSING_CREDENTIAL');
    assert.equal(modelServer.requests.length, reqCountBeforeClear, 'Cleared config must not send stale key');
  } finally {
    if (rt) await rt.stop();
    await modelServer.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('resumes real DSH-persisted failed session from legacy deepseek-official route after restart preserving dshSessionId, history, and workspace', { timeout: 90000 }, async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-byok-real-legacy-'));
  const dataDir = path.join(tmpDir, 'data');
  const dshHome = path.join(tmpDir, 'dsh-home');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(dshHome, { recursive: true });

  const modelServer = await startLoopbackModelServer();
  let rt = null;

  try {
    // Phase 1: Launch real DSH pinned to the legacy failing route (deepseek-official/deepseek-v4-flash, no API key),
    // creating a REAL DSH-persisted session log in dshHome that fails with missing key.
    rt = await launchRealRuntime({
      dataDir,
      dshHome,
      extraEnv: {
        ARGO_DSH_PROVIDER: 'deepseek-official',
        ARGO_DSH_MODEL: 'deepseek-v4-flash',
      },
    });

    const createRes = await apiJson(rt, 'POST', '/v1/superagent/tickets', {
      spaceId: 'local',
      ownerId: 'owner',
      chatKind: 'side',
      title: 'Legacy persisted failure',
      prompt: 'continue legacy work',
    });
    assert.equal(createRes.status, 200, `Expected create 200, got ${createRes.status}: ${createRes.raw}`);
    const ticketId = createRes.body.ticket.id;
    const failedTicket = await waitForTicketStage(rt, ticketId, (t) => t.stage === 'blocked');
    assert.match(failedTicket.errorDetail || '', /no API key for provider route "deepseek-official"/i);
    assert.equal(failedTicket.errorCode, 'MISSING_CREDENTIAL', 'Legacy-route failure must still classify by text');

    const originalDshSessionId = failedTicket.dshSessionId;
    const originalWorkspacePath = failedTicket.workspacePath;
    assert.ok(originalDshSessionId, 'Failed ticket must have a real persisted dshSessionId');
    assert.ok(originalWorkspacePath, 'Failed ticket must have a real workspacePath');

    // Write a workspace artifact to prove workspace context survives recovery intact
    const outputDir = path.join(originalWorkspacePath, 'output');
    fs.mkdirSync(outputDir, { recursive: true });
    const preservedContextFile = path.join(outputDir, 'legacy-note.md');
    fs.writeFileSync(preservedContextFile, 'legacy-workspace-context-preserved', 'utf8');

    // Cleanly stop the legacy host
    await rt.stop();
    rt = null;

    // Phase 2: Restart on the EXACT SAME dataDir + dshHome (no legacy env override),
    // save BYOK via PUT /v1/config, and retry the EXACT SAME ticket!
    rt = await launchRealRuntime({ dataDir, dshHome });

    const putCfg = await apiJson(rt, 'PUT', '/v1/config', {
      baseUrl: `http://127.0.0.1:${modelServer.port}/anthropic`,
      protocol: 'anthropic',
      model: 'deepseek-flash',
      apiKey: 'sk-test-anthropic-1111',
    });
    assert.equal(putCfg.status, 200);
    assert.equal(putCfg.body.configured, true);

    const retryRes = await apiJson(rt, 'POST', `/v1/superagent/tickets/${encodeURIComponent(ticketId)}/reply`, {
      message: 'continue legacy work',
    });
    assert.equal(retryRes.status, 200, `Expected legacy retry 200, got ${retryRes.status}: ${retryRes.raw}`);

    const recovered = await waitForTicketStage(
      rt,
      ticketId,
      (t) => t.stage === 'awaiting_review' && (t.responseText || '').includes('ANTHROPIC_OK:deepseek-flash')
    );
    assert.equal(
      recovered.dshSessionId,
      originalDshSessionId,
      'Must genuinely resume the original DSH sessionId (not recreate/discard history)'
    );
    assert.equal(
      fs.realpathSync(recovered.workspacePath),
      fs.realpathSync(originalWorkspacePath),
      'Workspace path must remain unchanged'
    );
    assert.equal(recovered.modelLabel, 'argo-byok/deepseek-flash');
    assert.equal(recovered.errorDetail, undefined, 'Recovered ticket must clear historical errorDetail');
    assert.equal(recovered.errorCode, undefined, 'Recovered ticket must clear historical errorCode');
    assert.equal(
      fs.readFileSync(preservedContextFile, 'utf8'),
      'legacy-workspace-context-preserved',
      'Existing workspace files must be preserved'
    );
    const userMessages = recovered.messages.filter((m) => m.role === 'user');
    assert.equal(userMessages.length, 1, 'Retrying identical failed prompt must not create duplicate user bubbles');
    assert.ok(
      modelServer.requests.some(
        (r) =>
          r.url?.startsWith('/anthropic/v1/messages') &&
          r.headers['x-api-key'] === 'sk-test-anthropic-1111' &&
          r.body?.model === 'deepseek-flash'
      ),
      'Resumed real DSH session must switch model/selection to saved BYOK model deepseek-flash'
    );
  } finally {
    if (rt) await rt.stop();
    await modelServer.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('reconfiguring the provider and retrying at once never races the DSH session teardown', { timeout: 90000 }, async () => {
  // Saving a config disposes the idle live session so the next send resumes it with the new route.
  // `dispose()` releases the session's write handle asynchronously; a resume issued before that
  // used to fail with "session ... is already owned by an active write handle" (HTTP 500).
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-byok-teardown-'));
  const dataDir = path.join(tmpDir, 'data');
  const dshHome = path.join(tmpDir, 'dsh-home');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(dshHome, { recursive: true });

  const modelServer = await startLoopbackModelServer();
  const goodConfig = {
    baseUrl: `http://127.0.0.1:${modelServer.port}/anthropic`,
    protocol: 'anthropic',
    model: 'deepseek-chat',
    apiKey: 'sk-test-anthropic-1111',
  };
  const badConfig = { ...goodConfig, apiKey: 'sk-wrong-anthropic-0000' };
  let rt = null;

  const settle = (t) => t.stage === 'awaiting_review' && (t.responseText || '').includes('ANTHROPIC_OK:deepseek-chat');

  try {
    rt = await launchRealRuntime({ dataDir, dshHome });
    assert.equal((await apiJson(rt, 'PUT', '/v1/config', goodConfig)).status, 200);
    const created = await apiJson(rt, 'POST', '/v1/superagent/tickets', {
      spaceId: 'local',
      ownerId: 'owner',
      chatKind: 'main',
      title: 'Teardown race',
      prompt: 'warm up the session',
    });
    const ticketId = created.body.ticket.id;
    await waitForTicketStage(rt, ticketId, settle);

    // Healthy idle session: re-save the config (same values) and reply without any pause.
    for (let i = 0; i < 6; i++) {
      assert.equal((await apiJson(rt, 'PUT', '/v1/config', goodConfig)).status, 200);
      const reply = await apiJson(rt, 'POST', `/v1/superagent/tickets/${encodeURIComponent(ticketId)}/reply`, {
        message: `immediate retry ${i}`,
      });
      assert.equal(reply.status, 200, `Immediate reply after config save failed: ${reply.status} ${reply.raw}`);
      const done = await waitForTicketStage(rt, ticketId, settle);
      assert.equal(done.dshSessionId, created.body.ticket.dshSessionId ?? done.dshSessionId);
      assert.equal(done.errorCode, undefined);
    }

    // Failed run: spot the failure as early as possible, fix the key, and retry at once.
    for (let i = 0; i < 4; i++) {
      assert.equal((await apiJson(rt, 'PUT', '/v1/config', badConfig)).status, 200);
      assert.equal(
        (
          await apiJson(rt, 'POST', `/v1/superagent/tickets/${encodeURIComponent(ticketId)}/reply`, {
            message: `failing turn ${i}`,
          })
        ).status,
        200
      );
      const blocked = await waitForTicketStage(rt, ticketId, (t) => t.stage === 'blocked', 30000, 1);
      assert.equal(blocked.errorCode, 'INVALID_CREDENTIAL');

      assert.equal((await apiJson(rt, 'PUT', '/v1/config', goodConfig)).status, 200);
      const retry = await apiJson(rt, 'POST', `/v1/superagent/tickets/${encodeURIComponent(ticketId)}/reply`, {
        message: `retry right after the failure ${i}`,
      });
      assert.equal(retry.status, 200, `Retry right after a failed turn returned ${retry.status}: ${retry.raw}`);
      const recovered = await waitForTicketStage(rt, ticketId, settle);
      assert.equal(recovered.errorDetail, undefined);
      assert.equal(recovered.errorCode, undefined);
    }
  } finally {
    if (rt) await rt.stop();
    await modelServer.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('a reply that cannot be dispatched leaves the ticket blocked with the reason', { timeout: 60000 }, async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-byok-keep-error-'));
  const dataDir = path.join(tmpDir, 'data');
  const dshHome = path.join(tmpDir, 'dsh-home');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(dshHome, { recursive: true });

  const modelServer = await startLoopbackModelServer();
  let rt = null;

  try {
    rt = await launchRealRuntime({ dataDir, dshHome });
    const goodConfig = {
      baseUrl: `http://127.0.0.1:${modelServer.port}/anthropic`,
      protocol: 'anthropic',
      model: 'deepseek-chat',
      apiKey: 'sk-test-anthropic-1111',
    };
    assert.equal((await apiJson(rt, 'PUT', '/v1/config', goodConfig)).status, 200);

    const docs = [{ id: 'doc-1', name: 'spec.md', version: 1, body: 'authorized material' }];
    const created = await apiJson(rt, 'POST', '/v1/superagent/tickets', {
      spaceId: 'local',
      ownerId: 'owner',
      chatKind: 'side',
      title: 'Keep error',
      prompt: 'work with the attached spec',
      docs,
    });
    const ticketId = created.body.ticket.id;
    await waitForTicketStage(
      rt,
      ticketId,
      (t) => t.stage === 'awaiting_review' && (t.responseText || '').includes('ANTHROPIC_OK:deepseek-chat')
    );

    // Fail a turn, then send a reply that the runtime must refuse (narrowing authorized docs):
    // every other reply on this ticket carries the same docs it was created with.
    assert.equal((await apiJson(rt, 'PUT', '/v1/config', { ...goodConfig, apiKey: 'sk-wrong-anthropic-0000' })).status, 200);
    assert.equal(
      (
        await apiJson(rt, 'POST', `/v1/superagent/tickets/${encodeURIComponent(ticketId)}/reply`, {
          message: 'failing turn',
          docs,
        })
      ).status,
      200
    );
    const blocked = await waitForTicketStage(rt, ticketId, (t) => t.stage === 'blocked');
    assert.equal(blocked.errorCode, 'INVALID_CREDENTIAL');

    assert.equal((await apiJson(rt, 'PUT', '/v1/config', goodConfig)).status, 200);
    const refused = await apiJson(rt, 'POST', `/v1/superagent/tickets/${encodeURIComponent(ticketId)}/reply`, {
      message: 'retry without the authorized spec',
      docs: [],
    });
    assert.equal(refused.status, 409, `Expected 409 for narrowed docs, got ${refused.status}: ${refused.raw}`);
    assert.equal(refused.body.code, 'CONTEXT_ISOLATION_REQUIRED');

    // The refused reply must not leave a blocked ticket without a reason: the ticket now
    // carries the refusal itself (not a blank error, and not a stale one).
    const after = await waitForTicketStage(rt, ticketId, (t) => t.stage === 'blocked');
    assert.equal(after.stage, 'blocked');
    assert.equal(typeof after.errorCode, 'string', 'A refused dispatch must project an errorCode');
    assert.ok(
      (after.errorDetail || '').includes('CONTEXT_ISOLATION_REQUIRED'),
      `A refused dispatch must record the refusal, got: ${after.errorDetail}`
    );
    assert.ok(
      !(after.errorDetail || '').includes('sk-wrong-anthropic-0000') && !(after.errorDetail || '').includes('sk-test-anthropic-1111'),
      'No credential may appear in errorDetail'
    );

    // The same text can then be retried once the docs are supplied again.
    const retried = await apiJson(rt, 'POST', `/v1/superagent/tickets/${encodeURIComponent(ticketId)}/reply`, {
      message: 'retry without the authorized spec',
      docs,
    });
    assert.equal(retried.status, 200, `Retry with docs failed: ${retried.status} ${retried.raw}`);
    const recovered = await waitForTicketStage(
      rt,
      ticketId,
      (t) => t.stage === 'awaiting_review' && (t.responseText || '').includes('ANTHROPIC_OK:deepseek-chat')
    );
    assert.equal(recovered.errorCode, undefined);
    // The refused text never reached the model, so its identical retry must not duplicate the bubble.
    const userMessages = recovered.messages.filter((m) => m.role === 'user');
    assert.equal(userMessages.filter((m) => m.text === 'retry without the authorized spec').length, 1);
  } finally {
    if (rt) await rt.stop();
    await modelServer.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('remote DSH pauses before writing, rejects a stale grant and preserves edits at sign-off', { timeout: 60_000 }, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-tool-approval-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dataDir = path.join(root, 'data');
  const dshHome = path.join(root, 'dsh');
  fs.mkdirSync(dataDir);
  fs.mkdirSync(dshHome);
  const key = crypto.randomUUID();
  const model = await startLoopbackModelServer(key);
  t.after(model.close);
  const rt = await launchRealRuntime({ dataDir, dshHome, extraEnv: { ARGO_REQUIRE_APPROVAL: '1' } });
  t.after(rt.stop);
  const rpc = async (method, params = {}) => {
    const { body } = await apiJson(rt, 'POST', '/v1/rpc', { jsonrpc: '2.0', id: 'approval-test', method, params });
    if (body.error) throw new Error(method + ' ' + body.error.code);
    return body.result;
  };
  const config = await apiJson(rt, 'PUT', '/v1/config', {
    baseUrl: 'http://127.0.0.1:' + model.port + '/v1', protocol: 'openai', model: 'custom-openai-model', apiKey: key,
  });
  assert.equal(config.status, 200);

  for (const decision of ['deny', 'allow']) {
    const created = await apiJson(rt, 'POST', '/v1/superagent/tickets', {
      spaceId: 'local', ownerId: 'owner', chatKind: 'side', title: decision, prompt: 'WRITE_BYOK_TOOL_1159',
    });
    const ticketId = created.body.ticket.id;
    let pending;
    for (let i = 0; i < 100 && !pending; i++) {
      await new Promise(resolve => setTimeout(resolve, 100));
      pending = (await rpc('approval.list')).approvals[0];
    }
    assert.ok(pending, 'the tool must wait for a decision');
    assert.match(pending.action, /write/i);
    const { approvalId, argoSessionId } = pending;
    const file = { argoSessionId, path: 'output/byok-openai-write.md' };
    await assert.rejects(rpc('workspace.read', file));
    assert.equal((await rpc('approval.resolve', { approvalId, decision })).ok, true);
    await assert.rejects(rpc('approval.resolve', { approvalId, decision: 'allow' }), /approval.resolve/);
    const ticket = await waitForTicketStage(rt, ticketId, item => ['awaiting_review', 'blocked'].includes(item.stage));
    const output = path.join(ticket.workspacePath, file.path);
    if (decision === 'deny') {
      assert.equal(fs.existsSync(output), false);
      continue;
    }
    const source = await rpc('workspace.read', file);
    assert.equal(source.content.trim(), '1159');
    await rpc('workspace.write', { ...file, expectedEtag: source.etag, content: 'reviewed', sourceTruncated: false });
    const signed = await rpc('ticket.approve', { ticketId });
    assert.equal(signed.signedOff, true);
    assert.equal(signed.artifactBody.trim(), 'reviewed');
  }
});
