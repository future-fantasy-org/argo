#!/usr/bin/env node
/**
 * CI-ONLY HTTP FIXTURE SERVER (default: http://127.0.0.1:14310)
 *
 * IMPORTANT:
 * This is a deterministic TEST-ONLY HTTP fixture for keyless GitHub CI UI acceptance
 * (Web Playwright, iOS XCUITest, Android Instrumentation).
 * It is NOT a real DeepSeek Harness (DSH) LLM execution engine and MUST NEVER be
 * packaged into production builds or used to claim live LLM/DSH verification.
 */
import http from 'node:http';
import crypto from 'node:crypto';

const port = Number(process.env.ARGO_FIXTURE_PORT || '14310');
const host = process.env.ARGO_FIXTURE_HOST || '127.0.0.1';

const tickets = new Map();
const sessions = new Map(); // sessionId -> Map<path, content>
const runs = new Map(); // runId -> ticketId

function ensureMainChat(spaceId = 'local', actorId = 'owner') {
  const id = `MAIN-${spaceId}`;
  if (!tickets.has(id)) {
    const sessionId = `sess-${id}`;
    sessions.set(sessionId, new Map());
    tickets.set(id, {
      id,
      chatKind: 'main',
      spaceId,
      actorId,
      title: 'Main chat',
      prompt: '',
      stage: 'ended',
      outcome: null,
      argoSessionId: sessionId,
      responseText: '',
      toolSteps: [],
      planItems: [],
      artifacts: [],
      messages: [],
      mandate: { policyVersion: 1, acceptMode: 'auto', scope: `${spaceId}/${actorId}` },
      dshFingerprint: 'ci-test-fixture-only',
      updatedAt: new Date().toISOString(),
    });
  }
  return tickets.get(id);
}

function evaluateFixturePrompt(prompt) {
  const expr = prompt.match(/(\d+)\s*\+\s*(\d+)/);
  const answer = expr ? String(Number(expr[1]) + Number(expr[2])) : '1159';
  const fileMatch = prompt.match(/output\/([A-Za-z0-9._-]+\.(?:md|txt|csv|json))/i);
  const fileName = fileMatch ? fileMatch[1] : 'result.md';
  const filePath = `output/${fileName}`;
  const ext = fileName.split('.').pop()?.toLowerCase() || 'md';
  return { answer, fileName, filePath, ext };
}

function projectMobile(ticket) {
  const review = ticket.stage === 'awaiting_review' || ticket.outcome === 'completed';
  const files = ticket.artifacts.filter((a) => a.isOutput && /^(md|txt|csv|json)$/i.test(a.ext));
  const file = review ? files.find((a) => a.ext === 'md') ?? files[0] : undefined;
  const signedOff = ticket.stage === 'ended' && ticket.outcome === 'completed';
  const allowedActions = [];
  if (file) allowedActions.push('open_canvas');
  if (ticket.stage === 'awaiting_review') allowedActions.push('sign_off');
  if (review) allowedActions.push('link_goal');
  const boatState =
    ticket.stage === 'working'
      ? 'Working'
      : ticket.stage === 'awaiting_review' || ticket.stage === 'blocked'
        ? 'NeedsAttention'
        : signedOff
          ? 'Completed'
          : 'Idle';
  const statusBadge =
    ticket.stage === 'awaiting_review'
      ? { zh: '待验收', en: 'Awaiting review' }
      : signedOff
        ? { zh: '已完成', en: 'Completed' }
        : { zh: '处理中', en: 'Working' };
  const content = file ? sessions.get(ticket.argoSessionId)?.get(file.path) ?? '' : '';
  return {
    id: ticket.id,
    stage: ticket.stage,
    outcome: ticket.outcome,
    statusBadge,
    boatState,
    allowedActions,
    signedOff,
    pending: ['working', 'waiting', 'queued'].includes(ticket.stage),
    responseText: ticket.responseText || statusBadge.zh,
    stepSummary: ticket.toolSteps.filter((s) => s.status === 'completed').map((s) => s.userLabelZh),
    artifactTitle: file?.name ?? '',
    artifactExt: file ? file.ext.toUpperCase() : '',
    artifactBody: content,
  };
}

