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
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-superagent-test-'));
const token = 'sa-tok-' + Math.random().toString(36).slice(2, 8);

const child = spawn(process.execPath, [path.join(runtimeRoot, 'dist', 'launcher.js')], {
  cwd: runtimeRoot,
  stdio: ['ignore', 'pipe', 'pipe'],
  env: {
    ...process.env,
    ARGO_RUNTIME_HOST: '127.0.0.1',
    ARGO_RUNTIME_PORT: '0',
    ARGO_RUNTIME_TOKEN: token,
    ARGO_RUNTIME_DATA_DIR: dataDir,
    ARGO_RUNTIME_MODE: 'superagent',
  },
});

function waitForHandshake() {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for handshake')), 30000);
    const rl = readline.createInterface({ input: child.stdout });
    rl.on('line', (line) => {
      try {
        const parsed = JSON.parse(line.trim());
        if (parsed.type === 'argo-runtime-ready') {
          clearTimeout(timer);
          resolve(parsed);
        }
      } catch {
        // ignore
      }
    });
  });
}

try {
  const ready = await waitForHandshake();
  console.log('[superagent-test] ready:', ready);
  assert.equal(ready.runtimeMode, 'superagent');
  assert.equal(ready.permissionMode, 'workspace-write');

  const baseUrl = `http://${ready.host}:${ready.port}`;
  const res = await fetch(`${baseUrl}/v1/runs/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      argoSessionId: 'SA-DEMO-01',
      spaceId: 'qingyu',
      actorId: 'lin',
      title: '青屿项目周报与排期风险报告',
      prompt:
        '请先用 todo_write 制定2步计划，然后读取 docs/ 中的排期表，并在 output/weekly-report.md 中写一份简明中文周报（包含原定交付日、拟调整交付日和风险提示），最后用两句话总结。',
      docs: [
        {
          id: 'doc-schedule',
          name: '排期表',
          version: 5,
          body: '青屿项目原定交付日：2026年6月12日；因联调新增两轮安全核验，拟调整至2026年6月19日（需双方书面确认）。',
        },
      ],
      language: 'zh',
    }),
  });
  const start = await res.json();
  assert.equal(res.status, 200);
  console.log('[superagent-test] started:', start.runId, start.dshFingerprint);

  const sse = await fetch(`${baseUrl}/v1/runs/${start.runId}/events`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const reader = sse.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let todoEvents = 0;
  let toolEvents = 0;
  let textDeltas = 0;
  let finalArtifacts = [];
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
      if (ev.type === 'todo_update') todoEvents++;
      if (ev.type === 'tool') toolEvents++;
      if (ev.type === 'text_delta') {
        textDeltas++;
        text += ev.payload.text || '';
      }
      if (ev.type === 'artifacts_update') {
        finalArtifacts = ev.payload.artifacts || [];
      }
    }
  }

  console.log('[superagent-test] summary:', {
    todoEvents,
    toolEvents,
    textDeltas,
    artifacts: finalArtifacts.map((a) => a.path),
    textPreview: text.slice(0, 140),
  });
  assert.ok(toolEvents >= 2, 'Expected multiple tool events');
  const reportArtifact = finalArtifacts.find((a) => a.path.includes('weekly-report.md'));
  assert.ok(reportArtifact, 'Expected output/weekly-report.md artifact to be generated');

  // Verify /v1/sessions/:id/files/content returns the generated report
  const fileRes = await fetch(
    `${baseUrl}/v1/sessions/SA-DEMO-01/files/content?path=${encodeURIComponent(reportArtifact.path)}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  const fileData = await fileRes.json();
  assert.equal(fileRes.status, 200);
  assert.ok(fileData.content.includes('6月19日') || fileData.content.includes('6 月 19 日'));
  console.log('[superagent-test] artifact content length:', fileData.content.length);
  console.log('[superagent-test] ALL SUPER AGENT CHECKS PASSED!');
} finally {
  child.kill('SIGTERM');
  fs.rmSync(dataDir, { recursive: true, force: true });
}
