/**
 * Bridge between the in-process `@deepseek-ai/dsh-plugin-manager` service and the `Argo Protocol` `plugin.*` methods.
 *
 * The manager owns every profile mutation and safety check (compatibility, restore-on-failure, HMR recomposition).
 * This module adds what Argo needs on top: addressing bundles by `{ name }`, the explicit-risk gate for sources
 * outside the official catalog, a transport-agnostic stream of install logs and phases, dependency build-script
 * approvals decided through `plugin.approval.resolve`, and an audit trail of every operation and decision.
 */
import { randomUUID } from 'node:crypto';
import { brandString } from '@deepseek-ai/dsh-brand';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '@deepseek-ai/dsh-plugin-manager';
import type {
  BundleInfo,
  ChangeResult,
  PluginEntryId,
  PluginInfo,
  PluginInstallRequestId,
  PluginManager,
  PluginUpdateResult,
} from '@deepseek-ai/dsh-plugin-manager';
import {
  ARGO_RPC_ERROR_CODES,
  ArgoRpcDomainError,
  type ArgoPluginApprovalEvent,
  type ArgoPluginApprovalResolveParams,
  type ArgoPluginApprovalResolveResult,
  type ArgoPluginAuditEvent,
  type ArgoPluginAuditRecord,
  type ArgoPluginBuildApproval,
  type ArgoPluginChangeResult,
  type ArgoPluginInstallParams,
  type ArgoPluginInspectResult,
  type ArgoPluginListResult,
  type ArgoPluginManagerHandlers,
  type ArgoPluginProfileInfo,
  type ArgoPluginUpdateParams,
  type ArgoPluginUpdateResult,
  type ArgoPluginVersionList,
  type ArgoStreamEvent,
  type ArgoStreamEventType,
} from '../protocol.js';
import { PluginAuditLog } from './pluginAudit.js';
import { PluginBuildApprovalRegistry } from './pluginBuildApproval.js';
import {
  projectBundle,
  projectChange,
  projectEntry,
  projectInspection,
  projectUpdate,
  projectVersionList,
  specPackageName,
} from './pluginProjection.js';

export type PluginEventEmitter = (
  type: ArgoStreamEventType,
  payload: Record<string, unknown>
) => ArgoStreamEvent;

export interface PluginManagerBridgeOptions {
  /** Context that exposes `pluginManager`; the argo-bridge plugin's own context. */
  ctx: Context;
  /** Reported verbatim by `plugin.list` so clients can show where plugins live; `hmr` is read live per listing. */
  profile: Omit<ArgoPluginProfileInfo, 'hmr'>;
  /** Forward manager events onto the monotonic `argo.event` log. */
  emit: PluginEventEmitter;
  /** Persistent trail; the bridge owns appends, the caller owns the file location. */
  audit: PluginAuditLog;
  /** Recorded on every audit record when a call names no actor. */
  actorId?: string;
}

/** A spec plus whether the official catalog vouches for it. */
interface InstallTarget {
  spec: string;
  official: boolean;
}

type RetryPlan =
  | { kind: 'install'; params: ArgoPluginInstallParams }
  | { kind: 'update'; params: ArgoPluginUpdateParams };

const BUILD_APPROVAL_RISK = {
  zh: '这些依赖带有安装脚本，会以当前用户权限在本机运行。请确认来源可信后再允许。',
  en: 'These dependencies carry install scripts that run on this machine with your user permissions. Allow them only for a source you trust.',
} as const;

function registryOf(value: string | undefined): string | undefined {
  return value && /^https?:\/\/\S+$/.test(value) ? value : undefined;
}

/**
 * The manager is a sibling Loader entry, so it may start after the bridge: every call resolves it lazily instead of
 * caching a value read while the tree is still mounting.
 */
function requireManager(ctx: Context): PluginManager {
  const manager = ctx.get('pluginManager');
  if (!manager) {
    throw new ArgoRpcDomainError(
      ARGO_RPC_ERROR_CODES.PLUGIN_MANAGER_UNAVAILABLE,
      'DSH plugin management needs an argo-host-node runtime booted with a persistent profile'
    );
  }
  return manager;
}

