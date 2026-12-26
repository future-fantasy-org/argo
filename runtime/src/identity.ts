import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export interface ScopeQuery {
  orgId?: string;
  spaceId?: string;
  actorId?: string;
}

export type IsolationScope = 'scoped' | 'legacy_unscoped';

export interface AgentActivityItem {
  id: string;
  title: string;
  subtitle: string;
  status: 'completed' | 'working' | 'interrupted' | 'failed';
  outcome?: string;
  timestamp: string;
  chatId?: string;
  ticketId?: string;
  runId?: string;
  orgId?: string;
  spaceId?: string;
  actorId?: string;
  isolationScope?: IsolationScope;
}

export interface AgentApprovalItem {
  id: string;
  title: string;
  action?: string;
  target?: string;
  purpose?: string;
  detail: string;
  technicalDetail?: string;
  scope: 'allowed_once' | 'always_allowed' | 'denied';
  kind: 'web' | 'workspace' | 'shell' | 'subagent';
  timestamp: string;
  ticketId?: string;
  runId?: string;
  orgId?: string;
  spaceId?: string;
  actorId?: string;
  isolationScope?: IsolationScope;
}

export interface AgentGoalSubGoal {
  id: string;
  title: string;
  done: boolean;
  updatedAt: string;
}

export interface AgentGoalDiscussion {
  id: string;
  actorId: string;
  text: string;
  createdAt: string;
}

export interface AgentGoalArtifactLink {
  ticketId: string;
  name: string;
  path: string;
}

export interface AgentGoalItem {
  id: string;
  title: string;
  description: string;
  category: string;
  status: 'active' | 'completed' | 'paused';
  linkedDocs: Array<{ name: string; path: string; status: 'ACTIVE' | 'ARCHIVED'; version?: number }>;
  updatedAt: string;
  orgId?: string;
  spaceId?: string;
  ownerId?: string;
  isolationScope?: IsolationScope;
  subGoals?: AgentGoalSubGoal[];
  discussions?: AgentGoalDiscussion[];
  linkedRunIds?: string[];
  linkedArtifacts?: AgentGoalArtifactLink[];
  linkedWorkIds?: string[];
}

export interface AgentFeedSourceRef {
  kind: 'doc' | 'goal' | 'run' | 'artifact';
  id: string;
  label: string;
  version?: number;
  timestamp?: string;
}

export interface AgentFeedItem {
  id: string;
  kind: 'feed' | 'idea';
  category: string;
  title: string;
  summary: string;
  rationale?: string;
  sources?: AgentFeedSourceRef[];
  suggestedPrompt?: string;
  actionPrompt?: string;
  liked: boolean;
  feedback?: 'more_like_this' | 'not_interested';
  adoptionState?: 'none' | 'drafted' | 'adopted';
  adoptedRunId?: string;
  orgId?: string;
  spaceId?: string;
  actorId?: string;
  isolationScope?: IsolationScope;
  createdAt: string;
}

export interface AgentScheduledTask {
  id: string;
  title: string;
  scheduleLabel: string;
  cadence: string;
  enabled: boolean;
  orgId?: string;
  spaceId?: string;
  isolationScope?: IsolationScope;
}

export interface AgentInboxMessage {
  id: string;
  from: string;
  subject: string;
  preview: string;
  receivedAt: string;
  read: boolean;
}

