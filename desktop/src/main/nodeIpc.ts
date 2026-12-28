import {
  DesktopBridgeError,
  IPC_CHANNELS,
  type DesktopRuntimeStatusView,
  type RemoteNodeRemoved,
  type RemoteNodeTestResult,
  type RuntimeNodeView,
} from '../shared/bridge.js';
import { guardedIpcHandler, type IpcHandler, type IpcMainLike } from './ipcBridge.js';
import { RemoteNodeStore } from './remoteNodes.js';
import type { RemoteRuntimeEndpoint } from './runtimeConnection.js';
import { probeRemoteNode } from './runtimeConnection.js';
import { localNodeView, type RuntimeSupervisor } from './runtimeSupervisor.js';
import {
  LOCAL_NODE_ID,
  toRemoteNodeConfigInput,
  validateNodeId,
  validateRemoteNodeConfig,
  type IpcInvokeEventLike,
  type SecurityOriginOptions,
} from './security.js';

export interface RuntimeNodeControllerOptions {
  supervisor: RuntimeSupervisor;
  nodeStore: RemoteNodeStore;
  /** Override for tests; defaults to the strict remote probe. */
  probe?: typeof probeRemoteNode;
}

/**
 * Coordinates the persisted node registry with the live runtime attachment. Mutations are
 * serialised so two concurrent switches can never interleave their teardown/start sequences.
 */
export class RuntimeNodeController {
  private readonly supervisor: RuntimeSupervisor;
  private readonly nodeStore: RemoteNodeStore;
  private readonly probe: typeof probeRemoteNode;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(options: RuntimeNodeControllerOptions) {
    this.supervisor = options.supervisor;
    this.nodeStore = options.nodeStore;
    this.probe = options.probe ?? probeRemoteNode;
  }

  listNodes(): RuntimeNodeView[] {
    return this.nodeStore.listNodes();
  }

  async getStatus(): Promise<DesktopRuntimeStatusView> {
    return this.supervisor.getStatus();
  }

  /** Creates or updates a remote node. When the active node is edited in place, the shell re-attaches with the new settings. */
  configureNode(rawInput: unknown): Promise<RuntimeNodeView> {
    return this.serialize(async () => {
      const validated = validateRemoteNodeConfig(rawInput);
      const wasActive = validated.id !== undefined && this.nodeStore.getActiveNodeId() === validated.id;
      const view = this.nodeStore.configureNode(toRemoteNodeConfigInput(validated));
      if (wasActive) {
        // The saved settings win even if the node is now unreachable; the status stream reports it.
        await this.activateRemote(view.id).catch(() => this.supervisor.getStatus());
      }
      return view;
    });
  }

  removeNode(rawNodeId: unknown): Promise<RemoteNodeRemoved> {
    return this.serialize(async () => {
      const nodeId = validateNodeId(rawNodeId);
      if (nodeId === LOCAL_NODE_ID) {
        throw new DesktopBridgeError('INVALID_PARAMS', 'The local node cannot be removed');
      }
      if (this.nodeStore.getActiveNodeId() === nodeId) {
        await this.activateLocal();
      }
      return this.nodeStore.removeNode(nodeId);
    });
  }

  /**
   * Switches the attachment. The selection is persisted before the attempt and stays on the new node
   * even when it cannot be reached; the typed failure is rethrown and the status stream carries the
   * error state so the UI can offer to switch back.
   */
  selectNode(rawNodeId: unknown): Promise<DesktopRuntimeStatusView> {
    return this.serialize(async () => {
      const nodeId = validateNodeId(rawNodeId);
      if (nodeId === LOCAL_NODE_ID) return this.activateLocal();
      return this.activateRemote(nodeId);
    });
  }

