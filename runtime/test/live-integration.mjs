import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const runtimeRoot = path.resolve(__dirname, '..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-runtime-test-'));
const token = 'test-token-' + Math.random().toString(36).slice(2, 10);

console.log('[test] starting native Cordis DSH runtime with dataDir:', dataDir);

const child = spawn(process.execPath, [path.join(runtimeRoot, 'dist', 'launcher.js')], {
  cwd: runtimeRoot,
  stdio: ['ignore', 'pipe', 'pipe'],
  env: {
    ...process.env,
    ARGO_RUNTIME_HOST: '127.0.0.1',
    ARGO_RUNTIME_PORT: '0',
    ARGO_RUNTIME_TOKEN: token,
    ARGO_RUNTIME_DATA_DIR: dataDir,
  },
});

child.stderr.on('data', (chunk) => {
  process.stderr.write(`[runtime stderr] ${chunk}`);
});

function waitForHandshake() {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for argo-runtime-ready')), 30000);
    const rl = readline.createInterface({ input: child.stdout });
    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed.type === 'argo-runtime-ready') {
          clearTimeout(timer);
          resolve(parsed);
        }
      } catch {
        console.log('[runtime stdout]', trimmed);
      }
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Runtime exited early with code ${code}`));
    });
  });
}

async function consumeSse(baseUrl, runId) {
  const res = await fetch(`${baseUrl}/v1/runs/${runId}/events`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(res.status, 200, 'SSE status should be 200');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  const events = [];
  let text = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf('\n\n')) !== -1) {
      const block = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      const dataLine = block.split('\n').find((l) => l.startsWith('data: '));
      if (!dataLine) continue;
      const ev = JSON.parse(dataLine.slice(6));
      events.push(ev);
      if (ev.type === 'text_delta' && typeof ev.payload?.text === 'string') {
        text += ev.payload.text;
      }
    }
  }
  return { events, text };
}

try {
  const ready = await waitForHandshake();
  console.log('[test] handshake OK:', ready);
  const baseUrl = `http://${ready.host}:${ready.port}`;

  // 1. Health check
  const healthRes = await fetch(`${baseUrl}/v1/health`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const health = await healthRes.json();
  console.log('[test] /v1/health:', health);
  assert.equal(health.ok, true);
  assert.equal(health.mode, 'native-cordis-plugin');
  assert.equal(health.permissionMode, 'read-only');

  // 2. Ask with real streaming text_delta on authorized doc
  const docs = [
    {
      id: 'doc-schedule',
      name: '排期表',
      version: 5,
      body: '青屿项目原定交付日期：2026年6月12日。\n因联调阶段新增两轮安全与兼容性核验，拟调整交付日期为：2026年6月19日（需双方书面确认后生效）。',
    },
  ];
  const ask1Res = await fetch(`${baseUrl}/v1/sessions/ask`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      argoSessionId: 'S-TEST-01',
      spaceId: 'sp-qingyu',
      actorId: 'u-lin',
      question: '请读取授权资料中的排期表，用一句话告诉我原定交付日和拟调整交付日。',
      docs,
      language: 'zh',
    }),
  });
  const ask1 = await ask1Res.json();
  console.log('[test] ask1 started:', ask1);
  assert.equal(ask1Res.status, 200);
  assert.equal(ask1.resumeState, 'new');

  const stream1 = await consumeSse(baseUrl, ask1.runId);
  const deltaCount = stream1.events.filter((e) => e.type === 'text_delta').length;
  console.log(`[test] ask1 completed: deltas=${deltaCount}, text=${stream1.text}`);
  assert.ok(deltaCount >= 1, 'Expected live text_delta streaming events');
  assert.ok(stream1.text.includes('6月12日') || stream1.text.includes('6 月 12 日'));
  assert.ok(stream1.text.includes('6月19日') || stream1.text.includes('6 月 19 日'));

  // 3. Close live agent handle, then resume same Argo session to prove real DSH resume
  const closeRes = await fetch(`${baseUrl}/v1/sessions/S-TEST-01/close`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(closeRes.status, 200);

  const ask2Res = await fetch(`${baseUrl}/v1/sessions/ask`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      argoSessionId: 'S-TEST-01',
      spaceId: 'sp-qingyu',
      actorId: 'u-lin',
      question: '我刚才问的是哪个项目？只回答项目名四个字。',
      docs,
      language: 'zh',
    }),
  });
  const ask2 = await ask2Res.json();
  console.log('[test] ask2 (resumed) started:', ask2);
  assert.equal(ask2Res.status, 200);
  assert.equal(ask2.resumeState, 'resumed');
  assert.equal(ask2.dshSessionId, ask1.dshSessionId);

  const stream2 = await consumeSse(baseUrl, ask2.runId);
  console.log('[test] ask2 (resumed) text:', stream2.text);
  assert.ok(stream2.text.includes('青屿'), 'Resumed session should remember 青屿项目');

  // 4. Context isolation check: narrowing docs on existing session must return 409
  const narrowedRes = await fetch(`${baseUrl}/v1/sessions/ask`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      argoSessionId: 'S-TEST-01',
      spaceId: 'sp-qingyu',
      actorId: 'u-lin',
      question: '再查一下',
      docs: [],
      language: 'zh',
    }),
  });
  const narrowedBody = await narrowedRes.json();
  console.log('[test] narrowed docs guard:', narrowedRes.status, narrowedBody);
  assert.equal(narrowedRes.status, 409);
  assert.equal(narrowedBody.code, 'CONTEXT_ISOLATION_REQUIRED');

  console.log('\n[test] ALL LIVE INTEGRATION TESTS PASSED!');
} finally {
  child.kill('SIGTERM');
  fs.rmSync(dataDir, { recursive: true, force: true });
}