export interface ScopedTextEntry {
  content: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface AgentProfileState {
  name: string;
  email: string;
  inboxEnabled: boolean;
  feedInstructions?: string;
  scopedFeedInstructions?: Record<string, string>;
  scopedSouls?: Record<string, ScopedTextEntry>;
  personalMemories?: Record<string, ScopedTextEntry>;
  soulUpdatedAt: string;
  memoryUpdatedAt: string;
  activities: AgentActivityItem[];
  approvals: AgentApprovalItem[];
  scheduledTasks: AgentScheduledTask[];
  inboxMessages: AgentInboxMessage[];
  goals?: AgentGoalItem[];
  feedItems?: AgentFeedItem[];
}

function orgSpaceKey(orgId: string, spaceId: string): string {
  return `${orgId}::${spaceId}`;
}

function orgActorKey(orgId: string, actorId: string): string {
  return `${orgId}::${actorId}`;
}

function feedScopeKey(orgId: string, spaceId: string, actorId: string): string {
  return `${orgId}::${spaceId}::${actorId}`;
}

function matchesOrgSpace(
  item: { orgId?: string; spaceId?: string; isolationScope?: IsolationScope },
  query?: ScopeQuery
): boolean {
  if (!query?.orgId && !query?.spaceId) {
    // Legacy unscoped callers see legacy/unscoped records only (never cross-org scoped items)
    return item.isolationScope !== 'scoped';
  }
  if (item.isolationScope !== 'scoped') return false;
  if (query.orgId && item.orgId !== query.orgId) return false;
  if (query.spaceId && item.spaceId !== query.spaceId) return false;
  return true;
}

function matchesActorScope(
  item: { orgId?: string; spaceId?: string; actorId?: string; isolationScope?: IsolationScope },
  query?: ScopeQuery
): boolean {
  if (!matchesOrgSpace(item, query)) return false;
  if (query?.actorId && item.actorId && item.actorId !== query.actorId) return false;
  return true;
}

const DEFAULT_SOUL = `# SOUL — Argo Super-Agent

## Core Principles
- Save human attention: work autonomously in isolated workspaces, only escalate when a human decision or sign-off is needed.
- Evidence over guesses: verify facts against workspace docs, real tool outputs, and primary sources before reporting.
- Calm, structured delivery: put executive conclusions first, write full deliverables (Markdown reports, HTML dashboards, CSV tables) into \`output/\`.

## Tone & Boundaries
- Concise, direct, and honest about uncertainty.
- Never leak internal credentials or modify files outside the assigned workspace.
`;

const DEFAULT_MEMORY = `# MEMORY — Persistent Context

## Workspace Preferences
- Primary space: 远帆科技 / 青屿项目 (qingyu)
- Preferred output language: 简体中文（除非任务显式指定英文）
- Deliverable convention: Markdown reports and interactive HTML dashboards in \`output/\`

## Key Project Facts
- 青屿项目主合同原定交付日：2026年6月12日
- 联调阶段新增两轮安全与兼容性核验，拟顺延至 2026年6月19日（需双方书面确认）
`;

export class AgentIdentityStore {
  private readonly profileFile: string;
  private readonly soulFile: string;
  private readonly memoryFile: string;
  private state: AgentProfileState;

