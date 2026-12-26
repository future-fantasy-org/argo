import fs from 'node:fs';
import path from 'node:path';
import type { AuthorizedDocInput, WorkspaceArtifact } from './types.js';
import { ARGO_RPC_ERROR_CODES, ArgoRpcDomainError } from './protocol.js';
import { computeContentEtag } from './kernel/router.js';

function sanitizeSegment(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9._\-\u4e00-\u9fff]+/g, '_').replace(/^_+|_+$/g, '');
  return cleaned.length > 0 ? cleaned.slice(0, 64) : 'item';
}

export class WorkspaceMaterializer {
  private readonly rootDir: string;

  constructor(dataDir: string) {
    this.rootDir = path.join(dataDir, 'workspaces');
    fs.mkdirSync(this.rootDir, { recursive: true });
  }

  /**
   * Materialize authorized reference docs into docs/ (read-only) and prepare an
   * output/ directory where the Super Agent can write real deliverables.
   */
  materialize(spaceId: string, argoSessionId: string, docs: AuthorizedDocInput[]): string {
    const wsDir = path.join(this.rootDir, sanitizeSegment(spaceId), sanitizeSegment(argoSessionId));
    const docsDir = path.join(wsDir, 'docs');
    const outputDir = path.join(wsDir, 'output');
    fs.mkdirSync(docsDir, { recursive: true });
    fs.mkdirSync(outputDir, { recursive: true });

    // Refresh docs/ snapshots while keeping output/ deliverables intact across turns
    for (const entry of fs.readdirSync(docsDir)) {
      const full = path.join(docsDir, entry);
      try {
        fs.chmodSync(full, 0o644);
      } catch {
        // ignore
      }
      fs.rmSync(full, { recursive: true, force: true });
    }

    const manifestLines: string[] = [
      '# Argo Super Agent 工作区清单',
      '',
      `- 工作空间：${spaceId}`,
      `- 会话编号：${argoSessionId}`,
      '- 参考资料目录：`docs/`（只读）',
      '- 产物输出目录：`output/`（可写入报告、Markdown、HTML、CSV、脚本等产物）',
      '',
    ];

    if (docs.length === 0) {
      manifestLines.push('本轮未附加内部参考资料。可直接执行规划、联网调研、脚本分析并在 `output/` 中产出文件。');
    } else {
      manifestLines.push('以下文件为当前获准读取的参考资料快照：', '');
      for (const doc of docs) {
        const filename = `${sanitizeSegment(doc.id)}-v${doc.version}-${sanitizeSegment(doc.name)}.md`;
        const filePath = path.join(docsDir, filename);
        const content = [
          `<!-- argo-doc-id: ${doc.id} | version: v${doc.version} | name: ${doc.name} -->`,
          `# ${doc.name} (v${doc.version})`,
          '',
          doc.body,
          '',
        ].join('\n');
        fs.writeFileSync(filePath, content, { encoding: 'utf8', mode: 0o644 });
        fs.chmodSync(filePath, 0o444);
        manifestLines.push(`- \`docs/${filename}\` — 《${doc.name}》 v${doc.version}`);
      }
    }

    const manifestPath = path.join(wsDir, 'MANIFEST.md');
    try {
      fs.chmodSync(manifestPath, 0o644);
    } catch {
      // ignore
    }
    fs.writeFileSync(manifestPath, manifestLines.join('\n') + '\n', { encoding: 'utf8', mode: 0o644 });

    return fs.realpathSync(wsDir);
  }

  exists(workspacePath: string): boolean {
    try {
      return fs.existsSync(workspacePath) && fs.statSync(workspacePath).isDirectory();
    } catch {
      return false;
    }
  }

