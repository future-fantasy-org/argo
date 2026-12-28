/**
 * Pure projections from `@deepseek-ai/dsh-plugin-manager` records to the `Argo Protocol` plugin contracts.
 *
 * Display text is resolved once here (`zh` falls back to `en`), so every client binds the same shape and no
 * platform re-implements the manager's state model. Nothing in this file touches the Loader or the file system.
 */
import { parseInstallSpec } from '@deepseek-ai/dsh-plugin-manager';
import type {
  BundleInfo,
  ChangeResult,
  ManagementError,
  PluginInfo,
  PluginSpecInspection,
  PluginUpdateResult,
  PluginVersionList,
  RegistryAttempt,
} from '@deepseek-ai/dsh-plugin-manager';
import type { LocalizedText, PluginLocalizedMeta } from '@deepseek-ai/dsh-package-manifest';
import type {
  ArgoPluginBundle,
  ArgoPluginChangeResult,
  ArgoPluginEntry,
  ArgoPluginError,
  ArgoPluginInspectResult,
  ArgoPluginRegistryAttempt,
  ArgoPluginText,
  ArgoPluginUpdateResult,
  ArgoPluginVersionList,
} from '../protocol.js';

/** Largest pnpm diagnostic the protocol returns inline; the full text stays at `packageResult.logPath`. */
export const MAX_INLINE_PACKAGE_OUTPUT = 16 * 1024;

const ZH_LOCALES = ['zh-CN', 'zh-Hans', 'zh'] as const;

