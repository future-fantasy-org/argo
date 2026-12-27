import { BrowserWindow, type WebContents } from 'electron';
import { ARGO_DESKTOP_RENDERER_ORIGIN } from '../shared/bridge.js';
import type { RuntimeSupervisor } from './runtimeSupervisor.js';
import { createSecureWebPreferences, validateNavigationUrl, type SecurityOriginOptions } from './security.js';

export interface WindowManagerOptions {
  preloadPath: string;
  supervisor: RuntimeSupervisor;
  securityOptions?: SecurityOriginOptions;
  devRendererUrl?: string | null;
  headless?: boolean;
  onWindowClosed?: (webContentsId: number) => void;
}

export class DesktopWindowManager {
  private readonly options: WindowManagerOptions;
  private readonly windows = new Map<number, BrowserWindow>();
  readonly trustedWebContentsIds = new Set<number>();

  constructor(options: WindowManagerOptions) {
    this.options = options;
  }

  getWebContentsById(id: number): WebContents | undefined {
    return this.windows.get(id)?.webContents;
  }

  listWindows(): BrowserWindow[] {
    return [...this.windows.values()].filter((w) => !w.isDestroyed());
  }

  focusPrimaryWindow(): void {
    const first = this.listWindows()[0];
    if (!first) return;
    if (first.isMinimized()) first.restore();
    first.focus();
  }

  async createWindow(windowOptions?: { width?: number; height?: number; title?: string }): Promise<BrowserWindow> {
    // All windows share the single RuntimeSupervisor host.
    await this.options.supervisor.ensureStarted();

    const win = new BrowserWindow({
      width: windowOptions?.width ?? 1366,
      height: windowOptions?.height ?? 860,
      minWidth: 390,
      minHeight: 600,
      title: windowOptions?.title ?? 'Argo',
      show: !this.options.headless,
      webPreferences: createSecureWebPreferences(this.options.preloadPath),
    });

    const wc = win.webContents;
    const wcId = wc.id;
    this.windows.set(wcId, win);
    this.trustedWebContentsIds.add(wcId);

    this.attachSecurityGuards(wc);

    win.once('closed', () => {
      this.trustedWebContentsIds.delete(wcId);
      this.windows.delete(wcId);
      this.options.onWindowClosed?.(wcId);
    });

    const targetUrl = this.options.devRendererUrl || `${ARGO_DESKTOP_RENDERER_ORIGIN}/index.html`;
    await win.loadURL(targetUrl);
    return win;
  }

  private attachSecurityGuards(wc: WebContents): void {
    const securityOpts = this.options.securityOptions ?? {};

    // Deny all unknown navigations.
    wc.on('will-navigate', (event, navigationUrl) => {
      if (!validateNavigationUrl(navigationUrl, securityOpts)) {
        event.preventDefault();
      }
    });

    // Deny all renderer-initiated popups / window.open calls by default.
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));

    // Deny all Web API permission requests (camera, mic, geolocation, notifications, etc.) by default.
    wc.session.setPermissionRequestHandler((_webContents, _permission, callback) => {
      callback(false);
    });

    wc.session.setPermissionCheckHandler(() => false);
  }
}
