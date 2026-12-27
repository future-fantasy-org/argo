import type { MenuItemConstructorOptions } from 'electron';
import type { DesktopRuntimeStatusView } from '../shared/bridge.js';

export const DEFAULT_QUICK_PANEL_SHORTCUT = 'Alt+Shift+A' as const;

// Minimal valid 16x16 monochrome PNG (template icon for macOS menu bar & Windows tray).
const FALLBACK_TRAY_ICON_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAWElEQVR42mNgGAX4gP///wxo4j///8eQ+P8fG0aXwG4Amk04XYBLAz4XkGUAg624DAZ5BZsYLsNQXYCXGcgGsH0G8gK7Gdg0EKUBm+GY7sFmAK5wG0oDAAClG39/5a1/8AAAAABJRU5ErkJggg==';

export interface NativeImageLike {
  setTemplateImage?(option: boolean): void;
  isEmpty?(): boolean;
}

export interface NativeImageFactoryLike {
  createFromDataURL(dataURL: string): NativeImageLike;
}

export interface MenuLike {
  buildFromTemplate(template: MenuItemConstructorOptions[]): unknown;
  setApplicationMenu(menu: unknown): void;
}

export interface TrayInstanceLike {
  setToolTip(toolTip: string): void;
  setContextMenu(menu: unknown): void;
  on(event: 'click' | 'double-click', listener: () => void): void;
  destroy(): void;
  isDestroyed?(): boolean;
}

export interface GlobalShortcutLike {
  register(accelerator: string, callback: () => void): boolean;
  unregister(accelerator: string): void;
  isRegistered(accelerator: string): boolean;
}

export interface SystemShellActions {
  onToggleQuickPanel: () => void;
  onFocusPrimaryWindow: () => void;
  onCreateNewWindow: () => void;
  onQuit: () => void;
}

export interface SystemShellOptions {
  platform?: NodeJS.Platform;
  isDev?: boolean;
  headless?: boolean;
  shortcutAccelerator?: string | null;
  menu: MenuLike;
  createTray?: (icon: NativeImageLike) => TrayInstanceLike;
  nativeImage: NativeImageFactoryLike;
  globalShortcut: GlobalShortcutLike;
  actions: SystemShellActions;
  onLog?: (level: 'info' | 'warn', message: string) => void;
}

export interface SystemShellStatusView {
  menuInstalled: boolean;
  trayCreated: boolean;
  shortcutAccelerator: string | null;
  shortcutRegistered: boolean;
  shortcutError: string | null;
}

const ACCELERATOR_TOKEN_PATTERN = /^[A-Za-z0-9+]+$/;

export function normalizeShortcutAccelerator(raw: string | null | undefined): string | null {
  if (raw === null) return null;
  if (raw === undefined) return DEFAULT_QUICK_PANEL_SHORTCUT;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'none' || trimmed.toLowerCase() === 'off') {
    return null;
  }
  if (trimmed.length > 64 || !ACCELERATOR_TOKEN_PATTERN.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function formatRuntimeStatusLabel(status: DesktopRuntimeStatusView | null): string {
  if (!status) return 'Runtime: Starting';
  switch (status.state) {
    case 'ready':
      return `Runtime: Ready (${status.runtimeMode ?? 'superagent'})`;
    case 'starting':
      return 'Runtime: Starting';
    case 'reconnecting':
      return `Runtime: Reconnecting (#${status.restartCount})`;
    case 'error':
      return 'Runtime: Attention Needed';
    case 'stopped':
    default:
      return 'Runtime: Stopped';
  }
}

export function buildAppMenuTemplate(options: {
  platform: NodeJS.Platform;
  isDev: boolean;
  shortcutAccelerator: string | null;
  actions: SystemShellActions;
}): MenuItemConstructorOptions[] {
  const { platform, isDev, shortcutAccelerator, actions } = options;
  const isMac = platform === 'darwin';

  const viewSubmenu: MenuItemConstructorOptions[] = [
    ...(isDev
      ? ([{ role: 'reload' }, { role: 'forceReload' }, { role: 'toggleDevTools' }, { type: 'separator' }] as MenuItemConstructorOptions[])
      : []),
    { role: 'resetZoom' },
    { role: 'zoomIn' },
    { role: 'zoomOut' },
    { type: 'separator' },
    { role: 'togglefullscreen' },
  ];

  const fileSubmenu: MenuItemConstructorOptions[] = [
    {
      label: 'Toggle Quick Panel',
      accelerator: shortcutAccelerator ?? undefined,
      click: () => actions.onToggleQuickPanel(),
    },
    {
      label: 'New Workspace Window',
      accelerator: 'CmdOrCtrl+N',
      click: () => actions.onCreateNewWindow(),
    },
    { type: 'separator' },
    isMac ? { role: 'close' } : { label: 'Quit Argo', accelerator: 'Ctrl+Q', click: () => actions.onQuit() },
  ];

  const template: MenuItemConstructorOptions[] = [];

  if (isMac) {
    template.push({
      label: 'Argo',
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { label: 'Quit Argo', accelerator: 'Command+Q', click: () => actions.onQuit() },
      ],
    });
  }

  template.push(
    { label: 'File', submenu: fileSubmenu },
    { role: 'editMenu' },
    { label: 'View', submenu: viewSubmenu },
    isMac
      ? { role: 'windowMenu' }
      : {
          label: 'Window',
          submenu: [{ role: 'minimize' }, { role: 'close' }],
        }
  );

  return template;
}