function firstString(text: Exclude<LocalizedText, string>, locales: readonly string[]): string | undefined {
  for (const locale of locales) {
    const value = text[locale];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return undefined;
}

/** Resolve a localized manifest text into the protocol's two-language view. */
export function pickText(text: LocalizedText | undefined, fallback = ''): ArgoPluginText {
  if (typeof text === 'string') return text.trim() ? { zh: text, en: text } : { zh: fallback, en: fallback };
  if (text && typeof text === 'object') {
    const en = typeof text.en === 'string' && text.en.trim() ? text.en : fallback;
    return { zh: firstString(text, ZH_LOCALES) ?? en, en };
  }
  return { zh: fallback, en: fallback };
}

function metaTitle(meta: PluginLocalizedMeta | undefined, fallback: string): ArgoPluginText {
  return pickText(meta?.title, fallback);
}

/** The registry package name a spec names; Git, tarball, and path specs name none before fetching. */
export function specPackageName(spec: string): string | undefined {
  try {
    const parsed = parseInstallSpec(spec);
    return parsed.kind === 'registry' ? parsed.name : undefined;
  } catch {
    return undefined;
  }
}

export function projectError(error: ManagementError | undefined): ArgoPluginError | undefined {
  if (!error) return undefined;
  return {
    code: error.code,
    ...(error.diagnostic ? { diagnostic: error.diagnostic } : {}),
    ...(error.incompatible ? { incompatible: error.incompatible.map((item) => ({ ...item, requirements: { ...item.requirements } })) } : {}),
    ...(error.platforms ? { platforms: [...error.platforms] } : {}),
  };
}

export function projectBundle(bundle: BundleInfo): ArgoPluginBundle {
  const title = metaTitle(bundle.meta, bundle.name);
  return {
    name: bundle.name,
    title,
    description: pickText(bundle.meta?.description, bundle.description ?? ''),
    official: bundle.official,
    optional: bundle.optional,
    availability: bundle.availability,
    installed: bundle.installed,
    enabled: bundle.enabled,
    removable: bundle.removable,
    ...(bundle.version ? { version: bundle.version } : {}),
    ...(bundle.source ? { source: bundle.source } : {}),
    ...(bundle.installTarget ? { installTarget: { ...bundle.installTarget } } : {}),
    ...(bundle.update ? { update: bundle.update } : {}),
    ...(bundle.readOnlyReason ? { readOnlyReason: bundle.readOnlyReason } : {}),
    ...(bundle.error ? { error: projectError(bundle.error) } : {}),
    rows: bundle.rows.map((row) => ({
      rowId: row.rowId,
      moduleName: row.moduleName,
      ...(row.entryId ? { entryId: row.entryId } : {}),
      title: metaTitle(row.meta, row.rowId),
    })),
    overrides: [...bundle.overrides],
  };
}

export function projectEntry(entry: PluginInfo): ArgoPluginEntry {
  const patchId = 'patchId' in entry ? entry.patchId : undefined;
  return {
    entryId: entry.entryId,
    moduleName: entry.moduleName,
    title: metaTitle(entry.meta, entry.entryId),
    enabled: entry.enabled,
    /** `none` when the entry has no live root Fiber (disabled or never started). */
    phase: entry.fiberPhase ?? 'none',
    ...(patchId ? { patchId } : {}),
    ...(entry.readOnlyReason ? { readOnlyReason: entry.readOnlyReason } : {}),
    ...(entry.diagnostic ? { diagnostic: entry.diagnostic } : {}),
  };
}

function projectAttempt(attempt: RegistryAttempt): ArgoPluginRegistryAttempt {
  return {
    registry: attempt.registry,
    ...(attempt.problem ? { problem: attempt.problem } : {}),
    ...(attempt.reason ? { reason: attempt.reason } : {}),
  };
}

/** Summarize a settled manager operation; `ok` is the client's branch, not an exception. */
export function projectChange(
  result: ChangeResult,
  extra: { approvalId?: string } = {}
): ArgoPluginChangeResult {
  const out: ArgoPluginChangeResult = {
    ok: result.application === 'applied',
    changed: result.changed,
    application: result.application,
    stage: result.stage,
    target: result.target,
    ...(result.restartReason ? { restartReason: result.restartReason } : {}),
    ...(result.bundle ? { bundle: result.bundle } : {}),
    ...(result.version ? { version: result.version } : {}),
    ...(typeof result.enabled === 'boolean' ? { enabled: result.enabled } : {}),
    ...(result.error ? { error: projectError(result.error) } : {}),
    ...(result.warnings && result.warnings.length > 0 ? { warnings: [...result.warnings] } : {}),
    ...(result.packageResult
      ? {
          packageResult: {
            exitCode: result.packageResult.exitCode,
            output: truncateOutput(result.packageResult.output),
            truncated: result.packageResult.truncated || result.packageResult.output.length > MAX_INLINE_PACKAGE_OUTPUT,
            ...(result.packageResult.kind ? { kind: result.packageResult.kind } : {}),
            ...(result.packageResult.timedOut ? { timedOut: true } : {}),
            logPath: result.packageResult.logPath,
          },
        }
      : {}),
    ...(result.pendingBuilds && result.pendingBuilds.length > 0 ? { pendingBuilds: [...result.pendingBuilds] } : {}),
    ...(result.approvedBuilds ? { approvedBuilds: [...result.approvedBuilds] } : {}),
    ...(result.registries ? { registries: [...result.registries] } : {}),
    ...(result.failedAt ? { failedAt: result.failedAt } : {}),
    ...(extra.approvalId ? { approvalId: extra.approvalId } : {}),
  };
  return out;
}

export function projectUpdate(update: PluginUpdateResult, extra: { approvalId?: string } = {}): ArgoPluginUpdateResult {
  return {
    from: update.from,
    to: update.to,
    step: update.step,
    result: projectChange(update.result, extra),
    ...(update.restore ? { restore: projectChange(update.restore) } : {}),
  };
}

export function projectInspection(
  spec: string,
  inspection: PluginSpecInspection,
  official: boolean
): ArgoPluginInspectResult {
  const base = { spec, official };
  if (inspection.status === 'refused') {
    return {
      ...base,
      status: 'refused',
      problem: inspection.problem,
      reason: inspection.reason,
      ...(inspection.registries ? { registries: [...inspection.registries] } : {}),
    };
  }
  return {
    ...base,
    status: 'accepted',
    kind: inspection.kind,
    ...(inspection.name ? { name: inspection.name } : {}),
    ...(inspection.version ? { version: inspection.version } : {}),
    ...(inspection.description ? { description: inspection.description } : {}),
    bundle: inspection.bundle,
    registry: inspection.registry,
    ...(inspection.host ? { host: inspection.host } : {}),
  };
}

export function projectVersionList(list: PluginVersionList): ArgoPluginVersionList {
  if (list.status === 'refused') {
    return {
      status: 'refused',
      problem: list.problem,
      reason: list.reason,
      attempts: list.attempts.map(projectAttempt),
    };
  }
  return {
    status: 'listed',
    installed: list.installed,
    registry: list.registry,
    versions: list.versions.map((version) => ({ ...version, tags: [...version.tags] })),
    omitted: list.omitted,
    attempts: list.attempts.map(projectAttempt),
  };
}

function truncateOutput(output: string): string {
  return output.length > MAX_INLINE_PACKAGE_OUTPUT ? output.slice(0, MAX_INLINE_PACKAGE_OUTPUT) : output;
}
