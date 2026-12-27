/**
 * Bridge between the Argo BYOK provider config and the host harness credential lookup.
 *
 * Routes that DSH executes through its own `llm-deepseek-api-key` provider (`deepseek-official`) resolve
 * `DEEPSEEK_API_KEY` per request through `deepseekAuth` — from the harness credentials service first, then the
 * launching environment — and never from `ArgoProviderConfigStore`. Argo runs the sessions it dispatches on the
 * `argo-byok` adapter once a config is saved (`plugin/byokProvider.ts`); this route is only selected when nothing
 * is saved and the launcher names it (`ARGO_DSH_PROVIDER=deepseek-official`). Without this bridge a key Argo
 * holds never reaches that route: the settings page can report the provider as configured while every turn on a
 * machine without a pre-existing `~/.dsh` credential fails with `MISSING_CREDENTIAL`.
 */
import { credentialRef } from '@deepseek-ai/dsh-credentials';
import type { CredentialProvider, CredentialRef } from '@deepseek-ai/dsh-credentials';
import { PUBLIC_BASE_URL } from '@deepseek-ai/dsh-llm-deepseek';
import type { ResolvedProviderCredentials } from '../kernel/config.js';

/** The reference DSH's `deepseek-official` route reads (`apiKeyEnv` default of `llm-deepseek-api-key`). */
export const HARNESS_DEEPSEEK_API_KEY: CredentialRef = credentialRef('DEEPSEEK_API_KEY');
/** Moves the `deepseek-official` route to another deployment (`dsh-llm-deepseek` config). */
const HARNESS_DEEPSEEK_BASE_URL_ENV = 'DEEPSEEK_BASE_URL';

/** The write surface of the harness `credentials` service the bridge depends on. */
export type HarnessCredentialSink = Pick<CredentialProvider, 'set' | 'unset' | 'describe'>;

export interface HarnessCredentialBridgeTarget {
  /** The harness `credentials` service; `undefined` in compositions that mount none. */
  credentials: HarnessCredentialSink | undefined;
  /** Launch environment; read for `DEEPSEEK_BASE_URL` only. */
  env?: Record<string, string | undefined>;
}

export type HarnessCredentialBridgeOutcome =
  /** The key was handed to the harness credential store. */
  | 'stored'
  /** Argo's key was cleared and the harness entry removed with it. */
  | 'cleared'
  /** Nothing to hand over: the update carries no key, or the route targets a different deployment. */
  | 'skipped'
  /** The harness mounted no credentials service. */
  | 'unavailable';

const httpOriginOf = (value: string | undefined): string | undefined => {
  if (!value?.trim()) return undefined;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : undefined;
  } catch {
    return undefined;
  }
};

/** Whether the `deepseek-official` route sends its key to the deployment `baseUrl` names. */
export function isHarnessRouteFor(baseUrl: string, env: Record<string, string | undefined> = {}): boolean {
  const target = httpOriginOf(baseUrl);
  if (target === undefined) return false;
  return target === (httpOriginOf(env[HARNESS_DEEPSEEK_BASE_URL_ENV]) ?? httpOriginOf(PUBLIC_BASE_URL));
}

/**
 * Hand Argo's provider key to the harness credential lookup, mirroring `ArgoProviderConfigStore.update`:
 * an absent `apiKey` leaves the harness untouched, an empty value clears it, anything else is stored. A key is
 * stored only when the route would send it to the deployment it was issued for.
 */
export async function bridgeProviderApiKey(
  target: HarnessCredentialBridgeTarget,
  input: { baseUrl: string; apiKey: string | undefined },
): Promise<HarnessCredentialBridgeOutcome> {
  const { credentials } = target;
  if (!credentials) return 'unavailable';
  if (input.apiKey === undefined) return 'skipped';
  const apiKey = input.apiKey.trim();
  if (!apiKey) {
    await credentials.unset(HARNESS_DEEPSEEK_API_KEY);
    return 'cleared';
  }
  if (!isHarnessRouteFor(input.baseUrl, target.env)) return 'skipped';
  await credentials.set(HARNESS_DEEPSEEK_API_KEY, apiKey);
  return 'stored';
}

export type HarnessCredentialBootOutcome = HarnessCredentialBridgeOutcome | 'kept-harness';

/**
 * Make a key already saved in Argo — by a build without this bridge, or in a fresh harness home — reachable on
 * the next turn. A credential the harness already holds was written deliberately (DSH's own Models page, or an
 * earlier explicit save) and is never replaced here; `PUT /v1/config` is the path that overrides it.
 */
export async function syncProviderApiKeyAtBoot(
  target: HarnessCredentialBridgeTarget,
  resolved: ResolvedProviderCredentials,
): Promise<HarnessCredentialBootOutcome> {
  if (!target.credentials) return 'unavailable';
  if (!resolved.configured || !resolved.apiKey) return 'skipped';
  if ((await target.credentials.describe(HARNESS_DEEPSEEK_API_KEY)).configured) return 'kept-harness';
  return bridgeProviderApiKey(target, { baseUrl: resolved.baseUrl, apiKey: resolved.apiKey });
}
