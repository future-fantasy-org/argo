/**
 * Mobile delivery projection for embedded worker nodes — the on-device counterpart of the
 * Node host's `GET /v1/superagent/tickets/:id?view=mobile`.
 *
 * Pure: no adapters and no I/O. The stage machine, allowed actions, and sign-off semantics come
 * from `projectMobileTurn`, so a ticket is projected identically by every host.
 */

import type {
  MobileDeliveryView,
  PoolWorkerNode,
  PoolWorkerStatus,
  TicketOutcome,
  TicketStage,
  WorkspaceFileEntry,
} from '../protocol.js';
import { projectMobileTurn } from '../mobileProjection.js';
import type { HumanizedStep } from '../humanizer.js';

/** `null` marks pool states that never surface as a delivery ticket. */
const STAGE_BY_STATUS: Record<PoolWorkerStatus, TicketStage | null> = {
  idle: null,
  queued: 'queued',
  working: 'working',
  awaiting_answer: 'awaiting_answer',
  awaiting_review: 'awaiting_review',
  blocked: 'blocked',
  stopped: 'ended',
  completed: 'ended',
};

const READABLE_DELIVERABLE = /^(md|txt|csv|json)$/iu;

function outcomeOf(status: PoolWorkerStatus): TicketOutcome {
  if (status === 'completed') return 'completed';
  if (status === 'stopped') return 'stopped_by_person';
  return null;
}

/** First readable deliverable. Offered only once the worker reached review or ended. */
export function selectDeliverable(
  status: PoolWorkerStatus,
  artifacts: WorkspaceFileEntry[]
): WorkspaceFileEntry | undefined {
  if (status !== 'awaiting_review' && status !== 'completed') return undefined;
  const readable = artifacts.filter((file) => file.isOutput && READABLE_DELIVERABLE.test(file.ext));
  return readable.find((file) => file.ext.toLowerCase() === 'md') ?? readable[0];
}

export function projectWorkerDelivery(input: {
  node: PoolWorkerNode;
  /** The worker's latest reply; falls back to `errorDetail` when the turn failed. */
  responseText: string;
  steps: HumanizedStep[];
  language: 'zh' | 'en';
  /** Already read by the caller with `selectDeliverable`; ignored unless the status allows it. */
  deliverable?: { entry: WorkspaceFileEntry; body: string };
}): MobileDeliveryView {
  const { node, language } = input;
  const stage = STAGE_BY_STATUS[node.status] ?? 'ended';
  const outcome = outcomeOf(node.status);
  const deliverable = selectDeliverable(node.status, input.deliverable ? [input.deliverable.entry] : [])
    ? input.deliverable
    : undefined;

  const projection = projectMobileTurn({
    stage,
    outcome,
    hasArtifact: Boolean(deliverable),
    responseText: input.responseText,
  });

  return {
    id: node.ticketId,
    workerId: node.id,
    argoSessionId: node.argoSessionId,
    ...projection,
    pending: stage === 'queued' || stage === 'working' || stage === 'waiting',
    responseText:
      input.responseText.trim() || node.errorDetail?.trim() || projection.statusBadge[language],
    stepSummary: input.steps.map((step) =>
      language === 'en' ? step.doneLabelEn : step.doneLabelZh
    ),
    artifactTitle: deliverable?.entry.name ?? '',
    artifactExt: deliverable ? deliverable.entry.ext.toUpperCase() : '',
    artifactBody: deliverable?.body ?? '',
    artifactPath: deliverable?.entry.path ?? '',
  };
}