  /**
   * Scan the workspace recursively (up to depth 4) and return files sorted with
   * generated output/ artifacts first, then newest first.
   */
  listArtifacts(workspacePath: string): WorkspaceArtifact[] {
    if (!this.exists(workspacePath)) return [];
    const results: WorkspaceArtifact[] = [];

    const walk = (dir: string, depth: number) => {
      if (depth > 4) return;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full, depth + 1);
        } else if (entry.isFile()) {
          try {
            const stat = fs.statSync(full);
            const rel = path.relative(workspacePath, full).split(path.sep).join('/');
            const ext = path.extname(entry.name).replace(/^\./, '').toLowerCase();
            const isOutput = rel.startsWith('output/') || (!rel.startsWith('docs/') && rel !== 'MANIFEST.md');
            results.push({
              path: rel,
              name: entry.name,
              sizeBytes: stat.size,
              ext,
              isOutput,
              updatedAt: stat.mtime.toISOString(),
            });
          } catch {
            // ignore transient file
          }
        }
      }
    };

    walk(workspacePath, 0);
    results.sort((a, b) => {
      if (a.isOutput !== b.isOutput) return a.isOutput ? -1 : 1;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
    return results;
  }

  readArtifact(
    workspacePath: string,
    relPath: string
  ): { path: string; content: string; etag: string; sizeBytes: number; truncated: boolean } {
    const resolved = path.resolve(workspacePath, relPath);
    const canonical = fs.realpathSync(resolved);
    const rel = path.relative(workspacePath, canonical);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error('Path escapes workspace');
    }
    const stat = fs.statSync(canonical);
    const maxBytes = 256 * 1024;
    const raw = fs.readFileSync(canonical);
    const truncated = raw.byteLength > maxBytes;
    const fullText = raw.toString('utf8');
    const content = (truncated ? raw.subarray(0, maxBytes) : raw).toString('utf8');
    return {
      path: rel.split(path.sep).join('/'),
      content,
      etag: computeContentEtag(fullText),
      sizeBytes: stat.size,
      truncated,
    };
  }

  writeArtifactChecked(
    workspacePath: string,
    relPath: string,
    content: string,
    options?: { expectedEtag?: string; sourceTruncated?: boolean }
  ): { path: string; content: string; etag: string; sizeBytes: number; truncated: boolean } {
    if (options?.sourceTruncated === true) {
      throw new ArgoRpcDomainError(
        ARGO_RPC_ERROR_CODES.TRUNCATED_WRITE_FORBIDDEN,
        'Cannot overwrite a file using truncated preview content'
      );
    }
    const resolved = path.resolve(workspacePath, relPath);
    if (options?.expectedEtag && fs.existsSync(resolved)) {
      const currentRaw = fs.readFileSync(resolved, 'utf8');
      const currentEtag = computeContentEtag(currentRaw);
      if (currentEtag !== options.expectedEtag) {
        throw new ArgoRpcDomainError(
          ARGO_RPC_ERROR_CODES.ETAG_MISMATCH,
          `ETag mismatch for ${relPath}`,
          { expectedEtag: options.expectedEtag, currentEtag }
        );
      }
    }
    const saved = this.writeArtifact(workspacePath, relPath, content);
    return {
      path: saved.path,
      content,
      etag: computeContentEtag(content),
      sizeBytes: saved.sizeBytes,
      truncated: false,
    };
  }

  writeArtifact(workspacePath: string, relPath: string, content: string): { path: string; sizeBytes: number } {
    const resolved = path.resolve(workspacePath, relPath);
    const parent = path.dirname(resolved);
    fs.mkdirSync(parent, { recursive: true });
    const canonicalParent = fs.realpathSync(parent);
    const canonicalTarget = path.join(canonicalParent, path.basename(resolved));
    const rel = path.relative(workspacePath, canonicalTarget);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error('Path escapes workspace');
    }
    if (rel.startsWith('docs/')) {
      throw new Error('Reference docs/ snapshots are read-only');
    }
    fs.writeFileSync(canonicalTarget, content, { encoding: 'utf8', mode: 0o644 });
    const stat = fs.statSync(canonicalTarget);
    return { path: rel.split(path.sep).join('/'), sizeBytes: stat.size };
  }
}
