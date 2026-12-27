import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DesktopBridgeError } from '../shared/bridge.js';

export interface FileFilterSpec {
  name: string;
  extensions: string[];
}

export interface SelectFilesOptions {
  mode?: 'file' | 'directory';
  multiSelections?: boolean;
  title?: string;
  filters?: FileFilterSpec[];
}

export interface AuthorizedFileDescriptor {
  grantId: string;
  name: string;
  extension: string;
  size: number;
  isDirectory: boolean;
}

export interface OpenDialogResultLike {
  canceled: boolean;
  filePaths: string[];
}

export interface DialogAdapter {
  showOpenDialog(
    browserWindow: unknown,
    options: {
      title?: string;
      properties: Array<'openFile' | 'openDirectory' | 'multiSelections' | 'dontAddToRecent'>;
      filters?: FileFilterSpec[];
    }
  ): Promise<OpenDialogResultLike>;
}

export interface ShellAdapter {
  openPath(fullPath: string): Promise<string>;
  showItemInFolder(fullPath: string): void;
}

interface GrantedFileEntry {
  grantId: string;
  webContentsId: number;
  realPath: string;
  isDirectory: boolean;
  grantedAt: number;
}

const GRANT_ID_PATTERN = /^[a-f0-9]{24}$/;
const SAFE_EXTENSION_PATTERN = /^[a-zA-Z0-9]{1,16}$/;
const MAX_GRANTS_PER_WINDOW = 256;

export function validateSelectFilesOptions(raw: unknown): Required<Pick<SelectFilesOptions, 'mode' | 'multiSelections'>> & {
  title?: string;
  filters?: FileFilterSpec[];
} {
  if (raw === undefined || raw === null) {
    return { mode: 'file', multiSelections: false };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new DesktopBridgeError('INVALID_PARAMS', 'File selection options must be an object');
  }
  const obj = raw as Record<string, unknown>;
  const mode = obj.mode === undefined ? 'file' : obj.mode;
  if (mode !== 'file' && mode !== 'directory') {
    throw new DesktopBridgeError('INVALID_PARAMS', 'mode must be "file" or "directory"');
  }

  const multiSelections = obj.multiSelections === undefined ? false : obj.multiSelections;
  if (typeof multiSelections !== 'boolean') {
    throw new DesktopBridgeError('INVALID_PARAMS', 'multiSelections must be a boolean');
  }

  let title: string | undefined;
  if (obj.title !== undefined) {
    if (typeof obj.title !== 'string' || obj.title.trim().length === 0 || obj.title.length > 120) {
      throw new DesktopBridgeError('INVALID_PARAMS', 'title must be a non-empty string up to 120 characters');
    }
    title = obj.title.trim();
  }

  let filters: FileFilterSpec[] | undefined;
  if (obj.filters !== undefined) {
    if (!Array.isArray(obj.filters) || obj.filters.length > 16) {
      throw new DesktopBridgeError('INVALID_PARAMS', 'filters must be an array of at most 16 items');
    }
    filters = obj.filters.map((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw new DesktopBridgeError('INVALID_PARAMS', 'Each filter must be an object');
      }
      const filterObj = item as Record<string, unknown>;
      if (typeof filterObj.name !== 'string' || !filterObj.name.trim() || filterObj.name.length > 64) {
        throw new DesktopBridgeError('INVALID_PARAMS', 'Filter name must be a non-empty string up to 64 characters');
      }
      if (!Array.isArray(filterObj.extensions) || filterObj.extensions.length === 0 || filterObj.extensions.length > 32) {
        throw new DesktopBridgeError('INVALID_PARAMS', 'Filter extensions must be a non-empty array');
      }
      const extensions = filterObj.extensions.map((ext) => {
        if (typeof ext !== 'string' || !SAFE_EXTENSION_PATTERN.test(ext)) {
          throw new DesktopBridgeError('INVALID_PARAMS', 'Filter extensions must be alphanumeric');
        }
        return ext.toLowerCase();
      });
      return { name: filterObj.name.trim(), extensions };
    });
  }

  return { mode, multiSelections, title, filters };
}

export function validateGrantId(raw: unknown): string {
  if (typeof raw !== 'string' || !GRANT_ID_PATTERN.test(raw)) {
    throw new DesktopBridgeError('INVALID_PARAMS', 'Invalid file grantId');
  }
  return raw;
}

/**
 * Mediates native OS file selection and opening strictly via opaque per-window grants.
 * Renderers can never supply arbitrary file paths to open or reveal on the host OS.
 * Kept strictly separate from DSH task workspace writes.
 */
export class NativeFileAccessService {
  private readonly dialog: DialogAdapter;
  private readonly shell: ShellAdapter;
  private readonly grants = new Map<string, GrantedFileEntry>();

  constructor(options: { dialog: DialogAdapter; shell: ShellAdapter }) {
    this.dialog = options.dialog;
    this.shell = options.shell;
  }

