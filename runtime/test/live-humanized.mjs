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
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-isolated-verify-'));
const token = 'iso-' + Math.random().toString(36).slice(2, 8);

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
    const timer = setTimeout(() => reject(new Error('Timed out waiting for isolated runtime handshake')), 30000);
    const rl = readline.createInterface({ input: child.stdout });
    rl.on('line', (line) => {
      try {
        const parsed = JSON.parse(line.trim());
        if (parsed.type === 'argo-runtime-ready') {
          clearTimeout(timer);
          resolve(parsed);
        }
      } catch {}
    });
  });
}

try {
  const ready = await waitForHandshake();
  const baseUrl = `http://${ready.host}:${ready.port}`;
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

  // Create a ticket on isolated dataDir and observe real SSE tool events
  const createRes = await fetch(`${baseUrl}/v1/superagent/tickets`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      spaceId: 'qingyu',
      actorId: 'lin',
      title: '隔离验收测试',
      prompt: '读取 docs/ 中的排期表并在 output/verify.md 写一行交付日期摘要，然后一句话汇报。',
      docs: [
        {
          id: 'doc-schedule',
          name: '排期表',
          version: 5,
          body: '原定交付日：2026年6月12日；拟顺延至2026年6月19日。',
        },
      ],
      language: 'zh',
    }),
  });
  const created = await createRes.json();
  assert.equal(created.accepted, true);

  const sseRes = await fetch(`${baseUrl}/v1/runs/${created.run.runId}/events`, { headers });
  const reader = sseRes.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  const toolEvents = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf('\n\n')) !== -1) {
      const block = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      const dataLine = block.split('\n').find((l) => l.startsWith('data: '));
      if (!dataLine) continue;
      const ev = JSON.parse(dataLine.slice(6));
      if (ev.type === 'tool') toolEvents.push(ev.payload);
    }
  }

  assert.ok(toolEvents.length >= 2, 'Expected real DSH tool events');
  for (const t of toolEvents) {
    assert.ok(typeof t.userLabelZh === 'string' && t.userLabelZh.length > 0, 'Missing userLabelZh');
    assert.ok(!t.userLabelZh.toLowerCase().includes('bash'), `Raw bash leaked into userLabelZh: ${t.userLabelZh}`);
    assert.ok(typeof t.technicalDetail === 'string' && t.technicalDetail.length > 0, 'Missing technicalDetail');
  }

  // Verify persisted Ticket + Approvals + Profile
  const profRes = await fetch(`${baseUrl}/v1/agent/profile`, { headers });
  const prof = await profRes.json();
  assert.equal(prof.email, '', 'Inbox email must remain empty (honest unconfigured state)');
  assert.ok(prof.activities.length >= 1, 'Activity should be recorded');
  assert.ok(prof.approvals.every((a) => a.action && a.target && a.purpose), 'Approvals should include action/target/purpose');

  console.log('[isolated-verify] PASSED:', {
    toolEventCount: toolEvents.length,
    sampleLabels: toolEvents.slice(0, 4).map((t) => t.userLabelZh),
    activities: prof.activities.length,
    approvals: prof.approvals.length,
  });
} finally {
  child.kill('SIGTERM');
  fs.rmSync(dataDir, { recursive: true, force: true });
}
