import type { SuperAgentTicket } from '../superagent.js';
import type { PoolWorkerNode, PoolWorkerStatus } from '../protocol.js';

function mapTicketStageToPoolStatus(ticket: SuperAgentTicket): PoolWorkerStatus {
  if (ticket.stage === 'ended') {
    return ticket.outcome === 'stopped_by_person' ? 'stopped' : 'completed';
  }
  if (ticket.stage === 'waiting') return 'idle';
  return ticket.stage;
}

export function ticketToPoolNode(ticket: SuperAgentTicket): PoolWorkerNode {
  const isMain = ticket.chatKind === 'main' || ticket.id.startsWith('MAIN-');
  const latestStep = ticket.toolSteps[ticket.toolSteps.length - 1];
  return {
    id: ticket.id,
    role: isMain ? 'supervisor' : 'worker',
    spaceId: ticket.spaceId,
    actorId: ticket.mandate.actorId,
    ticketId: ticket.id,
    argoSessionId: ticket.argoSessionId,
    dshSessionId: ticket.dshSessionId,
    dshFingerprint: ticket.dshFingerprint,
    workspacePath: ticket.workspacePath,
    title: ticket.title,
    prompt: ticket.prompt,
    status: mapTicketStageToPoolStatus(ticket),
    activeRunId: ticket.activeRunId,
    modelLabel: ticket.modelLabel,
    currentStepLabel: latestStep?.userLabelZh || latestStep?.name,
    attentionQuestion: ticket.attentionQuestion,
    errorDetail: ticket.errorDetail,
    errorCode: ticket.errorCode,
    artifactCount: ticket.artifacts.length,
    contextUsed: ticket.contextUsed,
    contextSize: ticket.contextSize,
    lastHeartbeatAt: ticket.updatedAt,
    createdAt: ticket.createdAt,
    updatedAt: ticket.updatedAt,
  };
}
