/**
 * Pluggable runtime transport layer for Argo Web (`web/`).
 *
 * - Browser mode: uses HTTP `fetch` + `EventSource` against a local/LAN DSH gateway.
 * - Desktop mode (Electron): uses the restricted typed `window.argoDesktop` preload bridge
 *   over IPC (`argo-rpc` + allowlisted compatibility routes + `seq`-deduplicated events).
 *
 * Zero Electron imports — browser builds remain completely independent of Electron.
 */

export type CompatHttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export interface ArgoDesktopHostStatus {
  state: 'stopped' | 'starting' | 'ready' | 'reconnecting' | 'error'
  protocolVersion: string | null
  hostProfile: 'node'
  dshVersion: string | null
  runtimeMode: 'superagent' | 'readonly' | null
  restartCount: number
  lastSeq: number
  lastError: string | null
}

export interface ArgoProtocolEvent {
  seq: number
  type: string
  timestamp: string
  runId?: string
  traceId?: string
  workerId?: string
  argoSessionId?: string
  dshSessionId?: string
  payload: Record<string, unknown>
}

export interface ArgoDesktopBridgeLike {
  readonly platform: string
  readonly version: string
  readonly capabilities: {
    transport: 'ipc'
    multiWindowSingleHost: boolean
    eventStream: boolean
    sandboxedRenderer: boolean
  }
  getHostStatus(): Promise<ArgoDesktopHostStatus>
  getHealth(): Promise<Record<string, unknown>>
  rpc<R = unknown>(method: string, params?: Record<string, unknown>): Promise<R>
  compatRequest<R = unknown>(
    method: CompatHttpMethod,
    path: string,
    body?: Record<string, unknown>,
  ): Promise<R>
  subscribeEvents(
    options: { fromSeq?: number },
    listener: (event: ArgoProtocolEvent) => void,
  ): Promise<() => Promise<void>>
  onHostStatus(listener: (status: ArgoDesktopHostStatus) => void): () => void
}

export interface ArtifactReadResult {
  path: string
  content: string
  sizeBytes: number
  truncated: boolean
  etag?: string
}

export interface ArtifactWriteOptions {
  expectedEtag?: string
  sourceTruncated?: boolean
}

export interface ArtifactWriteResult {
  path: string
  sizeBytes: number
  etag?: string
  content?: string
  truncated?: boolean
}

export interface TransportRunEvent {
  type:
    | 'status'
    | 'text_delta'
    | 'reasoning_delta'
    | 'tool'
    | 'todo_update'
    | 'artifacts_update'
    | 'usage'
    | 'permission_denied'
    | 'completed'
    | 'stopped'
    | 'uncertain'
    | 'failed'
  timestamp: string
  runId: string
  traceId: string
  argoSessionId: string
  dshSessionId: string
  payload: Record<string, unknown>
}

export interface ArgoRuntimeTransport {
  readonly mode: 'browser' | 'desktop'
  probeHealth(): Promise<Record<string, unknown> | null>
  rpc<R = unknown>(method: string, params?: Record<string, unknown>): Promise<R>
  compatRequest<R = unknown>(
    method: CompatHttpMethod,
    path: string,
    body?: Record<string, unknown>,
  ): Promise<R>
  readArtifact(argoSessionId: string, relPath: string): Promise<ArtifactReadResult>
  writeArtifact(
    argoSessionId: string,
    relPath: string,
    content: string,
    options?: ArtifactWriteOptions,
  ): Promise<ArtifactWriteResult>
  subscribeRunEvents(
    runId: string,
    onEvent: (ev: TransportRunEvent) => void,
    onDone?: () => void,
    options?: { argoSessionId?: string },
  ): () => void
  subscribeProtocolEvents(
    options: { fromSeq?: number; onReconnect?: () => void },
    listener: (ev: ArgoProtocolEvent) => void,
  ): () => void
}

const DEFAULT_BASE_URL = 'http://127.0.0.1:4310'

export function getDshBaseUrl(): string {
  try {
    return localStorage.getItem('argo.dsh.url') || DEFAULT_BASE_URL
  } catch {
    return DEFAULT_BASE_URL
  }
}

export function setDshBaseUrl(url: string): void {
  try {
    localStorage.setItem('argo.dsh.url', url.replace(/\/+$/, ''))
  } catch {
    // ignore
  }
}

export function getDshToken(): string {
  try {
    return localStorage.getItem('argo.dsh.token') || ''
  } catch {
    return ''
  }
}

