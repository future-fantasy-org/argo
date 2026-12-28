/**
 * One-time, repeatable import of the pre-SQLite JSON state files into the single database.
 *
 * Safety rules:
 * - Legacy files are read only. They are never rewritten or removed, so an older build can still open
 *   the data dir after a rollback.
 * - Each file imports inside one transaction together with its bookkeeping row: a crash mid-import
 *   leaves no partial state and the next start simply retries.
 * - Records are inserted with `INSERT OR IGNORE`: re-running never duplicates, and a record already in
 *   the database always wins over a stale file.
 * - A file that changed after it was imported (an older build wrote to it during a rollback) is
 *   re-imported additively, so nothing created while rolled back is lost on the next upgrade.
 * - A malformed file is skipped and recorded, matching the old stores' behaviour of starting from
 *   defaults instead of refusing to boot.
 *
 * `argo-secrets.json` is deliberately not here: credential material stays in the host secret adapter.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { SQLInputValue } from 'node:sqlite';
import type { ArgoDatabase } from './sqliteDatabase.js';

const IMPORT_MARKER_KEY = 'argo.legacy_json_import.v1';
const IDENTITY_PROFILE_KEY = 'argo.identity.profile';
const SUPERAGENT_POLICY_KEY = 'argo.superagent.policy';

/** Files written by builds before the single database, in import order. */
export const LEGACY_JSON_FILES = [
  'sessions.json',
  'audit.jsonl',
  'superagent-tickets.json',
  'superagent-evals.json',
  'superagent-policy.json',
  'agent-profile.json',
  'argo-kv.json',
] as const;

type LegacyFileName = (typeof LEGACY_JSON_FILES)[number];

export type LegacyImportStatus =
  | 'imported'
  /** Present before, absent now (archived by the user). Nothing to do. */
  | 'skipped_missing'
  /** Left untouched; the stores start from defaults for this file. */
  | 'invalid_json'
  /** Same mtime and size as when last imported. */
  | 'unchanged'
  /** Changed since the last import; new records were added, existing ones kept. */
  | 'reimported';

export interface LegacyImportFileReport {
  status: LegacyImportStatus;
  /** Rows inserted on the last import (0 when nothing was new). */
  inserted: number;
  /** Rows the file carried that the database already had (kept as they were). */
  skipped: number;
  linesUnreadable?: number;
  mtimeMs?: number;
  size?: number;
  at?: string;
}

export interface LegacyImportReport {
  files: Partial<Record<LegacyFileName, LegacyImportFileReport>>;
}

interface Counts {
  inserted: number;
  skipped: number;
}

type LegacyImporter = (db: ArgoDatabase, parsed: unknown) => Counts;

function readReport(db: ArgoDatabase): LegacyImportReport {
  const row = db.stmt('SELECT value FROM kv WHERE key = ?').get(IMPORT_MARKER_KEY) as
    | { value: string }
    | undefined;
  if (!row) return { files: {} };
  try {
    return JSON.parse(row.value) as LegacyImportReport;
  } catch {
    return { files: {} };
  }
}

function writeReport(db: ArgoDatabase, report: LegacyImportReport): void {
  db.stmt(
    'INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?) ' +
      'ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
  ).run(IMPORT_MARKER_KEY, JSON.stringify(report), new Date().toISOString());
}

/** `INSERT OR IGNORE` one row; reports whether the row was new. */
function insertIgnoring(db: ArgoDatabase, sql: string, ...params: SQLInputValue[]): boolean {
  return Number(db.stmt(sql).run(...params).changes) > 0;
}

function idOf(value: unknown, ...keys: string[]): string | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  for (const key of keys) {
    if (typeof record[key] === 'string' && record[key]) return record[key];
  }
  return undefined;
}

function stringField(value: unknown, key: string): string | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const field = (value as Record<string, unknown>)[key];
  return typeof field === 'string' && field ? field : undefined;
}

