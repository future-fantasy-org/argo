/**
 * Single SQLite (WAL) database for `argo-host-node` — the one durable source of truth per data dir.
 *
 * Everything the host needs to survive a restart lives in `<dataDir>/argo.sqlite`: sessions, tickets,
 * runs, the `seq` event log, identity records, nodes and the dispatch ledger. The only state kept
 * outside is credential material, which stays in the host secret adapter by design.
 *
 * Uses Node 24's built-in `node:sqlite`; no native addon, no external database server.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { importLegacyJsonState, type LegacyImportReport } from './legacyJsonImport.js';

export const ARGO_SQLITE_FILE = 'argo.sqlite';

interface SchemaMigration {
  version: number;
  name: string;
  up(db: DatabaseSync): void;
}

/**
 * Lookup columns are real columns (indexed); nested, rarely-filtered structure stays in a `document`
 * JSON column so legacy records round-trip byte-for-byte. Add new migrations at the end; never edit one
 * that has shipped.
 */
const SCHEMA_MIGRATIONS: SchemaMigration[] = [
  {
    version: 1,
    name: 'initial-single-store',
    up(db) {
      db.exec(`
        CREATE TABLE kv (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE sessions (
          argo_session_id TEXT PRIMARY KEY,
          space_id TEXT NOT NULL,
          owner_id TEXT NOT NULL,
          dsh_session_id TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          document TEXT NOT NULL
        );
        CREATE INDEX sessions_by_dsh_session ON sessions (dsh_session_id);

        CREATE TABLE runs (
          run_id TEXT PRIMARY KEY,
          trace_id TEXT NOT NULL,
          argo_session_id TEXT NOT NULL,
          status TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          document TEXT NOT NULL
        );
        CREATE INDEX runs_by_session ON runs (argo_session_id);
        CREATE INDEX runs_by_status ON runs (status);

        -- Monotonic event stream backing GET /v1/rpc/events?fromSeq=. seq is never reused, even
        -- across restarts; rows are pruned from the old end only. Lookup columns are indexed, the
        -- full event (payload included) is document.
        CREATE TABLE run_events (
          seq INTEGER PRIMARY KEY,
          type TEXT NOT NULL,
          timestamp TEXT NOT NULL,
          run_id TEXT,
          worker_id TEXT,
          argo_session_id TEXT,
          document TEXT NOT NULL
        );
        CREATE INDEX run_events_by_run ON run_events (run_id);

        CREATE TABLE tickets (
          id TEXT PRIMARY KEY,
          space_id TEXT NOT NULL,
          argo_session_id TEXT NOT NULL,
          stage TEXT NOT NULL,
          node_id TEXT,
          updated_at TEXT NOT NULL,
          document TEXT NOT NULL,
          dispatch_json TEXT
        );
        CREATE INDEX tickets_by_space ON tickets (space_id);
        CREATE INDEX tickets_by_session ON tickets (argo_session_id);

        CREATE TABLE eval_decisions (
          id TEXT PRIMARY KEY,
          created_at TEXT NOT NULL,
          document TEXT NOT NULL
        );

        CREATE TABLE goals (
          id TEXT PRIMARY KEY,
          updated_at TEXT NOT NULL,
          document TEXT NOT NULL
        );

        CREATE TABLE proposals (
          id TEXT PRIMARY KEY,
          created_at TEXT NOT NULL,
          document TEXT NOT NULL
        );

        CREATE TABLE memories (
          kind TEXT NOT NULL,
          scope_key TEXT NOT NULL,
          content TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          updated_by TEXT,
          PRIMARY KEY (kind, scope_key)
        );

        CREATE TABLE schedules (
          id TEXT PRIMARY KEY,
          document TEXT NOT NULL
        );

        CREATE TABLE approvals (
          id TEXT PRIMARY KEY,
          timestamp TEXT NOT NULL,
          document TEXT NOT NULL
        );

        CREATE TABLE activities (
          id TEXT PRIMARY KEY,
          timestamp TEXT NOT NULL,
          document TEXT NOT NULL
        );

        CREATE TABLE inbox_messages (
          id TEXT PRIMARY KEY,
          received_at TEXT NOT NULL,
          document TEXT NOT NULL
        );

        CREATE TABLE audit_logs (
          seq INTEGER PRIMARY KEY AUTOINCREMENT,
          id TEXT NOT NULL UNIQUE,
          timestamp TEXT NOT NULL,
          space_id TEXT NOT NULL,
          actor_id TEXT NOT NULL,
          event TEXT NOT NULL,
          document TEXT NOT NULL
        );
        CREATE INDEX audit_logs_by_time ON audit_logs (timestamp);

        -- Node routing registry. Tokens are deliberately absent: they live in the secret adapter.
        CREATE TABLE nodes (
          id TEXT PRIMARY KEY,
          updated_at TEXT NOT NULL,
          document TEXT NOT NULL
        );

        -- Idempotency ledger for pool.dispatch: one row per idempotency key, so a retried or
        -- duplicated request binds to the worker the first attempt created.
        CREATE TABLE dispatches (
          idempotency_key TEXT PRIMARY KEY,
          target_node TEXT NOT NULL,
          status TEXT NOT NULL,
          ticket_id TEXT,
          worker_json TEXT,
          error TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);
    },
  },
];

export interface ArgoDatabase {
  readonly filePath: string;
  readonly dataDir: string;
  readonly sqlite: DatabaseSync;
  /** Outcome of this start's pass over the legacy JSON files (for `runtime.health`). */
  readonly legacyImport: LegacyImportReport;
  schemaVersion(): number;
  /** Cached prepared statement for `sql`. */
  stmt(sql: string): StatementSync;
  /** Runs `fn` inside one `BEGIN IMMEDIATE` transaction; rolls back on any throw. */
  transaction<T>(fn: () => T): T;
  close(): void;
}

const openDatabases = new Map<string, ArgoDatabase>();

function cacheKey(dataDir: string): string {
  fs.mkdirSync(dataDir, { recursive: true });
  return path.join(fs.realpathSync(dataDir), ARGO_SQLITE_FILE);
}

function applyMigrations(sqlite: DatabaseSync): number {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);
  const applied = new Set(
    (sqlite.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>).map(
      (row) => row.version
    )
  );
  let current = Math.max(0, ...applied);
  for (const migration of SCHEMA_MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    // SQLite DDL is transactional: a crash mid-migration leaves no half-applied schema.
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      migration.up(sqlite);
      sqlite
        .prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
        .run(migration.version, migration.name, new Date().toISOString());
      sqlite.exec('COMMIT');
    } catch (err) {
      sqlite.exec('ROLLBACK');
      throw err;
    }
    current = migration.version;
  }
  return current;
}

/**
 * Opens (and migrates) the single database for `dataDir`. Opening the same directory twice within a
 * process returns the same handle, so the stores below share one connection and one WAL file.
 */
export function openArgoDatabase(dataDir: string): ArgoDatabase {
  const key = cacheKey(dataDir);
  const existing = openDatabases.get(key);
  if (existing) return existing;

  const sqlite = new DatabaseSync(key);
  sqlite.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
  `);
  try {
    // Session content is personal data; keep the file readable by its owner only (best effort on Windows).
    fs.chmodSync(key, 0o600);
  } catch {
    // Windows ACLs handle user-local directory isolation
  }
  const schemaVersion = applyMigrations(sqlite);

  const statements = new Map<string, StatementSync>();
  let txDepth = 0;
  let legacyImport: LegacyImportReport = { files: {} };
  const database: ArgoDatabase = {
    filePath: key,
    dataDir: path.dirname(key),
    sqlite,
    get legacyImport() {
      return legacyImport;
    },
    schemaVersion: () => schemaVersion,
    stmt(sql) {
      let statement = statements.get(sql);
      if (!statement) {
        statement = sqlite.prepare(sql);
        statements.set(sql, statement);
      }
      return statement;
    },
    transaction<T>(fn: () => T): T {
      if (txDepth > 0) return fn();
      sqlite.exec('BEGIN IMMEDIATE');
      txDepth = 1;
      try {
        const result = fn();
        sqlite.exec('COMMIT');
        return result;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      } finally {
        txDepth = 0;
      }
    },
    close() {
      statements.clear();
      openDatabases.delete(key);
      sqlite.close();
    },
  };
  // Runs after the schema exists and before any store reads, so first access already sees legacy records.
  legacyImport = importLegacyJsonState(database, dataDir);
  openDatabases.set(key, database);
  return database;
}

/** Closes the handle for `dataDir` if this process opened one (tests and plugin teardown). */
export function closeArgoDatabase(dataDir: string): void {
  let key: string;
  try {
    key = cacheKey(dataDir);
  } catch {
    return;
  }
  openDatabases.get(key)?.close();
}

export function currentSchemaVersion(): number {
  return SCHEMA_MIGRATIONS[SCHEMA_MIGRATIONS.length - 1].version;
}
