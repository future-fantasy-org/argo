import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { DesktopBridgeError } from '../dist/shared/bridge.js';
import { DesktopCredentialStore, maskSecretHint } from '../dist/main/credentialStore.js';

function createMockSafeStorage(options = {}) {
  let available = options.available ?? true;
  let failDecrypt = options.failDecrypt ?? false;
  const prefix = 'ENC_V1:';
  return {
    setAvailable(val) {
      available = val;
    },
    setFailDecrypt(val) {
      failDecrypt = val;
    },
    isEncryptionAvailable() {
      return available;
    },
    getSelectedStorageBackend() {
      return options.backend ?? 'mock-keychain';
    },
    encryptString(plainText) {
      return Buffer.from(prefix + Buffer.from(plainText, 'utf8').toString('hex'), 'utf8');
    },
    decryptString(buf) {
      if (failDecrypt) {
        throw new Error('OS keystore locked');
      }
      const text = buf.toString('utf8');
      if (!text.startsWith(prefix)) {
        throw new Error('Corrupt ciphertext');
      }
      return Buffer.from(text.slice(prefix.length), 'hex').toString('utf8');
    },
  };
}

test('DesktopCredentialStore encrypts at rest, returns only masked views, and decrypts only in main process', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-cred-test-'));
  try {
    const safeStorage = createMockSafeStorage({ backend: 'keychain' });
    const store = new DesktopCredentialStore({ dataDir, safeStorage, platform: 'darwin' });

    const dummySecret = 'sk-test-synthetic-key-9876543210';
    const status = store.setSecret('byok.apiKey', dummySecret);

    assert.equal(status.slot, 'byok.apiKey');
    assert.equal(status.configured, true);
    assert.equal(status.available, true);
    assert.equal(status.requiresReauth, false);
    assert.equal(status.hint, maskSecretHint(dummySecret));
    assert.equal(status.hint, '••••3210');
    assert.equal(JSON.stringify(status).includes(dummySecret), false);

    // Raw file on disk must never contain plaintext secret.
    const rawFile = fs.readFileSync(store.getFilePath(), 'utf8');
    assert.equal(rawFile.includes(dummySecret), false);

    if (process.platform !== 'win32') {
      const mode = fs.statSync(store.getFilePath()).mode & 0o777;
      assert.equal(mode, 0o600);
    }

    // Main-process-only resolution decrypts cleanly.
    const resolved = store.resolveSecretForRuntime('byok.apiKey');
    assert.equal(resolved.ok, true);
    if (resolved.ok) {
      assert.equal(resolved.secret, dummySecret);
    }

    // List & delete work cleanly.
    const list = store.listStatuses();
    assert.equal(list.length, 5);
    assert.equal(JSON.stringify(list).includes(dummySecret), false);

    const afterDelete = store.deleteSecret('byok.apiKey');
    assert.equal(afterDelete.configured, false);
    assert.equal(afterDelete.hint, null);
    assert.equal(store.resolveSecretForRuntime('byok.apiKey').ok, false);
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('DesktopCredentialStore refuses plaintext fallback when unavailable and flags requiresReauth on decrypt failure', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-cred-unavail-'));
  try {
    const safeStorage = createMockSafeStorage({ available: true, backend: 'dpapi' });
    const store = new DesktopCredentialStore({ dataDir, safeStorage, platform: 'win32' });

    // Reject disallowed slot and empty value.
    assert.throws(
      () => store.setSecret('arbitrary.slot', 'dummy-value-12345'),
      (err) => err instanceof DesktopBridgeError && err.code === 'INVALID_PARAMS'
    );
    assert.throws(
      () => store.setSecret('byok.apiKey', '   '),
      (err) => err instanceof DesktopBridgeError && err.code === 'INVALID_PARAMS'
    );

    store.setSecret('provider.deepseek', 'sk-dummy-deepseek-000111222');

    // Simulate Keychain/DPAPI decryption failure (e.g., locked keystore or machine change).
    safeStorage.setFailDecrypt(true);
    const failedStatus = store.getStatus('provider.deepseek');
    assert.equal(failedStatus.configured, true);
    assert.equal(failedStatus.requiresReauth, true);
    assert.equal(failedStatus.reason, 'DECRYPT_FAILED');

    const failedResolve = store.resolveSecretForRuntime('provider.deepseek');
    assert.equal(failedResolve.ok, false);
    if (!failedResolve.ok) {
      assert.equal(failedResolve.requiresReauth, true);
      assert.equal(failedResolve.reason, 'DECRYPT_FAILED');
    }

    // Simulate OS encryption unavailable -> write MUST fail (zero plaintext fallback).
    safeStorage.setAvailable(false);
    assert.throws(
      () => store.setSecret('byok.apiKey', 'sk-dummy-no-plaintext-fallback'),
      (err) => err instanceof DesktopBridgeError && err.code === 'INTERNAL_ERROR'
    );

    const unavailStatus = store.getStatus('provider.deepseek');
    assert.equal(unavailStatus.configured, true);
    assert.equal(unavailStatus.available, false);
    assert.equal(unavailStatus.requiresReauth, true);
    assert.equal(unavailStatus.reason, 'CREDENTIAL_STORAGE_UNAVAILABLE');
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
