import type { ArgoProviderConfigStore } from '../kernel/config.js';
import { ARGO_PROTOCOL_VERSION, type ArgoCapability, type PoolSnapshot } from '../protocol.js';
import type { ProviderService } from './providerService.js';

interface HealthSources {
  dshVersion: string;
  runtimeMode: 'superagent' | 'readonly';
  capabilities: ArgoCapability[];
  discoverModels: ProviderService['discoverModels'];
  providerConfig: Pick<ArgoProviderConfigStore, 'getView'>;
  activeSessionCount(): number;
  poolSnapshot(): PoolSnapshot;
}

export function createNodeHealth(sources: HealthSources) {
  return async function readHealth(format: 'rpc' | 'legacy') {
    const { route, models } = await sources.discoverModels();
    const provider = await sources.providerConfig.getView();
    const pool = sources.poolSnapshot();
    const readonly = sources.runtimeMode === 'readonly';
    // Older HTTP clients use tool names and DSH routes rather than protocol capabilities.
    const legacyCapabilities = readonly
      ? ['read']
      : ['workspace-write', 'bash', 'web', 'todo', 'subagent', 'artifacts', 'worker_pool', 'byok.config'];

    return {
      ok: true,
      mode: 'native-cordis-plugin',
      protocolVersion: ARGO_PROTOCOL_VERSION,
      hostProfile: 'node',
      runtimeMode: sources.runtimeMode,
      dshVersion: sources.dshVersion,
      permissionMode: readonly ? 'read-only' : 'workspace-write',
      providerConfigured: provider.configured || models.length > 0,
      capabilities: format === 'legacy' ? legacyCapabilities : sources.capabilities,
      defaultModel: format === 'rpc' && provider.configured
        ? `${provider.protocol}/${provider.model}`
        : `${route[0]}/${route[1]}`,
      availableModels: models,
      activeSessions: sources.activeSessionCount(),
      workerPool: {
        active: pool.activeCount,
        max: pool.maxWorkers,
        queued: pool.queuedCount,
        attention: pool.attentionCount,
      },
    };
  };
}