function parseJsonFile(filePath: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(fs.readFileSync(filePath, 'utf8')) };
  } catch {
    return { ok: false };
  }
}

function parseJsonLines(filePath: string): { lines: unknown[]; unreadable: number } {
  const lines: unknown[] = [];
  let unreadable = 0;
  for (const raw of fs.readFileSync(filePath, 'utf8').split('\n')) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    try {
      lines.push(JSON.parse(trimmed));
    } catch {
      unreadable += 1;
    }
  }
  return { lines, unreadable };
}

function upsertIgnoring(db: ArgoDatabase, sql: string, id: string | undefined, ...rest: SQLInputValue[]): Counts {
  if (!id) return { inserted: 0, skipped: 0 };
  return insertIgnoring(db, sql, id, ...rest) ? { inserted: 1, skipped: 0 } : { inserted: 0, skipped: 1 };
}

function addCounts(total: Counts, part: Counts): void {
  total.inserted += part.inserted;
  total.skipped += part.skipped;
}

const importSessions: LegacyImporter = (db, parsed) => {
  const total = { inserted: 0, skipped: 0 };
  if (!Array.isArray(parsed)) return total;
  for (const record of parsed) {
    const updatedAt = stringField(record, 'updatedAt') ?? new Date().toISOString();
    const document = JSON.stringify({ ...(record as object), updatedAt });
    addCounts(
      total,
      upsertIgnoring(
        db,
        'INSERT OR IGNORE INTO sessions (argo_session_id, space_id, owner_id, dsh_session_id, updated_at, document) VALUES (?, ?, ?, ?, ?, ?)',
        idOf(record, 'argoSessionId'),
        stringField(record, 'spaceId') ?? 'default',
        stringField(record, 'ownerId') ?? 'user',
        stringField(record, 'dshSessionId') ?? '',
        updatedAt,
        document
      )
    );
  }
  return total;
};

const importAuditLog: LegacyImporter = (db, parsed) => {
  const total = { inserted: 0, skipped: 0 };
  if (!Array.isArray(parsed)) return total;
  for (const line of parsed) {
    const document = JSON.stringify(line);
    // Legacy lines always carry an id; hash any that do not so a retry still cannot duplicate them.
    const id = idOf(line, 'id') ?? `legacy-${createHash('sha256').update(document).digest('hex').slice(0, 16)}`;
    addCounts(
      total,
      upsertIgnoring(
        db,
        'INSERT OR IGNORE INTO audit_logs (id, timestamp, space_id, actor_id, event, document) VALUES (?, ?, ?, ?, ?, ?)',
        id,
        stringField(line, 'timestamp') ?? new Date().toISOString(),
        stringField(line, 'spaceId') ?? 'unknown',
        stringField(line, 'actorId') ?? 'system',
        stringField(line, 'event') ?? 'unknown',
        document
      )
    );
  }
  return total;
};

const importTickets: LegacyImporter = (db, parsed) => {
  const total = { inserted: 0, skipped: 0 };
  if (!Array.isArray(parsed)) return total;
  for (const ticket of parsed) {
    const updatedAt = stringField(ticket, 'updatedAt') ?? new Date().toISOString();
    const document = JSON.stringify({ ...(ticket as object), updatedAt });
    addCounts(
      total,
      upsertIgnoring(
        db,
        'INSERT OR IGNORE INTO tickets (id, space_id, argo_session_id, stage, updated_at, document) VALUES (?, ?, ?, ?, ?, ?)',
        idOf(ticket, 'id'),
        stringField(ticket, 'spaceId') ?? 'local',
        stringField(ticket, 'argoSessionId') ?? '',
        stringField(ticket, 'stage') ?? 'blocked',
        updatedAt,
        document
      )
    );
  }
  return total;
};

