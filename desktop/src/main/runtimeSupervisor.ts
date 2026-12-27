import { attachSecretChannel, type DesktopKeychain } from './secretChannel.js';
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import readline from 'node:readline';
import {
  DesktopBridgeError,
  redactSecretText,
  sanitizeForRenderer,
  type ArgoBridgeStreamEvent,
  type DesktopRuntimeStatusView,
  type RuntimeHealthView,
  type RuntimeLifecycleState,
  type RuntimeNodeView,
} from '../shared/bridge.js';
import {
  endpointSecrets,
  fetchRuntime,
  LOCAL_ENDPOINT_ID,
  probeRemoteNode,
  type RemoteRuntimeEndpoint,
  type RuntimeEndpoint,
} from './runtimeConnection.js';

export interface RuntimeHandshakePayload {
  type: 'argo-runtime-ready';
  protocolVersion: string;
  hostProfile: 'node';
  host: string;
  port: number;
  token: string;
  dshVersion: string;
  runtimeMode: 'superagent' | 'readonly';
  permissionMode?: string;
}

export interface RuntimeSupervisorOptions {
  nodeBin: string;
  launcherPath: string;
  runtimeCwd: string;
  dataDir: string;
  runtimeMode?: 'superagent' | 'readonly';
  handshakeTimeoutMs?: number;
  shutdownTimeoutMs?: number;
  /** Delay before the single automatic re-attach attempt after a remote node drops unexpectedly. */
  remoteReconnectDelayMs?: number;
  /** Window in which RPCs fail fast with the last remote attach error instead of re-probing each time. */
  attachFailureCooldownMs?: number;
  keychain?: DesktopKeychain;
  extraEnv?: Record<string, string>;
  onLog?: (level: 'info' | 'warn' | 'error', message: string) => void;
}

interface ActiveSubscription {
  id: string;
  lastDeliveredSeq: number;
  callback: (event: ArgoBridgeStreamEvent) => void;
}

interface CapturedRequest {
  endpoint: RuntimeEndpoint;
  generation: number;
}

const EPOCH_ISO = new Date(0).toISOString();

/** Status descriptor of the embedded runtime (always present, never removable). */
export function localNodeView(name = 'Local node'): RuntimeNodeView {
  return {
    id: LOCAL_ENDPOINT_ID,
    kind: 'local',
    name,
    url: null,
    authConfigured: true,
    authHint: null,
    active: true,
    createdAt: EPOCH_ISO,
    updatedAt: EPOCH_ISO,
  };
}

function supersededError(): DesktopBridgeError {
  return new DesktopBridgeError('RUNTIME_UNAVAILABLE', 'Runtime attachment was replaced while starting');
}

