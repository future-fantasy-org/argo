import { BrowserWindow, screen, type WebContents } from 'electron';
import { ARGO_DESKTOP_RENDERER_ORIGIN } from '../shared/bridge.js';
import type { RuntimeSupervisor } from './runtimeSupervisor.js';
import { createSecureWebPreferences, validateNavigationUrl, type SecurityOriginOptions } from './security.js';

export interface WindowManagerOptions {
  preloadPath: string;
  icon: string;
  supervisor: RuntimeSupervisor;
  securityOptions?: SecurityOriginOptions;
  devRendererUrl?: string | null;
  headless?: boolean;
  onWindowClosed?: (webContentsId: number) => void;
}

const QUICK_PANEL_WIDTH = 540;
const QUICK_PANEL_HEIGHT = 360;

export class DesktopWindowManager {
  private readonly options: WindowManagerOptions;
  private readonly windows = new Map<number, BrowserWindow>();
  private quickPanelWindow: BrowserWindow | null = null;
  private quickPanelWebContentsId: number | null = null;
  private quitting = false;
  readonly trustedWebContentsIds = new Set<number>();

  constructor(options: WindowManagerOptions) {
    this.options = options;
  }

  markQuitting(): void {
    this.quitting = true;
  }

  getWebContentsById(id: number): WebContents | undefined {
    return this.windows.get(id)?.webContents;
  }

  getWindowByWebContentsId(id: number): BrowserWindow | undefined {
    const win = this.windows.get(id);
    return win && !win.isDestroyed() ? win : undefined;
  }

  listWindows(): BrowserWindow[] {
    return [...this.windows.values()].filter((w) => !w.isDestroyed());
  }

  listPrimaryWindows(): BrowserWindow[] {
    return this.listWindows().filter((w) => w !== this.quickPanelWindow);
  }

  getQuickPanel(): BrowserWindow | null {
    if (!this.quickPanelWindow || this.quickPanelWindow.isDestroyed()) {
      return null;
    }
    return this.quickPanelWindow;
  }

  isQuickPanelVisible(): boolean {
    const panel = this.getQuickPanel();
    return Boolean(panel && panel.isVisible());
  }

  focusPrimaryWindow(): void {
    const first = this.listPrimaryWindows()[0] ?? this.listWindows()[0];
    if (!first) return;
    if (first.isMinimized()) first.restore();
    if (!first.isVisible() && !this.options.headless) first.show();
    first.focus();
  }

  async focusOrCreatePrimaryWindow(): Promise<BrowserWindow> {
    const first = this.listPrimaryWindows()[0];
    if (first) {
      this.focusPrimaryWindow();
      return first;
    }
    return await this.createWindow();
  }

  async createWindow(windowOptions?: { width?: number; height?: number; title?: string }): Promise<BrowserWindow> {
    // All windows share the single RuntimeSupervisor host. An attachment that cannot come up (e.g. an
    // unreachable remote node) is reported through the status stream instead of blocking the window,
    // so settings stays reachable and the user can switch nodes.
    await this.options.supervisor.ensureStarted().catch(() => undefined);

    const win = new BrowserWindow({
      width: windowOptions?.width ?? 1366,
      height: windowOptions?.height ?? 860,
      minWidth: 390,
      minHeight: 600,
      title: windowOptions?.title ?? 'Argo',
      show: !this.options.headless,
      icon: this.options.icon,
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

    const targetUrl = this.resolveTargetUrl();
    await win.loadURL(targetUrl);
    return win;
  }

  /**
   * Creates (or reuses) the independent floating QuickPanel window, sharing the exact same single DSH host.
   */
  async createOrGetQuickPanel(): Promise<BrowserWindow> {
    const existing = this.getQuickPanel();
    if (existing) {
      return existing;
    }

    // Reuse the exact same RuntimeSupervisor host — never spawn a second DSH runtime.
    await this.options.supervisor.ensureStarted().catch(() => undefined);

    const isMac = process.platform === 'darwin';
    const panel = new BrowserWindow({
      width: QUICK_PANEL_WIDTH,
      height: QUICK_PANEL_HEIGHT,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      frame: isMac,
      titleBarStyle: isMac ? 'hiddenInset' : undefined,
      title: 'Argo Quick Panel',
      show: false,
      icon: this.options.icon,
      webPreferences: createSecureWebPreferences(this.options.preloadPath),
    });

    const wc = panel.webContents;
    const wcId = wc.id;
    this.quickPanelWindow = panel;
    this.quickPanelWebContentsId = wcId;
    this.windows.set(wcId, panel);
    this.trustedWebContentsIds.add(wcId);

    this.attachSecurityGuards(wc);

    // Hide instead of destroying during normal operation so toggling is instant.
    panel.on('close', (event) => {
      if (!this.quitting) {
        event.preventDefault();
        panel.hide();
      }
    });

    panel.once('closed', () => {
      this.trustedWebContentsIds.delete(wcId);
      this.windows.delete(wcId);
      if (this.quickPanelWebContentsId === wcId) {
        this.quickPanelWindow = null;
        this.quickPanelWebContentsId = null;
      }
      this.options.onWindowClosed?.(wcId);
    });

    const targetUrl = this.resolveTargetUrl('quick-panel');
    await panel.loadURL(targetUrl);
    return panel;
  }

  async showQuickPanel(): Promise<BrowserWindow> {
    const panel = await this.createOrGetQuickPanel();
    this.positionQuickPanelUpperCenter(panel);
    if (!this.options.headless) {
      panel.show();
      panel.focus();
    }
    return panel;
  }

  hideQuickPanel(): void {
    const panel = this.getQuickPanel();
    if (panel && panel.isVisible()) {
      panel.hide();
    }
  }

  async toggleQuickPanel(): Promise<{ visible: boolean }> {
    const panel = this.getQuickPanel();
    if (panel && panel.isVisible()) {
      panel.hide();
      return { visible: false };
    }
    await this.showQuickPanel();
    return { visible: !this.options.headless };
  }

  destroyQuickPanel(): void {
    const panel = this.getQuickPanel();
    if (panel) {
      this.quitting = true;
      panel.destroy();
    }
  }

  private resolveTargetUrl(windowMode?: 'quick-panel'): string {
    const base = this.options.devRendererUrl || `${ARGO_DESKTOP_RENDERER_ORIGIN}/index.html`;
    if (!windowMode) return base;
    const parsed = new URL(base);
    parsed.searchParams.set('window', windowMode);
    return parsed.toString();
  }

  private positionQuickPanelUpperCenter(panel: BrowserWindow): void {
    try {
      const cursor = screen.getCursorScreenPoint();
      const display = screen.getDisplayNearestPoint(cursor) ?? screen.getPrimaryDisplay();
      const area = display.workArea;
      const x = Math.round(area.x + (area.width - QUICK_PANEL_WIDTH) / 2);
      const y = Math.round(area.y + Math.max(40, area.height * 0.16));
      panel.setPosition(x, y, false);
    } catch {
      // Headless environments may not have a physical display; ignore positioning failure.
    }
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
