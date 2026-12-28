/**
 * Environment contract of the argo-host-node launcher, kept pure so tests can check it without booting DSH.
 *
 * The launcher is the DSH process: whatever it decides here is applied to its own `process.env` before the kernel
 * boots, which is also how the argo-bridge plugin receives its runtime facts (host, port, token, data directory).
 * Nothing is written to disk for the bridge to read back.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ArgoRuntimeMode } from './profileBootstrap.js';

export interface LauncherEnv {
  readonly mode: ArgoRuntimeMode;
  readonly dataDir: string;
  /** Values the launcher pins on the environment before boot, keyed by variable name. */
  readonly pinned: Readonly<Record<string, string>>;
}

export function parseRuntimeMode(value: string | undefined): ArgoRuntimeMode {
  return value === 'readonly' ? 'readonly' : 'superagent';
}

/**
 * Resolve the launcher's environment decisions from the inherited process environment.
 *
 * `ARGO_LLM_BASE_URL` accepts the legacy `DEEPSEEK_BASE_URL` / `OPENAI_BASE_URL` spellings and `ARGO_LLM_MODEL`
 * the legacy `ARGO_LLM_MODEL` alias, matching what the launcher always passed to the DSH child process.
 */
export function readLauncherEnv(env: NodeJS.ProcessEnv, home: string = os.homedir()): LauncherEnv {
  const mode = parseRuntimeMode(env.ARGO_RUNTIME_MODE);
  const llmBaseUrl = env.ARGO_LLM_BASE_URL || env.DEEPSEEK_BASE_URL || env.OPENAI_BASE_URL || '';
  const llmProtocol = env.ARGO_LLM_PROTOCOL || '';
  const model = env.ARGO_DSH_MODEL || env.ARGO_LLM_MODEL || '';
  const pinned: Record<string, string> = {
    DSH_PERMISSION_MODE: mode === 'readonly' ? 'read-only' : 'workspace-write',
  };
  if (llmBaseUrl) pinned.ARGO_LLM_BASE_URL = llmBaseUrl;
  if (llmProtocol) pinned.ARGO_LLM_PROTOCOL = llmProtocol;
  if (model) pinned.ARGO_LLM_MODEL = model;
  return {
    mode,
    dataDir: env.ARGO_RUNTIME_DATA_DIR || path.join(home, '.argo-runtime'),
    pinned,
  };
}

/** Apply the launcher's decisions to a live process environment. */
export function applyLauncherEnv(target: NodeJS.ProcessEnv, decisions: LauncherEnv): void {
  for (const [name, value] of Object.entries(decisions.pinned)) target[name] = value;
}

/** The data directory must exist before the profile and stores are created underneath it. */
export function ensureDataDir(dataDir: string): void {
  fs.mkdirSync(dataDir, { recursive: true });
}
