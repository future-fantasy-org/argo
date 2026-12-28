import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DesktopBridgeError, type RemoteNodeConfigInput, type RuntimeNodeView } from '../shared/bridge.js';
import { DesktopCredentialStore, nodeCredentialSlot } from './credentialStore.js';
import type { RemoteRuntimeEndpoint } from './runtimeConnection.js';
import { LOCAL_NODE_ID, validateNodeId, validateRemoteNodeUrl } from './security.js';

export interface StoredRemoteNode {
  id: string;
  name: string;
  url: string;
  createdAt: string;
  updatedAt: string;
}

interface NodeStoreFile {
  version: 1;
  createdAt: string;
  activeNodeId: string;
  nodes: StoredRemoteNode[];
}

export interface RemoteNodeStoreOptions {
  dataDir: string;
  credentialStore: DesktopCredentialStore;
  fileName?: string;
  localNodeName?: string;
}

const MAX_REMOTE_NODES = 16;

/**
 * Registry of runtime nodes the desktop shell can attach to.
 *
 * `nodes.json` (mode 0o600) holds only names, URLs and the active node id. Remote bearer tokens
 * are written straight to the OS credential store under `node.<id>` and are resolved main-process-only
 * via `resolveEndpoint`. This class never returns a plaintext token to a caller in the renderer path.
 */
export class RemoteNodeStore {
  private readonly filePath: string;
  private readonly credentialStore: DesktopCredentialStore;
  private readonly localNodeName: string;

  constructor(options: RemoteNodeStoreOptions) {
    this.filePath = path.join(options.dataDir, options.fileName ?? 'nodes.json');
    this.credentialStore = options.credentialStore;
    this.localNodeName = options.localNodeName ?? 'Local node';
  }

  getFilePath(): string {
    return this.filePath;
  }

  getLocalNodeName(): string {
    return this.localNodeName;
  }

  listNodes(): RuntimeNodeView[] {
    const store = this.readStoreFile();
    return [
      this.localNodeView(store),
      ...store.nodes.map((node) => this.toView(node, store.activeNodeId)),
    ];
  }

  getActiveNodeId(): string {
    return this.readStoreFile().activeNodeId;
  }

  setActiveNodeId(nodeId: string): void {
    const id = validateNodeId(nodeId);
    const store = this.readStoreFile();
    if (id !== LOCAL_NODE_ID && !store.nodes.some((n) => n.id === id)) {
      throw new DesktopBridgeError('INVALID_PARAMS', 'Unknown node id');
    }
    store.activeNodeId = id;
    this.writeStoreFile(store);
  }

  getRemoteNode(nodeId: string): StoredRemoteNode | undefined {
    const id = validateNodeId(nodeId);
    return this.readStoreFile().nodes.find((n) => n.id === id);
  }

