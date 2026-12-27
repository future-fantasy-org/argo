import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  ARGO_DESKTOP_RENDERER_ORIGIN,
  DesktopBridgeError,
  IPC_CHANNELS,
  redactSecretText,
  sanitizeForRenderer,
} from '../dist/shared/bridge.js';
import {
  authorizeIpcSender,
  buildContentSecurityPolicy,
  createSecureWebPreferences,
  parseLoopbackDevOrigin,
  resolveLocalAssetPath,
  validateCompatRequest,
  validateNavigationUrl,
  validateRemoteNodeUrl,
  validateRpcMethodAndParams,
  validateSubscribeOptions,
  validateSubscriptionId,
} from '../dist/main/security.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(__dirname, '..');

test('createSecureWebPreferences enforces isolation, sandbox, and disables nodeIntegration', () => {
  const prefs = createSecureWebPreferences('/abs/preload.cjs');
  assert.equal(prefs.contextIsolation, true);
  assert.equal(prefs.sandbox, true);
  assert.equal(prefs.nodeIntegration, false);
  assert.equal(prefs.nodeIntegrationInWorker, false);
  assert.equal(prefs.nodeIntegrationInSubFrames, false);
  assert.equal(prefs.webSecurity, true);
  assert.equal(prefs.webviewTag, false);
  assert.equal(prefs.allowRunningInsecureContent, false);
});

test('authorizeIpcSender allows trusted main frame and rejects forged callers, subframes, and untrusted origins', () => {
  const trusted = new Set([101]);
  const mainFrame = { url: `${ARGO_DESKTOP_RENDERER_ORIGIN}/index.html` };

  // Trusted window + mainFrame + trusted origin succeeds.
  assert.doesNotThrow(() => {
    authorizeIpcSender({ sender: { id: 101, mainFrame }, senderFrame: mainFrame }, trusted);
  });

  // Forged / unregistered window ID is rejected.
  assert.throws(
    () => authorizeIpcSender({ sender: { id: 999, mainFrame }, senderFrame: mainFrame }, trusted),
    (err) => err instanceof DesktopBridgeError && err.code === 'UNAUTHORIZED_CALLER'
  );

  // Subframe / iframe (e.g., isolated artifact HTML preview) is rejected even inside a trusted window.
  const iframe = { url: `${ARGO_DESKTOP_RENDERER_ORIGIN}/preview.html` };
  assert.throws(
    () => authorizeIpcSender({ sender: { id: 101, mainFrame }, senderFrame: iframe }, trusted),
    (err) => err instanceof DesktopBridgeError && err.code === 'UNAUTHORIZED_CALLER'
  );

  // Untrusted origin is rejected.
  const evilFrame = { url: 'https://evil.example/phish.html' };
  assert.throws(
    () => authorizeIpcSender({ sender: { id: 101, mainFrame: evilFrame }, senderFrame: evilFrame }, trusted),
    (err) => err instanceof DesktopBridgeError && err.code === 'UNAUTHORIZED_CALLER'
  );

  // file:// origin is rejected.
  const fileFrame = { url: 'file:///etc/passwd' };
  assert.throws(
    () => authorizeIpcSender({ sender: { id: 101, mainFrame: fileFrame }, senderFrame: fileFrame }, trusted),
    (err) => err instanceof DesktopBridgeError && err.code === 'UNAUTHORIZED_CALLER'
  );
});

test('validateRpcMethodAndParams enforces namespace allowlist and rejects prototype pollution', () => {
  const ok = validateRpcMethodAndParams('runtime.handshake', { client: 'desktop' });
  assert.equal(ok.method, 'runtime.handshake');
  assert.deepEqual(ok.params, { client: 'desktop' });

  const ticketOk = validateRpcMethodAndParams('ticket.approve', { ticketId: 'T-1' });
  assert.equal(ticketOk.method, 'ticket.approve');

  for (const badMethod of ['shell.exec', 'fs.readFile', 'process.exit', 'runtime', 'runtime..bad', '../etc']) {
    assert.throws(
      () => validateRpcMethodAndParams(badMethod, {}),
      (err) => err instanceof DesktopBridgeError && err.code === 'METHOD_FORBIDDEN'
    );
  }

  const poisoned = JSON.parse('{"__proto__":{"polluted":true}}');
  assert.throws(
    () => validateRpcMethodAndParams('pool.list', poisoned),
    (err) => err instanceof DesktopBridgeError && err.code === 'INVALID_PARAMS'
  );

  assert.throws(
    () => validateRpcMethodAndParams('pool.list', ['not-an-object']),
    (err) => err instanceof DesktopBridgeError && err.code === 'INVALID_PARAMS'
  );
});

test('validateCompatRequest allows only transitional workbench routes and rejects arbitrary paths or secrets', () => {
  const okOverview = validateCompatRequest('GET', '/v1/superagent/overview?spaceId=sp-1', undefined);
  assert.equal(okOverview.method, 'GET');
  assert.equal(okOverview.path, '/v1/superagent/overview?spaceId=sp-1');

  const okApprove = validateCompatRequest('POST', '/v1/superagent/tickets/T-123/approve', undefined);
  assert.equal(okApprove.path, '/v1/superagent/tickets/T-123/approve');

  const okGoal = validateCompatRequest('POST', '/v1/agent/goals', { title: 'Ship Electron' });
  assert.equal(okGoal.body?.title, 'Ship Electron');

  for (const badPath of [
    '/v1/sessions/s1/files/content?path=output/a.md',
    '/v1/config',
    '/v1/rpc',
    '/v1/superagent/overview?token=leaked',
    '/v1/superagent/../../etc/passwd',
    'https://evil.example/v1/superagent/overview',
    '/etc/passwd',
  ]) {
    assert.throws(
      () => validateCompatRequest('GET', badPath, undefined),
      (err) => err instanceof DesktopBridgeError && err.code === 'METHOD_FORBIDDEN'
    );
  }

  assert.throws(
    () => validateCompatRequest('TRACE', '/v1/superagent/overview', undefined),
    (err) => err instanceof DesktopBridgeError && err.code === 'METHOD_FORBIDDEN'
  );

  const poisonedBody = JSON.parse('{"__proto__":{"admin":true}}');
  assert.throws(
    () => validateCompatRequest('POST', '/v1/superagent/policy', poisonedBody),
    (err) => err instanceof DesktopBridgeError && err.code === 'INVALID_PARAMS'
  );
});

