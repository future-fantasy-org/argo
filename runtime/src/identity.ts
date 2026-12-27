import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { openArgoDatabase, type ArgoDatabase } from './store/sqliteDatabase.js';

/** Scalar profile fields; the collections live in their own tables. */
const PROFILE_KV_KEY = 'argo.identity.profile';

/** Row shapes kept in the `memories` table. */
type MemoryKind = 'soul' | 'memory' | 'feed_instructions';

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

const DEFAULT_MEMORY = '';
// Recognize only the byte-for-byte original seed. Never overwrite an edited MEMORY.md.
const legacyMemoryDigest = '1da3f4ed5d0c0a02bf9734179c87a3d869bd40b0c259851fae5f290433a60581';

/**
 * Agent identity, goals, proposals, memories, schedules, approvals, activities and inbox.
 * Collections are mirrored in memory and written through to the single SQLite database on `save()`.
 * `SOUL.md` / `MEMORY.md` stay files: they are user-editable documents, not JSON state.
 */
export class AgentIdentityStore {
  private readonly db: ArgoDatabase;
  private readonly soulFile: string;
  private readonly memoryFile: string;
  private state: AgentProfileState;

  constructor(dataDir: string) {
    this.db = openArgoDatabase(dataDir);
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
      approvals: [],
      scheduledTasks: [],
      inboxMessages: [],
      goals: [],
    };

    this.load();
    // Remove ONLY provably untouched legacy bootstrap entries using exact full-field SHA-256
    // fingerprints. Any record edited by a user (title, description, attachments, runs, status,
    // or a different ID) is strictly preserved.
    const sha256 = (value: string): string => createHash('sha256').update(value, 'utf8').digest('hex');

    const untouchedApprovals: Record<string, string> = {
      'apr-init-1': '写入产物 · output/',
      'apr-init-2': '读取资料 · 授权资料快照',
    };
    const approvalsBefore = this.state.approvals.length;
    this.state.approvals = this.state.approvals.filter(
      (a) =>
        !(
          untouchedApprovals[a.id] === a.title &&
          a.scope === 'always_allowed' &&
          a.isolationScope === 'legacy_unscoped' &&
          !a.detail
        ),
    );

    const untouchedTaskFingerprints = new Set([
      '6729a7d101cda557d550b2f0a1e0d874fcb060279255022099f06bf355a629a1',
      'aec2fd954afd9f38f06de6237f53871a3012bbecfa42400a439142635b0a56e3',
    ]);
    const tasksBefore = this.state.scheduledTasks.length;
    this.state.scheduledTasks = this.state.scheduledTasks.filter((t) => {
      const fp = sha256(`${t.id}\0${t.title}\0${t.scheduleLabel}\0${t.cadence}`);
      return !(
        untouchedTaskFingerprints.has(fp) &&
        t.enabled === true &&
        t.isolationScope === 'legacy_unscoped'
      );
    });

    const untouchedGoalFingerprints = new Set([
      '70434d7632e6c186247428a01e779f8a080ec5349f681f9b4e5ebcf71b4fbdd3',
      'c63298eb882fc5cdabd0d967d1a6fbcb5c1b9dc9fabb4031397f64fdab004f2d',
    ]);
    const goalsBefore = (this.state.goals ?? []).length;
    this.state.goals = (this.state.goals ?? []).filter((g) => {
      const fp = sha256(`${g.id}\0${g.title}\0${g.description}`);
      return !(
        untouchedGoalFingerprints.has(fp) &&
        g.isolationScope === 'legacy_unscoped' &&
        g.status === 'active' &&
        !g.linkedDocs?.length &&
        !g.linkedRunIds?.length &&
        !g.subGoals?.length &&
        !g.discussions?.length
      );
    });

