import type { CredentialStatusView, DesktopCredentialStore } from './credentialStore.js';
import { ALLOWED_CREDENTIAL_SLOTS, isNodeCredentialSlot } from './credentialStore.js';
import { DesktopBridgeError } from '../shared/bridge.js';
import { getMigrationStatusView } from './dataMigration.js';
import type { IpcMainLike } from './ipcBridge.js';
import type { AuthorizedFileDescriptor, NativeFileAccessService } from './nativeFiles.js';
import { authorizeIpcSender, type SecurityOriginOptions } from './security.js';
import type { SystemShellStatusView } from './systemShell.js';

/** Generic credential IPC only touches model/provider slots; remote-node tokens use the node path. */
function assertFixedCredentialSlot(rawSlot: unknown): void {
  if (isNodeCredentialSlot(rawSlot) || typeof rawSlot !== 'string' || !(ALLOWED_CREDENTIAL_SLOTS as readonly string[]).includes(rawSlot)) {
    throw new DesktopBridgeError('INVALID_PARAMS', 'Invalid or disallowed credential slot');
  }
}

export const SYSTEM_IPC_CHANNELS = {
  CAPABILITIES: 'argo:system:capabilities',
  QUICK_PANEL_TOGGLE: 'argo:system:quick-panel:toggle',
  QUICK_PANEL_SHOW: 'argo:system:quick-panel:show',
  QUICK_PANEL_HIDE: 'argo:system:quick-panel:hide',
  FILES_SELECT: 'argo:system:files:select',
  FILES_OPEN: 'argo:system:files:open',
  FILES_REVEAL: 'argo:system:files:reveal',
  CREDENTIALS_STATUS: 'argo:system:credentials:status',
  CREDENTIALS_LIST: 'argo:system:credentials:list',
  CREDENTIALS_SET: 'argo:system:credentials:set',
  CREDENTIALS_DELETE: 'argo:system:credentials:delete',
  MIGRATION_STATUS: 'argo:system:migration:status',
} as const;

export interface QuickPanelControllerLike {
  toggleQuickPanel(): Promise<{ visible: boolean }>;
  showQuickPanel(): Promise<unknown>;
  hideQuickPanel(): void;
  isQuickPanelVisible(): boolean;
  getWindowByWebContentsId(id: number): unknown;
}

export interface SystemCapabilitiesView {
  platform: NodeJS.Platform;
  quickPanel: {
    supported: true;
    visible: boolean;
  };
  shell: SystemShellStatusView;
  nativeFiles: {
    supported: true;
    grantScoped: true;
  };
  credentials: {
    available: boolean;
    backend: string;
  };
}

export interface RegisterSystemIpcOptions {
  ipcMain: IpcMainLike;
  trustedWebContentsIds: ReadonlySet<number>;
  securityOptions?: SecurityOriginOptions;
  quickPanel: QuickPanelControllerLike;
  nativeFiles: NativeFileAccessService;
  credentialStore: DesktopCredentialStore;
  getShellStatus: () => SystemShellStatusView;
  dataDir: string;
  platform?: NodeJS.Platform;
}

export interface SystemIpcHandle {
  dispose(): void;
}

/**
 * Registers restricted `argo:system:*` IPC handlers for native OS integration:
 * QuickPanel, grant-scoped native file pick/open, OS-encrypted credentials (masked views only),
 * and migration status. Every channel enforces strict trusted-window + main-frame + origin checks.
 */
