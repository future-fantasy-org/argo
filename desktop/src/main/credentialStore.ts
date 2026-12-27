import fs from 'node:fs';
import path from 'node:path';
import { DesktopBridgeError } from '../shared/bridge.js';
import { validateNodeId } from './security.js';

export const ALLOWED_CREDENTIAL_SLOTS = [
  'byok.apiKey',
  'provider.deepseek',
  'provider.openai',
  'provider.anthropic',
  'provider.custom',
] as const;

export type FixedCredentialSlot = (typeof ALLOWED_CREDENTIAL_SLOTS)[number];

/** Remote node bearer tokens live in their own `node.<id>` slot so they never mix with model keys. */
export type NodeCredentialSlot = `node.${string}`;

export type CredentialSlot = FixedCredentialSlot | NodeCredentialSlot;

const ALLOWED_SLOT_SET = new Set<string>(ALLOWED_CREDENTIAL_SLOTS);
const NODE_SLOT_PATTERN = /^node\.[a-z0-9][a-z0-9_-]{0,63}$/;
const MAX_SECRET_LENGTH = 4096;

export interface SafeStorageAdapter {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
  getSelectedStorageBackend?(): string;
}

export interface CredentialStatusView {
  slot: CredentialSlot;
  configured: boolean;
  available: boolean;
  requiresReauth: boolean;
  hint: string | null;
  updatedAt: string | null;
  backend: string;
  reason: string | null;
}

export type ResolveSecretResult =
  | { ok: true; secret: string }
  | { ok: false; requiresReauth: boolean; reason: 'NOT_CONFIGURED' | 'CREDENTIAL_STORAGE_UNAVAILABLE' | 'DECRYPT_FAILED' };

interface StoredCredentialEntry {
  ciphertextBase64: string;
  hint: string;
  updatedAt: string;
}

interface CredentialStoreFile {
  version: 1;
  backend: string;
  updatedAt: string;
  entries: Partial<Record<CredentialSlot, StoredCredentialEntry>>;
}

export interface DesktopCredentialStoreOptions {
  dataDir: string;
  safeStorage: SafeStorageAdapter;
  platform?: NodeJS.Platform;
  fileName?: string;
}

export function validateCredentialSlot(raw: unknown): CredentialSlot {
  if (typeof raw !== 'string' || (!ALLOWED_SLOT_SET.has(raw) && !NODE_SLOT_PATTERN.test(raw))) {
    throw new DesktopBridgeError('INVALID_PARAMS', 'Invalid or disallowed credential slot');
  }
  return raw as CredentialSlot;
}

export function nodeCredentialSlot(nodeId: string): NodeCredentialSlot {
  return `node.${validateNodeId(nodeId)}`;
}

/** Node tokens are managed exclusively through the remote-node path, never the generic credential IPC. */
export function isNodeCredentialSlot(raw: unknown): boolean {
  return typeof raw === 'string' && NODE_SLOT_PATTERN.test(raw);
}

export function maskSecretHint(secret: string): string {
  const trimmed = secret.trim();
  if (trimmed.length >= 12) {
    return `••••${trimmed.slice(-4)}`;
  }
  return '••••';
}

function defaultBackendLabel(platform: NodeJS.Platform, adapter: SafeStorageAdapter): string {
  try {
    const reported = adapter.getSelectedStorageBackend?.();
    if (reported && reported.trim()) return reported.trim();
  } catch {
    // Ignore backend probe errors and fall back to platform label.
  }
  if (platform === 'darwin') return 'keychain';
  if (platform === 'win32') return 'dpapi';
  return 'libsecret';
}

/**
 * OS-backed encrypted credential store using Electron's safeStorage (macOS Keychain / Windows DPAPI).
 * Never persists plaintext secrets to disk and never returns plaintext secrets to renderer views.
 */
export class DesktopCredentialStore {
  private readonly filePath: string;
  private readonly safeStorage: SafeStorageAdapter;
  private readonly platform: NodeJS.Platform;

  constructor(options: DesktopCredentialStoreOptions) {
    this.filePath = path.join(options.dataDir, options.fileName ?? 'credentials.enc.json');
    this.safeStorage = options.safeStorage;
    this.platform = options.platform ?? process.platform;
  }

  getFilePath(): string {
    return this.filePath;
  }

  isAvailable(): boolean {
    try {
      return Boolean(this.safeStorage.isEncryptionAvailable());
    } catch {
      return false;
    }
  }

  getBackend(): string {
    return defaultBackendLabel(this.platform, this.safeStorage);
  }