function browserAuthHeaders(json = false): Record<string, string> {
  const h: Record<string, string> = {}
  if (json) h['Content-Type'] = 'application/json'
  const tok = getDshToken()
  if (tok) h['Authorization'] = `Bearer ${tok}`
  return h
}

async function parseErrorResponse(res: Response): Promise<Error> {
  let detail = ''
  try {
    const body = (await res.json()) as { error?: string; code?: number }
    if (body?.error) {
      detail = `: ${body.error}${body.code ? ` (${body.code})` : ''}`
    }
  } catch {
    // ignore non-JSON body
  }
  return new Error(`HTTP ${res.status}${detail}`)
}

/**
 * Pure monotonic `seq` deduplicator shared across desktop and browser event streams.
 */
export function createSeqDeduplicator(initialSeq = 0) {
  let lastSeq = initialSeq
  return {
    getLastSeq: () => lastSeq,
    accept(seq: number): { accepted: boolean; gapDetected: boolean } {
      if (seq <= lastSeq) {
        return { accepted: false, gapDetected: false }
      }
      const gapDetected = lastSeq > 0 && seq > lastSeq + 1
      lastSeq = seq
      return { accepted: true, gapDetected }
    },
  }
}

const TERMINAL_EVENT_TYPES = new Set(['completed', 'stopped', 'uncertain', 'failed'])

function mapProtocolEventToRunEvent(ev: ArgoProtocolEvent, fallbackRunId: string): TransportRunEvent | null {
  const mappedType = ev.type === 'step_card' ? 'tool' : ev.type
  const allowedTypes = new Set([
    'status',
    'text_delta',
    'reasoning_delta',
    'tool',
    'todo_update',
    'artifacts_update',
    'usage',
    'permission_denied',
    'completed',
    'stopped',
    'uncertain',
    'failed',
  ])
  if (!allowedTypes.has(mappedType)) return null
  return {
    type: mappedType as TransportRunEvent['type'],
    timestamp: ev.timestamp,
    runId: ev.runId || fallbackRunId,
    traceId: ev.traceId || '',
    argoSessionId: ev.argoSessionId || '',
    dshSessionId: ev.dshSessionId || '',
    payload: ev.payload ?? {},
  }
}

