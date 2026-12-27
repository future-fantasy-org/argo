/**
 * Durable `argo.event` log backed by the `run_events` table.
 *
 * `seq` continues from the highest persisted value, so a client that reconnects after a host restart
 * with `fromSeq=<last seen>` receives exactly the events it missed. Old events are pruned beyond
 * `retention`; a client whose `fromSeq` fell out of that window observes a gap in `seq` and refetches
 * a snapshot, which every client already does for gaps.
 */
import type { ArgoEventLogBounds, ArgoStreamEvent } from '../protocol.js';
import type { ArgoKernelEventLog } from '../kernel/router.js';
import type { ArgoDatabase } from './sqliteDatabase.js';

/** Events kept for replay. Streaming runs emit a few hundred events per minute at most. */
export const DEFAULT_EVENT_LOG_RETENTION = 20000;
/** Parity with the former in-memory ring buffer: a client starting from `fromSeq=0` gets the tail. */
const INITIAL_REPLAY_LIMIT = 1000;
const PRUNE_EVERY_N_EVENTS = 500;

export class SqliteEventLog implements ArgoKernelEventLog {
  private readonly db: ArgoDatabase;
  private readonly retention: number;
  private latest: number;
  private sincePrune = 0;

  constructor(db: ArgoDatabase, retention = DEFAULT_EVENT_LOG_RETENTION) {
    this.db = db;
    this.retention = Math.max(INITIAL_REPLAY_LIMIT, retention);
    const row = db
      .stmt('SELECT COALESCE(MAX(seq), 0) AS latest FROM run_events')
      .get() as { latest: number };
    this.latest = Number(row.latest);
    this.prune();
  }

  get latestSeq(): number {
    return this.latest;
  }

  append(event: ArgoStreamEvent): void {
    this.db
      .stmt(
        'INSERT INTO run_events (seq, type, timestamp, run_id, worker_id, argo_session_id, document) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        event.seq,
        event.type,
        event.timestamp,
        event.runId ?? null,
        event.workerId ?? null,
        event.argoSessionId ?? null,
        JSON.stringify(event)
      );
    this.latest = Math.max(this.latest, event.seq);
    if (++this.sincePrune >= PRUNE_EVERY_N_EVENTS) {
      this.sincePrune = 0;
      this.prune();
    }
  }

  since(fromSeq: number): ArgoStreamEvent[] {
    const rows =
      fromSeq <= 0
        ? (this.db
            .stmt('SELECT document FROM run_events ORDER BY seq DESC LIMIT ?')
            .all(INITIAL_REPLAY_LIMIT) as Array<{ document: string }>).reverse()
        : (this.db
            .stmt('SELECT document FROM run_events WHERE seq > ? ORDER BY seq ASC')
            .all(fromSeq) as Array<{ document: string }>);
    const events: ArgoStreamEvent[] = [];
    for (const row of rows) {
      try {
        events.push(JSON.parse(row.document) as ArgoStreamEvent);
      } catch {
        // A row that cannot be parsed is skipped rather than failing the whole replay.
      }
    }
    return events;
  }

  bounds(): ArgoEventLogBounds {
    const row = this.db
      .stmt('SELECT COALESCE(MIN(seq), 0) AS earliest, COUNT(*) AS retained FROM run_events')
      .get() as { earliest: number; retained: number };
    return { earliestSeq: Number(row.earliest), latestSeq: this.latest, retainedEvents: Number(row.retained) };
  }

  /** Drops events older than the retention window. Only ever removes from the old end. */
  prune(): void {
    const cutoff = this.latest - this.retention;
    if (cutoff > 0) {
      this.db.stmt('DELETE FROM run_events WHERE seq <= ?').run(cutoff);
    }
  }
}
