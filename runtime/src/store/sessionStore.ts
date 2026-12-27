/**
 * Session records and the audit trail, persisted in the single SQLite database.
 *
 * Reads are served from an in-memory map that mirrors the `sessions` table; every mutation is
 * written through before it returns, so a crash can never leave the map ahead of the disk.
 */
import type { AuditEntry, DshSessionRecord, RunStatus } from '../types.js';
import { openArgoDatabase, type ArgoDatabase } from './sqliteDatabase.js';

export interface RunRecord {
  runId: string;
  traceId: string;
  argoSessionId: string;
  dshSessionId: string;
  workspacePath: string;
  spaceId: string;
  actorId: string;
  status: RunStatus;
  accumulatedText: string;
  contextUsed?: number;
  contextSize?: number;
  createdAt: string;
  updatedAt: string;
  /** Why a run ended `uncertain` (`interrupted_by_restart`, `timed_out`). */
  note?: string;
}

const TERMINAL_RUN_STATUSES: ReadonlySet<RunStatus> = new Set(['completed', 'stopped', 'uncertain', 'failed']);
export const INTERRUPTED_BY_RESTART = 'interrupted_by_restart';

export class SessionRecordStore {
  private readonly db: ArgoDatabase;
  private readonly records = new Map<string, DshSessionRecord>();

  constructor(dataDir: string) {
    this.db = openArgoDatabase(dataDir);
    this.load();
  }

  private load(): void {
    const rows = this.db.stmt('SELECT document FROM sessions').all() as Array<{ document: string }>;
    for (const row of rows) {
      try {
        const rec = JSON.parse(row.document) as DshSessionRecord;
        if (!rec?.argoSessionId) continue;
        // Clear any stale in-flight lock left over from a previous crash/exit, and persist that
        // so the durable row never claims a run that no process owns.
        if (rec.activeRunId) {
          rec.activeRunId = undefined;
          this.write(rec);
        }
        this.records.set(rec.argoSessionId, rec);
      } catch {
        // skip an unreadable row rather than failing the whole start
      }
    }
  }

  private write(record: DshSessionRecord): void {
    this.db
      .stmt(
        'INSERT INTO sessions (argo_session_id, space_id, owner_id, dsh_session_id, updated_at, document) VALUES (?, ?, ?, ?, ?, ?) ' +
          'ON CONFLICT(argo_session_id) DO UPDATE SET space_id = excluded.space_id, owner_id = excluded.owner_id, ' +
          'dsh_session_id = excluded.dsh_session_id, updated_at = excluded.updated_at, document = excluded.document'
      )
      .run(
        record.argoSessionId,
        record.spaceId,
        record.ownerId,
        record.dshSessionId,
        record.updatedAt,
        JSON.stringify(record)
      );
  }

  get(argoSessionId: string): DshSessionRecord | undefined {
    return this.records.get(argoSessionId);
  }

  findByDshSessionId(dshSessionId: string): DshSessionRecord | undefined {
    for (const rec of this.records.values()) {
      if (rec.dshSessionId === dshSessionId) return rec;
    }
    return undefined;
  }

  upsert(record: DshSessionRecord): void {
    record.updatedAt = new Date().toISOString();
    this.records.set(record.argoSessionId, record);
    this.write(record);
  }

  list(): DshSessionRecord[] {
    return Array.from(this.records.values());
  }

  appendAudit(entry: AuditEntry): void {
    this.db
      .stmt(
        'INSERT OR IGNORE INTO audit_logs (id, timestamp, space_id, actor_id, event, document) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(entry.id, entry.timestamp, entry.spaceId, entry.actorId, entry.event, JSON.stringify(entry));
  }

  recentAudit(limit = 50): AuditEntry[] {
    const rows = this.db
      .stmt('SELECT document FROM audit_logs ORDER BY timestamp DESC, seq DESC LIMIT ?')
      .all(Math.max(1, limit)) as Array<{ document: string }>;
    const entries: AuditEntry[] = [];
    for (const row of rows) {
      try {
        entries.push(JSON.parse(row.document) as AuditEntry);
      } catch {
        // skip an unreadable row
      }
    }
    return entries;
  }
}

/**
 * Durable run log. Lets `session.reconcile` answer what happened to the last run of a session even
 * after a restart, when the in-memory run table is gone.
 */
export class RunStore {
  private readonly db: ArgoDatabase;

  constructor(dataDir: string) {
    this.db = openArgoDatabase(dataDir);
  }

  upsert(run: RunRecord): void {
    this.db
      .stmt(
        'INSERT INTO runs (run_id, trace_id, argo_session_id, status, created_at, updated_at, document) VALUES (?, ?, ?, ?, ?, ?, ?) ' +
          'ON CONFLICT(run_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at, document = excluded.document'
      )
      .run(run.runId, run.traceId, run.argoSessionId, run.status, run.createdAt, run.updatedAt, JSON.stringify(run));
  }

  get(runId: string): RunRecord | undefined {
    const row = this.db.stmt('SELECT document FROM runs WHERE run_id = ?').get(runId) as
      | { document: string }
      | undefined;
    if (!row) return undefined;
    try {
      return JSON.parse(row.document) as RunRecord;
    } catch {
      return undefined;
    }
  }

  /** Newest first. */
  listBySession(argoSessionId: string): RunRecord[] {
    return this.decodeAll(
      this.db
        .stmt('SELECT document FROM runs WHERE argo_session_id = ? ORDER BY created_at DESC, run_id DESC')
        .all(argoSessionId) as Array<{ document: string }>
    );
  }

  /** Runs that were still in flight when the process last stopped (`submitted`, `running`, `stopping`). */
  listNonTerminal(): RunRecord[] {
    return this.decodeAll(
      this.db
        .stmt("SELECT document FROM runs WHERE status IN ('submitted', 'running', 'stopping') ORDER BY created_at ASC")
        .all() as Array<{ document: string }>
    );
  }

  /** Startup recovery: the outcome of `run` is unknown because no process was driving it any more. */
  markInterrupted(run: Pick<RunRecord, 'runId'>): void {
    const record = this.get(run.runId);
    if (!record || this.isTerminal(record.status)) return;
    this.upsert({ ...record, status: 'uncertain', note: INTERRUPTED_BY_RESTART });
  }

  /** The run a session should reconcile against: the newest one in the durable log, or `undefined`. */
  latestBySession(argoSessionId: string): RunRecord | undefined {
    return this.listBySession(argoSessionId)[0];
  }

  isTerminal(status: RunStatus): boolean {
    return TERMINAL_RUN_STATUSES.has(status);
  }

  private decodeAll(rows: Array<{ document: string }>): RunRecord[] {
    const runs: RunRecord[] = [];
    for (const row of rows) {
      try {
        runs.push(JSON.parse(row.document) as RunRecord);
      } catch {
        // skip an unreadable row
      }
    }
    return runs;
  }
}
