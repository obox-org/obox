import type { ExtensionSqliteManager } from '../db/sqliteManager';
import type { createNativeExtensionManager } from '../extensions/nativeExtManager';
import type {
  GlobalShortcutRegistration,
  GlobalShortcutSyncResult,
} from '../system/shortcutManager';
import type { ExtensionFsGuard } from '../system/fsGuard';
import type { PermissionManager } from '../system/permissionManager';
import type { NodeExtensionSandbox } from '../sandbox/nodeExtensionSandbox';
import type { WebServerManager } from '../system/webServer';
import type {
  TrayMenuItemPayload,
  TrayMenuResolvedThemePayload,
  TrayMenuStatePayload,
} from '../tray/trayMenuWindow';
import type { ElectronBrowserWindow, ElectronModule, WindowPreferences } from '../types';
import type { createChildWindowManager } from '../windows/childWindowManager';

export interface ExtensionScanBundle {
  directory: string;
  userDirectory: string;
  webBaseUrl?: string;
  entries: unknown[];
}

export interface RegisterIpcDeps {
  app?: ElectronModule['app'];
  session?: NonNullable<ElectronModule['session']>['defaultSession'];
  ipcMain: ElectronModule['ipcMain'];
  dialog: ElectronModule['dialog'];
  shell: ElectronModule['shell'];
  clipboard: ElectronModule['clipboard'];
  nativeImage?: ElectronModule['nativeImage'];
  desktopCapturer?: ElectronModule['desktopCapturer'];
  screen?: ElectronModule['screen'];
  getMainWindow: () => ElectronBrowserWindow | null;
  broadcastToAllWindows: (channel: string, payload?: unknown) => void;
  childManager: ReturnType<typeof createChildWindowManager>;
  onHandleMainWindowClose: () => Promise<void>;
  onEnterLauncherMode: () => Promise<void>;
  onHideLauncher: () => void;
  onShowMainWindow: () => void;
  onResizeLauncher: (height: number) => void;
  onUpdateWindowPreferences: (prefs: Partial<WindowPreferences>) => void;
  isHardwareAccelerationActive?: () => boolean;
  onQuitApp: () => void;
  onRestartApp: () => void;
  onShowNotification: (options: Record<string, unknown>) => Promise<{ ok: boolean; id: string }>;
  onCloseNotification: (id: string) => boolean;
  onResizeNotificationWindow: (width: number, height: number) => void;
  onDispatchNotificationAction: (payload: {
    id: string;
    actionId: string;
    payload?: unknown;
    source?: string;
  }) => void;
  onSyncGlobalShortcuts?: (
    registrations: GlobalShortcutRegistration[],
  ) => GlobalShortcutSyncResult;
  onSyncTrayMenuItems?: (items: TrayMenuItemPayload[]) => void;
  onSyncTrayMenuAppearance?: (opts: {
    locale?: string;
    themeId?: string;
    resolvedTheme?: TrayMenuResolvedThemePayload;
    fontSize?: number;
    fontFamily?: string;
  }) => void;
  onGetTrayMenuState?: () => TrayMenuStatePayload;
  onResizeTrayMenu?: (width: number, height: number) => void;
  onTriggerTrayMenuItem?: (id: string) => boolean;
  onHideTrayMenu?: () => void;
  onSelectScreenRegion?: (options?: Record<string, unknown>) => Promise<Record<string, unknown>>;
  onCompleteScreenRegion?: (payload: Record<string, unknown>) => boolean;
  onCancelScreenRegion?: (sessionId?: string) => boolean;
  onSetRecordingIndicator?: (options: Record<string, unknown>) => boolean | Promise<boolean>;
  systemExtensionsDir: string;
  getOboxHomeDir?: () => string;
  setOboxHomeDir?: (dir: string) => void;
  stopExtensionsWatcher?: () => void;
  getUserExtensionsDir: () => string;
  setUserExtensionsDir: (dir: string) => void;
  collectAllExtensions: () => Promise<ExtensionScanBundle>;
  nativeExtManager: ReturnType<typeof createNativeExtensionManager>;
  sqliteManager: ExtensionSqliteManager;
  fsGuard: ExtensionFsGuard;
  permissionManager?: PermissionManager;
  nodeSandbox?: NodeExtensionSandbox;
  webServerManager?: WebServerManager;
  replyWebServerCommandResult?: (payload: {
    requestId: string;
    ok: boolean;
    found: boolean;
    result?: unknown;
    error?: string;
  }) => boolean;
  onConsumePendingProtocolUrls?: () => string[];
  onOpenProtocolUrl?: (rawUrl: string) => void;
  onConsumePendingOixAutoInstalls?: () => unknown[];
}

export function asRecord<T extends object>(value: unknown): Partial<T> {
  return (value && typeof value === 'object' ? value : {}) as Partial<T>;
}