    // Persist a strip right away so the tables show what the profile shows (idempotent on restart).
    if (
      approvalsBefore !== this.state.approvals.length ||
      tasksBefore !== this.state.scheduledTasks.length ||
      goalsBefore !== (this.state.goals ?? []).length
    ) {
      this.save();
    }
  }

  private readAll<T>(table: string): T[] {
    const rows = this.db.stmt(`SELECT document FROM ${table} ORDER BY rowid`).all() as Array<{
      document: string;
    }>;
    const items: T[] = [];
    for (const row of rows) {
      try {
        items.push(JSON.parse(row.document) as T);
      } catch {
        // skip an unreadable row
      }
    }
    return items;
  }

  private load(): void {
    const profileRow = this.db.stmt('SELECT value FROM kv WHERE key = ?').get(PROFILE_KV_KEY) as
      | { value: string }
      | undefined;
    if (profileRow) {
      try {
        const parsed = JSON.parse(profileRow.value) as Partial<AgentProfileState>;
        this.state = { ...this.state, ...parsed };
      } catch {
        // keep defaults
      }
    }
    if (!this.state.scopedFeedInstructions) this.state.scopedFeedInstructions = {};
    if (!this.state.scopedSouls) this.state.scopedSouls = {};
    if (!this.state.personalMemories) this.state.personalMemories = {};

    const memoryRows = this.db
      .stmt('SELECT kind, scope_key, content, updated_at, updated_by FROM memories ORDER BY rowid')
      .all() as Array<{ kind: MemoryKind; scope_key: string; content: string; updated_at: string; updated_by: string | null }>;
    for (const row of memoryRows) {
      if (row.kind === 'feed_instructions') {
        this.state.scopedFeedInstructions[row.scope_key] = row.content;
        continue;
      }
      const entry: ScopedTextEntry = { content: row.content, updatedAt: row.updated_at };
      if (row.updated_by) entry.updatedBy = row.updated_by;
      if (row.kind === 'soul') this.state.scopedSouls[row.scope_key] = entry;
      else this.state.personalMemories[row.scope_key] = entry;
    }

    this.state.activities = this.readAll<AgentActivityItem>('activities');
    this.state.approvals = this.readAll<AgentApprovalItem>('approvals');
    this.state.scheduledTasks = this.readAll<AgentScheduledTask>('schedules');
    this.state.inboxMessages = this.readAll<AgentInboxMessage>('inbox_messages');
    this.state.goals = this.readAll<AgentGoalItem>('goals');
    this.state.feedItems = this.readAll<AgentFeedItem>('proposals');

    // Compatible migration: legacy unscoped records are explicitly preserved as 'legacy_unscoped'
    // and NEVER auto-assigned to any organization, space, or user.
    for (const g of this.state.goals) {
      if (!g.isolationScope) {
        g.isolationScope = g.orgId && g.spaceId ? 'scoped' : 'legacy_unscoped';
      }
    }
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
    for (const a of this.state.activities) {
      if (!a.isolationScope) {
        a.isolationScope = a.orgId && a.spaceId ? 'scoped' : 'legacy_unscoped';
      }
    }
    for (const ap of this.state.approvals) {
      if (!ap.isolationScope) {
        ap.isolationScope = ap.orgId && ap.spaceId ? 'scoped' : 'legacy_unscoped';
      }
    }
  }

  /** Writes the whole profile snapshot in one transaction; readers never see a half-updated state. */
  private save(): void {
    const { name, email, inboxEnabled, feedInstructions, soulUpdatedAt, memoryUpdatedAt } = this.state;
    const { scopedSouls, personalMemories, scopedFeedInstructions } = this.state;
    const scalars = { name, email, inboxEnabled, feedInstructions, soulUpdatedAt, memoryUpdatedAt };
    this.db.transaction(() => {
      this.db
        .stmt(
          'INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?) ' +
            'ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
        )
        .run(PROFILE_KV_KEY, JSON.stringify(scalars), new Date().toISOString());

      const replace = (
        table: string,
        items: unknown[],
        columns: string[],
        stamp: (item: unknown) => string
      ) => {
        this.db.stmt(`DELETE FROM ${table}`).run();
        const insert = this.db.stmt(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`);
        for (const item of items) {
          const id = (item as { id?: string }).id;
          if (!id) continue;
          const document = JSON.stringify(item);
          if (columns.length === 2) insert.run(id, document);
          else insert.run(id, stamp(item), document);
        }
      };
      replace('goals', this.state.goals ?? [], ['id', 'updated_at', 'document'], (g) => (g as AgentGoalItem).updatedAt ?? '');
      replace('proposals', this.state.feedItems ?? [], ['id', 'created_at', 'document'], (f) => (f as AgentFeedItem).createdAt ?? '');
      replace('activities', this.state.activities, ['id', 'timestamp', 'document'], (a) => (a as AgentActivityItem).timestamp ?? '');
      replace('approvals', this.state.approvals, ['id', 'timestamp', 'document'], (a) => (a as AgentApprovalItem).timestamp ?? '');
      replace('schedules', this.state.scheduledTasks, ['id', 'document'], () => '');
      replace('inbox_messages', this.state.inboxMessages, ['id', 'received_at', 'document'], (m) => (m as AgentInboxMessage).receivedAt ?? '');

      this.db.stmt('DELETE FROM memories').run();
      const insertMemory = this.db.stmt(
        'INSERT INTO memories (kind, scope_key, content, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)'
      );
      const now = new Date().toISOString();
      for (const [key, text] of Object.entries(scopedFeedInstructions ?? {})) {
        insertMemory.run('feed_instructions', key, text, now, null);
      }
      for (const [key, entry] of Object.entries(scopedSouls ?? {})) {
        insertMemory.run('soul', key, entry.content, entry.updatedAt, entry.updatedBy ?? null);
      }
      for (const [key, entry] of Object.entries(personalMemories ?? {})) {
        insertMemory.run('memory', key, entry.content, entry.updatedAt, null);
      }
    });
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
    const untouched = createHash('sha256').update(content).digest('hex') === legacyMemoryDigest;
    return { content: untouched ? '' : content, updatedAt: this.state.memoryUpdatedAt, scope: 'legacy_unscoped' };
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
      from: from.trim() || '',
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
