import { randomBytes } from 'node:crypto';

const baseUrl = 'http://127.0.0.1:4310';
/** Upper bound on waiting for the gateway to answer a handshake after the container starts. */
const READY_TIMEOUT_MS = 120_000;
const REQUEST_TIMEOUT_MS = 10_000;
const SSE_TIMEOUT_MS = 15_000;
const token = process.env.ARGO_RUNTIME_TOKEN ?? '';
if (!token) throw new Error('ARGO_RUNTIME_TOKEN is required');
const wrongToken = randomBytes(24).toString('base64url');
const secrets = [token, wrongToken];
const redact = (text) => secrets.reduce((out, secret) => out.split(secret).join('[REDACTED]'), String(text));
const log = (line) => process.stdout.write(`${redact(line)}\n`);
const preview = (text) => redact(text).replace(/\s+/g, ' ').slice(0, 200);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The only place a credential could leak is a response body; every body passes through here. */
function assertNoSecrets(text, where) {
  for (const secret of secrets) {
    if (text.includes(secret)) throw new Error(`${where} exposed a credential`);
  }
}

function describe(err) {
  const cause = err?.cause?.code ?? err?.cause?.message;
  return cause ? `${err.message} (${cause})` : err.message;
}

/** A readiness probe may only give up on a 401: the token itself is wrong and waiting cannot fix that. */
class FatalError extends Error {}

let passed = 0;
async function step(name, run) {
  const started = Date.now();
  try {
    const value = await run();
    passed += 1;
    log(`PASS ${name} (${Date.now() - started}ms)`);
    return value;
  } catch (err) {
    log(`FAIL ${name}: ${describe(err)}`);
    throw err;
  }
}

