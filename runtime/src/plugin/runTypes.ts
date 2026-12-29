import http from 'node:http';
import type { AgentHandle } from '@deepseek-ai/dsh-agent';
import type { SessionId } from '@deepseek-ai/dsh-session';
import type {
  AuthorizedDocInput,
  DshSessionRecord,
  ResumeState,
  RunSseEvent,
  RunStartResponse,
  RunStatus,
} from '../types.js';

export interface LiveSessionEntry {
  argoSessionId: string;
  dshSessionId: SessionId;
  handle: AgentHandle;
  workspacePath: string;
}

export interface ActiveRun {
  runId: string;
  traceId: string;
  argoSessionId: string;
  dshSessionId: string;
  workspacePath: string;
  spaceId: string;
  actorId: string;
  status: RunStatus;
  accumulatedText: string;
  events: RunSseEvent[];
  subscribers: Set<http.ServerResponse>;
  createdAt: number;
  sawRunning: boolean;
  cancelRequested: boolean;
  timeoutHandle?: NodeJS.Timeout;
  turn?: number;
  contextUsed?: number;
  contextSize?: number;
}

export function formatSse(ev: RunSseEvent): string {
  return `event: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`;
}

export type EnsureSession = (params: {
  argoSessionId: string;
  spaceId: string;
  ownerId: string;
  workId?: string;
  taskId?: string;
  docs: AuthorizedDocInput[];
  forceNew?: boolean;
}) => Promise<{ entry: LiveSessionEntry; record: DshSessionRecord; resumeState: ResumeState }>;

export type StartRun = (params: {
  entry: LiveSessionEntry;
  record: DshSessionRecord;
  resumeState: ResumeState;
  promptText: string;
  spaceId: string;
  actorId: string;
}) => RunStartResponse;
