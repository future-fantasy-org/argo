/**
 * Browser / iOS Headless WKWebView / Android Headless WebView / Web Worker entry point.
 *
 * Bundled via `esbuild` into `dist/embedded/argo-embedded.js` (IIFE, zero Node.js deps).
 * Exposes `globalThis.ArgoEmbeddedRuntime` so every native shell can boot 1 runtime host
 * with 1 Supervisor + N isolated worker nodes using only `apiKey` + `baseUrl`.
 */
import { ARGO_PROTOCOL_VERSION, ARGO_RUNTIME_PLUGIN_NAME } from '../protocol.js';
import {
  createEmbeddedArgoRuntime,
  createMemoryHostAdapter,
  type EmbeddedArgoRuntime,
  type EmbeddedRuntimeOptions,
} from './index.js';
import type { HostAdapter } from '../protocol.js';

export interface ArgoEmbeddedGlobal {
  readonly protocolVersion: typeof ARGO_PROTOCOL_VERSION;
  readonly pluginName: typeof ARGO_RUNTIME_PLUGIN_NAME;
  createRuntime(adapter: HostAdapter, options?: EmbeddedRuntimeOptions): EmbeddedArgoRuntime;
  createMemoryHostAdapter: typeof createMemoryHostAdapter;
}

const api: ArgoEmbeddedGlobal = {
  protocolVersion: ARGO_PROTOCOL_VERSION,
  pluginName: ARGO_RUNTIME_PLUGIN_NAME,
  createRuntime: createEmbeddedArgoRuntime,
  createMemoryHostAdapter,
};

(globalThis as unknown as { ArgoEmbeddedRuntime?: ArgoEmbeddedGlobal }).ArgoEmbeddedRuntime = api;

export { api as ArgoEmbeddedRuntime, createEmbeddedArgoRuntime, createMemoryHostAdapter };