const importEvalDecisions: LegacyImporter = (db, parsed) => {
  const total = { inserted: 0, skipped: 0 };
  if (!Array.isArray(parsed)) return total;
  for (const decision of parsed) {
    addCounts(
      total,
      upsertIgnoring(
        db,
        'INSERT OR IGNORE INTO eval_decisions (id, created_at, document) VALUES (?, ?, ?)',
        idOf(decision, 'id'),
        stringField(decision, 'createdAt') ?? new Date().toISOString(),
        JSON.stringify(decision)
      )
    );
  }
  return total;
};

const importPolicy: LegacyImporter = (db, parsed) => {
  if (!parsed || typeof parsed !== 'object') return { inserted: 0, skipped: 0 };
  const inserted = insertIgnoring(
    db,
    'INSERT OR IGNORE INTO kv (key, value, updated_at) VALUES (?, ?, ?)',
    SUPERAGENT_POLICY_KEY,
    JSON.stringify(parsed),
    new Date().toISOString()
  );
  return { inserted: inserted ? 1 : 0, skipped: inserted ? 0 : 1 };
};

const importIdentityProfile: LegacyImporter = (db, parsed) => {
  const total = { inserted: 0, skipped: 0 };
  if (!parsed || typeof parsed !== 'object') return total;
  const profile = parsed as Record<string, unknown>;

  const scalars: Record<string, unknown> = {};
  for (const key of ['name', 'email', 'inboxEnabled', 'feedInstructions', 'soulUpdatedAt', 'memoryUpdatedAt']) {
    if (profile[key] !== undefined) scalars[key] = profile[key];
  }
  const scalarsInserted = insertIgnoring(
    db,
    'INSERT OR IGNORE INTO kv (key, value, updated_at) VALUES (?, ?, ?)',
    IDENTITY_PROFILE_KEY,
    JSON.stringify(scalars),
    new Date().toISOString()
  );
  addCounts(total, { inserted: scalarsInserted ? 1 : 0, skipped: scalarsInserted ? 0 : 1 });

  const collections: Array<[unknown, string, string, string]> = [
    [profile.goals, 'goals', 'updatedAt', 'updated_at'],
    [profile.feedItems, 'proposals', 'createdAt', 'created_at'],
    [profile.activities, 'activities', 'timestamp', 'timestamp'],
    [profile.approvals, 'approvals', 'timestamp', 'timestamp'],
    [profile.scheduledTasks, 'schedules', '', ''],
    [profile.inboxMessages, 'inbox_messages', 'receivedAt', 'received_at'],
  ];
  for (const [list, table, timeField, timeColumn] of collections) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const id = idOf(item, 'id');
      if (!id) continue;
      const document = JSON.stringify(item);
      const stamp = stringField(item, timeField) ?? new Date().toISOString();
      const inserted =
        table === 'schedules'
          ? insertIgnoring(db, `INSERT OR IGNORE INTO ${table} (id, document) VALUES (?, ?)`, id, document)
          : insertIgnoring(
              db,
              `INSERT OR IGNORE INTO ${table} (id, ${timeColumn}, document) VALUES (?, ?, ?)`,
              id,
              stamp,
              document
            );
      addCounts(total, { inserted: inserted ? 1 : 0, skipped: inserted ? 0 : 1 });
    }
  }

  const scopedMaps: Array<[unknown, string]> = [
    [profile.scopedSouls, 'soul'],
    [profile.personalMemories, 'memory'],
  ];
  for (const [map, kind] of scopedMaps) {
    if (!map || typeof map !== 'object') continue;
    for (const [scopeKey, raw] of Object.entries(map as Record<string, unknown>)) {
      const entry = raw as { content?: string; updatedAt?: string; updatedBy?: string } | null;
      const content = typeof entry?.content === 'string' ? entry.content : '';
      const inserted = insertIgnoring(
        db,
        'INSERT OR IGNORE INTO memories (kind, scope_key, content, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)',
        kind,
        scopeKey,
        content,
        entry?.updatedAt ?? new Date().toISOString(),
        entry?.updatedBy ?? null
      );
      addCounts(total, { inserted: inserted ? 1 : 0, skipped: inserted ? 0 : 1 });
    }
  }
  if (profile.scopedFeedInstructions && typeof profile.scopedFeedInstructions === 'object') {
    const importedAt = new Date().toISOString();
    for (const [scopeKey, content] of Object.entries(profile.scopedFeedInstructions as Record<string, unknown>)) {
      const inserted = insertIgnoring(
        db,
        'INSERT OR IGNORE INTO memories (kind, scope_key, content, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)',
        'feed_instructions',
        scopeKey,
        typeof content === 'string' ? content : '',
        importedAt,
        null
      );
      addCounts(total, { inserted: inserted ? 1 : 0, skipped: inserted ? 0 : 1 });
    }
  }
  return total;
};

