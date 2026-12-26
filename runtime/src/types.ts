export type ResumeState = 'new' | 'resumed' | 'unverified' | 'forked';

export type RunStatus =
  | 'submitted'
  | 'running'
  | 'completed'
  | 'stopping'
  | 'stopped'
  | 'uncertain'
  | 'failed';

export interface AuthorizedDocInput {
  id: string;
  name: string;
  version: number;
  body: string;
}

export interface WorkspaceArtifact {
  path: string;
  name: string;
  sizeBytes: number;
  ext: string;
  isOutput: boolean;
  updatedAt: string;
}

export interface TodoPlanItem {
  id: string;
  content: string;
  status: string;
}

export interface DshSessionRecord {
  argoSessionId: string;
  spaceId: string;
  ownerId: string;
  workId?: string;
  taskId?: string;
  dshSessionId: string;
  dshFingerprint: string;
  workspacePath: string;
  authorizedDocIds: string[];
  modelRoute: [string, string];
  activeRunId?: string;
  lastResumeState: ResumeState;
  lastTraceId?: string;
  lastContextUsed?: number;
  lastContextSize?: number;
  updatedAt: string;
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  spaceId: string;
  actorId: string;
  argoSessionId?: string;
  dshSessionId?: string;
  runId?: string;
  traceId?: string;
  event: string;
  detail: string;
}

export interface AskSessionRequest {
  argoSessionId?: string;
  spaceId: string;
  actorId: string;
  question: string;
  docs?: AuthorizedDocInput[];
  language?: 'zh' | 'en';
}

export interface SuperAgentRunRequest {
  argoSessionId?: string;
  spaceId: string;
  actorId: string;
  title?: string;
  prompt: string;
  docs?: AuthorizedDocInput[];
  language?: 'zh' | 'en';
}

export interface ExecuteTaskRequest {
  argoSessionId: string;
  spaceId: string;
  actorId: string;
  mode: 'initial' | 'revision' | 'new_session';
  taskTitle: string;
  goal: string;
  instruction?: string;
  previousDeliverable?: string;
  reviewNote?: string;
  docs?: AuthorizedDocInput[];
  outputLanguage?: 'zh' | 'en';
}

export interface RunStartResponse {
  runId: string;
  traceId: string;
  argoSessionId: string;
  dshSessionId: string;
  dshFingerprint: string;
  resumeState: ResumeState;
  workspacePath: string;
  modelLabel: string;
}

export interface RunSseEvent {
  type:
    | 'status'
    | 'text_delta'
    | 'reasoning_delta'
    | 'tool'
    | 'todo_update'
    | 'artifacts_update'
    | 'usage'
    | 'permission_denied'
    | 'completed'
    | 'stopped'
    | 'uncertain'
    | 'failed';
  timestamp: string;
  runId: string;
  traceId: string;
  argoSessionId: string;
  dshSessionId: string;
  payload: Record<string, unknown>;
}
