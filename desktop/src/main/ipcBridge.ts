import {
  DesktopBridgeError,
  IPC_CHANNELS,
  toIpcRejection,
  type ArgoBridgeStreamEvent,
  type DesktopRuntimeStatusView,
  type EventPushEnvelope,
  type SubscribeEventsResult,
} from '../shared/bridge.js';
import type { RuntimeSupervisor } from './runtimeSupervisor.js';
import {
  authorizeIpcSender,
  validateCompatRequest,
  validateRpcMethodAndParams,
  validateSubscribeOptions,
  validateSubscriptionId,
  type IpcInvokeEventLike,
  type SecurityOriginOptions,
} from './security.js';

export type IpcHandler = (event: IpcInvokeEventLike, ...args: unknown[]) => unknown;

/** Authorises the sender, then converts any rejection into a message Electron can carry to the renderer. */
export function guardedIpcHandler(
  trustedWebContentsIds: ReadonlySet<number>,
  securityOptions: SecurityOriginOptions,
  handler: (event: IpcInvokeEventLike, ...args: unknown[]) => Promise<unknown>
): IpcHandler {
  return async (event, ...args) => {
    try {
      authorizeIpcSender(event, trustedWebContentsIds, securityOptions);
      return await handler(event, ...args);
    } catch (err) {
      throw toIpcRejection(err);
    }
  };
}

export interface IpcMainLike {
  handle(channel: string, listener: (event: IpcInvokeEventLike, ...args: unknown[]) => unknown): void;
  removeHandler?(channel: string): void;
}

export interface ManagedWebContentsLike {
  id: number;
  isDestroyed(): boolean;
  send(channel: string, payload: unknown): void;
  once(event: 'destroyed', listener: () => void): void;
}

export interface DesktopIpcBridgeOptions {
  ipcMain: IpcMainLike;
  supervisor: RuntimeSupervisor;
  trustedWebContentsIds: ReadonlySet<number>;
  getWebContentsById: (id: number) => ManagedWebContentsLike | undefined;
  securityOptions?: SecurityOriginOptions;
  maxSubscriptionsPerWindow?: number;
}

export interface DesktopIpcBridgeHandle {
  cleanupWindowSubscriptions(webContentsId: number): void;
  broadcastHostStatus(status: DesktopRuntimeStatusView): void;
  dispose(): void;
}