  constructor(dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.profileFile = path.join(dataDir, 'agent-profile.json');
    this.soulFile = path.join(dataDir, 'SOUL.md');
    this.memoryFile = path.join(dataDir, 'MEMORY.md');

    const now = new Date().toISOString();
    if (!fs.existsSync(this.soulFile)) {
      fs.writeFileSync(this.soulFile, DEFAULT_SOUL, 'utf8');
    }
    if (!fs.existsSync(this.memoryFile)) {
      fs.writeFileSync(this.memoryFile, DEFAULT_MEMORY, 'utf8');
    }

    this.state = {
      name: 'Argo',
      email: '',
      inboxEnabled: false,
      feedInstructions: '',
      scopedFeedInstructions: {},
      scopedSouls: {},
      personalMemories: {},
      soulUpdatedAt: now,
      memoryUpdatedAt: now,
      activities: [],
      approvals: [
        {
          id: 'apr-init-1',
          title: '写入产物 · output/',
          action: '写入产物',
          target: '会话隔离工作区 output/',
          purpose: '保存助手生成的 Markdown 报告、CSV 台账与交互式 HTML 看板。',
          detail: '保存助手生成的 Markdown 报告、CSV 台账与交互式 HTML 看板。',
          scope: 'always_allowed',
          kind: 'workspace',
          isolationScope: 'legacy_unscoped',
          timestamp: now,
        },
        {
          id: 'apr-init-2',
          title: '读取资料 · 授权资料快照',
          action: '读取资料',
          target: '当前空间授权资料快照',
          purpose: '交叉核对合同、排期表与跨平台快照并标注引用来源。',
          detail: '交叉核对合同、排期表与跨平台快照并标注引用来源。',
          scope: 'always_allowed',
          kind: 'workspace',
          isolationScope: 'legacy_unscoped',
          timestamp: now,
        },
      ],
      scheduledTasks: [
        {
          id: 'sch-1',
          title: '青屿跨平台进展周报',
          scheduleLabel: 'Tomorrow 11:00 AM',
          cadence: 'Daily',
          enabled: true,
          isolationScope: 'legacy_unscoped',
        },
        {
          id: 'sch-2',
          title: '合同与排期风险巡检',
          scheduleLabel: 'Fri 15:30',
          cadence: 'Weekly',
          enabled: true,
          isolationScope: 'legacy_unscoped',
        },
      ],
      inboxMessages: [],
      goals: [
        {
          id: 'goal-qingyu-delivery',
          title: '青屿项目 6 月里程碑顺利交付',
          description: '对齐飞书、Notion、GitHub 与 Jira 的进度口径，完成两轮安全核验并向客户提交书面延期确认稿。',
          category: '项目交付',
          status: 'active',
          linkedDocs: [
            { name: '《排期表》v5', path: 'doc-schedule', status: 'ACTIVE' },
            { name: '《青屿项目主合同》v3', path: 'doc-contract', status: 'ACTIVE' },
          ],
          isolationScope: 'legacy_unscoped',
          updatedAt: now,
        },
        {
          id: 'goal-weekly-cadence',
          title: '建立跨平台每周自动汇总机制',
          description: '每周五自动汇总研发、产品与客户侧进展，减少人工来回复制粘贴。',
          category: '团队协作',
          status: 'active',
          linkedDocs: [
            { name: 'SOUL.md', path: 'SOUL.md', status: 'ACTIVE' },
          ],
          isolationScope: 'legacy_unscoped',
          updatedAt: now,
        },
      ],
    };

    this.load();
  }

  private load(): void {
    if (!fs.existsSync(this.profileFile)) return;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.profileFile, 'utf8')) as Partial<AgentProfileState>;
      this.state = { ...this.state, ...parsed };
      if (!this.state.scopedFeedInstructions) this.state.scopedFeedInstructions = {};
      if (!this.state.scopedSouls) this.state.scopedSouls = {};
      if (!this.state.personalMemories) this.state.personalMemories = {};

