import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AgentIdentityStore } from '../dist/identity.js';
import { SuperAgentStateStore } from '../dist/superagent.js';

test('AgentIdentityStore persists SOUL, MEMORY, Goals with ACTIVE docs, and Feed instructions', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-id-test-'));
  try {
    const store1 = new AgentIdentityStore(dir);
    assert.equal(store1.getProfile().email, '', 'Inbox email must be empty by default (no fake external mailbox)');

    const clean = store1.getProfile();
    for (const key of ['goals', 'approvals', 'scheduledTasks', 'activities', 'inboxMessages']) {
      assert.deepEqual(clean[key], [], key);
    }
    assert.equal(store1.getMemory().content, '');
    store1.setSoul('# SOUL\nBe concise.');
    store1.setMemory('# MEMORY\nRemember Qingyu.');
    store1.setFeedInstructions('Focus on delivery risks and weekly milestones.');

    const goal = store1.createGoal({
      title: '完成青屿 v2 客户交付',
      description: '核对排期并输出书面说明',
      category: '项目交付',
      linkedDocs: [{ name: '《排期表》v5', path: 'doc-schedule', status: 'ACTIVE' }],
    });
    assert.equal(goal.linkedDocs.length, 1);
    assert.equal(goal.linkedDocs[0].status, 'ACTIVE');

    // Reload from disk to verify real persistence
    const store2 = new AgentIdentityStore(dir);
    assert.ok(store2.getSoul().content.includes('Be concise.'));
    assert.ok(store2.getMemory().content.includes('Remember Qingyu.'));
    assert.equal(store2.getFeedInstructions(), 'Focus on delivery risks and weekly milestones.');
    assert.ok(store2.listGoals().some((g) => g.id === goal.id && g.linkedDocs[0].status === 'ACTIVE'));
    assert.deepEqual(store2.listFeedItems(), [], 'Feed items must start empty (no fake seeded cards)');

    const added = store2.appendFeedItems([
      {
        kind: 'idea',
        category: '项目推进',
        title: '核对周五客户定稿窗口',
        summary: '周四提前完成内部复核以避开周五下午冲突。',
        actionPrompt: '请整理周五前客户定稿检查清单',
      },
    ]);
    assert.equal(added.length, 1);
    const liked = store2.toggleFeedLike(added[0].id);
    assert.equal(liked?.liked, true);
    const fb = store2.setFeedFeedback(added[0].id, 'more_like_this');
    assert.equal(fb?.feedback, 'more_like_this');

    const store3 = new AgentIdentityStore(dir);
    const persisted = store3.listFeedItems().find((i) => i.id === added[0].id);
    assert.equal(persisted?.liked, true);
    assert.equal(persisted?.feedback, 'more_like_this');
    assert.equal(persisted?.suggestedPrompt, '请整理周五前客户定稿检查清单', 'suggestedPrompt and actionPrompt must stay synced');
    assert.equal(persisted?.actionPrompt, '请整理周五前客户定稿检查清单', 'actionPrompt must remain compatible');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AgentIdentityStore enforces local org/space/actor isolation and never assigns legacy data to orgs', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-id-iso-'));
  try {
    // Seed a legacy unscoped profile on disk first
    const legacy = new AgentIdentityStore(dir);
    legacy.setMemory('# Legacy global memory\nShould NOT leak to scoped users');
    assert.deepEqual(legacy.listGoals(), []);
    legacy.createGoal({ title: 'Saved by user', description: '', category: 'Project', linkedDocs: [] });
    const legacyGoals = legacy.listGoals();
    assert.ok(legacyGoals.length >= 1, 'Legacy unscoped view retains user-created goals');

    // Reload and query as scoped org/space/actor -> must start honestly empty, NOT inherit legacy global data
    const store = new AgentIdentityStore(dir);
    const scopeA = { orgId: 'yuanfan', spaceId: 'qingyu', actorId: 'lin' };
    const scopeB = { orgId: 'yuanfan', spaceId: 'studio', actorId: 'chen' };
    const scopeOtherOrg = { orgId: 'yunqi', spaceId: 'design', actorId: 'lin' };

    const profA0 = store.getProfile(scopeA);
    assert.equal(profA0.isolationMode, 'local_demo_isolation_no_server_auth');
    assert.deepEqual(profA0.goals, [], 'Scoped space must NOT auto-inherit legacy unscoped goals');
    assert.equal(profA0.memory.content, '', 'Scoped user personal memory must NOT auto-inherit legacy MEMORY.md');
    assert.deepEqual(profA0.feedItems, [], 'Scoped space feed must start honestly empty');

    // Separate org/space norm vs personal memory
    store.setSoul('# Yuanfan Qingyu Norm', scopeA);
    store.setMemory('# Lin private memory', scopeA);
    store.setMemory('# Chen private memory', scopeB);

    assert.equal(store.getMemory(scopeA).content, '# Lin private memory');
    assert.equal(store.getMemory(scopeB).content, '# Chen private memory');
    assert.equal(store.getMemory(scopeOtherOrg).content, '', 'Personal memory must isolate across orgs');
    assert.ok(!store.getSoul(scopeOtherOrg).content.includes('Yuanfan Qingyu Norm'), 'Org soul must isolate across orgs');

    // Goals lifecycle without Work Item dependency (linkedRunIds + subGoals + discussions + status)
    const goal = store.createGoal({
      title: '完成青屿 6 月里程碑交付',
      description: '直接跟踪 Agent 运行和授权文档',
      category: '项目交付',
      orgId: scopeA.orgId,
      spaceId: scopeA.spaceId,
      ownerId: scopeA.actorId,
      linkedDocs: [{ name: '排期表 v5', path: 'plan', status: 'ACTIVE', version: 5 }],
      linkedRunIds: ['TK-RUN001'],
      subGoals: [{ title: '核对安全检查项' }],
    });
    assert.equal(goal.isolationScope, 'scoped');
    assert.deepEqual(goal.linkedRunIds, ['TK-RUN001']);
    assert.equal(goal.subGoals?.length, 1);

    // Cross-space update must be rejected
    assert.equal(store.updateGoal(goal.id, { status: 'completed' }, scopeB), undefined);

    // Same-space discussion & status lifecycle
    const withDiscuss = store.addGoalDiscussion(goal.id, 'lin', '已对齐周四复核窗口', scopeA);
    assert.equal(withDiscuss?.discussions?.length, 1);
    const completed = store.updateGoal(goal.id, { status: 'completed' }, scopeA);
    assert.equal(completed?.status, 'completed');

    // Feed & Ideas with verified sources, rationale, draft adoption (no auto-exec), and actor isolation
    const createdIdeas = store.appendFeedItems(
      [
        {
          kind: 'idea',
          category: '交付风险',
          title: '核对排期变更书面确认稿',
          summary: '合同与排期表存在 7 天窗口差异，建议整理确认清单。',
          rationale: '基于当前空间活跃目标与排期表 v5',
          sources: [
            { kind: 'doc', id: 'plan', label: '排期表 v5', version: 5 },
            { kind: 'goal', id: goal.id, label: goal.title },
          ],
          suggestedPrompt: '请整理青屿排期顺延书面确认清单',
        },
      ],
      scopeA
    );
    assert.equal(createdIdeas.length, 1);
    assert.equal(createdIdeas[0].actionPrompt, '请整理青屿排期顺延书面确认清单');
    assert.equal(createdIdeas[0].sources?.length, 2);

    // Cross-user feedback/adoption must be blocked
    assert.equal(store.setFeedFeedback(createdIdeas[0].id, 'not_interested', scopeB), undefined);
    assert.equal(store.listFeedItems(scopeB).length, 0);

    // Same-user draft adoption & feedback persist across reload
    store.setFeedAdoption(createdIdeas[0].id, 'drafted', undefined, scopeA);
    store.setFeedFeedback(createdIdeas[0].id, 'more_like_this', scopeA);

    const reloaded = new AgentIdentityStore(dir);
    assert.equal(reloaded.listGoals(scopeA).length, 1);
    assert.equal(reloaded.listGoals(scopeB).length, 0);
    assert.equal(reloaded.listGoals(scopeOtherOrg).length, 0);
    const persistedIdea = reloaded.listFeedItems(scopeA)[0];
    assert.equal(persistedIdea.adoptionState, 'drafted');
    assert.equal(persistedIdea.feedback, 'more_like_this');
    assert.equal(persistedIdea.rationale, '基于当前空间活跃目标与排期表 v5');
    assert.equal(reloaded.listGoals(scopeA)[0].discussions?.[0].text, '已对齐周四复核窗口');
    assert.equal(reloaded.listGoals(scopeA)[0].status, 'completed');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SuperAgentStateStore ensures Main chat cannot be deleted while Side chats can be renamed and deleted', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-sa-store-'));
  try {
    const sa = new SuperAgentStateStore(dir);
    const main = sa.ensureMainChat('qingyu', 'lin');
    assert.equal(main.chatKind, 'main');
    assert.equal(sa.deleteTicket(main.id), false, 'Main chat must never be deletable');

    const ev = sa.evaluateTrigger({ sourceKind: 'workbench', actorId: 'lin', prompt: 'test', explicitMention: true });
    const side = sa.createTicket({
      spaceId: 'qingyu',
      actorId: 'lin',
      title: 'Initial',
      prompt: 'test',
      sourceKind: 'workbench',
      evalDecision: ev,
      initialStage: 'working',
    });
    const renamed = sa.renameTicket(side.id, 'Renamed Side Chat');
    assert.equal(renamed?.title, 'Renamed Side Chat');
    assert.equal(sa.deleteTicket(side.id), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AgentIdentityStore migration strips untouched legacy seeds but preserves user-edited records', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-id-mig-'));
  try {
    const profilePath = path.join(dir, 'agent-profile.json');
    fs.writeFileSync(
      profilePath,
      JSON.stringify({
        name: 'Argo',
        email: '',
        inboxEnabled: false,
        feedInstructions: '',
        scopedFeedInstructions: {},
        scopedSouls: {},
        personalMemories: {},
        soulUpdatedAt: '2026-01-01T00:00:00Z',
        memoryUpdatedAt: '2026-01-01T00:00:00Z',
        activities: [],
        inboxMessages: [],
        approvals: [
          { id: 'apr-init-1', title: '写入产物 · output/', scope: 'always_allowed', isolationScope: 'legacy_unscoped', detail: '', timestamp: '2026-01-01T00:00:00Z' },
          { id: 'apr-init-2', title: '用户改过的审批标题', scope: 'always_allowed', isolationScope: 'legacy_unscoped', detail: '', timestamp: '2026-01-01T00:00:00Z' },
        ],
        scheduledTasks: [
          { id: 'sch-1', title: '青屿跨平台进展周报', scheduleLabel: 'Tomorrow 11:00 AM', cadence: 'Daily', enabled: true, isolationScope: 'legacy_unscoped' },
          { id: 'sch-2', title: '合同与排期风险巡检', scheduleLabel: 'Fri 15:30', cadence: 'Weekly', enabled: false, isolationScope: 'legacy_unscoped' },
        ],
        goals: [
          {
            id: 'goal-qingyu-delivery',
            title: '青屿项目 6 月里程碑顺利交付',
            description: '对齐飞书、Notion、GitHub 与 Jira 的进度口径，完成两轮安全核验并向客户提交书面延期确认稿。',
            category: '项目交付',
            status: 'active',
            linkedDocs: [],
            isolationScope: 'legacy_unscoped',
            updatedAt: '2026-01-01T00:00:00Z',
          },
          {
            id: 'goal-weekly-cadence',
            title: '用户自定义修改后的周报目标',
            description: '每周五自动汇总研发、产品与客户侧进展，减少人工来回复制粘贴。',
            category: '团队协作',
            status: 'active',
            linkedDocs: [],
            isolationScope: 'legacy_unscoped',
            updatedAt: '2026-01-01T00:00:00Z',
          },
        ],
      }),
      'utf8',
    );

    const store = new AgentIdentityStore(dir);
    const prof = store.getProfile();
    assert.deepEqual(prof.approvals.map((a) => a.id), ['apr-init-2'], 'Edited legacy approval must be preserved');
    assert.deepEqual(prof.scheduledTasks.map((t) => t.id), ['sch-2'], 'Disabled/edited legacy scheduled task must be preserved');
    assert.deepEqual(prof.goals.map((g) => g.id), ['goal-weekly-cadence'], 'User-edited legacy goal title must be preserved');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AgentIdentityStore migration never deletes user-edited titles, custom delivery goals, same-title different-ID records, or linked records, and is idempotent across restarts', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-identity-preserve-'));
  try {
    fs.writeFileSync(
      path.join(dir, 'agent-profile.json'),
      JSON.stringify({
        name: 'Argo',
        email: '',
        inboxEnabled: false,
        feedInstructions: '',
        soulUpdatedAt: '2026-01-01T00:00:00Z',
        memoryUpdatedAt: '2026-01-01T00:00:00Z',
        activities: [],
        inboxMessages: [],
        approvals: [],
        scheduledTasks: [
          // Edited title on sch-1 (same scheduleLabel/cadence/enabled/legacy_unscoped) -> MUST keep!
          {
            id: 'sch-1',
            title: '用户自定义每日巡检',
            scheduleLabel: 'Tomorrow 11:00 AM',
            cadence: 'Daily',
            enabled: true,
            isolationScope: 'legacy_unscoped',
          },
          // Same title as legacy seed but different ID -> MUST keep!
          {
            id: 'sch-user-custom',
            title: '青屿跨平台进展周报',
            scheduleLabel: 'Tomorrow 11:00 AM',
            cadence: 'Daily',
            enabled: true,
            isolationScope: 'legacy_unscoped',
          },
        ],
        goals: [
          // Custom goal matching goal-*-delivery + category 项目交付 -> MUST keep!
          {
            id: 'goal-customer-delivery',
            title: '我的真实交付目标',
            description: '用户自己创建的目标',
            category: '项目交付',
            status: 'active',
            linkedDocs: [],
            isolationScope: 'legacy_unscoped',
            updatedAt: '2026-01-01T00:00:00Z',
          },
          // Same title & description as legacy seed but different ID -> MUST keep!
          {
            id: 'goal-user-copy',
            title: '青屿项目 6 月里程碑顺利交付',
            description: '对齐飞书、Notion、GitHub 与 Jira 的进度口径，完成两轮安全核验并向客户提交书面延期确认稿。',
            category: '项目交付',
            status: 'active',
            linkedDocs: [],
            isolationScope: 'legacy_unscoped',
            updatedAt: '2026-01-01T00:00:00Z',
          },
          // Legacy ID with attached linkedDocs -> MUST keep!
          {
            id: 'goal-qingyu-delivery',
            title: '青屿项目 6 月里程碑顺利交付',
            description: '对齐飞书、Notion、GitHub 与 Jira 的进度口径，完成两轮安全核验并向客户提交书面延期确认稿。',
            category: '项目交付',
            status: 'active',
            linkedDocs: [{ name: 'real.pdf', path: 'docs/real.pdf', status: 'ACTIVE' }],
            isolationScope: 'legacy_unscoped',
            updatedAt: '2026-01-01T00:00:00Z',
          },
          // Legacy ID with edited description -> MUST keep!
          {
            id: 'goal-weekly-cadence',
            title: '建立跨平台每周自动汇总机制',
            description: '用户修改过的说明',
            category: '团队协作',
            status: 'active',
            linkedDocs: [],
            isolationScope: 'legacy_unscoped',
            updatedAt: '2026-01-01T00:00:00Z',
          },
        ],
      }),
      'utf8',
    );

    const store1 = new AgentIdentityStore(dir);
    const prof1 = store1.getProfile();
    assert.deepEqual(
      prof1.scheduledTasks.map((t) => t.id),
      ['sch-1', 'sch-user-custom'],
      'Edited sch-1 title and custom-ID task must both be preserved',
    );
    assert.deepEqual(
      prof1.goals.map((g) => g.id),
      ['goal-customer-delivery', 'goal-user-copy', 'goal-qingyu-delivery', 'goal-weekly-cadence'],
      'All user-created, edited, different-ID, and linked-doc goals must be preserved',
    );

    // Restart idempotency check
    const store2 = new AgentIdentityStore(dir);
    const prof2 = store2.getProfile();
    assert.deepEqual(prof2.scheduledTasks.map((t) => t.id), prof1.scheduledTasks.map((t) => t.id));
    assert.deepEqual(prof2.goals.map((g) => g.id), prof1.goals.map((g) => g.id));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
