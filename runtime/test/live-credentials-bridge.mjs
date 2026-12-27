// Live regression for the BYOK → harness credential bridge (#26).
//
// Boots the real runtime the way the desktop DshRuntimeSupervisor does (superagent mode, loopback, ephemeral
// port, token) inside an isolated HOME — a fresh machine with no `~/.dsh` — and replays the desktop client's
// sequence: save the key through PUT /v1/config, send "hello" through POST /v1/superagent/tickets, stream the run.
//
// Before the bridge the run failed with:
//   llm-deepseek: no API key for provider route "deepseek-official"; store DEEPSEEK_API_KEY through the
//   credentials service (the web Models page writes it), or export DEEPSEEK_API_KEY in the launching environment
//
// Usage: node test/live-credentials-bridge.mjs            (optional: ARGO_RUNTIME_ROOT=/path/to/other/runtime)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const runtimeRoot = process.env.ARGO_RUNTIME_ROOT
  ? path.resolve(process.env.ARGO_RUNTIME_ROOT)
  : path.resolve(__dirname, '..');
const MISSING_CREDENTIAL = 'no API key for provider route "deepseek-official"';
const HARNESS_CREDENTIAL_REF = 'DEEPSEEK_API_KEY';
// Dummy on purpose: the run must get past credential lookup, so the endpoint rejects this key; nothing real is sent.
const DUMMY_KEY = 'sk-argo-live-dummy-000000000000000000000000';
const READY_TIMEOUT_MS = 95_000;
const SSE_READ_MS = 45_000;

// Isolated HOME: no `~/.dsh` credential, which is what hides this bug on a developer machine.
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-live-credentials-'));
const harnessCredentialsDoc = path.join(home, '.dsh', '.credentials.yaml');

function startRuntime(token) {
  const child = spawn(process.execPath, [path.join(runtimeRoot, 'dist', 'launcher.js')], {
    cwd: runtimeRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      HOME: home,
      PATH: process.env.PATH,
      TMPDIR: process.env.TMPDIR,
      LANG: process.env.LANG ?? 'zh_CN.UTF-8',
      ARGO_RUNTIME_HOST: '127.0.0.1',
      ARGO_RUNTIME_PORT: '0',
      ARGO_RUNTIME_TOKEN: token,
      ARGO_RUNTIME_MODE: 'superagent',
    },
  });
  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr = (stderr + chunk.toString()).slice(-2000);
  });
  const exited = new Promise((resolve) => child.on('exit', resolve));
  const base = new Promise((resolve, reject) => {
    let buffer = '';
    const timer = setTimeout(() => reject(new Error(`runtime not ready within ${READY_TIMEOUT_MS}ms\n${stderr}`)), READY_TIMEOUT_MS);
    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString();
      let newline;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line.startsWith('{')) continue;
        let message;
        try { message = JSON.parse(line); } catch { continue; }
        if (message.type === 'argo-runtime-ready') {
          clearTimeout(timer);
          resolve(`http://${message.host ?? '127.0.0.1'}:${message.port}`);
        }
      }
    });
    child.on('exit', (code, signal) => {
      clearTimeout(timer);
      reject(new Error(`runtime exited early (code=${code} signal=${signal})\n${stderr}`));
    });
  });
  return {
    base,
    async stop() {
      child.kill('SIGTERM');
      await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 5000))]);
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    },
  };
}

async function waitForHarnessCredential(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fs.existsSync(harnessCredentialsDoc)) {
      const text = fs.readFileSync(harnessCredentialsDoc, 'utf8');
      if (text.includes(HARNESS_CREDENTIAL_REF) && text.includes(DUMMY_KEY)) return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return false;
}

try {
  assert.equal(fs.existsSync(harnessCredentialsDoc), false, 'precondition: fresh harness home has no credential');

  // ── Save the key while the runtime is running (Settings → 保存), then send ────────────────────────────────
  const token = 'argo-live-' + Math.random().toString(36).slice(2, 10);
  const runtime = startRuntime(token);
  const base = await runtime.base;
  const call = async (method, route, body) => {
    const response = await fetch(base + route, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  };

  const saved = await call('PUT', '/v1/config', {
    baseUrl: 'https://api.deepseek.com/anthropic',
    apiKey: DUMMY_KEY,
    protocol: 'anthropic',
  });
  assert.equal(saved.status, 200, 'PUT /v1/config succeeds');
  assert.equal(saved.body.configured, true, 'settings page reports the provider as configured');
  assert.equal(await waitForHarnessCredential(5000), true, 'a key saved through Argo reaches the harness credential store');

  const ticket = await call('POST', '/v1/superagent/tickets', {
    spaceId: 'space-live-credentials',
    actorId: 'owner',
    prompt: 'hello',
    sourceKind: 'workbench',
    explicitMention: true,
    docs: [],
    language: 'zh',
  });
  assert.equal(ticket.status, 200, 'POST /v1/superagent/tickets succeeds');
  assert.equal(ticket.body.accepted, true, 'runtime accepts the ticket');
  const runId = ticket.body.run?.runId;
  assert.ok(runId, 'ticket dispatch returns a run');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SSE_READ_MS);
  let events = '';
  try {
    const stream = await fetch(`${base}/v1/runs/${encodeURIComponent(runId)}/events`, {
      headers: { authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    events = await stream.text();
  } catch (error) {
    if (error.name !== 'AbortError') throw error;
  } finally {
    clearTimeout(timer);
  }
  const terminal = events.split('\n').find((line) => /"type":"(failed|completed|stopped|uncertain)"/.test(line));
  console.log(`[live] terminal run event: ${(terminal ?? '<none within SSE window>').slice(0, 400)}`);
  assert.ok(!events.includes(MISSING_CREDENTIAL), `run must not fail with ${MISSING_CREDENTIAL}`);
  await runtime.stop();

  // ── Upgrade path: Argo already holds the key, the harness never saw it ──────────────────────────────────
  fs.rmSync(harnessCredentialsDoc);
  const upgraded = startRuntime(token);
  await upgraded.base;
  assert.equal(await waitForHarnessCredential(5000), true, 'boot hands an already-saved key to a fresh harness store');
  await upgraded.stop();

  console.log('[live] PASS: saved key reaches the harness credential lookup live and at boot');
} finally {
  fs.rmSync(home, { recursive: true, force: true });
}
