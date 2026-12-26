import fs from 'node:fs';
import path from 'node:path';
import type { AuditEntry, DshSessionRecord } from './types.js';

export class SessionRecordStore {
  private readonly sessionsFile: string;
  private readonly auditFile: string;
  private readonly records = new Map<string, DshSessionRecord>();

  constructor(dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.sessionsFile = path.join(dataDir, 'sessions.json');
    this.auditFile = path.join(dataDir, 'audit.jsonl');
    this.load();
  }

  private load(): void {
    if (!fs.existsSync(this.sessionsFile)) return;
    try {
      const raw = fs.readFileSync(this.sessionsFile, 'utf8');
      const parsed = JSON.parse(raw) as DshSessionRecord[];
      for (const rec of parsed) {
        // Clear any stale in-flight lock left over from a previous crash/exit
        rec.activeRunId = undefined;
        this.records.set(rec.argoSessionId, rec);
      }
    } catch {
      // ignore malformed file
    }
  }

  private save(): void {
    const list = Array.from(this.records.values());
    const tmp = `${this.sessionsFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf8');
    fs.renameSync(tmp, this.sessionsFile);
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
    this.save();
  }

  list(): DshSessionRecord[] {
    return Array.from(this.records.values());
  }

  appendAudit(entry: AuditEntry): void {
    fs.appendFileSync(this.auditFile, JSON.stringify(entry) + '\n', 'utf8');
  }

  recentAudit(limit = 50): AuditEntry[] {
    if (!fs.existsSync(this.auditFile)) return [];
    const lines = fs
      .readFileSync(this.auditFile, 'utf8')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    return lines
      .slice(-limit)
      .reverse()
      .map((l) => {
        try {
          return JSON.parse(l) as AuditEntry;
        } catch {
          return null;
        }
      })
      .filter((x): x is AuditEntry => x !== null);
  }
}