test('validateSubscribeOptions and validateSubscriptionId reject malformed inputs', () => {
  assert.deepEqual(validateSubscribeOptions(undefined), { fromSeq: 0 });
  assert.deepEqual(validateSubscribeOptions({ fromSeq: 42 }), { fromSeq: 42 });
  assert.throws(() => validateSubscribeOptions({ fromSeq: -1 }), DesktopBridgeError);
  assert.throws(() => validateSubscribeOptions({ fromSeq: 1.5 }), DesktopBridgeError);

  assert.equal(validateSubscriptionId('abcdef123456'), 'abcdef123456');
  assert.throws(() => validateSubscriptionId('short'), DesktopBridgeError);
  assert.throws(() => validateSubscriptionId('../bad/id'), DesktopBridgeError);
});

test('resolveLocalAssetPath prevents path traversal and rejects non-app URLs', () => {
  const distDir = path.resolve('/tmp/argo-web-dist');
  assert.equal(
    resolveLocalAssetPath(distDir, `${ARGO_DESKTOP_RENDERER_ORIGIN}/index.html`),
    path.join(distDir, 'index.html')
  );
  assert.equal(
    resolveLocalAssetPath(distDir, `${ARGO_DESKTOP_RENDERER_ORIGIN}/assets/app.js`),
    path.join(distDir, 'assets', 'app.js')
  );
  assert.equal(resolveLocalAssetPath(distDir, `${ARGO_DESKTOP_RENDERER_ORIGIN}/../../etc/passwd`), null);
  assert.equal(resolveLocalAssetPath(distDir, `${ARGO_DESKTOP_RENDERER_ORIGIN}/%2e%2e/%2e%2e/etc/passwd`), null);
  assert.equal(resolveLocalAssetPath(distDir, 'https://example.com/index.html'), null);
});

test('navigation guard, dev origin validation, and CSP enforce strict defaults', () => {
  assert.equal(validateNavigationUrl(`${ARGO_DESKTOP_RENDERER_ORIGIN}/index.html`), true);
  assert.equal(validateNavigationUrl('https://evil.example'), false);
  assert.equal(validateNavigationUrl('file:///Users/test/index.html'), false);

  assert.equal(parseLoopbackDevOrigin('http://127.0.0.1:5173/'), 'http://127.0.0.1:5173');
  assert.throws(() => parseLoopbackDevOrigin('https://example.com'), DesktopBridgeError);
  assert.throws(() => parseLoopbackDevOrigin('http://192.168.1.5:5173'), DesktopBridgeError);

  const prodCsp = buildContentSecurityPolicy();
  assert.match(prodCsp, /connect-src 'none'/);
  assert.match(prodCsp, /frame-src 'self'/);
  assert.doesNotMatch(prodCsp, /frame-src[^;]*(?:https?:|\*)/);
  assert.match(prodCsp, /object-src 'none'/);
});

test('sanitizeForRenderer and redactSecretText never leak tokens or API keys', () => {
  const secret = 'tok_super_secret_runtime_value_123456';
  const input = {
    ok: true,
    token: secret,
    nested: {
      apiKey: 'sk-live-secret-999999',
      message: `Authorization: Bearer ${secret} failed for ?token=${secret}`,
    },
  };
  const sanitized = sanitizeForRenderer(input, [secret]);
  const serialized = JSON.stringify(sanitized);

  assert.equal(serialized.includes(secret), false);
  assert.equal(serialized.includes('sk-live-secret-999999'), false);
  assert.equal('token' in sanitized, false);
  assert.equal('apiKey' in sanitized.nested, false);
  assert.match(redactSecretText(`Bearer ${secret}`, [secret]), /Bearer \[REDACTED\]/);
});

test('preload bundle keeps channel names aligned and has zero local runtime require() calls', () => {
  const preloadBuilt = fs.readFileSync(path.join(desktopRoot, 'dist', 'preload', 'index.cjs'), 'utf8');
  for (const channel of Object.values(IPC_CHANNELS)) {
    assert.ok(preloadBuilt.includes(channel), `Missing channel ${channel} in built preload`);
  }
  // Ensure sandboxed preload only requires "electron" at runtime.
  const requires = [...preloadBuilt.matchAll(/require\((['"])([^'"]+)\1\)/g)].map((m) => m[2]);
  assert.deepEqual(requires, ['electron']);
});

test('remote gateways require HTTPS outside loopback, including lookalike hostnames', () => {
  for (const host of ['localhost', '127.0.1.2', '[::1]']) {
    const gateway = `http://${host}:4310/argo`;
    assert.equal(validateRemoteNodeUrl(gateway), gateway);
  }
  for (const host of ['127.example.invalid', '127.0.0.1.example.invalid', 'localhost.example.invalid']) {
    assert.throws(() => validateRemoteNodeUrl(`http://${host}`), { code: 'INVALID_PARAMS' });
  }
  assert.equal(validateRemoteNodeUrl('https://node.example.invalid/argo/'), 'https://node.example.invalid/argo');
});