/** The approval a retry stopped on, whether it was an install or an update. */
function approvalIdOf(result: ArgoPluginChangeResult | ArgoPluginUpdateResult): string | undefined {
  return 'result' in result ? result.result.approvalId : result.approvalId;
}

/** Whether the profile recomposes live: the HMR row is mounted and its root Fiber is active. */
export function isHmrLive(plugins: readonly PluginInfo[]): boolean {
  return plugins.some((plugin) => plugin.moduleName === HMR_MODULE && plugin.fiberPhase === 'active');
}

const HMR_MODULE = '@deepseek-ai/dsh-hmr';

export function createPluginManagerBridge(options: PluginManagerBridgeOptions): {
  handlers: ArgoPluginManagerHandlers;
  dispose(): void;
} {
  const approvals = new PluginBuildApprovalRegistry();
  const retryPlans = new Map<string, RetryPlan>();
  const disposers: Array<() => void> = [];

  function record(event: ArgoPluginAuditEvent, actorId: string | undefined, detail: Record<string, unknown>): void {
    options.audit.append(event, actorId ?? options.actorId ?? 'user', JSON.stringify(detail));
  }

  function announceApproval(event: ArgoPluginApprovalEvent): void {
    options.emit('plugin_approval', { ...event });
  }

  disposers.push(
    options.ctx.on('plugin-manager/install-log', (chunk) => {
      options.emit('plugin_log', {
        ...(chunk.requestId ? { requestId: chunk.requestId } : {}),
        jobId: chunk.jobId,
        stream: chunk.stream,
        text: chunk.text,
        ...(chunk.exitCode !== undefined ? { exitCode: chunk.exitCode } : {}),
        argv: [...chunk.argv],
      });
    })
  );
  disposers.push(
    options.ctx.on('plugin-manager/install-state', (progress) => {
      options.emit('plugin_install_state', {
        requestId: progress.requestId,
        phase: progress.phase,
        ...(progress.attempt ? { attempt: { ...progress.attempt } } : {}),
      });
    })
  );
  disposers.push(
    options.ctx.on('plugin-manager/update-state', (progress) => {
      options.emit('plugin_update_state', { requestId: progress.requestId, step: progress.step });
    })
  );
  disposers.push(
    options.ctx.on('plugin-manager/changed', (change) => {
      options.emit('plugin_changed', { reason: change.reason });
    })
  );
  disposers.push(
    options.ctx.on('plugin-manager/operation', (operation) => {
      options.emit('plugin_operation', { ...operation });
    })
  );

  /** One listed bundle by exact name, or undefined. */
  async function listedBundle(name: string): Promise<BundleInfo | undefined> {
    const [bundle] = await requireManager(options.ctx).listBundles({ names: [name] });
    return bundle && bundle.name === name ? bundle : undefined;
  }

  async function isOfficial(spec: string): Promise<boolean> {
    const name = specPackageName(spec);
    return name === undefined ? false : (await listedBundle(name))?.official === true;
  }

  /**
   * Resolve `{ spec }` or `{ name }` to what pnpm is asked to install. A catalog name installs its offered target
   * (official) or its saved dependency spec; a name nobody lists is tried as a registry package and stays untrusted.
   */
  async function resolveTarget(params: { spec?: string; name?: string }): Promise<InstallTarget> {
    if (params.spec !== undefined) return { spec: params.spec, official: await isOfficial(params.spec) };
    const name = params.name as string;
    const bundle = await listedBundle(name);
    if (!bundle) return { spec: name, official: false };
    if (bundle.official) return { spec: bundle.installTarget?.spec ?? bundle.name, official: true };
    return { spec: bundle.source ?? bundle.name, official: false };
  }

  function requireRiskConfirmation(target: InstallTarget, acceptRisk: boolean | undefined): void {
    if (target.official || acceptRisk === true) return;
    throw new ArgoRpcDomainError(
      ARGO_RPC_ERROR_CODES.PLUGIN_RISK_CONFIRMATION_REQUIRED,
      `${target.spec} is outside the official DSH catalog: DSH plugins run in-process outside the workspace sandbox. Confirm the source, then retry with acceptRisk: true.`,
      { spec: target.spec, official: false }
    );
  }

  /** What an approval's retry re-runs: an install's resolved spec, or an update's exact `name@version`. */
  function planSpec(plan: RetryPlan): string {
    return plan.kind === 'install' ? (plan.params.spec ?? '') : `${plan.params.name}@${plan.params.version}`;
  }

  /** Open a build-script approval when pnpm blocked scripts; announces it on `plugin_approval`. */
  function openBuildApproval(plan: RetryPlan, requestId: string, result: ChangeResult): ArgoPluginBuildApproval {
    const approval = approvals.request({
      operation: plan.kind,
      requestId,
      spec: planSpec(plan),
      name: plan.kind === 'update' ? plan.params.name : specPackageName(plan.params.spec ?? ''),
      version: plan.kind === 'update' ? plan.params.version : result.version,
      enabled: plan.kind === 'install' ? plan.params.enabled !== false : true,
      registry: registryOf(plan.params.registry),
      pendingBuilds: result.pendingBuilds ?? [],
    });
    retryPlans.set(approval.approvalId, plan);
    record('plugin.build_approval.requested', undefined, {
      approvalId: approval.approvalId,
      operation: approval.operation,
      requestId,
      spec: approval.spec,
      pendingBuilds: approval.pendingBuilds,
    });
    announceApproval({
      kind: 'plugin_build',
      phase: 'requested',
      approval,
      risk: BUILD_APPROVAL_RISK,
    });
    return approval;
  }

  function settle(
    plan: RetryPlan,
    requestId: string,
    result: ChangeResult,
    update?: PluginUpdateResult
  ): { change: ArgoPluginChangeResult; full: ArgoPluginChangeResult | ArgoPluginUpdateResult } {
    const approval =
      result.pendingBuilds && result.pendingBuilds.length > 0
        ? openBuildApproval(plan, requestId, result)
        : undefined;
    const change = projectChange(result, approval ? { approvalId: approval.approvalId } : {});
    const full = update ? projectUpdate(update, approval ? { approvalId: approval.approvalId } : {}) : change;
    return { change, full };
  }

  function changeDetail(params: Record<string, unknown>, result: ArgoPluginChangeResult): Record<string, unknown> {
    return {
      ...params,
      application: result.application,
      changed: result.changed,
      ...(result.bundle ? { bundle: result.bundle } : {}),
      ...(result.version ? { version: result.version } : {}),
      ...(result.error ? { errorCode: result.error.code } : {}),
      ...(result.packageResult ? { packageKind: result.packageResult.kind, exitCode: result.packageResult.exitCode } : {}),
      ...(result.pendingBuilds ? { pendingBuilds: result.pendingBuilds } : {}),
      ...(result.approvalId ? { approvalId: result.approvalId } : {}),
    };
  }

  async function runInstall(params: ArgoPluginInstallParams, actorId?: string): Promise<ArgoPluginChangeResult> {
    const requestId = brandString<PluginInstallRequestId>(params.requestId ?? randomUUID());
    const registry = registryOf(params.registry);
    const result = await requireManager(options.ctx).installBundle(params.spec as string, {
      ...(params.enabled === undefined ? {} : { enabled: params.enabled }),
      requestId,
      ...(params.approvedBuilds ? { approvedBuilds: params.approvedBuilds } : {}),
      ...(registry ? { registry } : {}),
      ...(params.saveExact ? { saveExact: true } : {}),
    });
    const { change } = settle({ kind: 'install', params }, requestId, result);
    record('plugin.install', actorId, changeDetail({ spec: params.spec, requestId, acceptRisk: params.acceptRisk }, change));
    return change;
  }

  async function runUpdate(params: ArgoPluginUpdateParams, actorId?: string): Promise<ArgoPluginUpdateResult> {
    const requestId = brandString<PluginInstallRequestId>(params.requestId ?? randomUUID());
    const registry = registryOf(params.registry);
    const update = await requireManager(options.ctx).updateBundle(params.name, params.version, {
      requestId,
      ...(params.spec ? { spec: params.spec } : {}),
      ...(params.approvedBuilds ? { approvedBuilds: params.approvedBuilds } : {}),
      ...(registry ? { registry } : {}),
    });
    const { full } = settle({ kind: 'update', params }, requestId, update.result, update);
    record('plugin.update', actorId, {
      name: params.name,
      from: update.from,
      to: update.to,
      step: update.step,
      application: update.result.application,
      ...(update.restore ? { restored: update.restore.application } : {}),
      ...(update.result.pendingBuilds?.length ? { pendingBuilds: update.result.pendingBuilds } : {}),
    });
    return full as ArgoPluginUpdateResult;
  }

  async function setEnabled(id: string, enabled: boolean, actorId?: string): Promise<ArgoPluginChangeResult> {
    const manager = requireManager(options.ctx);
    let result: ChangeResult;
    if (await listedBundle(id)) {
      result = await manager.setBundleEnabled(id, enabled);
    } else {
      const entry = (await manager.listPlugins()).find(
        (plugin) => 'patchId' in plugin && (plugin.patchId === id || plugin.entryId === id)
      );
      const patchId = entry && 'patchId' in entry ? entry.patchId : undefined;
      if (!patchId) {
        throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.NOT_FOUND, `No bundle or toggleable plugin entry named ${id}`);
      }
      result = await manager.setPluginEnabled(brandString<PluginEntryId>(patchId), enabled);
    }
    const change = projectChange(result);
    record(enabled ? 'plugin.enable' : 'plugin.disable', actorId, changeDetail({ id }, change));
    return change;
  }

  const handlers: ArgoPluginManagerHandlers = {
    async list(): Promise<ArgoPluginListResult> {
      const manager = requireManager(options.ctx);
      const [bundles, plugins] = await Promise.all([manager.listBundles(), manager.listPlugins()]);
      return {
        plugins: [],
        bundles: bundles.map(projectBundle),
        entries: plugins.map(projectEntry),
        pendingApprovals: approvals.pending(),
        // HMR is an async service that may still be starting when the bridge mounts, so read the live inventory.
        profile: { ...options.profile, hmr: isHmrLive(plugins) },
      };
    },

    async inspect(params): Promise<ArgoPluginInspectResult> {
      // A catalog name that is not installed answers offline: nothing is fetched before the person chooses to install.
      if (params.name !== undefined) {
        const bundle = await listedBundle(params.name);
        if (bundle && bundle.official) {
          if (bundle.installed) {
            return { status: 'refused', spec: bundle.name, official: true, problem: 'already-installed', version: bundle.version };
          }
          const target = bundle.installTarget;
          if (target) {
            return {
              status: 'accepted',
              spec: target.spec,
              official: true,
              kind: 'registry',
              name: bundle.name,
              version: target.version,
              description: projectBundle(bundle).description.en,
              bundle: true,
              registry: null,
            };
          }
        }
        if (bundle) {
          return {
            status: 'accepted',
            spec: bundle.source ?? bundle.name,
            official: false,
            kind: 'registry',
            name: bundle.name,
            ...(bundle.version ? { version: bundle.version } : {}),
            description: projectBundle(bundle).description.en,
            bundle: true,
            registry: null,
          };
        }
      }
      const spec = params.name ?? (params.spec as string);
      const registry = registryOf(params.registry);
      const [inspection, official] = await Promise.all([
        requireManager(options.ctx).inspect(spec, registry ? { registry } : undefined),
        isOfficial(spec),
      ]);
      return projectInspection(spec, inspection, official);
    },

    async install(params): Promise<ArgoPluginChangeResult> {
      const target = await resolveTarget(params);
      if (target.spec.trim() === '' || target.spec.startsWith('-')) {
        throw new ArgoRpcDomainError(ARGO_RPC_ERROR_CODES.INVALID_PARAMS, 'plugin.install requires a package spec');
      }
      requireRiskConfirmation({ ...target, official: target.official && !params.registry }, params.acceptRisk);
      return runInstall({ ...params, spec: target.spec }, params.actorId);
    },

    async update(params): Promise<ArgoPluginUpdateResult> {
      return runUpdate(params, params.actorId);
    },

    async setEnabled(params): Promise<ArgoPluginChangeResult> {
      return setEnabled(params.id, params.enabled, params.actorId);
    },

    async remove(params): Promise<ArgoPluginChangeResult> {
      const result = projectChange(await requireManager(options.ctx).removeBundle(params.name));
      record('plugin.remove', params.actorId, changeDetail({ name: params.name }, result));
      return result;
    },

    async cancelInstall(params): Promise<{ requestId: string; status: 'cancelled' | 'too-late' | 'not-running' }> {
      const requestId = brandString<PluginInstallRequestId>(params.requestId);
      const { status } = await requireManager(options.ctx).cancelInstall(requestId);
      record('plugin.cancel', undefined, { requestId: params.requestId, status });
      return { requestId: params.requestId, status };
    },

    async waitInstall(params): Promise<{ requestId: string; status: 'settled' | 'not-running'; result: ArgoPluginChangeResult | null }> {
      const result = await requireManager(options.ctx).waitForInstall(brandString<PluginInstallRequestId>(params.requestId));
      return {
        requestId: params.requestId,
        status: result ? 'settled' : 'not-running',
        result: result ? projectChange(result) : null,
      };
    },

    async listVersions(params): Promise<ArgoPluginVersionList> {
      const registry = registryOf(params.registry);
      return projectVersionList(await requireManager(options.ctx).listVersions(params.name, registry ? { registry } : undefined));
    },

    async auditList(limit = 50): Promise<ArgoPluginAuditRecord[]> {
      return options.audit.recent(limit);
    },

    async resolveBuildApproval(params: ArgoPluginApprovalResolveParams): Promise<ArgoPluginApprovalResolveResult> {
      const approval = approvals.resolve(params.approvalId, params.decision, params.note);
      const plan = retryPlans.get(params.approvalId);
      retryPlans.delete(params.approvalId);
      const decided: ArgoPluginAuditEvent = params.decision === 'allow' ? 'plugin.build_approval.allowed' : 'plugin.build_approval.denied';
      record(decided, params.actorId, {
        approvalId: approval.approvalId,
        operation: approval.operation,
        spec: approval.spec,
        pendingBuilds: approval.pendingBuilds,
        ...(approval.note ? { note: approval.note } : {}),
      });
      if (params.decision === 'deny') {
        announceApproval({ kind: 'plugin_build', phase: 'denied', approval });
        return { approvalId: approval.approvalId, status: 'denied', retried: false };
      }
      if (!plan) {
        throw new ArgoRpcDomainError(
          ARGO_RPC_ERROR_CODES.PLUGIN_APPROVAL_RESOLVED,
          `Plugin build approval ${approval.approvalId} has no retry plan on this host run`
        );
      }
      const retry = {
        ...plan.params,
        requestId: randomUUID(),
        approvedBuilds: approval.pendingBuilds,
        ...(plan.kind === 'install' ? { acceptRisk: true } : {}),
      };
      const retried =
        plan.kind === 'install'
          ? await runInstall(retry as ArgoPluginInstallParams, params.actorId)
          : await runUpdate(retry as ArgoPluginUpdateParams, params.actorId);
      const nextApprovalId = approvalIdOf(retried);
      announceApproval({ kind: 'plugin_build', phase: 'allowed', approval, result: retried });
      return {
        approvalId: approval.approvalId,
        status: 'allowed',
        retried: true,
        result: retried,
        ...(nextApprovalId ? { nextApprovalId } : {}),
      };
    },
  };

  return {
    handlers,
    dispose() {
      for (const dispose of disposers.splice(0)) dispose();
    },
  };
}