export function registerDesktopIpcBridge(options: DesktopIpcBridgeOptions): DesktopIpcBridgeHandle {
  const {
    ipcMain,
    supervisor,
    trustedWebContentsIds,
    getWebContentsById,
    securityOptions = {},
    maxSubscriptionsPerWindow = 16,
  } = options;

  // Map<webContentsId, Set<subscriptionId>>
  const windowSubscriptions = new Map<number, Set<string>>();

  const cleanupWindowSubscriptions = (webContentsId: number): void => {
    const subs = windowSubscriptions.get(webContentsId);
    if (!subs) return;
    for (const subId of subs) {
      supervisor.unsubscribeById(subId);
    }
    windowSubscriptions.delete(webContentsId);
  };

  const broadcastHostStatus = (status: DesktopRuntimeStatusView): void => {
    for (const wcId of trustedWebContentsIds) {
      const wc = getWebContentsById(wcId);
      if (wc && !wc.isDestroyed()) {
        wc.send(IPC_CHANNELS.RUNTIME_STATE_PUSH, status);
      }
    }
  };

  const offStatus = supervisor.onStatusChange((status) => {
    broadcastHostStatus(status);
  });

  const secure = (handler: (event: IpcInvokeEventLike, ...args: unknown[]) => Promise<unknown>): IpcHandler =>
    guardedIpcHandler(trustedWebContentsIds, securityOptions, handler);

  ipcMain.handle(IPC_CHANNELS.RUNTIME_STATUS, secure(async () => supervisor.getStatus()));

  ipcMain.handle(IPC_CHANNELS.RUNTIME_HEALTH, secure(async () => await supervisor.getHealth()));

  ipcMain.handle(IPC_CHANNELS.RUNTIME_RPC, secure(async (_event, rawMethod: unknown, rawParams: unknown) => {
    const { method, params } = validateRpcMethodAndParams(rawMethod, rawParams);
    return await supervisor.rpc(method, params);
  }));

  ipcMain.handle(
    IPC_CHANNELS.RUNTIME_COMPAT,
    secure(async (_event, rawMethod: unknown, rawPath: unknown, rawBody: unknown) => {
      const { method, path, body } = validateCompatRequest(rawMethod, rawPath, rawBody);
      return await supervisor.compatRequest(method, path, body);
    })
  );

  ipcMain.handle(
    IPC_CHANNELS.RUNTIME_EVENTS_SUBSCRIBE,
    secure(async (event, rawOptions: unknown): Promise<SubscribeEventsResult> => {
      const { fromSeq } = validateSubscribeOptions(rawOptions);
      const wcId = event.sender.id;
      const wc = getWebContentsById(wcId);
      if (!wc || wc.isDestroyed()) {
        throw new DesktopBridgeError('UNAUTHORIZED_CALLER', 'Renderer window is no longer active');
      }

      let subs = windowSubscriptions.get(wcId);
      if (!subs) {
        subs = new Set<string>();
        windowSubscriptions.set(wcId, subs);
        wc.once('destroyed', () => cleanupWindowSubscriptions(wcId));
      }

      if (subs.size >= maxSubscriptionsPerWindow) {
        throw new DesktopBridgeError(
          'SUBSCRIPTION_LIMIT_EXCEEDED',
          `Window exceeded max active event subscriptions (${maxSubscriptionsPerWindow})`
        );
      }

      let assignedSubId = '';
      const { subscriptionId } = await supervisor.subscribeEvents(fromSeq, (streamEvent: ArgoBridgeStreamEvent) => {
        const target = getWebContentsById(wcId);
        if (!target || target.isDestroyed()) {
          cleanupWindowSubscriptions(wcId);
          return;
        }
        const envelope: EventPushEnvelope = {
          subscriptionId: assignedSubId,
          event: streamEvent,
        };
        target.send(IPC_CHANNELS.RUNTIME_EVENT_PUSH, envelope);
      });

      assignedSubId = subscriptionId;
      subs.add(subscriptionId);
      return { subscriptionId, fromSeq };
    })
  );

  ipcMain.handle(IPC_CHANNELS.RUNTIME_EVENTS_UNSUBSCRIBE, secure(async (event, rawSubscriptionId: unknown) => {
    const subscriptionId = validateSubscriptionId(rawSubscriptionId);
    const wcId = event.sender.id;
    const subs = windowSubscriptions.get(wcId);
    if (!subs || !subs.has(subscriptionId)) {
      return { ok: false };
    }
    subs.delete(subscriptionId);
    if (subs.size === 0) {
      windowSubscriptions.delete(wcId);
    }
    const removed = supervisor.unsubscribeById(subscriptionId);
    return { ok: removed };
  }));

  const dispose = (): void => {
    offStatus();
    for (const wcId of [...windowSubscriptions.keys()]) {
      cleanupWindowSubscriptions(wcId);
    }
    for (const channel of [
      IPC_CHANNELS.RUNTIME_STATUS,
      IPC_CHANNELS.RUNTIME_HEALTH,
      IPC_CHANNELS.RUNTIME_RPC,
      IPC_CHANNELS.RUNTIME_COMPAT,
      IPC_CHANNELS.RUNTIME_EVENTS_SUBSCRIBE,
      IPC_CHANNELS.RUNTIME_EVENTS_UNSUBSCRIBE,
    ]) {
      ipcMain.removeHandler?.(channel);
    }
  };

  return {
    cleanupWindowSubscriptions,
    broadcastHostStatus,
    dispose,
  };
}