  async selectFiles(
    webContentsId: number,
    ownerWindow: unknown,
    rawOptions?: unknown
  ): Promise<{ canceled: boolean; files: AuthorizedFileDescriptor[] }> {
    const opts = validateSelectFilesOptions(rawOptions);
    const properties: Array<'openFile' | 'openDirectory' | 'multiSelections' | 'dontAddToRecent'> = [
      opts.mode === 'directory' ? 'openDirectory' : 'openFile',
      'dontAddToRecent',
    ];
    if (opts.multiSelections) {
      properties.push('multiSelections');
    }

    const result = await this.dialog.showOpenDialog(ownerWindow, {
      title: opts.title,
      properties,
      filters: opts.mode === 'file' ? opts.filters : undefined,
    });

    if (result.canceled || !Array.isArray(result.filePaths) || result.filePaths.length === 0) {
      return { canceled: true, files: [] };
    }

    const files: AuthorizedFileDescriptor[] = [];
    for (const candidate of result.filePaths) {
      if (typeof candidate !== 'string' || !candidate) continue;
      let realPath: string;
      let stat: fs.Stats;
      try {
        realPath = fs.realpathSync(candidate);
        stat = fs.statSync(realPath);
      } catch {
        continue;
      }

      const grantId = this.issueGrant(webContentsId, realPath, stat.isDirectory());
      files.push({
        grantId,
        name: path.basename(realPath),
        extension: stat.isDirectory() ? '' : path.extname(realPath).replace(/^\./, '').toLowerCase(),
        size: stat.isDirectory() ? 0 : stat.size,
        isDirectory: stat.isDirectory(),
      });
    }

    return { canceled: false, files };
  }

  async openAuthorizedFile(webContentsId: number, rawGrantId: unknown): Promise<{ ok: true }> {
    const entry = this.resolveVerifiedGrant(webContentsId, rawGrantId);
    const errorMessage = await this.shell.openPath(entry.realPath);
    if (errorMessage && errorMessage.trim()) {
      throw new DesktopBridgeError('INTERNAL_ERROR', 'Failed to open authorized file in default OS application');
    }
    return { ok: true };
  }

  revealAuthorizedFile(webContentsId: number, rawGrantId: unknown): { ok: true } {
    const entry = this.resolveVerifiedGrant(webContentsId, rawGrantId);
    this.shell.showItemInFolder(entry.realPath);
    return { ok: true };
  }

  revokeWindowGrants(webContentsId: number): number {
    let removed = 0;
    for (const [id, entry] of this.grants.entries()) {
      if (entry.webContentsId === webContentsId) {
        this.grants.delete(id);
        removed += 1;
      }
    }
    return removed;
  }

  getActiveGrantCount(webContentsId?: number): number {
    if (webContentsId === undefined) return this.grants.size;
    let count = 0;
    for (const entry of this.grants.values()) {
      if (entry.webContentsId === webContentsId) count += 1;
    }
    return count;
  }

  /**
   * Main-process-only lookup for passing a user-selected path into a controlled host workflow.
   * Never expose the raw path directly to untrusted callers.
   */
  getGrantPathForMain(webContentsId: number, rawGrantId: unknown): string {
    return this.resolveVerifiedGrant(webContentsId, rawGrantId).realPath;
  }

  private issueGrant(webContentsId: number, realPath: string, isDirectory: boolean): string {
    // Enforce per-window cap by evicting the oldest grant for this window if needed.
    const windowGrants = [...this.grants.values()].filter((g) => g.webContentsId === webContentsId);
    if (windowGrants.length >= MAX_GRANTS_PER_WINDOW) {
      windowGrants.sort((a, b) => a.grantedAt - b.grantedAt);
      const oldest = windowGrants[0];
      if (oldest) this.grants.delete(oldest.grantId);
    }

    const grantId = crypto.randomBytes(12).toString('hex');
    this.grants.set(grantId, {
      grantId,
      webContentsId,
      realPath,
      isDirectory,
      grantedAt: Date.now(),
    });
    return grantId;
  }

  private resolveVerifiedGrant(webContentsId: number, rawGrantId: unknown): GrantedFileEntry {
    const grantId = validateGrantId(rawGrantId);
    const entry = this.grants.get(grantId);
    if (!entry || entry.webContentsId !== webContentsId) {
      throw new DesktopBridgeError('UNAUTHORIZED_CALLER', 'File grant is missing or not authorized for this window');
    }

    let currentRealPath: string;
    try {
      currentRealPath = fs.realpathSync(entry.realPath);
    } catch {
      this.grants.delete(grantId);
      throw new DesktopBridgeError('INVALID_PARAMS', 'Authorized file no longer exists');
    }

    if (currentRealPath !== entry.realPath) {
      this.grants.delete(grantId);
      throw new DesktopBridgeError('UNAUTHORIZED_CALLER', 'Authorized file target changed unexpectedly');
    }

    return entry;
  }
}
