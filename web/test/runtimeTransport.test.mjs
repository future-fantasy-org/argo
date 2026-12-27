import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildIsolatedArtifactHtml,
  createDesktopTransport,
  createSeqDeduplicator,
} from '../src/runtimeTransport.ts'

test('createSeqDeduplicator drops duplicate/stale seq and detects gaps for snapshot recovery', () => {
  const dedup = createSeqDeduplicator(0)
  assert.deepEqual(dedup.accept(1), { accepted: true, gapDetected: false })
  assert.deepEqual(dedup.accept(1), { accepted: false, gapDetected: false })
  assert.deepEqual(dedup.accept(0), { accepted: false, gapDetected: false })
  assert.deepEqual(dedup.accept(2), { accepted: true, gapDetected: false })
  assert.deepEqual(dedup.accept(5), { accepted: true, gapDetected: true })
  assert.equal(dedup.getLastSeq(), 5)
})

test('createDesktopTransport routes workspace read/write with ETag/truncated and isolates main vs side chat streams', async () => {
  const rpcCalls = []
  const compatCalls = []
  const statusListeners = new Set()
  const eventListeners = new Set()

  const mockBridge = {
    platform: 'darwin',
    version: '0.1.0',
    capabilities: {
      transport: 'ipc',
      multiWindowSingleHost: true,
      eventStream: true,
      sandboxedRenderer: true,
    },
    async getHostStatus() {
      return {
        state: 'ready',
        protocolVersion: '1.0',
        hostProfile: 'node',
        dshVersion: '0.3.0-rc.4',
        runtimeMode: 'superagent',
        restartCount: 0,
        lastSeq: 0,
        lastError: null,
      }
    },
    async getHealth() {
      return { ok: true, protocolVersion: '1.0', hostProfile: 'node' }
    },
    async rpc(method, params) {
      rpcCalls.push({ method, params })
      if (method === 'workspace.read') {
        return { path: params.path, content: 'hello', etag: 'etag-1', sizeBytes: 5, truncated: false }
      }
      if (method === 'workspace.write') {
        return { path: params.path, content: params.content, etag: 'etag-2', sizeBytes: 11, truncated: false }
      }
      return { ok: true }
    },
    async compatRequest(method, path, body) {
      compatCalls.push({ method, path, body })
      return { ok: true }
    },
    async subscribeEvents(_options, listener) {
      eventListeners.add(listener)
      return async () => {
        eventListeners.delete(listener)
      }
    },
    onHostStatus(listener) {
      statusListeners.add(listener)
      return () => statusListeners.delete(listener)
    },
  }

  const transport = createDesktopTransport(mockBridge)
  assert.equal(transport.mode, 'desktop')

  const health = await transport.probeHealth()
  assert.equal(health?.ok, true)

  const readRes = await transport.readArtifact('sess-1', 'output/report.md')
  assert.equal(readRes.etag, 'etag-1')
  assert.equal(rpcCalls[0].method, 'workspace.read')

  const writeRes = await transport.writeArtifact('sess-1', 'output/report.md', 'hello world', {
    expectedEtag: 'etag-1',
    sourceTruncated: false,
  })
  assert.equal(writeRes.etag, 'etag-2')
  assert.deepEqual(rpcCalls[1], {
    method: 'workspace.write',
    params: {
      argoSessionId: 'sess-1',
      path: 'output/report.md',
      content: 'hello world',
      expectedEtag: 'etag-1',
      sourceTruncated: false,
    },
  })

  await transport.compatRequest('GET', '/v1/superagent/overview?spaceId=sp-1')
  assert.equal(compatCalls[0].path, '/v1/superagent/overview?spaceId=sp-1')

  // Verify main & side chat isolation + seq deduplication + reconnect recovery.
  const mainEvents = []
  let mainDoneCount = 0
  const unsub = transport.subscribeRunEvents(
    'run-main',
    (ev) => mainEvents.push(ev),
    () => {
      mainDoneCount += 1
    },
    { argoSessionId: 'sess-main' },
  )

  await new Promise((r) => setTimeout(r, 10))
  const emit = (ev) => {
    for (const l of eventListeners) l(ev)
  }

  // Event for side chat must NOT leak into main chat stream.
  emit({ seq: 1, type: 'text_delta', timestamp: '2026-01-01T00:00:00Z', runId: 'run-side', argoSessionId: 'sess-side', payload: { text: 'side-secret' } })
  // Event for main chat delivered once; duplicate seq=2 ignored.
  emit({ seq: 2, type: 'text_delta', timestamp: '2026-01-01T00:00:01Z', runId: 'run-main', argoSessionId: 'sess-main', payload: { text: 'main-chunk' } })
  emit({ seq: 2, type: 'text_delta', timestamp: '2026-01-01T00:00:01Z', runId: 'run-main', argoSessionId: 'sess-main', payload: { text: 'main-dup' } })

  assert.equal(mainEvents.length, 1)
  assert.equal(mainEvents[0].payload.text, 'main-chunk')

  // Host restart -> ready triggers onDone snapshot reconciliation.
  for (const s of statusListeners) {
    s({
      state: 'ready',
      protocolVersion: '1.0',
      hostProfile: 'node',
      dshVersion: '0.3.0-rc.4',
      runtimeMode: 'superagent',
      restartCount: 1,
      lastSeq: 2,
      lastError: null,
    })
  }
  assert.ok(mainDoneCount >= 1)
  unsub()
})

test('buildIsolatedArtifactHtml injects strict CSP denying network and parent access', () => {
  const html = buildIsolatedArtifactHtml('<html><head><title>Preview</title></head><body><h1>Hi</h1></body></html>')
  assert.match(html, /Content-Security-Policy/)
  assert.match(html, /default-src 'none'/)
  assert.match(html, /<h1>Hi<\/h1>/)

  const fragment = buildIsolatedArtifactHtml('<div>Snippet</div>')
  assert.match(fragment, /<!doctype html>/)
  assert.match(fragment, /default-src 'none'/)
  assert.match(fragment, /<div>Snippet<\/div>/)
})
