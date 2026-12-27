/**
 * Run failure classification (`ARGO_RUN_ERROR_CODES`).
 *
 * Pure and host-agnostic: the node host and the embedded host project the same
 * `errorCode` for the same failure. Classification prefers machine facts over text —
 * DSH `LlmError.failure.code` / `HarnessError.code` and the HTTP `status` — because
 * upstream messages are often localized (e.g. "令牌已过期或验证不正确") and cannot be
 * matched client-side. Text heuristics are only a last resort for foreign errors.
 *
 * Zero Node.js imports — shared identically by `host-node` and `host-embedded`.
 */

import { ARGO_RUN_ERROR_CODES, type ArgoRunErrorCode } from '../protocol.js';

export interface ClassifiedRunError {
  code: ArgoRunErrorCode;
  /** Human-readable detail (outermost error message). Callers redact credentials before projecting it. */
  detail: string;
}

const DSH_CODE_TO_RUN_ERROR: Record<string, ArgoRunErrorCode> = {
  // credential missing / rejected
  MISSING_CREDENTIAL: 'MISSING_CREDENTIAL',
  NO_CREDENTIAL_STORE: 'MISSING_CREDENTIAL',
  ACCOUNT_SIGN_IN_REQUIRED: 'MISSING_CREDENTIAL',
  INVALID_CREDENTIAL: 'INVALID_CREDENTIAL',
  AUTH: 'INVALID_CREDENTIAL',
  ACCOUNT_TOKEN_INVALID: 'INVALID_CREDENTIAL',
  // quota / rate limit
  RATE_LIMIT: 'QUOTA_OR_RATE_LIMIT',
  QUOTA: 'QUOTA_OR_RATE_LIMIT',
  ACCOUNT_QUOTA: 'QUOTA_OR_RATE_LIMIT',
  // model / endpoint / request shape
  UNKNOWN_MODEL: 'MODEL_OR_CONFIG',
  MODEL_UNSUPPORTED: 'MODEL_OR_CONFIG',
  INVALID_CONFIG: 'MODEL_OR_CONFIG',
  INVALID_REQUEST: 'MODEL_OR_CONFIG',
  INVALID_ADAPTER: 'MODEL_OR_CONFIG',
  NO_ADAPTER: 'MODEL_OR_CONFIG',
  INVALID_CATALOG: 'MODEL_OR_CONFIG',
  INVALID_MODEL_INFO: 'MODEL_OR_CONFIG',
  INVALID_MODEL_CONTEXT: 'MODEL_OR_CONFIG',
  INVALID_MODEL_MAX_TOKENS: 'MODEL_OR_CONFIG',
  INVALID_MODEL_REASONING: 'MODEL_OR_CONFIG',
  UNSUPPORTED_OPTION: 'MODEL_OR_CONFIG',
  UNSUPPORTED_REASONING_EFFORT: 'MODEL_OR_CONFIG',
  CLIENT_UPGRADE_REQUIRED: 'MODEL_OR_CONFIG',
  REQUEST_HEADERS: 'MODEL_OR_CONFIG',
  // transport
  TRANSPORT: 'NETWORK_UNAVAILABLE',
  TIMEOUT: 'NETWORK_UNAVAILABLE',
  STREAM_CLOSED: 'NETWORK_UNAVAILABLE',
  // upstream
  SERVER: 'SERVER_ERROR',
};

const TEXT_SIGNALS: ReadonlyArray<readonly [RegExp, ArgoRunErrorCode]> = [
  [/no api key|api key is not configured|apikey is required|missing_credential/i, 'MISSING_CREDENTIAL'],
  [
    /invalid_credential|authentication_error|invalid[ _-]?(x-)?api[ _-]?key|incorrect api key|unauthori[sz]ed|invalid bearer/i,
    'INVALID_CREDENTIAL',
  ],
  [/rate.?limit|too many requests|insufficient.?quota|\bquota\b/i, 'QUOTA_OR_RATE_LIMIT'],
  [
    /unknown model|invalid model|model[^.\n]{0,40}(not found|does not exist)|invalid_request_error|模型不存在/i,
    'MODEL_OR_CONFIG',
  ],
  [
    /econnrefused|econnreset|enotfound|etimedout|epipe|fetch failed|network error|socket hang up|timed? ?out|transport failed/i,
    'NETWORK_UNAVAILABLE',
  ],
  [/http ?5\d\d|internal server error|bad gateway|service unavailable|gateway timeout|overloaded/i, 'SERVER_ERROR'],
];

function codeForStatus(status: number): ArgoRunErrorCode | undefined {
  if (status === 401 || status === 403) return 'INVALID_CREDENTIAL';
  if (status === 429) return 'QUOTA_OR_RATE_LIMIT';
  if (status === 400 || status === 404 || status === 405 || status === 422) return 'MODEL_OR_CONFIG';
  if (status >= 500) return 'SERVER_ERROR';
  return undefined;
}

interface ErrorFacts {
  codes: string[];
  statuses: number[];
  messages: string[];
}

/** Walks the error + its `cause` chain collecting machine codes, HTTP statuses, and messages. */
function collectFacts(err: unknown): ErrorFacts {
  const facts: ErrorFacts = { codes: [], statuses: [], messages: [] };
  const seen = new Set<unknown>();
  let cur: unknown = err;
  for (let depth = 0; cur !== null && cur !== undefined && depth < 8; depth++) {
    if (seen.has(cur)) break;
    seen.add(cur);
    if (typeof cur !== 'object') {
      facts.messages.push(String(cur));
      break;
    }
    const rec = cur as Record<string, unknown>;
    if (typeof rec.message === 'string' && rec.message) facts.messages.push(rec.message);
    if (rec.failure && typeof rec.failure === 'object') {
      const failure = rec.failure as Record<string, unknown>;
      if (typeof failure.code === 'string') facts.codes.push(failure.code);
      if (typeof failure.status === 'number') facts.statuses.push(failure.status);
    }
    if (typeof rec.code === 'string') facts.codes.push(rec.code);
    if (typeof rec.status === 'number') facts.statuses.push(rec.status);
    if (typeof rec.statusCode === 'number') facts.statuses.push(rec.statusCode);
    cur = rec.cause;
  }
  return facts;
}

/** Classifies one run failure into a stable code plus a human-readable detail. */
export function classifyRunError(err: unknown): ClassifiedRunError {
  const facts = collectFacts(err);
  const detail = facts.messages[0] ?? String(err);

  const byCode = facts.codes
    .map((code) => DSH_CODE_TO_RUN_ERROR[code.trim().toUpperCase()])
    .find((code): code is ArgoRunErrorCode => code !== undefined);
  if (byCode) return { code: byCode, detail };

  const byStatus = facts.statuses
    .map(codeForStatus)
    .find((code): code is ArgoRunErrorCode => code !== undefined);
  if (byStatus) return { code: byStatus, detail };

  const text = facts.messages.join('\n');
  for (const [pattern, code] of TEXT_SIGNALS) {
    if (pattern.test(text)) return { code, detail };
  }
  return { code: 'EXECUTION_ERROR', detail };
}

/**
 * Replaces every occurrence of each known secret (>= 8 chars) in `text` with `[REDACTED]`.
 * Guards the single point where provider errors become projected `errorDetail`.
 */
export function redactSecrets(text: string, secrets: Iterable<string>): string {
  let out = text;
  for (const secret of secrets) {
    if (secret.length >= 8 && out.includes(secret)) {
      out = out.split(secret).join('[REDACTED]');
    }
  }
  return out;
}

export { ARGO_RUN_ERROR_CODES };
