import type { ChildProcess } from 'node:child_process';

export interface DesktopKeychain {
  setSecret(slot: 'byok.apiKey', value: string): unknown;
  deleteSecret(slot: 'byok.apiKey'): unknown;
  resolveSecretForRuntime(slot: 'byok.apiKey'): { ok: true; secret: string } | { ok: false };
}

// The launcher has one private IPC pipe, separate from renderer IPC and stdout.
export function attachSecretChannel(child: ChildProcess, store: DesktopKeychain) {
  child.on('message', (request: unknown) => {
    if (!request || typeof request !== 'object' || !('type' in request) || request.type !== 'argo-secret') return;
    if (!('id' in request) || typeof request.id !== 'string' || !('op' in request)) return;
    const reply = (ok: boolean, value?: string) => {
      if (child.connected) child.send({ type: 'argo-secret-reply', id: request.id, ok, value }, () => {});
    };
    try {
      switch (request.op) {
        case 'get': {
          const result = store.resolveSecretForRuntime('byok.apiKey');
          // An unavailable keychain leaves the workbench usable for reauthorization.
          return reply(true, result.ok ? result.secret : undefined);
        }
        case 'set':
          if (!('value' in request) || typeof request.value !== 'string') return reply(false);
          store.setSecret('byok.apiKey', request.value);
          return reply(true);
        case 'delete':
          store.deleteSecret('byok.apiKey');
          return reply(true);
        default:
          return reply(false);
      }
    } catch {
      reply(false);
    }
  });
}