      // Compatible migration: legacy unscoped records are explicitly preserved as 'legacy_unscoped'
      // and NEVER auto-assigned to any organization, space, or user.
      if (Array.isArray(this.state.goals)) {
        for (const g of this.state.goals) {
          if (!g.isolationScope) {
            g.isolationScope = g.orgId && g.spaceId ? 'scoped' : 'legacy_unscoped';
          }
        }
      }
      if (Array.isArray(this.state.feedItems)) {
        for (const f of this.state.feedItems) {
          if (!f.isolationScope) {
            f.isolationScope = f.orgId && f.spaceId ? 'scoped' : 'legacy_unscoped';
          }
          // Sync suggestedPrompt <-> actionPrompt for Web/macOS/test compatibility
          const promptVal = f.suggestedPrompt || f.actionPrompt;
          if (promptVal) {
            f.suggestedPrompt = promptVal;
            f.actionPrompt = promptVal;
          }
        }
      }
      if (Array.isArray(this.state.activities)) {
        for (const a of this.state.activities) {
          if (!a.isolationScope) {
            a.isolationScope = a.orgId && a.spaceId ? 'scoped' : 'legacy_unscoped';
          }
        }
      }
      if (Array.isArray(this.state.approvals)) {
        for (const ap of this.state.approvals) {
          if (!ap.isolationScope) {
            ap.isolationScope = ap.orgId && ap.spaceId ? 'scoped' : 'legacy_unscoped';
          }
        }
      }
    } catch {
      // keep defaults
    }
  }

  private save(): void {
    const tmp = `${this.profileFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
    fs.renameSync(tmp, this.profileFile);
  }

  getSoul(query?: ScopeQuery): { content: string; updatedAt: string; scope: IsolationScope } {
    if (query?.orgId && query?.spaceId) {
      const key = orgSpaceKey(query.orgId, query.spaceId);
      const scoped = this.state.scopedSouls?.[key];
      if (scoped) return { content: scoped.content, updatedAt: scoped.updatedAt, scope: 'scoped' };
      return { content: DEFAULT_SOUL, updatedAt: this.state.soulUpdatedAt, scope: 'scoped' };
    }
    const content = fs.existsSync(this.soulFile) ? fs.readFileSync(this.soulFile, 'utf8') : DEFAULT_SOUL;
    return { content, updatedAt: this.state.soulUpdatedAt, scope: 'legacy_unscoped' };
  }

  setSoul(content: string, query?: ScopeQuery): { content: string; updatedAt: string; scope: IsolationScope } {
    const now = new Date().toISOString();
    if (query?.orgId && query?.spaceId) {
      if (!this.state.scopedSouls) this.state.scopedSouls = {};
      this.state.scopedSouls[orgSpaceKey(query.orgId, query.spaceId)] = {
        content,
        updatedAt: now,
        updatedBy: query.actorId,
      };
      this.save();
      return { content, updatedAt: now, scope: 'scoped' };
    }
    fs.writeFileSync(this.soulFile, content, 'utf8');
    this.state.soulUpdatedAt = now;
    this.save();
    return { content, updatedAt: now, scope: 'legacy_unscoped' };
  }

  getMemory(query?: ScopeQuery): { content: string; updatedAt: string; scope: IsolationScope } {
    if (query?.orgId && query?.actorId) {
      const key = orgActorKey(query.orgId, query.actorId);
      const personal = this.state.personalMemories?.[key];
      // Never leak legacy global MEMORY.md into a scoped user's personal memory!
      if (personal) return { content: personal.content, updatedAt: personal.updatedAt, scope: 'scoped' };
      return { content: '', updatedAt: '', scope: 'scoped' };
    }
    const content = fs.existsSync(this.memoryFile) ? fs.readFileSync(this.memoryFile, 'utf8') : DEFAULT_MEMORY;
    return { content, updatedAt: this.state.memoryUpdatedAt, scope: 'legacy_unscoped' };
  }

  setMemory(content: string, query?: ScopeQuery): { content: string; updatedAt: string; scope: IsolationScope } {
    const now = new Date().toISOString();
    if (query?.orgId && query?.actorId) {
      if (!this.state.personalMemories) this.state.personalMemories = {};
      this.state.personalMemories[orgActorKey(query.orgId, query.actorId)] = {
        content,
        updatedAt: now,
      };
      this.save();
      return { content, updatedAt: now, scope: 'scoped' };
    }
    fs.writeFileSync(this.memoryFile, content, 'utf8');
    this.state.memoryUpdatedAt = now;
    this.save();
    return { content, updatedAt: now, scope: 'legacy_unscoped' };
  }

  updateIdentity(patch: { name?: string; email?: string; inboxEnabled?: boolean }): AgentProfileState {
    if (patch.name !== undefined && patch.name.trim()) this.state.name = patch.name.trim();
    if (patch.email !== undefined && patch.email.trim()) this.state.email = patch.email.trim();
    if (patch.inboxEnabled !== undefined) this.state.inboxEnabled = patch.inboxEnabled;
    this.save();
    return this.getProfile();
  }

  recordActivity(item: Omit<AgentActivityItem, 'id' | 'timestamp'>): AgentActivityItem {
    const isolationScope: IsolationScope =
      item.isolationScope ?? (item.orgId && item.spaceId ? 'scoped' : 'legacy_unscoped');
    const entry: AgentActivityItem = {
      id: `act-${randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
      ...item,
      isolationScope,
    };
    this.state.activities.unshift(entry);
    this.state.activities = this.state.activities.slice(0, 200);
    this.save();
    return entry;
  }

  recordApproval(item: Omit<AgentApprovalItem, 'id' | 'timestamp'>): AgentApprovalItem {
    const isolationScope: IsolationScope =
      item.isolationScope ?? (item.orgId && item.spaceId ? 'scoped' : 'legacy_unscoped');
    const entry: AgentApprovalItem = {
      id: `apr-${randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
      ...item,
      isolationScope,
    };
    this.state.approvals.unshift(entry);
    this.state.approvals = this.state.approvals.slice(0, 200);
    this.save();
    return entry;
  }

  toggleScheduledTask(id: string, enabled?: boolean): AgentScheduledTask | undefined {
    const task = this.state.scheduledTasks.find((t) => t.id === id);
    if (!task) return undefined;
    task.enabled = enabled ?? !task.enabled;
    this.save();
    return task;
  }

  addScheduledTask(title: string, scheduleLabel: string, cadence: string, query?: ScopeQuery): AgentScheduledTask {
    const task: AgentScheduledTask = {
      id: `sch-${randomUUID().slice(0, 6)}`,
      title: title.trim(),
      scheduleLabel: scheduleLabel.trim() || 'Daily 09:00',
      cadence: cadence.trim() || 'Daily',
      enabled: true,
      orgId: query?.orgId,
      spaceId: query?.spaceId,
      isolationScope: query?.orgId && query?.spaceId ? 'scoped' : 'legacy_unscoped',
    };
    this.state.scheduledTasks.unshift(task);
    this.save();
    return task;
  }

  markInboxRead(id: string): AgentInboxMessage | undefined {
    const msg = this.state.inboxMessages.find((m) => m.id === id);
    if (!msg) return undefined;
    msg.read = true;
    this.save();
    return msg;
  }

  addInboxMessage(from: string, subject: string, preview: string): AgentInboxMessage {
    const msg: AgentInboxMessage = {
      id: `inb-${randomUUID().slice(0, 6)}`,
      from: from.trim() || 'teammate@yuanfan.example',
      subject: subject.trim(),
      preview: preview.trim(),
      receivedAt: new Date().toISOString(),
      read: false,
    };
    this.state.inboxMessages.unshift(msg);
    this.state.inboxMessages = this.state.inboxMessages.slice(0, 50);
    this.save();
    return msg;
  }

  listGoals(query?: ScopeQuery): AgentGoalItem[] {
    if (!Array.isArray(this.state.goals)) this.state.goals = [];
    return this.state.goals.filter((g) => matchesOrgSpace(g, query));
  }

  createGoal(input: {
    title: string;
    description?: string;
    category?: string;
    orgId?: string;
    spaceId?: string;
    ownerId?: string;
    linkedDocs?: Array<{ name: string; path: string; status: 'ACTIVE' | 'ARCHIVED'; version?: number }>;
    linkedRunIds?: string[];
    linkedArtifacts?: AgentGoalArtifactLink[];
    linkedWorkIds?: string[];
    subGoals?: Array<{ title: string; done?: boolean }>;
  }): AgentGoalItem {
    if (!Array.isArray(this.state.goals)) this.state.goals = [];
    const now = new Date().toISOString();
    const isScoped = Boolean(input.orgId && input.spaceId);
    const goal: AgentGoalItem = {
      id: `goal-${randomUUID().slice(0, 6)}`,
      title: input.title.trim(),
      description: (input.description ?? '').trim(),
      category: (input.category ?? '').trim() || '通用目标',
      status: 'active',
      linkedDocs: input.linkedDocs ?? [],
      orgId: input.orgId,
      spaceId: input.spaceId,
      ownerId: input.ownerId,
      isolationScope: isScoped ? 'scoped' : 'legacy_unscoped',
      subGoals: (input.subGoals ?? [])
        .filter((s) => s.title.trim())
        .map((s) => ({
          id: `sg-${randomUUID().slice(0, 6)}`,
          title: s.title.trim(),
          done: Boolean(s.done),
          updatedAt: now,
        })),
      discussions: [],
      linkedRunIds: input.linkedRunIds ?? [],
      linkedArtifacts: input.linkedArtifacts ?? [],
      linkedWorkIds: input.linkedWorkIds ?? [],
      updatedAt: now,
    };
    this.state.goals.unshift(goal);
    this.save();
    return goal;
  }

  updateGoal(
    id: string,
    patch: Partial<
      Pick<
        AgentGoalItem,
        | 'title'
        | 'description'
        | 'category'
        | 'status'
        | 'ownerId'
        | 'linkedDocs'
        | 'subGoals'
        | 'linkedRunIds'
        | 'linkedArtifacts'
        | 'linkedWorkIds'
      >
    >,
    query?: ScopeQuery
  ): AgentGoalItem | undefined {
    if (!Array.isArray(this.state.goals)) return undefined;
    const goal = this.state.goals.find((g) => g.id === id);
    if (!goal) return undefined;
    if ((query?.orgId || query?.spaceId) && !matchesOrgSpace(goal, query)) return undefined;
    if (patch.title !== undefined && patch.title.trim()) goal.title = patch.title.trim();
    if (patch.description !== undefined) goal.description = patch.description;
    if (patch.category !== undefined && patch.category.trim()) goal.category = patch.category.trim();
    if (patch.status !== undefined) goal.status = patch.status;
    if (patch.ownerId !== undefined) goal.ownerId = patch.ownerId;
    if (patch.linkedDocs !== undefined) goal.linkedDocs = patch.linkedDocs;
    if (patch.subGoals !== undefined) goal.subGoals = patch.subGoals;
    if (patch.linkedRunIds !== undefined) goal.linkedRunIds = patch.linkedRunIds;
    if (patch.linkedArtifacts !== undefined) goal.linkedArtifacts = patch.linkedArtifacts;
    if (patch.linkedWorkIds !== undefined) goal.linkedWorkIds = patch.linkedWorkIds;
    goal.updatedAt = new Date().toISOString();
    this.save();
    return goal;
  }

  addGoalDiscussion(
    id: string,
    actorId: string,
    text: string,
    query?: ScopeQuery
  ): AgentGoalItem | undefined {
    if (!Array.isArray(this.state.goals) || !text.trim()) return undefined;
    const goal = this.state.goals.find((g) => g.id === id);
    if (!goal) return undefined;
    if ((query?.orgId || query?.spaceId) && !matchesOrgSpace(goal, query)) return undefined;
    if (!Array.isArray(goal.discussions)) goal.discussions = [];
    const now = new Date().toISOString();
    goal.discussions.push({
      id: `gd-${randomUUID().slice(0, 6)}`,
      actorId: actorId.trim() || 'user',
      text: text.trim(),
      createdAt: now,
    });
    goal.updatedAt = now;
    this.save();
    return goal;
  }

  getFeedInstructions(query?: ScopeQuery): string {
    if (query?.orgId && query?.spaceId && query?.actorId) {
      return this.state.scopedFeedInstructions?.[feedScopeKey(query.orgId, query.spaceId, query.actorId)] ?? '';
    }
    return this.state.feedInstructions ?? '';
  }

  setFeedInstructions(text: string, query?: ScopeQuery): { feedInstructions: string; updatedAt: string } {
    const now = new Date().toISOString();
    if (query?.orgId && query?.spaceId && query?.actorId) {
      if (!this.state.scopedFeedInstructions) this.state.scopedFeedInstructions = {};
      this.state.scopedFeedInstructions[feedScopeKey(query.orgId, query.spaceId, query.actorId)] = text;
      this.save();
      return { feedInstructions: text, updatedAt: now };
    }
    this.state.feedInstructions = text;
    this.save();
    return { feedInstructions: text, updatedAt: now };
  }

  listFeedItems(query?: ScopeQuery): AgentFeedItem[] {
    if (!Array.isArray(this.state.feedItems)) this.state.feedItems = [];
    return this.state.feedItems.filter((item) => matchesActorScope(item, query));
  }

  appendFeedItems(
    items: Array<{
      kind: 'feed' | 'idea';
      category: string;
      title: string;
      summary: string;
      rationale?: string;
      sources?: AgentFeedSourceRef[];
      suggestedPrompt?: string;
      actionPrompt?: string;
    }>,
    query?: ScopeQuery
  ): AgentFeedItem[] {
    if (!Array.isArray(this.state.feedItems)) this.state.feedItems = [];
    const now = new Date().toISOString();
    const isScoped = Boolean(query?.orgId && query?.spaceId);
    const created: AgentFeedItem[] = items.map((it) => {
      const prompt = it.suggestedPrompt || it.actionPrompt || undefined;
      return {
        id: `fd-${randomUUID().slice(0, 8)}`,
        kind: it.kind === 'idea' ? 'idea' : 'feed',
        category: it.category || '工作建议',
        title: it.title,
        summary: it.summary,
        rationale: it.rationale,
        sources: it.sources,
        suggestedPrompt: prompt,
        actionPrompt: prompt,
        liked: false,
        adoptionState: 'none',
        orgId: query?.orgId,
        spaceId: query?.spaceId,
        actorId: query?.actorId,
        isolationScope: isScoped ? 'scoped' : 'legacy_unscoped',
        createdAt: now,
      };
    });
    this.state.feedItems = [...created, ...this.state.feedItems].slice(0, 200);
    this.save();
    return created;
  }

  toggleFeedLike(id: string, query?: ScopeQuery): AgentFeedItem | undefined {
    const item = (this.state.feedItems ?? []).find((x) => x.id === id);
    if (!item) return undefined;
    if ((query?.orgId || query?.spaceId || query?.actorId) && !matchesActorScope(item, query)) {
      return undefined;
    }
    item.liked = !item.liked;
    this.save();
    return item;
  }

  setFeedFeedback(
    id: string,
    feedback: 'more_like_this' | 'not_interested',
    query?: ScopeQuery
  ): AgentFeedItem | undefined {
    const item = (this.state.feedItems ?? []).find((x) => x.id === id);
    if (!item) return undefined;
    if ((query?.orgId || query?.spaceId || query?.actorId) && !matchesActorScope(item, query)) {
      return undefined;
    }
    item.feedback = feedback;
    this.save();
    return item;
  }

  setFeedAdoption(
    id: string,
    adoptionState: 'none' | 'drafted' | 'adopted',
    adoptedRunId?: string,
    query?: ScopeQuery
  ): AgentFeedItem | undefined {
    const item = (this.state.feedItems ?? []).find((x) => x.id === id);
    if (!item) return undefined;
    if ((query?.orgId || query?.spaceId || query?.actorId) && !matchesActorScope(item, query)) {
      return undefined;
    }
    item.adoptionState = adoptionState;
    if (adoptedRunId !== undefined) item.adoptedRunId = adoptedRunId;
    this.save();
    return item;
  }

  getProfile(query?: ScopeQuery) {
    const soul = this.getSoul(query);
    const memory = this.getMemory(query);
    const scoped = Boolean(query?.orgId && query?.spaceId);
    const activities = this.state.activities.filter((a) => matchesOrgSpace(a, query));
    const approvals = this.state.approvals.filter((ap) => matchesOrgSpace(ap, query));
    const scheduledTasks = this.state.scheduledTasks.filter((t) => matchesOrgSpace(t, query));
    return {
      name: this.state.name,
      email: this.state.email,
      inboxEnabled: this.state.inboxEnabled,
      feedInstructions: this.getFeedInstructions(query),
      soulUpdatedAt: soul.updatedAt,
      memoryUpdatedAt: memory.updatedAt,
      soul,
      memory,
      activities,
      approvals,
      scheduledTasks,
      inboxMessages: this.state.inboxMessages,
      goals: this.listGoals(query),
      feedItems: this.listFeedItems(query),
      isolationMode: scoped ? 'local_demo_isolation_no_server_auth' : 'legacy_unscoped',
      scope: scoped ? { orgId: query?.orgId, spaceId: query?.spaceId, actorId: query?.actorId } : undefined,
    };
  }
}