export function createBrowserTransport(): ArgoRuntimeTransport {
  return {
    mode: 'browser',

    async probeHealth() {
      try {
        const ctrl = new AbortController()
        const timer = globalThis.setTimeout(() => ctrl.abort(), 1800)
        const res = await fetch(`${getDshBaseUrl()}/v1/health`, {
          headers: browserAuthHeaders(),
          signal: ctrl.signal,
        })
        globalThis.clearTimeout(timer)
        if (!res.ok) return null
        return (await res.json()) as Record<string, unknown>
      } catch {
        return null
      }
    },

    async rpc<R = unknown>(method: string, params: Record<string, unknown> = {}): Promise<R> {
      const res = await fetch(`${getDshBaseUrl()}/v1/rpc`, {
        method: 'POST',
        headers: browserAuthHeaders(true),
        body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params }),
      })
      if (!res.ok) throw await parseErrorResponse(res)
      const payload = (await res.json()) as { result?: R; error?: { code: number; message: string } }
      if (payload.error) throw new Error(`${payload.error.message} (${payload.error.code})`)
      return payload.result as R
    },

    async compatRequest<R = unknown>(
      method: CompatHttpMethod,
      path: string,
      body?: Record<string, unknown>,
    ): Promise<R> {
      const hasBody = body !== undefined && method !== 'GET'
      const res = await fetch(`${getDshBaseUrl()}${path}`, {
        method,
        headers: browserAuthHeaders(hasBody),
        ...(hasBody ? { body: JSON.stringify(body) } : {}),
      })
      if (!res.ok) throw await parseErrorResponse(res)
      return (await res.json()) as R
    },

    async readArtifact(argoSessionId: string, relPath: string): Promise<ArtifactReadResult> {
      const res = await fetch(
        `${getDshBaseUrl()}/v1/sessions/${encodeURIComponent(argoSessionId)}/files/content?path=${encodeURIComponent(relPath)}`,
        { headers: browserAuthHeaders() },
      )
      if (!res.ok) throw await parseErrorResponse(res)
      return (await res.json()) as ArtifactReadResult
    },

    async writeArtifact(
      argoSessionId: string,
      relPath: string,
      content: string,
      options?: ArtifactWriteOptions,
    ): Promise<ArtifactWriteResult> {
      const res = await fetch(
        `${getDshBaseUrl()}/v1/sessions/${encodeURIComponent(argoSessionId)}/files/content?path=${encodeURIComponent(relPath)}`,
        {
          method: 'PUT',
          headers: browserAuthHeaders(true),
          body: JSON.stringify({
            content,
            ...(options?.expectedEtag ? { expectedEtag: options.expectedEtag } : {}),
            ...(options?.sourceTruncated !== undefined ? { sourceTruncated: options.sourceTruncated } : {}),
          }),
        },
      )
      if (!res.ok) throw await parseErrorResponse(res)
      return (await res.json()) as ArtifactWriteResult
    },

    subscribeRunEvents(runId, onEvent, onDone) {
      const tok = getDshToken()
      const qs = tok ? `?token=${encodeURIComponent(tok)}` : ''
      const es = new EventSource(`${getDshBaseUrl()}/v1/runs/${encodeURIComponent(runId)}/events${qs}`)
      const types: TransportRunEvent['type'][] = [
        'status',
        'text_delta',
        'reasoning_delta',
        'tool',
        'todo_update',
        'artifacts_update',
        'usage',
        'permission_denied',
        'completed',
        'stopped',
        'uncertain',
        'failed',
      ]
      for (const type of types) {
        es.addEventListener(type, (msg) => {
          try {
            const parsed = JSON.parse((msg as MessageEvent).data) as TransportRunEvent
            onEvent(parsed)
            if (TERMINAL_EVENT_TYPES.has(type)) {
              es.close()
              onDone?.()
            }
          } catch {
            // ignore malformed frame
          }
        })
      }
      es.onerror = () => {
        es.close()
        onDone?.()
      }
      return () => es.close()
    },

    subscribeProtocolEvents(options, listener) {
      const tok = getDshToken()
      const fromSeq = options.fromSeq ?? 0
      const params = new URLSearchParams({ fromSeq: String(fromSeq) })
      if (tok) params.set('token', tok)
      const dedup = createSeqDeduplicator(fromSeq)
      const es = new EventSource(`${getDshBaseUrl()}/v1/rpc/events?${params.toString()}`)
      es.onmessage = (msg) => {
        try {
          const env = JSON.parse(msg.data) as { params?: ArgoProtocolEvent }
          const ev = env.params
          if (!ev || typeof ev.seq !== 'number') return
          const { accepted, gapDetected } = dedup.accept(ev.seq)
          if (!accepted) return
          if (gapDetected) options.onReconnect?.()
          listener(ev)
        } catch {
          // ignore
        }
      }
      es.onerror = () => {
        options.onReconnect?.()
      }
      return () => es.close()
    },
  }
}

