/**
 * Node routing registry, persisted in the single SQLite database.
 *
 * `local` is this host and is never stored. Every remote `argo-host-node` gateway the user registered is
 * one row in `nodes`; its bearer token lives in the host secret adapter, never in the database. The
 * routing default (`runtime.nodes.select`) is one `kv` entry.
 */
import type { ArgoNodeDescriptor, ArgoTargetNode } from '../protocol.js';
import { openArgoDatabase, type ArgoDatabase } from './sqliteDatabase.js';

export const LOCAL_NODE = 'local' as const;
/** Secret-adapter key of a remote node's bearer token. */
export const nodeTokenSecretKey = (name: string): string => `argo.node.${name}.token`;

const SELECTED_KEY = 'argo.nodes.selected';
/** Remote node name: lowercase letter or digit, then lowercase letters, digits and dashes. */
const NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/;

export const isRemoteNodeId = (id: string): id is `remote:${string}` => id.startsWith('remote:');

export function remoteName(id: ArgoTargetNode): string {
  return isRemoteNodeId(id) ? id.slice('remote:'.length) : id;
}

/** Normalizes a user-supplied name (`b`, `remote:b`); throws `Error` when it is not a valid node name. */
export function normalizeRemoteName(input: string): string {
  const name = input.trim().replace(/^remote:/, '');
  if (!NAME_PATTERN.test(name)) {
    throw new Error(
      `Invalid node id "${input}": use lowercase letters, digits and dashes (max 32 characters, may be prefixed with "remote:")`
    );
  }
  return name;
}

export class NodeRegistryStore {
  private readonly db: ArgoDatabase;
  private readonly nodes = new Map<string, ArgoNodeDescriptor>();

  constructor(dataDir: string) {
    this.db = openArgoDatabase(dataDir);
    const rows = this.db.stmt('SELECT document FROM nodes').all() as Array<{ document: string }>;
    for (const row of rows) {
      try {
        const node = JSON.parse(row.document) as ArgoNodeDescriptor;
        if (node?.id && isRemoteNodeId(node.id)) this.nodes.set(node.id, node);
      } catch {
        // skip an unreadable row rather than failing the whole start
      }
    }
  }

  list(): ArgoNodeDescriptor[] {
    return Array.from(this.nodes.values()).sort((a, b) => a.id.localeCompare(b.id));
  }

  get(id: ArgoTargetNode): ArgoNodeDescriptor | undefined {
    return this.nodes.get(id);
  }

  upsert(node: ArgoNodeDescriptor): void {
    node.updatedAt = new Date().toISOString();
    this.nodes.set(node.id, node);
    this.db
      .stmt(
        'INSERT INTO nodes (id, updated_at, document) VALUES (?, ?, ?) ' +
          'ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at, document = excluded.document'
      )
      .run(node.id, node.updatedAt, JSON.stringify(node));
  }

  /** Unknown ids are ignored; the routing default falls back to `local` when its node is gone. */
  remove(id: ArgoTargetNode): boolean {
    if (!this.nodes.delete(id)) return false;
    this.db.stmt('DELETE FROM nodes WHERE id = ?').run(id);
    if (this.getSelected() === id) this.setSelected(LOCAL_NODE);
    return true;
  }

  /** The node that receives dispatches naming no `targetNode`. */
  getSelected(): ArgoTargetNode {
    const row = this.db.stmt('SELECT value FROM kv WHERE key = ?').get(SELECTED_KEY) as
      | { value: string }
      | undefined;
    let selected: string = LOCAL_NODE;
    if (row) {
      try {
        selected = JSON.parse(row.value) as string;
      } catch {
        // fall through to the default below
      }
    }
    // A selected remote that was removed (or never existed in this data dir) must not silently
    // capture dispatches; fall back to the host itself.
    return selected === LOCAL_NODE || this.nodes.has(selected) ? (selected as ArgoTargetNode) : LOCAL_NODE;
  }

  setSelected(target: ArgoTargetNode): void {
    this.db
      .stmt(
        'INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?) ' +
          'ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
      )
      .run(SELECTED_KEY, JSON.stringify(target), new Date().toISOString());
  }
}