  /** Probes a saved node (`{ nodeId }`) or an unsaved configuration without touching the attachment. */
  testNode(rawInput: unknown): Promise<RemoteNodeTestResult> {
    const endpoint = this.resolveProbeEndpoint(rawInput);
    return this.probe({
      id: endpoint.id === 'probe' ? null : endpoint.id,
      name: endpoint.name,
      baseUrl: endpoint.baseUrl,
      token: endpoint.token,
    });
  }

  private resolveProbeEndpoint(rawInput: unknown): RemoteRuntimeEndpoint {
    if (typeof rawInput === 'string' || (isRecord(rawInput) && rawInput.nodeId !== undefined)) {
      const nodeId = validateNodeId(isRecord(rawInput) ? rawInput.nodeId : rawInput);
      const endpoint = this.nodeStore.resolveEndpoint(nodeId);
      if (!endpoint) throw new DesktopBridgeError('INVALID_PARAMS', 'Unknown node id');
      return endpoint;
    }
    return this.nodeStore.resolveEndpointForProbe(toRemoteNodeConfigInput(validateRemoteNodeConfig(rawInput)));
  }

  private async activateLocal(): Promise<DesktopRuntimeStatusView> {
    this.nodeStore.setActiveNodeId(LOCAL_NODE_ID);
    return this.supervisor.switchNode(localNodeView(this.nodeStore.getLocalNodeName()), null);
  }

  private async activateRemote(nodeId: string): Promise<DesktopRuntimeStatusView> {
    const view = this.nodeStore.listNodes().find((node) => node.id === nodeId && node.kind === 'remote');
    const endpoint = this.nodeStore.resolveEndpoint(nodeId);
    if (!view || !endpoint) throw new DesktopBridgeError('INVALID_PARAMS', 'Unknown node id');
    this.nodeStore.setActiveNodeId(nodeId);
    return this.supervisor.switchNode(view, endpoint);
  }

  private serialize<T>(task: () => Promise<T>): Promise<T> {
    const run = this.chain.then(task, task);
    this.chain = run.catch(() => undefined);
    return run;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export interface NodeIpcOptions {
  ipcMain: IpcMainLike;
  controller: RuntimeNodeController;
  trustedWebContentsIds: ReadonlySet<number>;
  securityOptions?: SecurityOriginOptions;
}

export interface NodeIpcHandle {
  dispose(): void;
}

/** Registers the `argo:nodes:*` IPC surface (list / configure / remove / select / test). */
export function registerNodeIpcHandlers(options: NodeIpcOptions): NodeIpcHandle {
  const { ipcMain, controller, trustedWebContentsIds, securityOptions = {} } = options;
  const secure = (
    handler: (event: IpcInvokeEventLike, ...args: unknown[]) => Promise<unknown>
  ): IpcHandler => guardedIpcHandler(trustedWebContentsIds, securityOptions, handler);

  ipcMain.handle(IPC_CHANNELS.NODES_LIST, secure(async () => controller.listNodes()));
  ipcMain.handle(IPC_CHANNELS.NODES_CONFIGURE, secure(async (_event, rawInput: unknown) => controller.configureNode(rawInput)));
  ipcMain.handle(IPC_CHANNELS.NODES_REMOVE, secure(async (_event, rawNodeId: unknown) => controller.removeNode(rawNodeId)));
  ipcMain.handle(IPC_CHANNELS.NODES_SELECT, secure(async (_event, rawNodeId: unknown) => controller.selectNode(rawNodeId)));
  ipcMain.handle(IPC_CHANNELS.NODES_TEST, secure(async (_event, rawInput: unknown) => controller.testNode(rawInput)));

  return {
    dispose(): void {
      for (const channel of [
        IPC_CHANNELS.NODES_LIST,
        IPC_CHANNELS.NODES_CONFIGURE,
        IPC_CHANNELS.NODES_REMOVE,
        IPC_CHANNELS.NODES_SELECT,
        IPC_CHANNELS.NODES_TEST,
      ]) {
        ipcMain.removeHandler?.(channel);
      }
    },
  };
}
