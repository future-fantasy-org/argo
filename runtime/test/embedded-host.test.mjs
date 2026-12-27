import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createEmbeddedArgoRuntime,
  createMemoryHostAdapter,
} from '../dist/host-embedded/index.js';
import { ARGO_RPC_ERROR_CODES } from '../dist/protocol.js';

test('Embedded host runtime configures BYOK, dispatches pool workers via Super Agent, and enforces ETag writes', async () => {
  let callIndex = 0;
  const mockFetch = async (url, init) => {
    const body = init?.body ? JSON.parse(init.body) : {};
    // 1. /models probe
    if (String(url).endsWith('/models')) {
      return new Response(JSON.stringify({ data: [{ id: 'deepseek-chat' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }

    // 2. Super Agent first turn dispatches a worker into the pool
    callIndex++;
    if (body.tools?.some((t) => t.function?.name === 'pool_dispatch')) {
      const hasToolResult = body.messages?.some((m) => m.role === 'tool');
      if (!hasToolResult) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                finish_reason: 'tool_calls',
                message: {
                  content: null,
                  tool_calls: [
                    {
                      id: 'call_dispatch_1',
                      function: {
                        name: 'pool_dispatch',
                        arguments: JSON.stringify({
                          title: 'Weekly Risk Summary',
                          prompt: 'Write output/risk.md with key risks',
                        }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: 'stop',
              message: {
                content: 'Dispatched worker node for Weekly Risk Summary; output/risk.md is ready for review.',
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }

    // 3. Worker node writes deliverable and finishes
    if (body.tools?.some((t) => t.function?.name === 'workspace_write')) {
      const hasToolResult = body.messages?.some((m) => m.role === 'tool');
      if (!hasToolResult) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                finish_reason: 'tool_calls',
                message: {
                  content: null,
                  tool_calls: [
                    {
                      id: 'call_write_1',
                      function: {
                        name: 'workspace_write',
                        arguments: JSON.stringify({
                          path: 'output/risk.md',
                          content: '# Risk Report\n\n- Prototype ETA pending\n',
                        }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: 'stop',
              message: { content: 'Created output/risk.md successfully.' },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }

    return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 });
  };

  const adapter = createMemoryHostAdapter({ fetch: mockFetch });
  const rt = createEmbeddedArgoRuntime(adapter, { maxWorkers: 3 });

  const events = [];
  rt.subscribeEvents((ev) => events.push(ev));

  // Configure with ONLY apiKey + baseUrl
  const cfgResp = await rt.handleRpc({
    jsonrpc: '2.0',
    id: 1,
    method: 'runtime.config.set',
    params: {
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'sk-embedded-demo-key-4321',
    },
  });
  assert.equal(cfgResp.result.configured, true);
  assert.equal(cfgResp.result.protocol, 'openai');
  assert.equal(cfgResp.result.apiKeyMasked, 'sk-e****4321');

  // Test connection
  const testResp = await rt.handleRpc({
    jsonrpc: '2.0',
    id: 2,
    method: 'runtime.config.test',
  });
  assert.equal(testResp.result.ok, true);
  assert.deepEqual(testResp.result.models, ['deepseek-chat']);

  // Ask Super Agent -> automatically dispatches worker node -> writes deliverable
  const runResp = await rt.handleRpc({
    jsonrpc: '2.0',
    id: 3,
    method: 'run.start',
    params: {
      spaceId: 'qingyu',
      actorId: 'lin',
      role: 'supervisor',
      prompt: '请帮我起草本周风险报告',
    },
  });
  assert.ok(runResp.result.response.includes('Weekly Risk Summary'));
  assert.equal(callIndex >= 4, true);

  const workers = runResp.result.pool.workers.filter((w) => w.role === 'worker');
  assert.equal(workers.length, 1);
  assert.equal(workers[0].status, 'awaiting_review');
  assert.equal(workers[0].artifactCount, 1);
  assert.equal(runResp.result.pool.starboat.state, 'needs_attention');

  // Read artifact and verify ETag optimistic lock
  const readResp = await rt.handleRpc({
    jsonrpc: '2.0',
    id: 4,
    method: 'workspace.read',
    params: {
      argoSessionId: workers[0].argoSessionId,
      path: 'output/risk.md',
    },
  });
  assert.match(readResp.result.content, /Prototype ETA pending/);
  assert.ok(readResp.result.etag);

  const badWrite = await rt.handleRpc({
    jsonrpc: '2.0',
    id: 5,
    method: 'workspace.write',
    params: {
      argoSessionId: workers[0].argoSessionId,
      path: 'output/risk.md',
      content: 'stale overwrite',
      expectedEtag: '"stale"',
    },
  });
  assert.equal(badWrite.error.code, ARGO_RPC_ERROR_CODES.ETAG_MISMATCH);

  const okWrite = await rt.handleRpc({
    jsonrpc: '2.0',
    id: 6,
    method: 'workspace.write',
    params: {
      argoSessionId: workers[0].argoSessionId,
      path: 'output/risk.md',
      content: '# Risk Report v2\n',
      expectedEtag: readResp.result.etag,
    },
  });
  assert.equal(okWrite.result.content, '# Risk Report v2\n');

  // Verify strictly monotonic event seq
  for (let i = 1; i < events.length; i++) {
    assert.ok(events[i].seq > events[i - 1].seq);
  }
});

test('Embedded host exposes runtime.version, plugin.*, mcp.* extension seams and tags kernel fetch caller', async () => {
  const seenCallers = [];
  const adapter = createMemoryHostAdapter({
    fetch: async (_url, _init, ctx) => {
      seenCallers.push(ctx?.caller ?? 'missing');
      return new Response(JSON.stringify({ data: [{ id: 'deepseek-chat' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  });
  adapter.runtimeVersion = '0.3.0-test';
  adapter.bundleSource = 'active';
  adapter.activeSha256 = 'deadbeef';
  adapter.pluginsDir = '/memory/plugins';

  const rt = createEmbeddedArgoRuntime(adapter);

  const ver = await rt.handleRpc({ jsonrpc: '2.0', id: 10, method: 'runtime.version' });
  assert.equal(ver.result.runtimeVersion, '0.3.0-test');
  assert.equal(ver.result.bundleSource, 'active');
  assert.equal(ver.result.activeSha256, 'deadbeef');
  assert.ok(ver.result.capabilities.includes('runtime.upgrade'));
  assert.ok(ver.result.capabilities.includes('plugin.skill'));
  assert.ok(ver.result.capabilities.includes('mcp.http'));

  // Plugin lifecycle
  const installed = await rt.handleRpc({
    jsonrpc: '2.0',
    id: 11,
    method: 'plugin.install',
    params: {
      id: 'com.argo.daily-brief',
      kind: 'skill',
      name: 'Daily Brief',
      entry: 'SKILL.md',
      content: '# Daily Brief Skill\n',
    },
  });
  assert.equal(installed.result.id, 'com.argo.daily-brief');
  assert.equal(await adapter.fs.readText('/memory/plugins/com.argo.daily-brief/SKILL.md'), '# Daily Brief Skill\n');

  const disabled = await rt.handleRpc({
    jsonrpc: '2.0',
    id: 12,
    method: 'plugin.disable',
    params: { id: 'com.argo.daily-brief' },
  });
  assert.equal(disabled.result.enabled, false);

  const listed = await rt.handleRpc({ jsonrpc: '2.0', id: 13, method: 'plugin.list' });
  assert.equal(listed.result.plugins.length, 1);

  const removed = await rt.handleRpc({
    jsonrpc: '2.0',
    id: 14,
    method: 'plugin.remove',
    params: { id: 'com.argo.daily-brief' },
  });
  assert.equal(removed.result.ok, true);

  // MCP HTTP allowed, stdio rejected on embedded host
  const mcpOk = await rt.handleRpc({
    jsonrpc: '2.0',
    id: 15,
    method: 'mcp.connect',
    params: {
      id: 'github-remote',
      transport: 'http',
      url: 'https://mcp.example.com/github',
      toolNames: ['list_issues'],
    },
  });
  assert.equal(mcpOk.result.connected, true);

  const mcpTools = await rt.handleRpc({ jsonrpc: '2.0', id: 16, method: 'mcp.tools' });
  assert.deepEqual(mcpTools.result.tools, [{ serverId: 'github-remote', name: 'list_issues' }]);

  const mcpStdio = await rt.handleRpc({
    jsonrpc: '2.0',
    id: 17,
    method: 'mcp.connect',
    params: { id: 'local-cli', transport: 'stdio', command: 'npx server' },
  });
  assert.equal(mcpStdio.error.code, ARGO_RPC_ERROR_CODES.INVALID_PARAMS);

  // Verify kernel fetch caller tagging
  await rt.handleRpc({
    jsonrpc: '2.0',
    id: 18,
    method: 'runtime.config.set',
    params: { baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-test-caller' },
  });
  await rt.handleRpc({ jsonrpc: '2.0', id: 19, method: 'runtime.config.test' });
  assert.deepEqual(seenCallers, ['kernel']);
});
