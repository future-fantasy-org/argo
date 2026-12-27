import { randomUUID } from 'node:crypto';
import type { HostSecretAdapter } from '../protocol.js';

// Only the Electron parent owns the OS keychain. Never persist a fallback copy.
export function desktopSecrets(): HostSecretAdapter {
  async function request(key: string, op: 'get' | 'set' | 'delete', value?: string) {
    if (key !== 'argo.llm.api_key' || !process.connected || !process.send) {
      throw new Error('Desktop credential channel unavailable');
    }
    const id = randomUUID();
    return new Promise<string | undefined>((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timeout);
        process.off('message', receive);
        process.off('disconnect', fail);
      };
      const fail = () => {
        cleanup();
        reject(new Error('Desktop credential store unavailable'));
      };
      const receive = (reply: unknown) => {
        if (!reply || typeof reply !== 'object' || !('id' in reply) || reply.id !== id) return;
        if (!('type' in reply) || reply.type !== 'argo-secret-reply') return;
        if (!('ok' in reply) || reply.ok !== true) return fail();
        cleanup();
        resolve('value' in reply && typeof reply.value === 'string' ? reply.value : undefined);
      };
      const timeout = setTimeout(fail, 15_000);
      process.on('message', receive);
      process.once('disconnect', fail);
      process.send!({ type: 'argo-secret', id, op, value }, (error: Error | null) => {
        if (error) fail();
      });
    });
  }

  return {
    getSecret: key => request(key, 'get'),
    async setSecret(key, value) { await request(key, 'set', value); },
    async deleteSecret(key) { await request(key, 'delete'); },
  };
}
