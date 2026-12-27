import type { MobileTurnProjection, TicketOutcome, TicketStage } from './protocol.js';

export type { MobileTurnProjection, TicketOutcome, TicketStage };

const statusBadges = {
  waiting: { zh: '等待触发', en: 'Waiting' },
  queued: { zh: '排队中', en: 'Queued' },
  working: { zh: '执行中', en: 'Working' },
  awaiting_answer: { zh: '待回答', en: 'Awaiting answer' },
  awaiting_review: { zh: '待验收', en: 'Awaiting review' },
  blocked: { zh: '受阻 / 失败', en: 'Blocked' },
  ended: { zh: '已结束', en: 'Ended' },
} satisfies Record<TicketStage, MobileTurnProjection['statusBadge']>;

/** Project only the actions supported by the mobile workbench, independent of host or transport. */
export function projectMobileTurn({
  stage, outcome, hasArtifact, responseText,
}: {
  stage: TicketStage;
  outcome: TicketOutcome;
  hasArtifact: boolean;
  responseText?: string;
}): MobileTurnProjection {
  const signedOff = stage === 'ended' && outcome === 'completed';
  const statusBadge = signedOff ? { zh: '已完成', en: 'Completed' }
    : outcome === 'stopped_by_person' ? { zh: '已中止', en: 'Stopped' } : statusBadges[stage];
  let boatState: MobileTurnProjection['boatState'] = 'Idle';
  if (stage === 'working') boatState = 'Working';
  else if (signedOff) boatState = 'Completed';
  else if (
    stage === 'awaiting_review' || stage === 'awaiting_answer' ||
    stage === 'blocked' || outcome === 'stopped_by_person'
  ) boatState = 'NeedsAttention';

  // Live tickets can have a null outcome until sign-off; completed drafts are also reviewable.
  const reviewable = stage === 'awaiting_review' && (outcome === null || outcome === 'completed');
  const allowedActions: MobileTurnProjection['allowedActions'] = [];
  if ((reviewable || signedOff) && (hasArtifact || responseText?.trim())) {
    if (hasArtifact) allowedActions.push('open_canvas');
    if (reviewable) allowedActions.push('sign_off');
    allowedActions.push('link_goal');
  }
  return { stage, outcome, statusBadge, boatState, allowedActions, signedOff };
}
