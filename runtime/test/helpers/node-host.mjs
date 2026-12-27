import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

async function startGateway(token, root) {
  const child = spawn(process.execPath, ['dist/launcher.js'], {
    cwd: process.cwd(),
    stdio: ['ignore', 'pipe', 'ignore'],
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      HOME: root,
      USERPROFILE: root,
      DSH_HOME: join(root, 'dsh'),
      ARGO_RUNTIME_HOST: '127.0.0.1',
      ARGO_RUNTIME_PORT: '0',
      ARGO_RUNTIME_TOKEN: token,
      ARGO_RUNTIME_DATA_DIR: join(root, 'data'),
    },
  });
  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    try {
      if (child.exitCode === null && child.signalCode === null) {
        const exited = once(child, 'exit');
        child.kill('SIGTERM');
        const force = setTimeout(() => child.kill('SIGKILL'), 5000);
        await exited.finally(() => clearTimeout(force));
      }
    } finally {
      child.stdout.destroy();
    }
  };

  // Launcher stdout contains the private handshake. Never forward it to test output.
  const lines = createInterface({ input: child.stdout, signal: AbortSignal.timeout(30_000) });
  for await (const line of lines) {
    if (!line.startsWith('{')) continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      continue;
    }
    if (message.type === 'argo-runtime-ready' && message.port) {
      child.stdout.resume();
      return { baseUrl: `http://127.0.0.1:${message.port}`, stop };
    }
  }
  await stop();
  throw new Error('Gateway exited or timed out before readiness');
}

export async function launchNode(t) {
  const root = await mkdtemp(join(tmpdir(), 'argo-nodes-'));
  const token = randomUUID();
  let host;
  t.after(async () => {
    await host?.stop();
    await rm(root, { recursive: true, force: true });
  });
  host = await startGateway(token, root);
  return {
    token, root,
    get url() { return host.baseUrl; },
    async restart() {
      await host.stop();
      host = await startGateway(token, root);
    },
    async rpc(method, params = {}) {
      const response = await fetch(host.baseUrl + '/v1/rpc', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 'qa', method, params }),
        signal: AbortSignal.timeout(30_000),
      });
      const data = await response.json();
      if (data.error) throw new Error(method + ' failed: ' + data.error.code);
      return data.result;
    },
  };
}
