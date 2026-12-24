import type { ExtensionSqliteManager } from '../db/sqliteManager';
import type { createNativeExtensionManager } from '../extensions/nativeExtManager';
import type { WebServerManager } from '../system/webServer';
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
  getMainWindow: () => ElectronBrowserWindow | null;
  broadcastToAllWindows: (channel: string, payload?: unknown) => void;
  childManager: ReturnType<typeof createChildWindowManager>;
  onHandleMainWindowClose: () => Promise<void>;
  onEnterLauncherMode: () => Promise<void>;
  onHideLauncher: () => void;
  onShowMainWindow: () => void;
  onResizeLauncher: (height: number) => void;
  onUpdateWindowPreferences: (prefs: Partial<WindowPreferences>) => void;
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
  systemExtensionsDir: string;
  getUserExtensionsDir: () => string;
  setUserExtensionsDir: (dir: string) => void;
  collectAllExtensions: () => Promise<ExtensionScanBundle>;
  nativeExtManager: ReturnType<typeof createNativeExtensionManager>;
  sqliteManager: ExtensionSqliteManager;
  webServerManager?: WebServerManager;
}

export function asRecord<T extends object>(value: unknown): Partial<T> {
  return (value && typeof value === 'object' ? value : {}) as Partial<T>;
}
