/**
 * Node-host projection of run failures: classify once, then redact.
 *
 * Every credential this host has seen (stored key, env key, candidate keys from
 * "test connection") is registered here so an upstream error that echoes the key back
 * ("Incorrect API key provided: sk-…") can never reach `errorDetail`, run events,
 * activity records, or logs. Secrets stay in memory and are never logged.
 */

import { ARGO_RUN_ERROR_CODES, type ArgoRunErrorCode } from '../protocol.js';
import { classifyRunError, redactSecrets, type ClassifiedRunError } from '../kernel/runErrors.js';

export interface RunFailureDescriber {
  /** Registers a credential for redaction (ignored when shorter than 8 chars). */
  rememberSecret(key: string | undefined): void;
  /** Classifies a thrown error; `detail` is the credential-free outermost message. */
  describe(err: unknown): ClassifiedRunError;
  /** Re-classifies a finalized run payload, trusting only well-formed `errorCode` values. */
  describeFailedRun(payload: Record<string, unknown>, fallback: string): ClassifiedRunError;
}

export function createRunFailureDescriber(): RunFailureDescriber {
  const secrets = new Set<string>();

  const describe = (err: unknown): ClassifiedRunError => {
    const failure = classifyRunError(err);
    return { code: failure.code, detail: redactSecrets(failure.detail, secrets) };
  };

  return {
    rememberSecret(key) {
      const trimmed = (key ?? '').trim();
      if (trimmed.length >= 8) secrets.add(trimmed);
    },
    describe,
    describeFailedRun(payload, fallback) {
      const detail = typeof payload.error === 'string' && payload.error ? payload.error : fallback;
      const raw = payload.errorCode;
      const isKnownCode =
        typeof raw === 'string' &&
        Object.values(ARGO_RUN_ERROR_CODES).includes(raw as ArgoRunErrorCode);
      return isKnownCode ? { code: raw as ArgoRunErrorCode, detail } : describe(detail);
    },
  };
}