function readJson(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); }
    });
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  });
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    });
    res.end();
    return;
  }

  const url = new URL(req.url || '/', `http://${host}:${port}`);
  const p = url.pathname;

  if (req.method === 'GET' && p === '/v1/health') {
    sendJson(res, 200, { ok: true, mode: 'ci-test-fixture', version: '0.2.0-fixture' });
    return;
  }

  function buildProviderConfig() {
    return {
      configured: true,
      baseUrl: `http://${host}:${port}`,
      protocol: 'anthropic',
      model: 'fixture-deterministic',
      apiKeySet: false,
      apiKeyMasked: 'ci-fixture-no-key',
      availableModels: ['fixture-deterministic'],
      source: 'ci-fixture',
    };
  }

  function buildPoolOverview() {
    const attentionCount = [...tickets.values()].filter((t) => t.stage === 'awaiting_review' || t.stage === 'blocked').length;
    const completedCount = [...tickets.values()].filter((t) => t.stage === 'ended' && t.outcome === 'completed').length;
    return {
      supervisorId: 'supervisor-fixture',
      maxWorkers: 3,
      activeCount: 0,
      queuedCount: 0,
      attentionCount,
      idleCapacity: 3,
      workers: [],
      starboat: {
        state: attentionCount > 0 ? 'needs_attention' : 'idle',
        activeCount: 0,
        queuedCount: 0,
        pendingReviewCount: attentionCount,
        pendingAnswerCount: 0,
        pendingApprovalCount: 0,
        blockedCount: 0,
        attentionCount,
        completedCount,
      },
    };
  }

  if (req.method === 'GET' && p === '/v1/rpc/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    res.write(': connected\n\n');
    const heartbeat = setInterval(() => res.write(': keepalive\n\n'), 15_000);
    res.on('close', () => clearInterval(heartbeat));
    return;
  }

  if (req.method === 'POST' && p === '/v1/rpc') {
    const body = await readJson(req);
    const id = body.id ?? 1;
    const method = body.method;
    if (method === 'runtime.handshake') {
      if (!req.headers.authorization?.startsWith('Bearer ')) return sendJson(res, 401, {});
      return sendJson(res, 200, { jsonrpc: '2.0', id, result: {
        protocolVersion: '1.0', hostProfile: 'node', dshVersion: 'fixture',
        capabilities: [], latestSeq: 0,
      } });
    }
    if (method === 'session.list' || method === 'approval.list') {
      const result = method === 'session.list' ? { sessions: [] } : { approvals: [] };
      return sendJson(res, 200, { jsonrpc: '2.0', id, result });
    }
    if (method === 'runtime.config.get') {
      sendJson(res, 200, {
        jsonrpc: '2.0',
        id,
        result: buildProviderConfig(),
      });
      return;
    }
    if (method === 'pool.overview') {
      sendJson(res, 200, {
        jsonrpc: '2.0',
        id,
        result: buildPoolOverview(),
      });
      return;
    }
    sendJson(res, 200, { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
    return;
  }

  if (req.method === 'GET' && (p === '/v1/config' || p === '/v1/provider/config')) {
    sendJson(res, 200, buildProviderConfig());
    return;
  }

  if (req.method === 'GET' && p === '/v1/pool/overview') {
    sendJson(res, 200, buildPoolOverview());
    return;
  }

  if (req.method === 'GET' && p === '/v1/agent/profile') {
    sendJson(res, 200, {
      name: 'Argo',
      email: '',
      inboxEnabled: false,
      feedInstructions: '',
      soul: { content: '# SOUL\nCI Test Fixture', updatedAt: new Date().toISOString() },
      memory: { content: '', updatedAt: new Date().toISOString() },
      activities: [],
      approvals: [],
      scheduledTasks: [],
      inboxMessages: [],
      goals: [],
      feedItems: [],
    });
    return;
  }

  if (req.method === 'GET' && p === '/v1/superagent/overview') {
    const spaceId = url.searchParams.get('spaceId') || 'local';
    ensureMainChat(spaceId, 'owner');
    const list = [...tickets.values()].filter((t) => t.spaceId === spaceId);
    const attention = list.filter((t) => t.stage === 'awaiting_review' || t.stage === 'blocked').length;
    sendJson(res, 200, {
      policy: { policyVersion: 1, acceptMode: 'auto' },
      slots: { used: 0, max: 3 },
      counts: { total: list.length, attention },
      tickets: list,
    });
    return;
  }

  if (req.method === 'POST' && p === '/v1/superagent/tickets') {
    const body = await readJson(req);
    const spaceId = body.spaceId || 'local';
    const actorId = body.actorId || 'owner';
    const prompt = String(body.prompt || '').trim();
    const id = `TK-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const sessionId = `sess-${id}`;
    const runId = `run-${id}`;
    const { answer, fileName, filePath, ext } = evaluateFixturePrompt(prompt);
    const now = new Date().toISOString();

    const fileMap = new Map();
    fileMap.set('MANIFEST.md', `# Manifest\nSession: ${sessionId}\n`);
    fileMap.set(filePath, `${answer}\n`);
    sessions.set(sessionId, fileMap);

    const ticket = {
      id,
      chatKind: 'side',
      spaceId,
      actorId,
      title: prompt.slice(0, 32) || id,
      prompt,
      stage: 'awaiting_review',
      outcome: 'completed',
      argoSessionId: sessionId,
      responseText: `已完成计算，结果 **${answer}** 已写入 \`${filePath}\`。`,
      toolSteps: [
        {
          id: 'step-1',
          name: 'write',
          status: 'completed',
          userLabelZh: `已写入 ${filePath}`,
          userLabelEn: `Wrote ${filePath}`,
          inputPreview: filePath,
          outputPreview: answer,
          timestamp: now,
        },
      ],
      planItems: [],
      artifacts: [
        { path: 'MANIFEST.md', name: 'MANIFEST.md', sizeBytes: 42, ext: 'md', isOutput: false, updatedAt: now },
        { path: filePath, name: fileName, sizeBytes: answer.length + 1, ext, isOutput: true, updatedAt: now },
      ],
      messages: [
        { id: `m-u-${id}`, role: 'user', text: prompt, timestamp: now },
        { id: `m-a-${id}`, role: 'assistant', text: `已完成计算，结果 **${answer}** 已写入 \`${filePath}\`。`, timestamp: now },
      ],
      mandate: { policyVersion: 1, acceptMode: 'auto', scope: `${spaceId}/${actorId}` },
      dshFingerprint: 'ci-test-fixture-only',
      updatedAt: now,
    };
    tickets.set(id, ticket);
    runs.set(runId, id);
    sendJson(res, 200, {
      accepted: true,
      ticket,
      run: { runId, sessionId },
      evalDecision: { accepted: true, reason: 'ci-fixture' },
    });
    return;
  }

  const replyMatch = p.match(/^\/v1\/superagent\/tickets\/([^/]+)\/reply$/);
  if (req.method === 'POST' && replyMatch) {
    const ticket = tickets.get(replyMatch[1]);
    if (!ticket) { sendJson(res, 404, { error: 'Not found' }); return; }
    const body = await readJson(req);
    const prompt = String(body.prompt || body.message || '').trim();
    const { answer, fileName, filePath, ext } = evaluateFixturePrompt(prompt);
    const now = new Date().toISOString();
    const fileMap = sessions.get(ticket.argoSessionId) ?? new Map();
    fileMap.set(filePath, `${answer}\n`);
    sessions.set(ticket.argoSessionId, fileMap);
    ticket.prompt = prompt;
    ticket.stage = 'awaiting_review';
    ticket.outcome = 'completed';
    ticket.responseText = `已完成计算，结果 **${answer}** 已写入 \`${filePath}\`。`;
    ticket.artifacts = [
      ...ticket.artifacts.filter((a) => a.path !== filePath),
      { path: filePath, name: fileName, sizeBytes: answer.length + 1, ext, isOutput: true, updatedAt: now },
    ];
    ticket.messages.push(
      { id: `m-u-${Date.now()}`, role: 'user', text: prompt, timestamp: now },
      { id: `m-a-${Date.now() + 1}`, role: 'assistant', text: ticket.responseText, timestamp: now },
    );
    const runId = `run-${ticket.id}-${Date.now()}`;
    runs.set(runId, ticket.id);
    sendJson(res, 200, { ticket, run: { runId, sessionId: ticket.argoSessionId } });
    return;
  }

  const approveMatch = p.match(/^\/v1\/superagent\/tickets\/([^/]+)\/approve$/);
  if (req.method === 'POST' && approveMatch) {
    const ticket = tickets.get(approveMatch[1]);
    if (!ticket) { sendJson(res, 404, { error: 'Not found' }); return; }
    ticket.stage = 'ended';
    ticket.outcome = 'completed';
    ticket.updatedAt = new Date().toISOString();
    sendJson(res, 200, { id: ticket.id, ticket });
    return;
  }

  const getTicketMatch = p.match(/^\/v1\/superagent\/tickets\/([^/]+)$/);
  if (req.method === 'GET' && getTicketMatch) {
    const ticket = tickets.get(getTicketMatch[1]);
    if (!ticket) { sendJson(res, 404, { error: 'Not found' }); return; }
    if (url.searchParams.get('view') === 'mobile') {
      sendJson(res, 200, projectMobile(ticket));
      return;
    }
    sendJson(res, 200, ticket);
    return;
  }

  const sseMatch = p.match(/^\/v1\/runs\/([^/]+)\/events$/);
  if (req.method === 'GET' && sseMatch) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });
    res.write(`data: ${JSON.stringify({ type: 'completed', timestamp: new Date().toISOString(), payload: {} })}\n\n`);
    res.end();
    return;
  }

  const artMatch = p.match(/^\/v1\/sessions\/([^/]+)\/(?:files|artifacts)\/content$/);
  if (req.method === 'GET' && artMatch) {
    const filePath = url.searchParams.get('path') || '';
    const content = sessions.get(artMatch[1])?.get(filePath);
    if (content === undefined) { sendJson(res, 404, { error: 'Artifact not found' }); return; }
    sendJson(res, 200, { path: filePath, content, truncated: false, sizeBytes: Buffer.byteLength(content, 'utf8') });
    return;
  }

  if (req.method === 'PUT' && artMatch) {
    const body = await readJson(req);
    const filePath = url.searchParams.get('path') || String(body.path || '');
    const fileMap = sessions.get(artMatch[1]) ?? new Map();
    fileMap.set(filePath, String(body.content || ''));
    sessions.set(artMatch[1], fileMap);
    sendJson(res, 200, { ok: true, path: filePath });
    return;
  }

  const deleteMatch = p.match(/^\/v1\/superagent\/tickets\/([^/]+)$/);
  if (req.method === 'DELETE' && deleteMatch) {
    tickets.delete(deleteMatch[1]);
    sendJson(res, 200, { ok: true });
    return;
  }

  const stopMatch = p.match(/^\/v1\/superagent\/tickets\/([^/]+)\/stop$/);
  if (req.method === 'POST' && stopMatch) {
    const ticket = tickets.get(stopMatch[1]);
    if (!ticket) { sendJson(res, 404, { error: 'Not found' }); return; }
    ticket.stage = 'ended';
    ticket.outcome = 'stopped_by_person';
    sendJson(res, 200, { ok: true, ticket });
    return;
  }

  sendJson(res, 404, { error: `Unhandled fixture route: ${req.method} ${p}` });
});

server.listen(port, host, () => {
  console.log(`[argo-ci-fixture] listening on http://${host}:${port} (TEST FIXTURE ONLY — NOT REAL DSH)`);
});