async function allocateLoopbackPort(): Promise<number> {
  return await new Promise<number>((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        server.close(() => reject(new Error('Failed to allocate loopback port')));
        return;
      }
      const { port } = addr;
      server.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

function isLoopbackHost(host: string): boolean {
  return host === '127.0.0.1' || host === '::1' || host === 'localhost';
}

function killProcessTree(child: ChildProcess, signal: NodeJS.Signals): void {
  const pid = child.pid;
  if (!pid) return;

  if (process.platform === 'win32') {
    const killer = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    killer.on('error', () => child.kill());
    killer.unref();
    return;
  }

  try {
    // Negative PID signals the detached process group on POSIX so child DSH workers also exit.
    process.kill(-pid, signal);
  } catch {
    try {
      child.kill(signal);
    } catch {
      // Process already exited.
    }
  }
}

/**
 * Owns the single runtime attachment of the desktop shell: either the embedded local
 * `argo-host-node` child process or a remote `argo-host-node` reached over HTTPS.
 *
 * Node isolation invariants:
 * - The bearer token of the connected endpoint never leaves this class; every value handed to a
 *   renderer is sanitised against the *current* endpoint's token.
 * - `lastSeq` and every subscription cursor belong to one node and are reset on switch, because
 *   each node numbers its own event stream.
 * - A generation counter invalidates in-flight responses, event frames and probe results from a
 *   previously attached node so nothing from node A is delivered after the switch to node B.
 */
export class RuntimeSupervisor {
  private readonly options: Required<
    Pick<
      RuntimeSupervisorOptions,
      | 'nodeBin'
      | 'launcherPath'
      | 'runtimeCwd'
      | 'dataDir'
      | 'runtimeMode'
      | 'handshakeTimeoutMs'
      | 'shutdownTimeoutMs'
      | 'remoteReconnectDelayMs'
      | 'attachFailureCooldownMs'
    >
  > &
    Pick<RuntimeSupervisorOptions, 'extraEnv' | 'onLog' | 'keychain'>;

  private child: ChildProcess | null = null;
  private startPromise: Promise<DesktopRuntimeStatusView> | null = null;
  private stopPromise: Promise<void> | null = null;
  private shuttingDown = false;
  private spawnCount = 0;

  /** `null` = bring up the embedded local runtime; otherwise attach to this remote node. */
  private target: RemoteRuntimeEndpoint | null = null;
  /** Connected endpoint incl. its plaintext token. Main-process only. */
  private connected: RuntimeEndpoint | null = null;
  /** Token of a local runtime that is spawning but has not completed its handshake yet. */
  private pendingLocalToken: string | null = null;
  private activeNode: RuntimeNodeView = localNodeView();
  /** Bumped whenever the attachment is torn down or (re)established. */
  private generation = 0;
  private lastAttachError: DesktopBridgeError | null = null;
  private attachFailedAt = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;

  private state: RuntimeLifecycleState = 'stopped';
  private protocolVersion: string | null = null;
  private dshVersion: string | null = null;
  private runtimeMode: 'superagent' | 'readonly' | null = null;
  private restartCount = 0;
  private lastSeq = 0;
  private lastError: string | null = null;

  private rpcIdCounter = 0;
  private readonly statusListeners = new Set<(status: DesktopRuntimeStatusView) => void>();
  private readonly subscriptions = new Map<string, ActiveSubscription>();
  private sseAbortController: AbortController | null = null;
  private sseLoopPromise: Promise<void> | null = null;

  constructor(options: RuntimeSupervisorOptions) {
    this.options = {
      nodeBin: options.nodeBin,
      launcherPath: options.launcherPath,
      runtimeCwd: options.runtimeCwd,
      dataDir: options.dataDir,
      runtimeMode: options.runtimeMode ?? 'superagent',
      handshakeTimeoutMs: options.handshakeTimeoutMs ?? 30_000,
      shutdownTimeoutMs: options.shutdownTimeoutMs ?? 4_000,
      remoteReconnectDelayMs: options.remoteReconnectDelayMs ?? 1_500,
      attachFailureCooldownMs: options.attachFailureCooldownMs ?? 3_000,
      keychain: options.keychain,
      extraEnv: options.extraEnv,
      onLog: options.onLog,
    };
  }

  getPid(): number | null {
    return this.child?.pid ?? null;
  }

  getSpawnCount(): number {
    return this.spawnCount;
  }

  getActiveNodeId(): string {
    return this.activeNode.id;
  }

  getStatus(): DesktopRuntimeStatusView {
    return {
      state: this.state,
      protocolVersion: this.protocolVersion,
      hostProfile: 'node',
      dshVersion: this.dshVersion,
      runtimeMode: this.runtimeMode,
      restartCount: this.restartCount,
      lastSeq: this.lastSeq,
      lastError: this.lastError ? this.redact(this.lastError) : null,
      node: { ...this.activeNode },
    };
  }

  onStatusChange(listener: (status: DesktopRuntimeStatusView) => void): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private emitStatus(): void {
    const snap = this.getStatus();
    for (const listener of this.statusListeners) {
      try {
        listener(snap);
      } catch {
        // Ignore subscriber errors.
      }
    }
  }

  private secrets(): string[] {
    return [...endpointSecrets(this.connected), ...(this.pendingLocalToken ? [this.pendingLocalToken] : [])];
  }

  private redact(text: string): string {
    return redactSecretText(text, this.secrets());
  }

  private log(level: 'info' | 'warn' | 'error', message: string): void {
    this.options.onLog?.(level, this.redact(message));
  }

  // ---------------------------------------------------------------------------
  // Attachment lifecycle
  // ---------------------------------------------------------------------------

  async ensureStarted(): Promise<DesktopRuntimeStatusView> {
    return this.start(false);
  }

  async restart(): Promise<DesktopRuntimeStatusView> {
    await this.stop();
    this.restartCount += 1;
    return this.start(true);
  }

  /**
   * Switches the shell to another node. Tears the current attachment down first (local child is
   * terminated, remote SSE is aborted), resets the per-node event cursor, publishes the new node in
   * the status stream so renderers drop node-bound state, then brings the new attachment up.
   * The selection stays on the new node even when it cannot be reached; the error is reported in
   * the status and the caller may switch back.
   */
  async switchNode(view: RuntimeNodeView, endpoint: RemoteRuntimeEndpoint | null): Promise<DesktopRuntimeStatusView> {
    await this.stop();
    if (this.startPromise) await this.startPromise.catch(() => undefined);

    this.target = endpoint;
    this.activeNode = { ...view, active: true };
    this.restartCount = 0;
    this.resetEventCursor();
    this.protocolVersion = null;
    this.dshVersion = null;
    this.runtimeMode = null;
    this.emitStatus();

    return this.start(true);
  }

  async stop(): Promise<void> {
    if (this.stopPromise) {
      return this.stopPromise;
    }

    this.shuttingDown = true;
    this.cancelReconnect();
    this.stopEventStream();

    const activeChild = this.child;
    if (!activeChild) {
      this.clearConnectionState('stopped', null);
      return;
    }

    this.stopPromise = this.terminateChild(activeChild).finally(() => {
      this.stopPromise = null;
    });
    return this.stopPromise;
  }

  private async start(force: boolean): Promise<DesktopRuntimeStatusView> {
    if (this.isReady()) return this.getStatus();
    if (this.pendingStart()) return this.pendingStart()!;
    if (
      !force &&
      this.target &&
      this.lastAttachError &&
      Date.now() - this.attachFailedAt < this.options.attachFailureCooldownMs
    ) {
      // Fail fast with the reported reason instead of re-probing (and waiting) on every RPC.
      throw this.lastAttachError;
    }
    if (this.stopPromise) {
      await this.stopPromise;
    }
    // A superseded start may still be settling; wait for it so only one attachment is ever in flight.
    const settling = this.pendingStart();
    if (settling) {
      await settling.catch(() => undefined);
      if (this.isReady()) return this.getStatus();
      const raced = this.pendingStart();
      if (raced) return raced;
    }

    this.shuttingDown = false;
    const attempt = this.target ? this.attachRemote(this.target) : this.spawnAndHandshake();
    this.startPromise = attempt
      .then(
        (status) => {
          this.lastAttachError = null;
          return status;
        },
        (err: unknown) => {
          this.lastAttachError =
            err instanceof DesktopBridgeError ? err : new DesktopBridgeError('RUNTIME_UNAVAILABLE', String(err));
          this.attachFailedAt = Date.now();
          throw err;
        }
      )
      .finally(() => {
        this.startPromise = null;
      });
    return this.startPromise;
  }

  private isReady(): boolean {
    if (this.state !== 'ready' || !this.connected) return false;
    if (this.connected.kind === 'local') return Boolean(this.child && this.child.exitCode === null);
    return this.target !== null && this.target.id === this.connected.id;
  }

  /** Accessor so control-flow narrowing across `await` points does not hide concurrent starters. */
  private pendingStart(): Promise<DesktopRuntimeStatusView> | null {
    return this.startPromise;
  }

  private async attachRemote(endpoint: RemoteRuntimeEndpoint): Promise<DesktopRuntimeStatusView> {
    const generation = ++this.generation;
    this.state = 'starting';
    this.lastError = null;
    this.emitStatus();

    const probe = await probeRemoteNode({
      id: endpoint.id,
      name: endpoint.name,
      baseUrl: endpoint.baseUrl,
      token: endpoint.token,
    });
    if (generation !== this.generation) throw supersededError();

    if (!probe.ok) {
      const message = probe.error ?? 'Remote node probe failed';
      this.clearConnectionState('error', message);
      throw new DesktopBridgeError(probe.errorCode ?? 'NODE_UNREACHABLE', message);
    }

    this.connected = endpoint;
    this.protocolVersion = probe.protocolVersion ?? null;
    this.dshVersion = probe.dshVersion ?? null;
    this.runtimeMode = probe.runtimeMode ?? null;
    this.state = 'ready';
    this.lastError = null;
    this.emitStatus();

    if (this.subscriptions.size > 0) {
      this.ensureEventStream(this.lastSeq);
    }
    return this.getStatus();
  }

  // ---------------------------------------------------------------------------
  // Renderer-facing operations
  // ---------------------------------------------------------------------------

  async getHealth(): Promise<RuntimeHealthView> {
    await this.ensureStarted();
    const { endpoint, generation } = this.captureRequest();
    let response: Response;
    try {
      response = await fetchRuntime(endpoint, '/v1/health', { method: 'GET' });
    } catch (err) {
      this.noteTransportFailure(generation, err);
      throw err;
    }
    const payload = (await response.json()) as RuntimeHealthView;
    this.assertAttachment(generation);
    return sanitizeForRenderer(payload, endpointSecrets(endpoint));
  }

  async rpc<R = unknown>(method: string, params: Record<string, unknown> = {}): Promise<R> {
    await this.ensureStarted();
    const { endpoint, generation } = this.captureRequest();
    const id = `desktop-${++this.rpcIdCounter}`;
    let response: Response;
    try {
      response = await fetchRuntime(endpoint, '/v1/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      });
    } catch (err) {
      this.noteTransportFailure(generation, err);
      throw err;
    }

    const parsed = (await response.json()) as {
      result?: R;
      error?: { code?: number; message: string };
    };
    this.assertAttachment(generation);

    if (parsed.error) {
      throw new DesktopBridgeError(
        'INTERNAL_ERROR',
        this.redact(`RPC ${method} failed (${parsed.error.code}): ${parsed.error.message}`),
        typeof parsed.error.code === 'number' ? parsed.error.code : undefined
      );
    }
    return sanitizeForRenderer(parsed.result as R, endpointSecrets(endpoint));
  }

  async compatRequest<R = unknown>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    pathname: string,
    body?: Record<string, unknown>
  ): Promise<R> {
    await this.ensureStarted();
    const { endpoint, generation } = this.captureRequest();
    const init: RequestInit = { method };
    if (body !== undefined && method !== 'GET') {
      init.headers = { 'Content-Type': 'application/json' };
      init.body = JSON.stringify(body);
    }
    let response: Response;
    try {
      response = await fetchRuntime(endpoint, pathname, init);
    } catch (err) {
      this.noteTransportFailure(generation, err);
      throw err;
    }
    const payload = (await response.json()) as R;
    this.assertAttachment(generation);
    return sanitizeForRenderer(payload, endpointSecrets(endpoint));
  }

  async subscribeEvents(
    fromSeq: number,
    callback: (event: ArgoBridgeStreamEvent) => void
  ): Promise<{ subscriptionId: string; unsubscribe: () => Promise<void> }> {
    await this.ensureStarted();
    const subscriptionId = crypto.randomBytes(12).toString('hex');
    this.subscriptions.set(subscriptionId, {
      id: subscriptionId,
      lastDeliveredSeq: fromSeq,
      callback,
    });

    this.ensureEventStream(fromSeq);

    return {
      subscriptionId,
      unsubscribe: async () => {
        this.subscriptions.delete(subscriptionId);
        if (this.subscriptions.size === 0) {
          this.stopEventStream();
        }
      },
    };
  }

  unsubscribeById(subscriptionId: string): boolean {
    const removed = this.subscriptions.delete(subscriptionId);
    if (this.subscriptions.size === 0) {
      this.stopEventStream();
    }
    return removed;
  }

  getActiveSubscriptionCount(): number {
    return this.subscriptions.size;
  }

  // ---------------------------------------------------------------------------
  // Request isolation helpers
  // ---------------------------------------------------------------------------

  private captureRequest(): CapturedRequest {
    if (!this.isReady() || !this.connected) {
      throw new DesktopBridgeError('RUNTIME_UNAVAILABLE', 'Runtime is not connected');
    }
    return { endpoint: this.connected, generation: this.generation };
  }

  /** Rejects a result that was produced against an attachment that has since been replaced. */
  private assertAttachment(generation: number): void {
    if (generation !== this.generation || !this.connected) {
      throw new DesktopBridgeError('RUNTIME_UNAVAILABLE', 'Runtime attachment changed while the request was in flight');
    }
  }

  /**
   * Reflects a failed request on the *current* remote attachment: an unreachable node moves to
   * `reconnecting` and gets one automatic re-attach, an authentication failure moves to `error`
   * and waits for the user. Failures from a stale attachment are ignored.
   */
  private noteTransportFailure(generation: number, err: unknown): void {
    if (generation !== this.generation || !this.connected || this.connected.kind !== 'remote') return;
    const code = err instanceof DesktopBridgeError ? err.code : 'INTERNAL_ERROR';
    const message = err instanceof DesktopBridgeError ? err.message : String(err);
    if (code === 'NODE_UNREACHABLE') {
      this.clearConnectionState('reconnecting', message);
      this.scheduleReconnect();
    } else if (code === 'NODE_AUTH_FAILED') {
      this.clearConnectionState('error', message);
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || !this.target || this.shuttingDown) return;
    const generation = this.generation;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (generation !== this.generation || !this.target || this.state === 'ready') return;
      void this.start(false).catch(() => undefined);
    }, this.options.remoteReconnectDelayMs);
    this.reconnectTimer.unref?.();
  }

  private cancelReconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private resetEventCursor(): void {
    this.lastSeq = 0;
    for (const sub of this.subscriptions.values()) {
      sub.lastDeliveredSeq = 0;
    }
  }

  // ---------------------------------------------------------------------------
  // Local runtime process
  // ---------------------------------------------------------------------------

  private async spawnAndHandshake(): Promise<DesktopRuntimeStatusView> {
    const generation = this.generation;
    if (!fs.existsSync(this.options.launcherPath)) {
      const msg = `Runtime launcher not found at ${this.options.launcherPath}`;
      this.clearConnectionState('error', msg);
      throw new DesktopBridgeError('RUNTIME_UNAVAILABLE', msg);
    }

    fs.mkdirSync(this.options.dataDir, { recursive: true });

    const port = await allocateLoopbackPort();
    if (generation !== this.generation) throw supersededError();

    const token = crypto.randomBytes(32).toString('hex');

    this.state = 'starting';
    this.lastError = null;
    this.pendingLocalToken = token;
    this.emitStatus();

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      ...this.options.extraEnv,
      ARGO_DESKTOP_SECRETS: this.options.keychain ? 'ipc' : undefined,
      ARGO_RUNTIME_HOST: '127.0.0.1',
      ARGO_RUNTIME_PORT: String(port),
      ARGO_RUNTIME_TOKEN: token,
      ARGO_RUNTIME_DATA_DIR: this.options.dataDir,
      ARGO_RUNTIME_MODE: this.options.runtimeMode,
    };

    const child = spawn(this.options.nodeBin, [this.options.launcherPath], {
      cwd: this.options.runtimeCwd,
      env,
      stdio: this.options.keychain ? ['ignore', 'pipe', 'pipe', 'ipc'] : ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
      windowsHide: true,
    });

    if (this.options.keychain) attachSecretChannel(child, this.options.keychain);
    this.child = child;
    this.spawnCount += 1;

    const handshake = await this.awaitHandshake(child, token, port);
    if (generation !== this.generation || this.child !== child) {
      await this.terminateChild(child);
      throw supersededError();
    }

    this.connected = {
      kind: 'local',
      id: LOCAL_ENDPOINT_ID,
      name: this.activeNode.name,
      host: handshake.host,
      port: handshake.port,
      token,
    };
    this.pendingLocalToken = null;
    this.protocolVersion = handshake.protocolVersion;
    this.dshVersion = handshake.dshVersion;
    this.runtimeMode = handshake.runtimeMode;
    this.state = 'ready';
    this.lastError = null;
    this.emitStatus();

    child.once('exit', (code, signal) => {
      if (this.child === child) {
        this.child = null;
        if (this.shuttingDown || this.target) {
          this.clearConnectionState('stopped', null);
        } else {
          const reason = `Runtime process exited unexpectedly (code=${code ?? 'null'}, signal=${signal ?? 'null'})`;
          this.log('warn', reason);
          this.clearConnectionState('reconnecting', reason);
        }
      }
    });

    if (this.subscriptions.size > 0) {
      this.ensureEventStream(this.lastSeq);
    }

    return this.getStatus();
  }

  private async awaitHandshake(
    child: ChildProcess,
    expectedToken: string,
    expectedPort: number
  ): Promise<RuntimeHandshakePayload> {
    return await new Promise<RuntimeHandshakePayload>((resolve, reject) => {
      let settled = false;
      const stderrLines: string[] = [];

      const rlOut = child.stdout ? readline.createInterface({ input: child.stdout }) : null;
      const rlErr = child.stderr ? readline.createInterface({ input: child.stderr }) : null;

      const finish = (err: Error | null, result?: RuntimeHandshakePayload) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        rlOut?.close();
        rlErr?.close();
        if (err) {
          void this.terminateChild(child);
          // A teardown that was requested (stop / switch) is not a runtime failure.
          if (!this.shuttingDown) {
            this.clearConnectionState('error', err.message);
          }
          reject(err);
        } else if (result) {
          resolve(result);
        }
      };

      const timer = setTimeout(() => {
        finish(
          new DesktopBridgeError(
            'RUNTIME_UNAVAILABLE',
            `Timed out waiting for runtime handshake after ${this.options.handshakeTimeoutMs}ms`
          )
        );
      }, this.options.handshakeTimeoutMs);

      rlErr?.on('line', (line) => {
        const redacted = this.redact(line);
        if (stderrLines.length < 20) stderrLines.push(redacted);
        this.log('warn', `[runtime:stderr] ${redacted}`);
      });

      rlOut?.on('line', (line) => {
        const trimmed = line.trim();
        if (!trimmed.startsWith('{')) {
          this.log('info', `[runtime:stdout] ${trimmed}`);
          return;
        }
        try {
          const parsed = JSON.parse(trimmed) as Partial<RuntimeHandshakePayload>;
          if (parsed.type !== 'argo-runtime-ready') return;
          if (!parsed.host || !isLoopbackHost(parsed.host)) {
            finish(new DesktopBridgeError('RUNTIME_UNAVAILABLE', 'Runtime handshake returned non-loopback host'));
            return;
          }
          if (typeof parsed.port !== 'number' || parsed.port <= 0 || parsed.port > 65535) {
            finish(new DesktopBridgeError('RUNTIME_UNAVAILABLE', 'Runtime handshake returned invalid port'));
            return;
          }
          if (parsed.port !== expectedPort && expectedPort !== 0) {
            finish(new DesktopBridgeError('RUNTIME_UNAVAILABLE', 'Runtime handshake port mismatch'));
            return;
          }
          if (parsed.token !== expectedToken) {
            finish(new DesktopBridgeError('RUNTIME_UNAVAILABLE', 'Runtime handshake token mismatch'));
            return;
          }
          finish(null, {
            type: 'argo-runtime-ready',
            protocolVersion: parsed.protocolVersion ?? '1.0',
            hostProfile: 'node',
            host: parsed.host,
            port: parsed.port,
            token: parsed.token,
            dshVersion: parsed.dshVersion ?? 'unknown',
            runtimeMode: parsed.runtimeMode === 'readonly' ? 'readonly' : 'superagent',
            permissionMode: parsed.permissionMode,
          });
        } catch {
          // Ignore non-JSON stdout lines.
        }
      });

      child.once('error', (err) => {
        finish(new DesktopBridgeError('RUNTIME_UNAVAILABLE', `Failed to spawn runtime: ${this.redact(err.message)}`));
      });

      child.once('exit', (code, signal) => {
        if (!settled) {
          const detail = stderrLines.length > 0 ? ` (${stderrLines.slice(-3).join(' | ')})` : '';
          finish(
            new DesktopBridgeError(
              'RUNTIME_UNAVAILABLE',
              `Runtime exited before handshake (code=${code ?? 'null'}, signal=${signal ?? 'null'})${detail}`
            )
          );
        }
      });
    });
  }

  private async terminateChild(child: ChildProcess): Promise<void> {
    const release = () => {
      // Only the attachment that still owns `child` may reset the connection state; a superseded
      // child must not wipe the state of its successor.
      if (this.child === child) {
        this.child = null;
        this.pendingLocalToken = null;
        this.clearConnectionState('stopped', null);
      }
    };

    if (child.exitCode !== null || child.signalCode !== null) {
      release();
      return;
    }

    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(forceTimer);
        release();
        resolve();
      };

      child.once('exit', finish);
      child.once('close', finish);

      killProcessTree(child, 'SIGTERM');

      const forceTimer = setTimeout(() => {
        if (!done) {
          killProcessTree(child, 'SIGKILL');
          setTimeout(finish, 300).unref();
        }
      }, this.options.shutdownTimeoutMs);
      forceTimer.unref();
    });
  }

  private clearConnectionState(nextState: RuntimeLifecycleState, errorMessage: string | null): void {
    this.connected = null;
    this.pendingLocalToken = null;
    this.stopEventStream();
    this.generation += 1;
    this.state = nextState;
    this.lastError = errorMessage ? this.redact(errorMessage) : null;
    this.emitStatus();
  }

  // ---------------------------------------------------------------------------
  // Event stream
  // ---------------------------------------------------------------------------

  private ensureEventStream(requestedFromSeq: number): void {
    if (this.sseLoopPromise) {
      // If a newly subscribed caller asks for an earlier replay seq than already streamed, reconnect from that seq.
      if (requestedFromSeq < this.lastSeq) {
        this.stopEventStream();
      } else {
        return;
      }
    }
    if (!this.connected) return;

    const controller = new AbortController();
    this.sseAbortController = controller;
    const startSeq = Math.max(0, Math.min(requestedFromSeq, this.lastSeq || requestedFromSeq));

    this.sseLoopPromise = this.consumeSseStream(this.generation, this.connected, startSeq, controller.signal).finally(() => {
      if (this.sseAbortController === controller) {
        this.sseAbortController = null;
        this.sseLoopPromise = null;
      }
    });
  }

  private stopEventStream(): void {
    if (this.sseAbortController) {
      this.sseAbortController.abort();
      this.sseAbortController = null;
    }
    this.sseLoopPromise = null;
  }

  private async consumeSseStream(
    generation: number,
    endpoint: RuntimeEndpoint,
    fromSeq: number,
    signal: AbortSignal
  ): Promise<void> {
    let response: Response;
    try {
      response = await fetchRuntime(endpoint, `/v1/rpc/events?fromSeq=${fromSeq}`, {
        method: 'GET',
        headers: { Accept: 'text/event-stream' },
        signal,
      });
    } catch (err) {
      if (!signal.aborted) this.noteTransportFailure(generation, err);
      return;
    }
    if (!response.body) return;

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    try {
      while (!signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let boundary = buffer.indexOf('\n\n');
        while (boundary !== -1) {
          const rawFrame = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          this.handleSseFrame(generation, rawFrame);
          boundary = buffer.indexOf('\n\n');
        }
      }
    } catch {
      // Aborted or stream closed on shutdown.
    } finally {
      try {
        await reader.cancel();
      } catch {
        // Ignore cancel errors.
      }
    }

    if (!signal.aborted && generation === this.generation) {
      const label = endpoint.kind === 'remote' ? 'Remote node' : 'Runtime';
      this.noteTransportFailure(
        generation,
        new DesktopBridgeError(endpoint.kind === 'remote' ? 'NODE_UNREACHABLE' : 'RUNTIME_UNAVAILABLE', `${label} event stream closed`)
      );
    }
  }

  private handleSseFrame(generation: number, rawFrame: string): void {
    // Frames read from a stream that belongs to a replaced attachment are dropped, never re-labelled.
    if (generation !== this.generation || !this.connected) return;

    const dataLines: string[] = [];
    for (const line of rawFrame.split(/\r?\n/)) {
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length === 0) return;

    const rawData = dataLines.join('\n');
    let parsed: { method?: string; params?: ArgoBridgeStreamEvent };
    try {
      parsed = JSON.parse(rawData) as { method?: string; params?: ArgoBridgeStreamEvent };
    } catch {
      return;
    }

    const ev = parsed.params;
    if (!ev || typeof ev.seq !== 'number' || typeof ev.type !== 'string') return;

    if (ev.seq > this.lastSeq) {
      this.lastSeq = ev.seq;
    }

    const safeEvent = sanitizeForRenderer(ev, endpointSecrets(this.connected));

    for (const sub of this.subscriptions.values()) {
      if (safeEvent.seq <= sub.lastDeliveredSeq) {
        continue;
      }
      sub.lastDeliveredSeq = safeEvent.seq;
      try {
        sub.callback(safeEvent);
      } catch {
        // Isolate subscriber failures.
      }
    }
  }
}
