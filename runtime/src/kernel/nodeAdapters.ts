/**
 * Node 24 host adapters for `ArgoProviderConfigStore` (`kv` JSON file + `0o600` secret file).
 */
import fs from 'node:fs';
import path from 'node:path';
import type { HostKvAdapter, HostSecretAdapter } from '../protocol.js';

export function createNodeKvAdapter(dataDir: string): HostKvAdapter {
  const filePath = path.join(dataDir, 'argo-kv.json');
  fs.mkdirSync(dataDir, { recursive: true });

  const readAll = (): Record<string, string> => {
    try {
      if (!fs.existsSync(filePath)) return {};
      return JSON.parse(fs.readFileSync(filePath, 'utf8')) as Record<string, string>;
    } catch {
      return {};
    }
  };

  const writeAll = (data: Record<string, string>): void => {
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, filePath);
  };

  return {
    async get(key) {
      return readAll()[key];
    },
    async set(key, value) {
      const all = readAll();
      all[key] = value;
      writeAll(all);
    },
    async delete(key) {
      const all = readAll();
      delete all[key];
      writeAll(all);
    },
  };
}

export function createNodeSecretAdapter(dataDir: string): HostSecretAdapter {
  const filePath = path.join(dataDir, 'argo-secrets.json');
  fs.mkdirSync(dataDir, { recursive: true });

  const readAll = (): Record<string, string> => {
    try {
      if (!fs.existsSync(filePath)) return {};
      return JSON.parse(fs.readFileSync(filePath, 'utf8')) as Record<string, string>;
    } catch {
      return {};
    }
  };

  const writeAll = (data: Record<string, string>): void => {
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, filePath);
    try {
      fs.chmodSync(filePath, 0o600);
    } catch {
      // Windows ACLs handle user-local directory isolation
    }
  };

  return {
    async getSecret(key) {
      return readAll()[key];
    },
    async setSecret(key, value) {
      const all = readAll();
      all[key] = value;
      writeAll(all);
    },
    async deleteSecret(key) {
      const all = readAll();
      delete all[key];
      writeAll(all);
    },
  };
}
