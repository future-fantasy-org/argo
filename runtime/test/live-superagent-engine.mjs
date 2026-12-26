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
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-sa-engine-'));
const token = 'eng-' + Math.random().toString(36).slice(2, 8);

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
      } catch {}
    });
  });
}

async function drainSse(baseUrl, runId) {
  const res = await fetch(`${baseUrl}/v1/runs/${runId}/events`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  while (true) {
    const { done } = await reader.read();
    if (done) break;
  }
}

try {
  const ready = await waitForHandshake();
  const baseUrl = `http://${ready.host}:${ready.port}`;
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

  // 1. Test Policy "observe" mode on external trigger -> should NOT spawn worker
  await fetch(`${baseUrl}/v1/superagent/policy`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ acceptMode: 'observe', maxConcurrency: 3 }),
  });
  const obsRes = await fetch(`${baseUrl}/v1/superagent/tickets`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      spaceId: 'qingyu',
      actorId: 'github-bot',
      sourceKind: 'github',
      explicitMention: false,
      prompt: 'Issue #42: update schedule doc',
    }),
  });
  const obsData = await obsRes.json();
  assert.equal(obsData.accepted, false);
  assert.equal(obsData.evalDecision.decision, 'observe_only');
  console.log('[engine-test] observe mode gate OK:', obsData.evalDecision.id);

  // 2. Switch back to "auto" mode and submit a workbench Ticket
  await fetch(`${baseUrl}/v1/superagent/policy`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ acceptMode: 'auto', maxConcurrency: 3 }),
  });
  const createRes = await fetch(`${baseUrl}/v1/superagent/tickets`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      spaceId: 'qingyu',
      actorId: 'lin',
      title: '青屿延期风险简报',
      prompt: '在 output/brief.md 写入两行关于青屿项目延期到6月19日的风险简报，然后用一句话汇报完成。',
      language: 'zh',
    }),
  });
  const created = await createRes.json();
  assert.equal(created.accepted, true);
  assert.ok(created.ticket?.id);
  assert.ok(created.run?.runId);
  console.log('[engine-test] ticket spawned:', created.ticket.id, created.run.dshFingerprint);

  await drainSse(baseUrl, created.run.runId);

  // 3. Verify Ticket moved to awaiting_review with real artifact
  const detailRes = await fetch(`${baseUrl}/v1/superagent/tickets/${created.ticket.id}`, { headers });
  const detail = await detailRes.json();
  console.log('[engine-test] after worker turn:', {
    stage: detail.stage,
    artifacts: detail.artifacts.map((a) => a.path),
    toolSteps: detail.toolSteps.length,
  });
  assert.equal(detail.stage, 'awaiting_review');
  assert.ok(detail.artifacts.some((a) => a.path.includes('brief.md')));

  // 4. Human sign-off -> ended / completed
  const approveRes = await fetch(`${baseUrl}/v1/superagent/tickets/${created.ticket.id}/approve`, {
    method: 'POST',
    headers,
  });
  const approved = await approveRes.json();
  assert.equal(approved.stage, 'ended');
  assert.equal(approved.outcome, 'completed');

  const ovRes = await fetch(`${baseUrl}/v1/superagent/overview?spaceId=qingyu`, { headers });
  const ov = await ovRes.json();
  console.log('[engine-test] overview counts:', ov.counts, 'slots:', ov.slots);
  assert.equal(ov.counts.ended, 1);
  assert.equal(ov.slots.used, 0);
  console.log('[engine-test] ALL SUPER-AGENT ENGINE CHECKS PASSED!');
} finally {
  child.kill('SIGTERM');
  fs.rmSync(dataDir, { recursive: true, force: true });
}
