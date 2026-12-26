import type { TicketOutcome, TicketStage } from './superagent.js';

export interface MobileTurnProjection {
  stage: TicketStage;
  outcome: TicketOutcome;
  statusBadge: { zh: string; en: string };
  boatState: 'Idle' | 'Working' | 'NeedsAttention' | 'Completed';
  allowedActions: ('open_canvas' | 'sign_off' | 'link_goal')[];
  signedOff: boolean;
}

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

  // Live tickets can have a null outcome until sign-off. The mobile demo uses
  // completed for the generated draft as well as the signed-off ticket.
  const reviewable = stage === 'awaiting_review' && (outcome === null || outcome === 'completed');
  const allowedActions: MobileTurnProjection['allowedActions'] = [];
  if ((reviewable || signedOff) && (hasArtifact || responseText?.trim())) {
    if (hasArtifact) allowedActions.push('open_canvas');
    if (reviewable) allowedActions.push('sign_off');
    allowedActions.push('link_goal');
  }
  return { stage, outcome, statusBadge, boatState, allowedActions, signedOff };
}

// Synthetic replay templates. A host supplies only its current authorized names and versions.
function demoStart(seq: number, withDocs: boolean) {
  const artifactTitle = '{title}.md';
  const sources = withDocs ? '{docs}' : '用户输入';
  const citation = withDocs
    ? '已核对授权资料 {docs}。'
    : '未附加额外文档，仅基于当前空间上下文整理。';
  return {
    seq,
    method: 'run.start',
    withDocs,
    ...projectMobileTurn({ stage: 'awaiting_review', outcome: 'completed', hasArtifact: true }),
    responseText: `${citation}\n\n已整理完成初步结论与核对清单（本地演示）。点击下方交付卡片即可全屏预览，也可将结果关联到目标。`,
    stepSummary: [
      withDocs ? '已阅读授权资料（{count} 份）' : '已解析当前工作空间目标与上下文',
      `已生成结构化交付简报 ${artifactTitle}`,
    ],
    artifactTitle,
    artifactExt: 'MD',
    artifactBody: `# {title}

- **工作空间**  {org} / {space}
- **发起人**  {actor}
- **来源依据**  ${sources}

## 核心结论
已按你的要求完成初步梳理（本地演示输出）。本次演示未调用 DSH 运行时或外部服务。

## 下一步建议
1. 复核关键条款与截止窗口。
2. 确认后可将此结论直接关联到空间目标（Goals）。`,
  };
}

export function mobileDemoJsonl(): string {
  const records = [
    demoStart(1, false),
    demoStart(2, true),
    {
      seq: 3,
      method: 'run.sign_off',
      ...projectMobileTurn({ stage: 'ended', outcome: 'completed', hasArtifact: true }),
    },
  ];
  return records.map((record) => JSON.stringify(record) + '\n').join('');
}
