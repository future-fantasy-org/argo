import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type {
  ArgoBridgeStreamEvent,
  ArgoDesktopBridge,
  CompatHttpMethod,
  DesktopRuntimeStatusView,
  EventPushEnvelope,
  RuntimeHealthView,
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
});

contextBridge.exposeInMainWorld('argoDesktop', bridge);