export function registerSystemIpcHandlers(options: RegisterSystemIpcOptions): SystemIpcHandle {
  const {
    ipcMain,
    trustedWebContentsIds,
    securityOptions = {},
    quickPanel,
    nativeFiles,
    credentialStore,
    getShellStatus,
    dataDir,
    platform = process.platform,
  } = options;

  ipcMain.handle(SYSTEM_IPC_CHANNELS.CAPABILITIES, async (event): Promise<SystemCapabilitiesView> => {
    authorizeIpcSender(event, trustedWebContentsIds, securityOptions);
    return {
      platform,
      quickPanel: {
        supported: true,
        visible: quickPanel.isQuickPanelVisible(),
      },
      shell: getShellStatus(),
      nativeFiles: {
        supported: true,
        grantScoped: true,
      },
      credentials: {
        available: credentialStore.isAvailable(),
        backend: credentialStore.getBackend(),
      },
    };
  });

  ipcMain.handle(SYSTEM_IPC_CHANNELS.QUICK_PANEL_TOGGLE, async (event): Promise<{ visible: boolean }> => {
    authorizeIpcSender(event, trustedWebContentsIds, securityOptions);
    return await quickPanel.toggleQuickPanel();
  });

  ipcMain.handle(SYSTEM_IPC_CHANNELS.QUICK_PANEL_SHOW, async (event): Promise<{ visible: boolean }> => {
    authorizeIpcSender(event, trustedWebContentsIds, securityOptions);
    await quickPanel.showQuickPanel();
    return { visible: quickPanel.isQuickPanelVisible() };
  });

  ipcMain.handle(SYSTEM_IPC_CHANNELS.QUICK_PANEL_HIDE, async (event): Promise<{ visible: false }> => {
    authorizeIpcSender(event, trustedWebContentsIds, securityOptions);
    quickPanel.hideQuickPanel();
    return { visible: false };
  });

  ipcMain.handle(
    SYSTEM_IPC_CHANNELS.FILES_SELECT,
    async (event, rawOptions: unknown): Promise<{ canceled: boolean; files: AuthorizedFileDescriptor[] }> => {
      authorizeIpcSender(event, trustedWebContentsIds, securityOptions);
      const ownerWindow = quickPanel.getWindowByWebContentsId(event.sender.id);
      return await nativeFiles.selectFiles(event.sender.id, ownerWindow, rawOptions);
    }
  );

  ipcMain.handle(SYSTEM_IPC_CHANNELS.FILES_OPEN, async (event, rawGrantId: unknown): Promise<{ ok: true }> => {
    authorizeIpcSender(event, trustedWebContentsIds, securityOptions);
    return await nativeFiles.openAuthorizedFile(event.sender.id, rawGrantId);
  });

  ipcMain.handle(SYSTEM_IPC_CHANNELS.FILES_REVEAL, async (event, rawGrantId: unknown): Promise<{ ok: true }> => {
    authorizeIpcSender(event, trustedWebContentsIds, securityOptions);
    return nativeFiles.revealAuthorizedFile(event.sender.id, rawGrantId);
  });

  ipcMain.handle(SYSTEM_IPC_CHANNELS.CREDENTIALS_STATUS, async (event, rawSlot: unknown): Promise<CredentialStatusView> => {
    authorizeIpcSender(event, trustedWebContentsIds, securityOptions);
    assertFixedCredentialSlot(rawSlot);
    return credentialStore.getStatus(rawSlot);
  });

  ipcMain.handle(SYSTEM_IPC_CHANNELS.CREDENTIALS_LIST, async (event): Promise<CredentialStatusView[]> => {
    authorizeIpcSender(event, trustedWebContentsIds, securityOptions);
    return credentialStore.listStatuses();
  });

  ipcMain.handle(
    SYSTEM_IPC_CHANNELS.CREDENTIALS_SET,
    async (event, rawSlot: unknown, rawSecret: unknown): Promise<CredentialStatusView> => {
      authorizeIpcSender(event, trustedWebContentsIds, securityOptions);
      assertFixedCredentialSlot(rawSlot);
      return credentialStore.setSecret(rawSlot, rawSecret);
    }
  );

  ipcMain.handle(SYSTEM_IPC_CHANNELS.CREDENTIALS_DELETE, async (event, rawSlot: unknown): Promise<CredentialStatusView> => {
    authorizeIpcSender(event, trustedWebContentsIds, securityOptions);
    assertFixedCredentialSlot(rawSlot);
    return credentialStore.deleteSecret(rawSlot);
  });

  ipcMain.handle(SYSTEM_IPC_CHANNELS.MIGRATION_STATUS, async (event) => {
    authorizeIpcSender(event, trustedWebContentsIds, securityOptions);
    return getMigrationStatusView(dataDir);
  });

  const dispose = (): void => {
    for (const channel of Object.values(SYSTEM_IPC_CHANNELS)) {
      ipcMain.removeHandler?.(channel);
    }
  };

  return { dispose };
}
