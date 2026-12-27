import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { RuntimeSupervisor } from '../dist/main/runtimeSupervisor.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mockLauncher = path.join(__dirname, 'fixtures', 'mock-runtime.mjs');

function isProcessAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code !== 'ESRCH';
  }
}

function makeTempDataDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'argo-desktop-sup-'));
}

test('RuntimeSupervisor starts once across concurrent callers, enforces auth, sanitizes output, and cleans up on stop', async () => {
  const dataDir = makeTempDataDir();
  const supervisor = new RuntimeSupervisor({
    nodeBin: process.execPath,
    launcherPath: mockLauncher,
    runtimeCwd: __dirname,
    dataDir,
    handshakeTimeoutMs: 10_000,
    shutdownTimeoutMs: 3_000,
  });

  try {
    // Concurrent ensureStarted() calls (simulating multiple windows opening simultaneously) spawn only 1 process.
    const [s1, s2, s3] = await Promise.all([
      supervisor.ensureStarted(),
      supervisor.ensureStarted(),
      supervisor.ensureStarted(),
    ]);
    assert.equal(s1.state, 'ready');
    assert.equal(s2.state, 'ready');
    assert.equal(s3.state, 'ready');
    assert.equal(supervisor.getSpawnCount(), 1);

    const pid = supervisor.getPid();
    assert.ok(pid && isProcessAlive(pid), 'Runtime child process should be alive');

    // Status & health must not contain any token or secret.
    const statusJson = JSON.stringify(supervisor.getStatus());
    assert.equal(statusJson.includes('token'), false);

    const health = await supervisor.getHealth();
    assert.equal(health.ok, true);
    assert.equal(health.protocolVersion, '1.0');
    assert.equal('token' in health, false, 'Sensitive token field must be stripped from health');

    // Authenticated RPC call works and strips sensitive fields.
    const echo = await supervisor.rpc('pool.echo', { value: 'hello-argo' });
    assert.equal(echo.echoed, 'hello-argo');
    assert.equal('apiKey' in echo, false, 'Sensitive apiKey field must be stripped from RPC result');

    // Subscribe to events, verify monotonic seq delivery, secret redaction, and clean unsubscribe.
    const received = [];
    const { unsubscribe } = await supervisor.subscribeEvents(0, (ev) => {
      received.push(ev);
    });

    await supervisor.rpc('pool.echo', { value: 'event-check' });
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(received.length >= 1, 'Expected at least 1 event over SSE');

    // Monotonic strictly increasing seq (deduplicated).
    for (let i = 1; i < received.length; i += 1) {
      assert.ok(received[i].seq > received[i - 1].seq, 'Event seq must be strictly increasing');
    }

    // Verify Bearer token in mock pool_update payload was redacted.
    const serializedEvents = JSON.stringify(received);
    assert.equal(/Bearer\s+[0-9a-f]{32,}/i.test(serializedEvents), false, 'Bearer token must be redacted in events');

    await unsubscribe();
    const countAfterUnsub = received.length;
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(received.length, countAfterUnsub, 'No events should be delivered after unsubscribe');

    // Stop supervisor and verify zero residual process.
    await supervisor.stop();
    assert.equal(supervisor.getStatus().state, 'stopped');
    assert.equal(supervisor.getPid(), null);
    assert.equal(isProcessAlive(pid), false, 'Runtime process must exit with zero orphan residue');
  } finally {
    await supervisor.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('RuntimeSupervisor detects unexpected runtime crash and recovers cleanly without leaving old process', async () => {
  const dataDir = makeTempDataDir();
  const supervisor = new RuntimeSupervisor({
    nodeBin: process.execPath,
    launcherPath: mockLauncher,
    runtimeCwd: __dirname,
    dataDir,
    handshakeTimeoutMs: 10_000,
    shutdownTimeoutMs: 3_000,
  });

  try {
    await supervisor.ensureStarted();
    const firstPid = supervisor.getPid();
    assert.ok(firstPid && isProcessAlive(firstPid));

    const states = [];
    const off = supervisor.onStatusChange((st) => states.push(st.state));

    // Simulate sudden crash (SIGKILL).
    process.kill(firstPid, 'SIGKILL');
    await new Promise((r) => setTimeout(r, 250));

    assert.equal(isProcessAlive(firstPid), false);
    assert.ok(states.includes('reconnecting'), `Expected reconnecting state, got ${states.join(',')}`);

    // Restart cleanly and verify new PID + healthy endpoint.
    const recovered = await supervisor.restart();
    assert.equal(recovered.state, 'ready');
    const secondPid = supervisor.getPid();
    assert.ok(secondPid && secondPid !== firstPid && isProcessAlive(secondPid));

    const health = await supervisor.getHealth();
    assert.equal(health.ok, true);
    off();

    await supervisor.stop();
    assert.equal(isProcessAlive(secondPid), false);
  } finally {
    await supervisor.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