async function request(pathname, { bearer, method = 'GET', body, signal } = {}) {
  const headers = {};
  if (bearer !== undefined) headers.authorization = `Bearer ${bearer}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  return fetch(baseUrl + pathname, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error',
    signal: signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
}

async function readBody(response, where) {
  const text = await response.text();
  assertNoSecrets(text, where);
  return text;
}

let nextId = 0;
/** One authenticated JSON-RPC call; an HTTP or JSON-RPC error becomes a thrown Error. */
async function rpc(method, params = {}, { bearer = token, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  const id = ++nextId;
  const response = await request('/v1/rpc', {
    bearer,
    method: 'POST',
    body: { jsonrpc: '2.0', id, method, params },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await readBody(response, `${method} response`);
  let envelope;
  try {
    envelope = response.ok ? JSON.parse(text) : undefined;
  } catch {
    envelope = undefined;
  }
  if (!envelope || envelope.jsonrpc !== '2.0' || envelope.id !== id) {
    throw new Error(`${method} answered HTTP ${response.status}: ${preview(text)}`);
  }
  if (envelope.error) throw new Error(`${method} failed (${envelope.error.code}): ${envelope.error.message}`);
  return envelope.result;
}

const HANDSHAKE = { method: 'POST', body: { jsonrpc: '2.0', id: 'anon', method: 'runtime.handshake', params: {} } };
/** A body that must never be applied: the wrong token offered as if it was a model key. */
const CONFIG_WRITE = { method: 'PUT', body: { baseUrl: 'http://127.0.0.1:9/v1', apiKey: wrongToken } };

async function expectRejected(label, pathname, options) {
  const response = await request(pathname, options);
  const text = await readBody(response, label);
  if (response.status !== 401) {
    throw new Error(`${label}: expected HTTP 401, got ${response.status} ${preview(text)}`);
  }
}

async function checkRejections() {
  await step('anonymous requests are rejected on RPC, SSE, health and config', async () => {
    await expectRejected('anonymous RPC', '/v1/rpc', HANDSHAKE);
    await expectRejected('anonymous SSE', '/v1/rpc/events?fromSeq=0', {});
    await expectRejected('anonymous health', '/v1/health', {});
    await expectRejected('anonymous config write', '/v1/config', CONFIG_WRITE);
  });
  await step('wrong credentials are rejected on RPC, SSE, health and config', async () => {
    await expectRejected('wrong bearer on RPC', '/v1/rpc', { ...HANDSHAKE, bearer: wrongToken });
    await expectRejected('wrong bearer on SSE', '/v1/rpc/events?fromSeq=0', { bearer: wrongToken });
    await expectRejected('wrong query token on SSE', `/v1/rpc/events?fromSeq=0&token=${encodeURIComponent(wrongToken)}`, {});
    await expectRejected('wrong bearer on health', '/v1/health', { bearer: wrongToken });
    await expectRejected('wrong bearer on config write', '/v1/config', { ...CONFIG_WRITE, bearer: wrongToken });
  });
}

/** `{ seq, event }` of one SSE frame; frames without data (keep-alives) are skipped. */
function parseFrame(raw) {
  let seq;
  let data = '';
  for (const line of raw.split('\n')) {
    if (line.startsWith('id:')) seq = Number(line.slice(3).trim());
    else if (line.startsWith('data:')) data += line.slice(5).trim();
  }
  if (!data) return undefined;
  const envelope = JSON.parse(data);
  if (envelope.jsonrpc !== '2.0' || envelope.method !== 'argo.event' || envelope.params?.seq !== seq) {
    throw new Error(`unexpected SSE frame: ${preview(raw)}`);
  }
  return { seq, event: envelope.params };
}

/**
 * Streams the authenticated SSE route and collects frames until `until(frame)` returns true. `afterOpen`
 * runs once the event-stream response arrived, so a caller can provoke the event it expects to read.
 */
async function readSse(pathname, until, afterOpen) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, SSE_TIMEOUT_MS);
  const frames = [];
  try {
    const response = await request(pathname, { bearer: token, signal: controller.signal });
    const contentType = response.headers.get('content-type') ?? '';
    if (!response.ok || !/^text\/event-stream/i.test(contentType)) {
      const text = await readBody(response, pathname);
      throw new Error(`expected a 200 text/event-stream from ${pathname}, got HTTP ${response.status} ${preview(text)}`);
    }
    await afterOpen?.();
    let buffer = '';
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      buffer = (buffer + chunk).replace(/\r\n/g, '\n');
      for (let end = buffer.indexOf('\n\n'); end >= 0; end = buffer.indexOf('\n\n')) {
        const raw = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        assertNoSecrets(raw, `${pathname} frame`);
        const frame = parseFrame(raw);
        if (frame) {
          frames.push(frame);
          if (until(frame)) return frames;
        }
      }
    }
  } catch (err) {
    if (!timedOut) throw err;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
  if (timedOut) {
    throw new Error(`${pathname} delivered ${frames.length} frame(s) before the ${SSE_TIMEOUT_MS / 1000}s timeout`);
  }
  return frames;
}

// ---------------------------------------------------------------------------
/** Poll the handshake until the gateway answers; a 401 fails at once because the token is wrong. */
async function waitUntilReady() {
  const started = Date.now();
  let last = 'no answer';
  for (let attempt = 1; ; attempt++) {
    if (Date.now() - started > READY_TIMEOUT_MS) {
      throw new Error(`gateway at ${baseUrl} did not answer a handshake within ${READY_TIMEOUT_MS / 1000}s (last: ${last})`);
    }
    try {
      const response = await request('/v1/rpc', {
        bearer: token,
        method: 'POST',
        body: HANDSHAKE.body,
        signal: AbortSignal.timeout(3_000),
      });
      if (response.status === 401) throw new FatalError(`gateway at ${baseUrl} rejected ARGO_RUNTIME_TOKEN (HTTP 401)`);
      if (response.ok) {
        const text = await readBody(response, 'handshake');
        if (JSON.parse(text).result?.hostProfile === 'node') {
          log(`gateway ${baseUrl} ready after ${((Date.now() - started) / 1000).toFixed(1)}s`);
          return;
        }
        last = 'unexpected handshake';
      } else {
        last = `HTTP ${response.status}`;
        await response.body?.cancel();
      }
    } catch (err) {
      if (err instanceof FatalError) throw err;
      last = err?.cause?.code ?? err.name;
    }
    if (attempt % 15 === 0) log(`  still waiting for ${baseUrl} (last: ${last})`);
    await sleep(1_000);
  }
}


export async function getHealth() {
  const response = await request('/v1/health', { bearer: token });
  const text = await readBody(response, 'GET /v1/health');
  if (!response.ok) throw new Error(`GET /v1/health HTTP ${response.status}`);
  return JSON.parse(text);
}

export { assertNoSecrets, checkRejections, describe, log, passed, preview, readSse, rpc, step, waitUntilReady };