export function buildTrayMenuTemplate(options: {
  runtimeStatus: DesktopRuntimeStatusView | null;
  shortcutAccelerator: string | null;
  actions: SystemShellActions;
}): MenuItemConstructorOptions[] {
  const { runtimeStatus, shortcutAccelerator, actions } = options;
  return [
    {
      label: 'Toggle Quick Panel',
      accelerator: shortcutAccelerator ?? undefined,
      click: () => actions.onToggleQuickPanel(),
    },
    {
      label: 'Open Workspace',
      click: () => actions.onFocusPrimaryWindow(),
    },
    {
      label: 'New Workspace Window',
      click: () => actions.onCreateNewWindow(),
    },
    { type: 'separator' },
    {
      label: formatRuntimeStatusLabel(runtimeStatus),
      enabled: false,
    },
    { type: 'separator' },
    {
      label: 'Quit Argo',
      click: () => actions.onQuit(),
    },
  ];
}

/**
 * Coordinates OS application menu, system tray / macOS menu bar extra,
 * and QuickPanel global shortcut lifecycle with clean teardown on exit.
 */
export class DesktopSystemShell {
  private readonly options: SystemShellOptions;
  private readonly platform: NodeJS.Platform;
  private readonly shortcutAccelerator: string | null;

  private menuInstalled = false;
  private tray: TrayInstanceLike | null = null;
  private shortcutRegistered = false;
  private shortcutError: string | null = null;
  private lastRuntimeStatus: DesktopRuntimeStatusView | null = null;
  private disposed = false;

  constructor(options: SystemShellOptions) {
    this.options = options;
    this.platform = options.platform ?? process.platform;
    this.shortcutAccelerator = normalizeShortcutAccelerator(options.shortcutAccelerator);
  }

  initialize(initialStatus: DesktopRuntimeStatusView | null = null): SystemShellStatusView {
    this.lastRuntimeStatus = initialStatus;

    // 1. Application Menu
    const appTemplate = buildAppMenuTemplate({
      platform: this.platform,
      isDev: Boolean(this.options.isDev),
      shortcutAccelerator: this.shortcutAccelerator,
      actions: this.options.actions,
    });
    const appMenu = this.options.menu.buildFromTemplate(appTemplate);
    this.options.menu.setApplicationMenu(appMenu);
    this.menuInstalled = true;

    // 2. Tray / MenuBarExtra (skip in headless smoke mode unless explicitly provided)
    if (!this.options.headless && this.options.createTray) {
      try {
        const icon = this.options.nativeImage.createFromDataURL(FALLBACK_TRAY_ICON_DATA_URL);
        if (this.platform === 'darwin') {
          icon.setTemplateImage?.(true);
        }
        const tray = this.options.createTray(icon);
        tray.setToolTip('Argo');
        this.tray = tray;
        this.refreshTrayMenu();
        if (this.platform === 'win32') {
          tray.on('click', () => this.options.actions.onFocusPrimaryWindow());
          tray.on('double-click', () => this.options.actions.onToggleQuickPanel());
        }
      } catch (err) {
        this.options.onLog?.('warn', `[argo-desktop] Tray initialization skipped: ${String(err)}`);
        this.tray = null;
      }
    }

    // 3. Global Shortcut for QuickPanel
    if (this.shortcutAccelerator && !this.options.headless) {
      try {
        const ok = this.options.globalShortcut.register(this.shortcutAccelerator, () => {
          this.options.actions.onToggleQuickPanel();
        });
        this.shortcutRegistered = Boolean(ok);
        if (!ok) {
          this.shortcutError = `Global shortcut ${this.shortcutAccelerator} is unavailable or already in use`;
          this.options.onLog?.('warn', `[argo-desktop] ${this.shortcutError}`);
        }
      } catch (err) {
        this.shortcutRegistered = false;
        this.shortcutError = `Failed to register global shortcut ${this.shortcutAccelerator}`;
        this.options.onLog?.('warn', `[argo-desktop] ${this.shortcutError}: ${String(err)}`);
      }
    }

    return this.getStatus();
  }

  updateRuntimeStatus(status: DesktopRuntimeStatusView): void {
    this.lastRuntimeStatus = status;
    this.refreshTrayMenu();
  }

  getStatus(): SystemShellStatusView {
    return {
      menuInstalled: this.menuInstalled,
      trayCreated: Boolean(this.tray && !this.tray.isDestroyed?.()),
      shortcutAccelerator: this.shortcutAccelerator,
      shortcutRegistered: this.shortcutRegistered,
      shortcutError: this.shortcutError,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.shortcutRegistered && this.shortcutAccelerator) {
      try {
        this.options.globalShortcut.unregister(this.shortcutAccelerator);
      } catch {
        // Ignore teardown errors during exit.
      }
      this.shortcutRegistered = false;
    }

    if (this.tray) {
      try {
        if (!this.tray.isDestroyed?.()) {
          this.tray.destroy();
        }
      } catch {
        // Ignore teardown errors during exit.
      }
      this.tray = null;
    }
  }

  private refreshTrayMenu(): void {
    if (!this.tray || this.tray.isDestroyed?.()) return;
    const trayTemplate = buildTrayMenuTemplate({
      runtimeStatus: this.lastRuntimeStatus,
      shortcutAccelerator: this.shortcutAccelerator,
      actions: this.options.actions,
    });
    const menu = this.options.menu.buildFromTemplate(trayTemplate);
    this.tray.setContextMenu(menu);
    this.tray.setToolTip(`Argo — ${formatRuntimeStatusLabel(this.lastRuntimeStatus)}`);
  }
}
