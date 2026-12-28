import http from 'node:http';

const host = process.env.ARGO_RUNTIME_HOST || '127.0.0.1';
const port = Number(process.env.ARGO_RUNTIME_PORT || '0');
const token = process.env.ARGO_RUNTIME_TOKEN || '';
const runtimeMode = process.env.ARGO_RUNTIME_MODE === 'readonly' ? 'readonly' : 'superagent';
// Distinct version per fixture instance lets tests tell which node answered a request.
const dshVersion = process.env.ARGO_MOCK_DSH_VERSION || '0.3.0-rc.4';
const slowResponseMs = Number(process.env.ARGO_MOCK_SLOW_MS || '600');

let seq = 0;
const eventHistory = [];
const clients = new Set();

function emitEvent(type, payload = {}) {
  seq += 1;
  const ev = {
    seq,
    type,
    timestamp: new Date().toISOString(),
    payload,
  };
  eventHistory.push(ev);
  if (eventHistory.length > 100) eventHistory.shift();
  const frame = `id: ${ev.seq}\ndata: ${JSON.stringify({ jsonrpc: '2.0', method: 'argo.event', params: ev })}\n\n`;
  for (const res of clients) {
    try {
      res.write(frame);
    } catch {
      clients.delete(res);
    }
  }
}

const heartbeat = setInterval(() => {
  emitEvent('status', { state: 'alive', pid: process.pid });
}, 120);
heartbeat.unref();

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${host}`);

  if (token) {
    const auth = req.headers.authorization || '';
    if (auth !== `Bearer ${token}`) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }
  }

  if (req.method === 'GET' && url.pathname === '/v1/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: true,
        mode: 'mock-cordis-plugin',
        protocolVersion: '1.0',
        hostProfile: 'node',
        runtimeMode,
        dshVersion,
        providerConfigured: false,
        // Intentionally inject a fake sensitive field to verify main-process sanitization strips it.
        token,
        workerPool: { active: 0, max: 3, queued: 0, attention: 0 },
      })
    );
    return;
  }

  if (req.method === 'POST' && url.pathname === '/v1/rpc') {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');

    if (body.method === 'runtime.handshake') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: {
            protocolVersion: '1.0',
            pluginName: 'argo-runtime',
            dshVersion,
            hostProfile: 'node',
            runtimeMode,
            latestSeq: seq,
          },
        })
      );
      return;
    }

    if (body.method === 'pool.echo') {
      emitEvent('pool_update', { echoed: body.params?.value ?? null, secretLeakAttempt: `Bearer ${token}` });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: { echoed: body.params?.value ?? null, apiKey: 'sk-should-be-stripped' },
        })
      );
      return;
    }

    if (body.method === 'pool.slow') {
      // Delayed response used to prove results from a detached node are discarded after a switch.
      setTimeout(() => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { slow: true, dshVersion } }));
      }, slowResponseMs);
      return;
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        jsonrpc: '2.0',
        id: body.id,
        error: { code: -32601, message: `Method not found: ${body.method}` },
      })
    );
    return;
  }

  if (req.method === 'GET' && url.pathname === '/v1/rpc/events') {
    const fromSeq = Number(url.searchParams.get('fromSeq') || '0');
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });

    for (const ev of eventHistory) {
      if (ev.seq > fromSeq) {
        res.write(`id: ${ev.seq}\ndata: ${JSON.stringify({ jsonrpc: '2.0', method: 'argo.event', params: ev })}\n\n`);
      }
    }
    clients.add(res);
    req.on('close', () => {
      clients.delete(res);
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not Found' }));
});

server.listen(port, host, () => {
  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  emitEvent('status', { state: 'ready', pid: process.pid });
  const handshake = {
    type: 'argo-runtime-ready',
    protocolVersion: '1.0',
    hostProfile: 'node',
    host,
    port: actualPort,
    token,
    dshVersion,
    runtimeMode,
    permissionMode: runtimeMode === 'readonly' ? 'read-only' : 'workspace-write',
  };
  process.stdout.write(JSON.stringify(handshake) + '\n');
});

function shutdown() {
  clearInterval(heartbeat);
  for (const res of clients) {
    try {
      res.end();
    } catch {
      // Ignore.
    }
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 200).unref();
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