export function createDesktopTransport(bridge: ArgoDesktopBridgeLike): ArgoRuntimeTransport {
  return {
    mode: 'desktop',

    async probeHealth() {
      try {
        return await bridge.getHealth()
      } catch {
        return null
      }
    },

    async rpc<R = unknown>(method: string, params: Record<string, unknown> = {}): Promise<R> {
      return await bridge.rpc<R>(method, params)
    },

    async compatRequest<R = unknown>(
      method: CompatHttpMethod,
      path: string,
      body?: Record<string, unknown>,
    ): Promise<R> {
      return await bridge.compatRequest<R>(method, path, body)
    },

    async readArtifact(argoSessionId: string, relPath: string): Promise<ArtifactReadResult> {
      return await bridge.rpc<ArtifactReadResult>('workspace.read', {
        argoSessionId,
        path: relPath,
      })
    },

    async writeArtifact(
      argoSessionId: string,
      relPath: string,
      content: string,
      options?: ArtifactWriteOptions,
    ): Promise<ArtifactWriteResult> {
      return await bridge.rpc<ArtifactWriteResult>('workspace.write', {
        argoSessionId,
        path: relPath,
        content,
        ...(options?.expectedEtag ? { expectedEtag: options.expectedEtag } : {}),
        ...(options?.sourceTruncated !== undefined ? { sourceTruncated: options.sourceTruncated } : {}),
      })
    },

    subscribeProtocolEvents(options, listener) {
      let disposed = false
      let remoteUnsub: (() => Promise<void>) | null = null
      const dedup = createSeqDeduplicator(options.fromSeq ?? 0)

      const attach = (fromSeq: number) => {
        void bridge
          .subscribeEvents({ fromSeq }, (ev) => {
            if (disposed || typeof ev.seq !== 'number') return
            const { accepted, gapDetected } = dedup.accept(ev.seq)
            if (!accepted) return
            if (gapDetected) options.onReconnect?.()
            listener(ev)
          })
          .then((unsub) => {
            if (disposed) {
              void unsub()
            } else {
              remoteUnsub = unsub
            }
          })
          .catch(() => {
            if (!disposed) options.onReconnect?.()
          })
      }

      attach(options.fromSeq ?? 0)

      const offHostStatus = bridge.onHostStatus((status) => {
        if (disposed) return
        if (status.state === 'ready') {
          // Re-subscribe from last delivered seq after a host restart and notify caller to reconcile snapshot.
          const prev = remoteUnsub
          remoteUnsub = null
          if (prev) void prev().catch(() => {})
          attach(dedup.getLastSeq())
          options.onReconnect?.()
        }
      })

      return () => {
        disposed = true
        offHostStatus()
        const prev = remoteUnsub
        remoteUnsub = null
        if (prev) void prev().catch(() => {})
      }
    },

    subscribeRunEvents(runId, onEvent, onDone, options) {
      let closed = false
      const targetSessionId = options?.argoSessionId

      const cleanup = this.subscribeProtocolEvents(
        {
          fromSeq: 0,
          onReconnect: () => {
            if (!closed) {
              onDone?.()
            }
          },
        },
        (ev) => {
          if (closed) return
          // Strict session/run isolation: never cross-deliver events from another run or side chat.
          if (ev.runId) {
            if (ev.runId !== runId) return
          } else if (targetSessionId) {
            if (ev.argoSessionId !== targetSessionId) return
          } else {
            return
          }

          const runEv = mapProtocolEventToRunEvent(ev, runId)
          if (!runEv) return
          onEvent(runEv)
          if (TERMINAL_EVENT_TYPES.has(runEv.type)) {
            closed = true
            cleanup()
            onDone?.()
          }
        },
      )

      return () => {
        closed = true
        cleanup()
      }
    },
  }
}

/**
 * Wraps user/agent-generated HTML artifact content with a strict CSP meta tag
 * for rendering inside `<iframe sandbox="allow-scripts" referrerPolicy="no-referrer">`.
 * Guarantees opaque origin, zero access to `window.argoDesktop`, and zero external network access.
 */
export function buildIsolatedArtifactHtml(rawHtml: string): string {
  const cspMeta =
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; img-src data: blob:; font-src data:;">'
  if (/<head[\s>]/i.test(rawHtml)) {
    return rawHtml.replace(/<head([^>]*)>/i, `<head$1>${cspMeta}`)
  }
  return `<!doctype html><html><head><meta charset="utf-8">${cspMeta}</head><body>${rawHtml}</body></html>`
}

function detectDesktopBridge(): ArgoDesktopBridgeLike | null {
  if (typeof globalThis === 'undefined') return null
  const candidate = (globalThis as unknown as { argoDesktop?: ArgoDesktopBridgeLike }).argoDesktop
  if (
    candidate &&
    typeof candidate === 'object' &&
    typeof candidate.getHealth === 'function' &&
    typeof candidate.rpc === 'function' &&
    typeof candidate.compatRequest === 'function' &&
    typeof candidate.subscribeEvents === 'function'
  ) {
    return candidate
  }
  return null
}

let activeTransportOverride: ArgoRuntimeTransport | null = null
let cachedDefaultTransport: ArgoRuntimeTransport | null = null

export function setRuntimeTransport(transport: ArgoRuntimeTransport | null): void {
  activeTransportOverride = transport
  if (!transport) cachedDefaultTransport = null
}

export function getRuntimeTransport(): ArgoRuntimeTransport {
  if (activeTransportOverride) return activeTransportOverride
  const bridge = detectDesktopBridge()
  if (bridge) {
    if (!cachedDefaultTransport || cachedDefaultTransport.mode !== 'desktop') {
      cachedDefaultTransport = createDesktopTransport(bridge)
    }
    return cachedDefaultTransport
  }
  if (!cachedDefaultTransport || cachedDefaultTransport.mode !== 'browser') {
    cachedDefaultTransport = createBrowserTransport()
  }
  return cachedDefaultTransport
}

export function isDesktopHost(): boolean {
  return getRuntimeTransport().mode === 'desktop'
}