  setSecret(rawSlot: unknown, rawSecret: unknown): CredentialStatusView {
    const slot = validateCredentialSlot(rawSlot);
    if (typeof rawSecret !== 'string') {
      throw new DesktopBridgeError('INVALID_PARAMS', 'Credential value must be a string');
    }
    const secret = rawSecret.trim();
    if (!secret || secret.length > MAX_SECRET_LENGTH) {
      throw new DesktopBridgeError(
        'INVALID_PARAMS',
        `Credential value must be non-empty and at most ${MAX_SECRET_LENGTH} characters`
      );
    }

    if (!this.isAvailable()) {
      throw new DesktopBridgeError(
        'INTERNAL_ERROR',
        'System credential storage is unavailable; plaintext fallback is disabled'
      );
    }

    let encrypted: Buffer;
    try {
      encrypted = this.safeStorage.encryptString(secret);
    } catch {
      throw new DesktopBridgeError('INTERNAL_ERROR', 'Failed to encrypt credential with system keystore');
    }

    const now = new Date().toISOString();
    const store = this.readStoreFile();
    store.backend = this.getBackend();
    store.updatedAt = now;
    store.entries[slot] = {
      ciphertextBase64: encrypted.toString('base64'),
      hint: maskSecretHint(secret),
      updatedAt: now,
    };
    this.writeStoreFile(store);

    return {
      slot,
      configured: true,
      available: true,
      requiresReauth: false,
      hint: store.entries[slot]!.hint,
      updatedAt: now,
      backend: store.backend,
      reason: null,
    };
  }

  deleteSecret(rawSlot: unknown): CredentialStatusView {
    const slot = validateCredentialSlot(rawSlot);
    const store = this.readStoreFile();
    if (store.entries[slot]) {
      delete store.entries[slot];
      store.updatedAt = new Date().toISOString();
      this.writeStoreFile(store);
    }

    return {
      slot,
      configured: false,
      available: this.isAvailable(),
      requiresReauth: false,
      hint: null,
      updatedAt: null,
      backend: this.getBackend(),
      reason: null,
    };
  }

  getStatus(rawSlot: unknown): CredentialStatusView {
    const slot = validateCredentialSlot(rawSlot);
    const store = this.readStoreFile();
    const entry = store.entries[slot];
    const available = this.isAvailable();
    const backend = this.getBackend();

    if (!entry) {
      return {
        slot,
        configured: false,
        available,
        requiresReauth: false,
        hint: null,
        updatedAt: null,
        backend,
        reason: available ? null : 'CREDENTIAL_STORAGE_UNAVAILABLE',
      };
    }

    if (!available) {
      return {
        slot,
        configured: true,
        available: false,
        requiresReauth: true,
        hint: entry.hint,
        updatedAt: entry.updatedAt,
        backend,
        reason: 'CREDENTIAL_STORAGE_UNAVAILABLE',
      };
    }

    const probe = this.resolveSecretForRuntime(slot);
    if (!probe.ok) {
      return {
        slot,
        configured: true,
        available: true,
        requiresReauth: probe.requiresReauth,
        hint: entry.hint,
        updatedAt: entry.updatedAt,
        backend,
        reason: probe.reason,
      };
    }

    return {
      slot,
      configured: true,
      available: true,
      requiresReauth: false,
      hint: entry.hint,
      updatedAt: entry.updatedAt,
      backend,
      reason: null,
    };
  }

  listStatuses(): CredentialStatusView[] {
    return ALLOWED_CREDENTIAL_SLOTS.map((slot) => this.getStatus(slot));
  }

  /**
   * Main-process-only decryption for runtime hydration.
   * NEVER expose this method over IPC to any renderer.
   */
  resolveSecretForRuntime(slot: CredentialSlot): ResolveSecretResult {
    const store = this.readStoreFile();
    const entry = store.entries[slot];
    if (!entry) {
      return { ok: false, requiresReauth: false, reason: 'NOT_CONFIGURED' };
    }
    if (!this.isAvailable()) {
      return { ok: false, requiresReauth: true, reason: 'CREDENTIAL_STORAGE_UNAVAILABLE' };
    }
    try {
      const buf = Buffer.from(entry.ciphertextBase64, 'base64');
      if (buf.length === 0) {
        return { ok: false, requiresReauth: true, reason: 'DECRYPT_FAILED' };
      }
      const decrypted = this.safeStorage.decryptString(buf);
      if (!decrypted) {
        return { ok: false, requiresReauth: true, reason: 'DECRYPT_FAILED' };
      }
      return { ok: true, secret: decrypted };
    } catch {
      return { ok: false, requiresReauth: true, reason: 'DECRYPT_FAILED' };
    }
  }

  private readStoreFile(): CredentialStoreFile {
    const fallback: CredentialStoreFile = {
      version: 1,
      backend: this.getBackend(),
      updatedAt: new Date(0).toISOString(),
      entries: {},
    };
    if (!fs.existsSync(this.filePath)) {
      return fallback;
    }
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<CredentialStoreFile>;
      if (parsed.version !== 1 || !parsed.entries || typeof parsed.entries !== 'object') {
        return fallback;
      }
      return {
        version: 1,
        backend: typeof parsed.backend === 'string' ? parsed.backend : fallback.backend,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : fallback.updatedAt,
        entries: parsed.entries,
      };
    } catch {
      return fallback;
    }
  }

  private writeStoreFile(store: CredentialStoreFile): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${this.filePath}.tmp.${process.pid}.${Date.now()}`;
    const payload = JSON.stringify(store, null, 2) + '\n';
    fs.writeFileSync(tmpPath, payload, { encoding: 'utf8', mode: 0o600 });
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
