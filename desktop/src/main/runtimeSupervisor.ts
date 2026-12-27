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
} from '../shared/bridge.js';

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
  keychain?: DesktopKeychain;
  extraEnv?: Record<string, string>;
  onLog?: (level: 'info' | 'warn' | 'error', message: string) => void;
}

interface ActiveSubscription {
  id: string;
  lastDeliveredSeq: number;
  callback: (event: ArgoBridgeStreamEvent) => void;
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

export class RuntimeSupervisor {
  private readonly options: Required<
    Pick<RuntimeSupervisorOptions, 'nodeBin' | 'launcherPath' | 'runtimeCwd' | 'dataDir' | 'runtimeMode' | 'handshakeTimeoutMs' | 'shutdownTimeoutMs'>
  > &
    Pick<RuntimeSupervisorOptions, 'extraEnv' | 'onLog' | 'keychain'>;

  private child: ChildProcess | null = null;
  private startPromise: Promise<DesktopRuntimeStatusView> | null = null;
  private stopPromise: Promise<void> | null = null;
  private shuttingDown = false;
  private spawnCount = 0;

  // Private connection secrets — never exposed to renderer.
  private runtimeHost: string | null = null;
  private runtimePort: number | null = null;
  private runtimeToken: string | null = null;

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

  private redact(text: string): string {
    const secrets = this.runtimeToken ? [this.runtimeToken] : [];
    return redactSecretText(text, secrets);
  }

  private log(level: 'info' | 'warn' | 'error', message: string): void {
    this.options.onLog?.(level, this.redact(message));
  }

  async ensureStarted(): Promise<DesktopRuntimeStatusView> {
    if (this.state === 'ready' && this.child && this.child.exitCode === null) {
      return this.getStatus();
    }
    if (this.startPromise) {
      return this.startPromise;
    }
    if (this.stopPromise) {
      await this.stopPromise;
    }

    this.shuttingDown = false;
    this.startPromise = this.spawnAndHandshake().finally(() => {
      this.startPromise = null;
    });
    return this.startPromise;
  }

  async restart(): Promise<DesktopRuntimeStatusView> {
    await this.stop();
    this.restartCount += 1;
    return this.ensureStarted();
  }

