import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type {
  ArgoBridgeStreamEvent,
  ArgoDesktopBridge,
  CompatHttpMethod,
  DesktopRuntimeStatusView,
  EventPushEnvelope,
  RemoteNodeConfigInput,
  RemoteNodeRemoved,
  RemoteNodeTestInput,
  RemoteNodeTestResult,
  RuntimeHealthView,
  RuntimeNodeView,
  SubscribeEventsOptions,
  SubscribeEventsResult,
} from '../shared/bridge.js';

// Keep channel literals inline so this preload script has zero local runtime imports
// and runs cleanly inside Electron's sandboxed renderer preload environment.
const CHANNELS = {
  RUNTIME_STATUS: 'argo:runtime:status',
  RUNTIME_HEALTH: 'argo:runtime:health',
  RUNTIME_RPC: 'argo:runtime:rpc',
  RUNTIME_COMPAT: 'argo:runtime:compat',
  RUNTIME_EVENTS_SUBSCRIBE: 'argo:runtime:events:subscribe',
  RUNTIME_EVENTS_UNSUBSCRIBE: 'argo:runtime:events:unsubscribe',
  RUNTIME_EVENT_PUSH: 'argo:runtime:event',
  RUNTIME_STATE_PUSH: 'argo:runtime:state',
  NODES_LIST: 'argo:nodes:list',
  NODES_CONFIGURE: 'argo:nodes:configure',
  NODES_REMOVE: 'argo:nodes:remove',
  NODES_SELECT: 'argo:nodes:select',
  NODES_TEST: 'argo:nodes:test',
} as const;

const eventListeners = new Map<string, (event: ArgoBridgeStreamEvent) => void>();
const statusListeners = new Set<(status: DesktopRuntimeStatusView) => void>();

ipcRenderer.on(CHANNELS.RUNTIME_EVENT_PUSH, (_ipcEvent: IpcRendererEvent, envelope: EventPushEnvelope) => {
  if (!envelope || typeof envelope.subscriptionId !== 'string' || !envelope.event) return;
  const listener = eventListeners.get(envelope.subscriptionId);
  if (listener) {
    listener(envelope.event);
  }
});

ipcRenderer.on(CHANNELS.RUNTIME_STATE_PUSH, (_ipcEvent: IpcRendererEvent, status: DesktopRuntimeStatusView) => {
  if (!status || typeof status !== 'object') return;
  for (const listener of statusListeners) {
    listener(status);
  }
});

const bridge: ArgoDesktopBridge = Object.freeze({
  platform: process.platform,
  version: '0.1.0',
  capabilities: Object.freeze({
    transport: 'ipc' as const,
    multiWindowSingleHost: true,
    eventStream: true,
    sandboxedRenderer: true,
    remoteNodes: true,
  }),

  async getHostStatus(): Promise<DesktopRuntimeStatusView> {
    return (await ipcRenderer.invoke(CHANNELS.RUNTIME_STATUS)) as DesktopRuntimeStatusView;
  },

  async getHealth(): Promise<RuntimeHealthView> {
    return (await ipcRenderer.invoke(CHANNELS.RUNTIME_HEALTH)) as RuntimeHealthView;
  },

  async rpc<R = unknown>(method: string, params?: Record<string, unknown>): Promise<R> {
    return (await ipcRenderer.invoke(CHANNELS.RUNTIME_RPC, method, params ?? {})) as R;
  },

  async compatRequest<R = unknown>(
    method: CompatHttpMethod,
    path: string,
    body?: Record<string, unknown>
  ): Promise<R> {
    return (await ipcRenderer.invoke(CHANNELS.RUNTIME_COMPAT, method, path, body)) as R;
  },

  async subscribeEvents(
    options: SubscribeEventsOptions,
    listener: (event: ArgoBridgeStreamEvent) => void
  ): Promise<() => Promise<void>> {
    if (typeof listener !== 'function') {
      throw new TypeError('subscribeEvents requires a listener function');
    }
    const result = (await ipcRenderer.invoke(
      CHANNELS.RUNTIME_EVENTS_SUBSCRIBE,
      options ?? {}
    )) as SubscribeEventsResult;
    const { subscriptionId } = result;
    eventListeners.set(subscriptionId, listener);

    let unsubscribed = false;
    return async () => {
      if (unsubscribed) return;
      unsubscribed = true;
      eventListeners.delete(subscriptionId);
      await ipcRenderer.invoke(CHANNELS.RUNTIME_EVENTS_UNSUBSCRIBE, subscriptionId);
    };
  },

  onHostStatus(listener: (status: DesktopRuntimeStatusView) => void): () => void {
    if (typeof listener !== 'function') {
      throw new TypeError('onHostStatus requires a listener function');
    }
    statusListeners.add(listener);
    return () => {
      statusListeners.delete(listener);
    };
  },

  // Runtime node switching: the token only travels renderer -> main over these invoke calls
  // and is never returned by any of them.
  async listNodes(): Promise<RuntimeNodeView[]> {
    return (await ipcRenderer.invoke(CHANNELS.NODES_LIST)) as RuntimeNodeView[];
  },

  async configureNode(input: RemoteNodeConfigInput): Promise<RuntimeNodeView> {
    return (await ipcRenderer.invoke(CHANNELS.NODES_CONFIGURE, input)) as RuntimeNodeView;
  },

  async removeNode(nodeId: string): Promise<RemoteNodeRemoved> {
    return (await ipcRenderer.invoke(CHANNELS.NODES_REMOVE, nodeId)) as RemoteNodeRemoved;
  },

  async selectNode(nodeId: string): Promise<DesktopRuntimeStatusView> {
    return (await ipcRenderer.invoke(CHANNELS.NODES_SELECT, nodeId)) as DesktopRuntimeStatusView;
  },

  async testNode(input: RemoteNodeTestInput): Promise<RemoteNodeTestResult> {
    return (await ipcRenderer.invoke(CHANNELS.NODES_TEST, input)) as RemoteNodeTestResult;
  },
});