  /**
   * Creates or updates a remote node. Changing the origin clears the stored token so a credential
   * issued for one host is never silently forwarded to another. A blank `token` keeps the existing one.
   */
  configureNode(input: RemoteNodeConfigInput): RuntimeNodeView {
    const store = this.readStoreFile();
    const now = new Date().toISOString();
    const existing = input.id ? store.nodes.find((n) => n.id === input.id) : undefined;
    if (input.id && !existing) {
      throw new DesktopBridgeError('INVALID_PARAMS', 'Unknown node id');
    }
    if (!existing && store.nodes.length >= MAX_REMOTE_NODES) {
      throw new DesktopBridgeError('INVALID_PARAMS', `At most ${MAX_REMOTE_NODES} remote nodes can be configured`);
    }

    const id = existing?.id ?? crypto.randomBytes(4).toString('hex');
    const slot = nodeCredentialSlot(id);

    if (input.token) {
      this.credentialStore.setSecret(slot, input.token);
    } else if (existing && originOf(existing.url) !== originOf(input.url)) {
      this.credentialStore.deleteSecret(slot);
    }

    const stored: StoredRemoteNode = {
      id,
      name: input.name,
      url: input.url,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    store.nodes = existing ? store.nodes.map((n) => (n.id === id ? stored : n)) : [...store.nodes, stored];
    this.writeStoreFile(store);
    return this.toView(stored, store.activeNodeId);
  }

  removeNode(rawNodeId: unknown): { removed: boolean; activeNodeId: string } {
    const store = this.readStoreFile();
    const id = validateNodeId(rawNodeId);
    if (id === LOCAL_NODE_ID) {
      throw new DesktopBridgeError('INVALID_PARAMS', 'The local node cannot be removed');
    }
    if (!store.nodes.some((n) => n.id === id)) {
      return { removed: false, activeNodeId: store.activeNodeId };
    }

    store.nodes = store.nodes.filter((n) => n.id !== id);
    if (store.activeNodeId === id) {
      store.activeNodeId = LOCAL_NODE_ID;
    }
    this.writeStoreFile(store);
    this.credentialStore.deleteSecret(nodeCredentialSlot(id));
    return { removed: true, activeNodeId: store.activeNodeId };
  }

  /**
   * Main-process-only. Resolves the bearer token from OS credential storage for an outbound
   * connection. NEVER expose the returned endpoint (it carries the plaintext token) to a renderer.
   * A stored token is only ever returned for the exact URL recorded with it.
   */
  resolveEndpoint(nodeId: string): RemoteRuntimeEndpoint | null {
    const id = validateNodeId(nodeId);
    const node = this.getRemoteNode(id);
    if (!node) return null;
    const slot = nodeCredentialSlot(id);
    const resolved = this.credentialStore.resolveSecretForRuntime(slot);
    return {
      kind: 'remote',
      id,
      name: node.name,
      baseUrl: node.url,
      token: resolved.ok ? resolved.secret : '',
    };
  }

  /**
   * Probe path for an unsaved or edited configuration. Prefers the submitted token; otherwise reuses
   * the stored one only when the node already exists at the same URL, so a stored credential is never
   * sent to an origin it was not issued for.
   */
  resolveEndpointForProbe(input: RemoteNodeConfigInput): RemoteRuntimeEndpoint {
    if (input.token) {
      return { kind: 'remote', id: input.id ?? 'probe', name: input.name, baseUrl: input.url, token: input.token };
    }
    if (input.id) {
      const stored = this.resolveEndpoint(input.id);
      if (stored && stored.baseUrl === input.url) return { ...stored, name: input.name };
    }
    return { kind: 'remote', id: input.id ?? 'probe', name: input.name, baseUrl: input.url, token: '' };
  }

  /** Active node as shown in `DesktopRuntimeStatusView`; the local node always exists. */
  getActiveNodeView(): RuntimeNodeView {
    const store = this.readStoreFile();
    const node = store.nodes.find((n) => n.id === store.activeNodeId);
    return node ? this.toView(node, store.activeNodeId) : this.localNodeView(store);
  }

  private localNodeView(store: NodeStoreFile): RuntimeNodeView {
    return {
      id: LOCAL_NODE_ID,
      kind: 'local',
      name: this.localNodeName,
      url: null,
      authConfigured: true,
      authHint: null,
      active: store.activeNodeId === LOCAL_NODE_ID,
      createdAt: store.createdAt,
      updatedAt: store.createdAt,
    };
  }

  private toView(node: StoredRemoteNode, activeNodeId: string): RuntimeNodeView {
    const status = this.credentialStore.getStatus(nodeCredentialSlot(node.id));
    return {
      id: node.id,
      kind: 'remote',
      name: node.name,
      url: node.url,
      authConfigured: status.configured,
      authHint: status.hint,
      active: activeNodeId === node.id,
      createdAt: node.createdAt,
      updatedAt: node.updatedAt,
    };
  }

  private readStoreFile(): NodeStoreFile {
    const fallback: NodeStoreFile = {
      version: 1,
      createdAt: new Date(0).toISOString(),
      activeNodeId: LOCAL_NODE_ID,
      nodes: [],
    };
    if (!fs.existsSync(this.filePath)) return fallback;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Partial<NodeStoreFile>;
      if (parsed.version !== 1 || !Array.isArray(parsed.nodes)) return fallback;
      // Re-validate on read: a tampered or hand-edited file must not introduce foreign URLs or ids.
      const nodes = parsed.nodes.filter(
        (n): n is StoredRemoteNode =>
          Boolean(n) &&
          typeof n.id === 'string' &&
          typeof n.name === 'string' &&
          typeof n.url === 'string' &&
          typeof n.createdAt === 'string' &&
          typeof n.updatedAt === 'string' &&
          isValidStoredNode(n)
      );
      const activeNodeId =
        typeof parsed.activeNodeId === 'string' &&
          (parsed.activeNodeId === LOCAL_NODE_ID || nodes.some((n) => n.id === parsed.activeNodeId))
          ? parsed.activeNodeId
          : LOCAL_NODE_ID;
      return {
        version: 1,
        createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : fallback.createdAt,
        activeNodeId,
        nodes,
      };
    } catch {
      return fallback;
    }
  }

  private writeStoreFile(store: NodeStoreFile): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${this.filePath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, this.filePath);
    if (process.platform !== 'win32') {
      try {
        fs.chmodSync(this.filePath, 0o600);
      } catch {
        // Best-effort POSIX permission hardening.
      }
    }
  }
}

function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return url;
  }
}

function isValidStoredNode(node: StoredRemoteNode): boolean {
  try {
    validateNodeId(node.id);
    return validateRemoteNodeUrl(node.url) === node.url;
  } catch {
    return false;
  }
}
