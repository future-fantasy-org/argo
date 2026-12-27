import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ListenPolicyError, resolveListenPolicy } from './host-node/listenPolicy.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const runtimeRoot = path.resolve(__dirname, '..');

const dshBin = path.join(runtimeRoot, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');
const mode = process.env.ARGO_RUNTIME_MODE || 'superagent';
const patchFile = mode === 'readonly' ? 'argo-p0-patch.yml' : 'argo-superagent-patch.yml';
const basePatchPath = path.join(runtimeRoot, 'config', patchFile);
const pluginPath = path.join(runtimeRoot, 'dist', 'plugin', 'index.js');

const host = process.env.ARGO_RUNTIME_HOST || '127.0.0.1';
const port = Number(process.env.ARGO_RUNTIME_PORT || '4310');
const token = process.env.ARGO_RUNTIME_TOKEN || '';
const dataDir = process.env.ARGO_RUNTIME_DATA_DIR || path.join(os.homedir(), '.argo-runtime');
const provider = process.env.ARGO_DSH_PROVIDER || '';
const model = process.env.ARGO_DSH_MODEL || process.env.ARGO_LLM_MODEL || '';
const llmBaseUrl = process.env.ARGO_LLM_BASE_URL || process.env.DEEPSEEK_BASE_URL || process.env.OPENAI_BASE_URL || '';
const llmProtocol = process.env.ARGO_LLM_PROTOCOL || '';
const tlsCert = process.env.ARGO_RUNTIME_TLS_CERT || '';
const tlsKey = process.env.ARGO_RUNTIME_TLS_KEY || '';

// Fail before the kernel boots: a network-reachable gateway without a strong token must never listen.
try {
  resolveListenPolicy(host, token);
} catch (err) {
  if (err instanceof ListenPolicyError) {
    process.stderr.write(`argo-host-node: ${err.message}\n`);
    process.exit(2);
  }
  throw err;
}

fs.mkdirSync(dataDir, { recursive: true });
const pluginPatchPath = path.join(dataDir, 'argo-plugin.patch.yml');
const pluginPatchYaml = [
  '- insert:',
  '    - id: argo-bridge',
  `      name: ${JSON.stringify(pluginPath)}`,
  '      config:',
  `        host: ${JSON.stringify(host)}`,
  `        port: ${Number.isFinite(port) ? port : 4310}`,
  `        dataDir: ${JSON.stringify(dataDir)}`,
  `        provider: ${JSON.stringify(provider)}`,
  `        model: ${JSON.stringify(model)}`,
  `        runtimeMode: ${JSON.stringify(mode)}`,
  ...(tlsCert && tlsKey
    ? [`        tlsCert: ${JSON.stringify(tlsCert)}`, `        tlsKey: ${JSON.stringify(tlsKey)}`]
    : []),
  '',
].join('\n');
// The host receives its bearer token through the environment only.
fs.writeFileSync(pluginPatchPath, pluginPatchYaml, { encoding: 'utf8', mode: 0o600 });
try {
  fs.chmodSync(pluginPatchPath, 0o600);
} catch {
  // Windows ACLs handle user-local directory isolation
}

const desktop = process.env.ARGO_DESKTOP_SECRETS === 'ipc';
const child = spawn(
  process.execPath,
  [dshBin, '--profile', 'acp', '--patch', basePatchPath, '--patch', pluginPatchPath],
  {
    cwd: runtimeRoot,
    stdio: desktop ? ['inherit', 'inherit', 'inherit', 'ipc'] : 'inherit',
    env: {
      ...process.env,
      ...(llmBaseUrl ? { ARGO_LLM_BASE_URL: llmBaseUrl } : {}),
      ...(llmProtocol ? { ARGO_LLM_PROTOCOL: llmProtocol } : {}),
      ...(model ? { ARGO_LLM_MODEL: model } : {}),
      DSH_PERMISSION_MODE: mode === 'readonly' ? 'read-only' : 'workspace-write',
    },
  }
);

if (desktop) {
  child.on('message', msg => {
    if (process.connected && typeof msg === 'object' && msg && 'type' in msg && msg.type === 'argo-secret')
      process.send?.(msg, () => {});
  });
  process.on('message', msg => {
    if (child.connected && typeof msg === 'object' && msg && 'type' in msg && msg.type === 'argo-secret-reply')
      child.send(msg, () => {});
  });
  process.once('disconnect', () => child.kill());
}

const forwardSignal = (sig: NodeJS.Signals) => {
  if (!child.killed) child.kill(sig);
};
process.on('SIGINT', () => forwardSignal('SIGINT'));
process.on('SIGTERM', () => forwardSignal('SIGTERM'));

child.on('exit', (code, signal) => {
  if (signal) {
    process.exit(1);
  } else {
    process.exit(code ?? 0);
  }
});
