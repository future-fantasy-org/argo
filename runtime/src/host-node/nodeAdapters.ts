/**
 * Node 24 host adapters for `ArgoProviderConfigStore`: the `kv` table of the single SQLite database
 * for non-secret settings, and a `0o600` secret file for credential material (never the database).
 */
import fs from 'node:fs';
import path from 'node:path';
import type { HostKvAdapter, HostSecretAdapter } from '../protocol.js';
import { openArgoDatabase } from '../store/sqliteDatabase.js';

export function createNodeKvAdapter(dataDir: string): HostKvAdapter {
  const db = openArgoDatabase(dataDir);

  return {
    async get(key) {
      const row = db.stmt('SELECT value FROM kv WHERE key = ?').get(key) as { value: string } | undefined;
      return row?.value;
    },
    async set(key, value) {
      db.stmt(
        'INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?) ' +
          'ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
      ).run(key, value, new Date().toISOString());
    },
    async delete(key) {
      db.stmt('DELETE FROM kv WHERE key = ?').run(key);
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
