import { projectMobileTurn } from './mobileProjection.js';
import type { SuperAgentTicket } from './superagent.js';

/** Project only the current ticket and its first readable deliverable for the phone UI. */
export function mobileTicket(ticket: SuperAgentTicket, read: (path: string) => string) {
  const review = ticket.stage === 'awaiting_review' || ticket.outcome === 'completed';
  const files = ticket.artifacts.filter(file => file.isOutput && /^(md|txt|csv|json)$/i.test(file.ext));
  const file = review ? files.find(file => file.ext === 'md') ?? files[0] : undefined;
  const projection = projectMobileTurn({
    stage: ticket.stage, outcome: ticket.outcome, hasArtifact: !!file, responseText: ticket.responseText,
  });
  return {
    id: ticket.id,
    ...projection,
    pending: ['working', 'waiting', 'queued'].includes(ticket.stage),
    responseText: ticket.responseText || ticket.attentionQuestion || projection.statusBadge.zh,
    stepSummary: ticket.toolSteps.filter(step => step.status === 'completed')
      .map(step => step.userLabelZh || '已完成处理步骤'),
    artifactTitle: file?.name ?? '',
    artifactExt: file?.ext.toUpperCase() ?? '',
    artifactBody: file ? read(file.path) : '',
  };
}
