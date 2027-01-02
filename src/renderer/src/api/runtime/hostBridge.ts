import type { OboxElectronAPI } from '../../core/electronBridge';
import type {
  AppContribution,
  AppLaunchMode,
  ExtensionManifest,
  LocaleCode,
  LocalizedText,
  MarketplaceProviderContribution,
  ResolvedKeybinding,
  ThemeContribution,
  UpdateProviderContribution,
  WorkbenchSettings,
} from '../../core/types';
import type {
  DesktopNotificationActionEvent,
  DynamicStatusBarRecord,
  ExtensionContext,
  ExtensionInfo,
  InputBoxOptions,
  OboxAPI,
  OpenNewWindowOptions,
  OpenWindowTarget,
  OutputChannel,
  ProgressOptions,
  QuickPickItem,
  QuickPickOptions,
  RemoteOpenDialogOptions,
  RemoteOpenDialogResult,
  WindowState,
} from '../types';

export interface OboxHostBridge {
  electronBridge: OboxElectronAPI;
  getSettings: () => WorkbenchSettings;
  getDefaultSettings: () => WorkbenchSettings;
  updateSetting: (key: string, value: unknown) => void;
  getLocale: () => LocaleCode;
  getActiveTheme: () => ThemeContribution;
  getRegisteredThemes: () => ThemeContribution[];
  setTheme: (themeId: string) => void;
  getRegisteredApps: () => Array<{
    app: AppContribution;
    extensionId: string;
    extensionName: LocalizedText;
  }>;
  openApp: (appId: string, mode?: AppLaunchMode) => void;
  pinApp: (appId: string) => void;
  unpinApp: (appId: string) => void;
  getExtensionsInfo: () => ExtensionInfo[];
  getExtensionsDirectory: () => string;
  getUserExtensionsDirectory: () => string;
  rescanExtensions: (silent?: boolean) => Promise<void>;
  onOixInstalled?: (payload: {
    folderName?: string;
    manifestRaw?: string;
    entryFiles?: Record<string, string>;
    i18nFiles?: Record<string, string>;
    isUpdate?: boolean;
    requiresRestart?: boolean;
  }) => void;
  getWindowState: () => WindowState;
  showMessage: (
    tone: 'info' | 'warning' | 'error',
    message: string,
    actions: string[],
  ) => Promise<string | undefined>;
  showQuickPick: <T extends QuickPickItem | string>(
    items: readonly T[],
    options?: QuickPickOptions,
  ) => Promise<T | undefined>;
  showInputBox: (options?: InputBoxOptions) => Promise<string | undefined>;
  showRemoteOpenDialog: (options?: RemoteOpenDialogOptions) => Promise<RemoteOpenDialogResult>;
  beginProgress: (
    options: ProgressOptions,
    onCancel: () => void,
  ) => {
    id: string;
    report: (value: { message?: string; increment?: number }) => void;
    end: () => void;
  };
  upsertStatusBarItem: (record: DynamicStatusBarRecord) => void;
  removeStatusBarItem: (id: string) => void;
  openWorkbenchWindow: (options: OpenNewWindowOptions) => {
    id: string;
    target: OpenWindowTarget;
    close: () => void;
    focus: () => void;
    minimize: () => void;
    maximize: () => void;
    setTitle: (title: string) => void;
    setHtml: (html: string) => void;
    setAlwaysOnTop: (flag: boolean) => void;
    onClose: (cb: () => void) => void;
  };
  getExtensionContext: (extensionId: string) => ExtensionContext | null;
  getExtensionLifecycleMetrics: (
    extensionId: string,
  ) => { activationMs?: number; lastError?: string } | undefined;
  reloadExtension: (extensionId: string) => Promise<boolean>;
  setDebugPanelState: (open: boolean, extensionId?: string) => void;
  getResolvedKeybindings?: () => ResolvedKeybinding[];
  getManifestMarketplaceProviders?: () => MarketplaceProviderContribution[];
  getManifestUpdateProviders?: () => UpdateProviderContribution[];
  ensureExtensionActivated?: (extensionId: string) => Promise<boolean>;
}

export interface OboxRuntimeController {
  api: OboxAPI;
  createExtensionContext: (
    manifest: ExtensionManifest,
    i18nBundles?: Partial<Record<LocaleCode, Record<string, string>>>,
  ) => ExtensionContext;
  fireConfigChanged: (changedKeys: string[]) => void;
  fireThemeChanged: (theme: ThemeContribution) => void;
  fireLanguageChanged: (locale: LocaleCode) => void;
  fireExtensionsChanged: () => void;
  fireAppsChanged: () => void;
  fireWindowStateChanged: (state: WindowState) => void;
  notifyNativeChildClosed: (windowId: string) => void;
  notifyNotificationAction: (event: DesktopNotificationActionEvent) => void;
  getOutputChannels: () => OutputChannel[];
}