const importKv: LegacyImporter = (db, parsed) => {
  const total = { inserted: 0, skipped: 0 };
  if (!parsed || typeof parsed !== 'object') return total;
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (typeof value !== 'string') continue;
    const inserted = insertIgnoring(
      db,
      'INSERT OR IGNORE INTO kv (key, value, updated_at) VALUES (?, ?, ?)',
      key,
      value,
      new Date().toISOString()
    );
    addCounts(total, { inserted: inserted ? 1 : 0, skipped: inserted ? 0 : 1 });
  }
  return total;
};

const IMPORTERS: Record<LegacyFileName, { jsonl: boolean; run: LegacyImporter }> = {
  'sessions.json': { jsonl: false, run: importSessions },
  'audit.jsonl': { jsonl: true, run: importAuditLog },
  'superagent-tickets.json': { jsonl: false, run: importTickets },
  'superagent-evals.json': { jsonl: false, run: importEvalDecisions },
  'superagent-policy.json': { jsonl: false, run: importPolicy },
  'agent-profile.json': { jsonl: false, run: importIdentityProfile },
  'argo-kv.json': { jsonl: false, run: importKv },
};

/**
 * Brings the database up to date with any legacy files in `dataDir`. Safe to call on every start.
 * Returns the per-file outcome so the host can surface it in `runtime.health`.
 */
export function importLegacyJsonState(db: ArgoDatabase, dataDir: string): LegacyImportReport {
  const report = readReport(db);

  for (const file of LEGACY_JSON_FILES) {
    const filePath = path.join(dataDir, file);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(filePath);
    } catch {
      if (!report.files[file]) {
        report.files[file] = { status: 'skipped_missing', inserted: 0, skipped: 0 };
      }
      continue;
    }

    const previous = report.files[file];
    if (previous && previous.mtimeMs === stat.mtimeMs && previous.size === stat.size) {
      // Derived on every start rather than persisted: the stored report keeps the last import facts.
      if (previous.status === 'imported' || previous.status === 'reimported') {
        previous.status = 'unchanged';
      }
      continue;
    }

    const importer = IMPORTERS[file];
    const status: LegacyImportStatus = previous && previous.status !== 'skipped_missing' ? 'reimported' : 'imported';
    const parsed = importer.jsonl ? parseJsonLines(filePath) : parseJsonFile(filePath);
    if (!importer.jsonl && !(parsed as { ok: boolean }).ok) {
      report.files[file] = { status: 'invalid_json', inserted: 0, skipped: 0, mtimeMs: stat.mtimeMs, size: stat.size, at: new Date().toISOString() };
      db.transaction(() => writeReport(db, report));
      continue;
    }

    const lines = importer.jsonl ? (parsed as { lines: unknown[]; unreadable: number }) : undefined;
    const entry: LegacyImportFileReport = {
      status,
      inserted: 0,
      skipped: 0,
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      at: new Date().toISOString(),
      ...(lines ? { linesUnreadable: lines.unreadable } : {}),
    };
    report.files[file] = entry;
    db.transaction(() => {
      const counts = importer.run(db, lines ? lines.lines : (parsed as { value: unknown }).value);
      entry.inserted = counts.inserted;
      entry.skipped = counts.skipped;
      writeReport(db, report);
    });
  }

  return report;
}
