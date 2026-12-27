import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { ArgoPluginAuditEvent, ArgoPluginAuditRecord } from '../protocol.js';

/** Longest audit `detail`; the structured summary is compact, pnpm output is referenced, not copied. */
const MAX_DETAIL_LENGTH = 4096;

const PLUGIN_AUDIT_EVENTS: ReadonlySet<string> = new Set<ArgoPluginAuditEvent>([
  'plugin.install',
  'plugin.update',
  'plugin.enable',
  'plugin.disable',
  'plugin.remove',
  'plugin.cancel',
  'plugin.build_approval.requested',
  'plugin.build_approval.allowed',
  'plugin.build_approval.denied',
]);

export function isPluginAuditEvent(event: string): event is ArgoPluginAuditEvent {
  return PLUGIN_AUDIT_EVENTS.has(event);
}

/**
 * Append-only trail of plugin operations and build-script approval decisions (`<dataDir>/plugin-audit.jsonl`).
 * Host-scoped: plugin changes affect every session using the profile, so records carry no space or session id.
 */
export class PluginAuditLog {
  private readonly file: string;
  private readonly records: ArgoPluginAuditRecord[] = [];

  constructor(dataDir: string, options: { maxKept?: number } = {}) {
    this.maxKept = options.maxKept ?? 500;
    this.file = path.join(dataDir, 'plugin-audit.jsonl');
    fs.mkdirSync(dataDir, { recursive: true });
    if (fs.existsSync(this.file)) this.load();
  }

  private readonly maxKept: number;

  private load(): void {
    let lines: string[];
    try {
      lines = fs.readFileSync(this.file, 'utf8').split('\n');
    } catch {
      return;
    }
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed = JSON.parse(trimmed) as ArgoPluginAuditRecord;
        if (isPluginAuditEvent(parsed.event)) this.records.push(parsed);
      } catch {
        // Skip a torn or malformed line; the rest of the trail stays readable.
      }
    }
  }

  append(event: ArgoPluginAuditEvent, actorId: string, detail: string): ArgoPluginAuditRecord {
    const record: ArgoPluginAuditRecord = {
      id: `paudit-${randomUUID().slice(0, 12)}`,
      timestamp: new Date().toISOString(),
      event,
      actorId: actorId || 'user',
      detail: detail.length > MAX_DETAIL_LENGTH ? `${detail.slice(0, MAX_DETAIL_LENGTH)}…` : detail,
    };
    this.records.push(record);
    try {
      fs.appendFileSync(this.file, `${JSON.stringify(record)}\n`, { encoding: 'utf8', mode: 0o600 });
    } catch {
      // The audit trail must never block a management operation; the in-memory copy still answers reads.
    }
    return record;
  }

  /** Newest first. */
  recent(limit = 50): ArgoPluginAuditRecord[] {
    return this.records.slice(-Math.max(1, limit)).reverse();
  }
}
