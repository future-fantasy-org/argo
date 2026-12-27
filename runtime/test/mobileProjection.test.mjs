import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { projectMobileTurn } from '../dist/mobileProjection.js';

function demoStart(seq, withDocs) {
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

function expectedMobileDemoJsonl() {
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

test('the packaged mobile replay matches the runtime projection and the iOS demo steps', () => {
  const fixture = readFileSync(new URL('../fixtures/mobile/argo-mobile-demo.jsonl', import.meta.url), 'utf8');
  assert.equal(fixture, expectedMobileDemoJsonl());
  const records = fixture.trimEnd().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual(records.map(({ seq, method }) => [seq, method]), [
    [1, 'run.start'], [2, 'run.start'], [3, 'run.sign_off'],
  ]);
  const [plain, attached, approved] = records;
  assert.equal(plain.withDocs, false);
  assert.equal(plain.stepSummary[0], '已解析当前工作空间目标与上下文');
  assert.doesNotMatch(JSON.stringify(plain), /\{(docs|count)\}/);
  assert.equal(attached.withDocs, true);
  assert.equal(attached.stepSummary[0], '已阅读授权资料（{count} 份）');
  assert.ok(attached.artifactBody.includes('{docs}'));
  for (const turn of [plain, attached]) {
    assert.equal(turn.stepSummary[1], '已生成结构化交付简报 {title}.md');
    assert.ok(turn.responseText.includes('本地演示'));
    assert.equal(turn.boatState, 'NeedsAttention');
    assert.equal(turn.statusBadge.zh, '待验收');
    assert.equal(turn.signedOff, false);
    assert.deepEqual(turn.allowedActions, ['open_canvas', 'sign_off', 'link_goal']);
  }
  assert.equal(approved.boatState, 'Completed');
  assert.equal(approved.statusBadge.zh, '已完成');
  assert.equal(approved.signedOff, true);
  assert.deepEqual(approved.allowedActions, ['open_canvas', 'link_goal']);
  assert.equal(approved.artifactBody, undefined);
});

test('working, blocked and interrupted turns do not invite sign-off or claim completion', () => {
  for (const [stage, outcome, boatState] of [
    ['waiting', null, 'Idle'],
    ['queued', null, 'Idle'],
    ['working', null, 'Working'],
    ['awaiting_answer', null, 'NeedsAttention'],
    ['blocked', null, 'NeedsAttention'],
    ['ended', 'stopped_by_person', 'NeedsAttention'],
    ['ended', 'dropped', 'Idle'],
  ]) {
    const turn = projectMobileTurn({ stage, outcome, hasArtifact: true });
    assert.equal(turn.boatState, boatState);
    assert.notEqual(turn.statusBadge.zh, '已完成');
    assert.equal(turn.signedOff, false);
    assert.deepEqual(turn.allowedActions, []);
  }
});

test('text-only delivery has no file action and an empty delivery has no actions', () => {
  const turn = { stage: 'awaiting_review', outcome: null, hasArtifact: false };
  assert.deepEqual(projectMobileTurn({ ...turn, responseText: 'Summary' }).allowedActions, ['sign_off', 'link_goal']);
  assert.deepEqual(projectMobileTurn({ ...turn, responseText: '  ' }).allowedActions, []);
});