  async stop(): Promise<void> {
    if (this.stopPromise) {
      return this.stopPromise;
    }

    this.shuttingDown = true;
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

  async getHealth(): Promise<RuntimeHealthView> {
    await this.ensureStarted();
    const response = await this.authorizedFetch('/v1/health', { method: 'GET' });
    const payload = (await response.json()) as RuntimeHealthView;
    const secrets = this.runtimeToken ? [this.runtimeToken] : [];
    return sanitizeForRenderer(payload, secrets);
  }

  async rpc<R = unknown>(method: string, params: Record<string, unknown> = {}): Promise<R> {
    await this.ensureStarted();
    const id = `desktop-${++this.rpcIdCounter}`;
    const response = await this.authorizedFetch('/v1/rpc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    });

    const parsed = (await response.json()) as {
      result?: R;
      error?: { code: number; message: string };
    };
    const secrets = this.runtimeToken ? [this.runtimeToken] : [];

    if (parsed.error) {
      throw new DesktopBridgeError(
        'INTERNAL_ERROR',
        this.redact(`RPC ${method} failed (${parsed.error.code}): ${parsed.error.message}`)
      );
    }
    return sanitizeForRenderer(parsed.result as R, secrets);
  }

  async compatRequest<R = unknown>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    pathname: string,
    body?: Record<string, unknown>
  ): Promise<R> {
    await this.ensureStarted();
    const init: RequestInit = { method };
    if (body !== undefined && method !== 'GET') {
      init.headers = { 'Content-Type': 'application/json' };
      init.body = JSON.stringify(body);
    }
    const response = await this.authorizedFetch(pathname, init);
    const payload = (await response.json()) as R;
    const secrets = this.runtimeToken ? [this.runtimeToken] : [];
    return sanitizeForRenderer(payload, secrets);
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

  private async spawnAndHandshake(): Promise<DesktopRuntimeStatusView> {
    if (!fs.existsSync(this.options.launcherPath)) {
      const msg = `Runtime launcher not found at ${this.options.launcherPath}`;
      this.clearConnectionState('error', msg);
      throw new DesktopBridgeError('RUNTIME_UNAVAILABLE', msg);
    }

    fs.mkdirSync(this.options.dataDir, { recursive: true });

    const port = await allocateLoopbackPort();
    const token = crypto.randomBytes(32).toString('hex');

    this.state = 'starting';
    this.lastError = null;
    this.runtimeToken = token;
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

    this.runtimeHost = handshake.host;
    this.runtimePort = handshake.port;
    this.protocolVersion = handshake.protocolVersion;
    this.dshVersion = handshake.dshVersion;
    this.runtimeMode = handshake.runtimeMode;
    this.state = 'ready';
    this.lastError = null;
    this.emitStatus();

    child.once('exit', (code, signal) => {
      if (this.child === child) {
        this.child = null;
        this.stopEventStream();
        if (this.shuttingDown) {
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
          this.clearConnectionState('error', err.message);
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
    if (child.exitCode !== null || child.signalCode !== null) {
      if (this.child === child) this.child = null;
      this.clearConnectionState('stopped', null);
      return;
    }

    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(forceTimer);
        if (this.child === child) this.child = null;
        this.clearConnectionState('stopped', null);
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
    this.runtimeHost = null;
    this.runtimePort = null;
    this.runtimeToken = null;
    this.state = nextState;
    this.lastError = errorMessage ? this.redact(errorMessage) : null;
    this.emitStatus();
  }

  private async authorizedFetch(pathname: string, init: RequestInit): Promise<Response> {
    if (!this.runtimeHost || !this.runtimePort || !this.runtimeToken) {
      throw new DesktopBridgeError('RUNTIME_UNAVAILABLE', 'Local runtime is not connected');
    }

    const url = `http://${this.runtimeHost}:${this.runtimePort}${pathname}`;
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${this.runtimeToken}`);

    let response: Response;
    try {
      response = await fetch(url, { ...init, headers });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new DesktopBridgeError('RUNTIME_UNAVAILABLE', this.redact(`Runtime request failed: ${msg}`));
    }

    if (!response.ok) {
      let detail = '';
      try {
        const errPayload = (await response.json()) as { error?: string; code?: number };
        if (errPayload?.error) {
          detail = `: ${errPayload.error}${errPayload.code ? ` (${errPayload.code})` : ''}`;
        }
      } catch {
        // Ignore non-JSON error body.
      }
      throw new DesktopBridgeError(
        'RUNTIME_UNAVAILABLE',
        this.redact(`Runtime HTTP ${response.status} on ${pathname}${detail}`)
      );
    }
    return response;
  }

  private ensureEventStream(requestedFromSeq: number): void {
    if (this.sseLoopPromise) {
      // If a newly subscribed caller asks for an earlier replay seq than already streamed, reconnect from that seq.
      if (requestedFromSeq < this.lastSeq) {
        this.stopEventStream();
      } else {
        return;
      }
    }
    if (!this.runtimeHost || !this.runtimePort || !this.runtimeToken) return;

    const controller = new AbortController();
    this.sseAbortController = controller;
    const startSeq = Math.max(0, Math.min(requestedFromSeq, this.lastSeq || requestedFromSeq));

    this.sseLoopPromise = this.consumeSseStream(startSeq, controller.signal).finally(() => {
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

  private async consumeSseStream(fromSeq: number, signal: AbortSignal): Promise<void> {
    if (!this.runtimeHost || !this.runtimePort || !this.runtimeToken) return;

    const url = `http://${this.runtimeHost}:${this.runtimePort}/v1/rpc/events?fromSeq=${fromSeq}`;
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${this.runtimeToken}`,
          Accept: 'text/event-stream',
        },
        signal,
      });
    } catch {
      return;
    }

    if (!response.ok || !response.body) return;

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
          this.handleSseFrame(rawFrame);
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
  }

  private handleSseFrame(rawFrame: string): void {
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

    const secrets = this.runtimeToken ? [this.runtimeToken] : [];
    const safeEvent = sanitizeForRenderer(ev, secrets);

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