contextBridge.exposeInMainWorld('argoDesktop', bridge);

// Restricted system-integration preload surface (separate from the general runtime bridge).
// All channel literals stay inline so preload has zero local runtime require() calls.
const SYSTEM_CHANNELS = {
  CAPABILITIES: 'argo:system:capabilities',
  QUICK_PANEL_TOGGLE: 'argo:system:quick-panel:toggle',
  QUICK_PANEL_SHOW: 'argo:system:quick-panel:show',
  QUICK_PANEL_HIDE: 'argo:system:quick-panel:hide',
  FILES_SELECT: 'argo:system:files:select',
  FILES_OPEN: 'argo:system:files:open',
  FILES_REVEAL: 'argo:system:files:reveal',
  CREDENTIALS_STATUS: 'argo:system:credentials:status',
  CREDENTIALS_LIST: 'argo:system:credentials:list',
  CREDENTIALS_SET: 'argo:system:credentials:set',
  CREDENTIALS_DELETE: 'argo:system:credentials:delete',
  MIGRATION_STATUS: 'argo:system:migration:status',
} as const;

const systemBridge = Object.freeze({
  async getCapabilities(): Promise<unknown> {
    return await ipcRenderer.invoke(SYSTEM_CHANNELS.CAPABILITIES);
  },

  async toggleQuickPanel(): Promise<{ visible: boolean }> {
    return (await ipcRenderer.invoke(SYSTEM_CHANNELS.QUICK_PANEL_TOGGLE)) as { visible: boolean };
  },

  async showQuickPanel(): Promise<{ visible: boolean }> {
    return (await ipcRenderer.invoke(SYSTEM_CHANNELS.QUICK_PANEL_SHOW)) as { visible: boolean };
  },

  async hideQuickPanel(): Promise<{ visible: false }> {
    return (await ipcRenderer.invoke(SYSTEM_CHANNELS.QUICK_PANEL_HIDE)) as { visible: false };
  },

  async selectFiles(options?: {
    mode?: 'file' | 'directory';
    multiSelections?: boolean;
    title?: string;
    filters?: Array<{ name: string; extensions: string[] }>;
  }): Promise<{ canceled: boolean; files: unknown[] }> {
    return (await ipcRenderer.invoke(SYSTEM_CHANNELS.FILES_SELECT, options ?? {})) as {
      canceled: boolean;
      files: unknown[];
    };
  },

  async openAuthorizedFile(grantId: string): Promise<{ ok: true }> {
    return (await ipcRenderer.invoke(SYSTEM_CHANNELS.FILES_OPEN, grantId)) as { ok: true };
  },

  async revealAuthorizedFile(grantId: string): Promise<{ ok: true }> {
    return (await ipcRenderer.invoke(SYSTEM_CHANNELS.FILES_REVEAL, grantId)) as { ok: true };
  },

  async getCredentialStatus(slot: string): Promise<unknown> {
    return await ipcRenderer.invoke(SYSTEM_CHANNELS.CREDENTIALS_STATUS, slot);
  },

  async listCredentialStatuses(): Promise<unknown[]> {
    return (await ipcRenderer.invoke(SYSTEM_CHANNELS.CREDENTIALS_LIST)) as unknown[];
  },

  async setCredential(slot: string, secret: string): Promise<unknown> {
    return await ipcRenderer.invoke(SYSTEM_CHANNELS.CREDENTIALS_SET, slot, secret);
  },

  async deleteCredential(slot: string): Promise<unknown> {
    return await ipcRenderer.invoke(SYSTEM_CHANNELS.CREDENTIALS_DELETE, slot);
  },

  async getMigrationStatus(): Promise<unknown> {
    return await ipcRenderer.invoke(SYSTEM_CHANNELS.MIGRATION_STATUS);
  },
});

contextBridge.exposeInMainWorld('argoDesktopSystem', systemBridge);
