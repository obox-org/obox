export interface ElectronBrowserWindow {
  loadURL: (url: string) => Promise<void>;
  loadFile: (filePath: string, options?: { hash?: string }) => Promise<void>;
  minimize: () => void;
  maximize: () => void;
  unmaximize: () => void;
  isMaximized: () => boolean;
  isMinimized?: () => boolean;
  restore?: () => void;
  close: () => void;
  destroy: () => void;
  show: () => void;
  showInactive?: () => void;
  hide: () => void;
  isVisible: () => boolean;
  focus: () => void;
  isDestroyed: () => boolean;
  setTitle: (title: string) => void;
  setIcon?: (icon: ElectronNativeImage | string) => void;
  setIgnoreMouseEvents?: (ignore: boolean, options?: { forward?: boolean }) => void;
  setAlwaysOnTop: (flag: boolean, level?: string) => void;
  isAlwaysOnTop: () => boolean;
  setSize: (width: number, height: number, animate?: boolean) => void;
  setContentSize?: (width: number, height: number, animate?: boolean) => void;
  setMinimumSize?: (width: number, height: number) => void;
  setMaximumSize?: (width: number, height: number) => void;
  setResizable?: (resizable: boolean) => void;
  setBounds?: (bounds: { x?: number; y?: number; width?: number; height?: number }, animate?: boolean) => void;
  setContentBounds?: (bounds: { x?: number; y?: number; width?: number; height?: number }, animate?: boolean) => void;
  setBackgroundColor?: (backgroundColor: string) => void;
  setMenuBarVisibility?: (visible: boolean) => void;
  setPosition: (x: number, y: number, animate?: boolean) => void;
  getBounds: () => { x: number; y: number; width: number; height: number };
  on: (event: string, listener: (...args: unknown[]) => void) => void;
  once?: (event: string, listener: (...args: unknown[]) => void) => void;
  webContents: {
    send: (channel: string, ...args: unknown[]) => void;
    on?: (event: string, listener: (...args: unknown[]) => void) => void;
    reload?: () => void;
    isCrashed?: () => boolean;
    clearHistory?: () => void;
    session?: {
      clearCache?: () => Promise<void>;
      clearCodeCaches?: (options: Record<string, unknown>) => Promise<void>;
    };
    openDevTools?: (options?: { mode?: 'right' | 'bottom' | 'undocked' | 'detach' }) => void;
    closeDevTools?: () => void;
    isDevToolsOpened?: () => boolean;
    toggleDevTools?: () => void;
  };
}

export interface ElectronNativeImage {
  isEmpty: () => boolean;
  resize: (options: {
    width?: number;
    height?: number;
    quality?: 'good' | 'better' | 'best';
  }) => ElectronNativeImage;
  setTemplateImage?: (option: boolean) => void;
  toDataURL?: () => string;
  getSize?: () => { width: number; height: number };
}

export interface ElectronTray {
  setToolTip: (toolTip: string) => void;
  setContextMenu: (menu: unknown) => void;
  getBounds?: () => { x: number; y: number; width: number; height: number };
  on: (event: string, listener: (...args: unknown[]) => void) => void;
  destroy: () => void;
}

export interface ElectronProcessMetric {
  pid: number;
  type: string;
}

export interface ElectronDisplayInfo {
  id?: number;
  bounds?: { x: number; y: number; width: number; height: number };
  workArea: { x: number; y: number; width: number; height: number };
  scaleFactor?: number;
}

export interface ElectronModule {
  app: {
    isPackaged: boolean;
    whenReady: () => Promise<void>;
    getPath: (name: string) => string;
    setPath?: (name: string, value: string) => void;
    disableHardwareAcceleration?: () => void;
    getAppMetrics?: () => ElectronProcessMetric[];
    commandLine?: {
      appendSwitch: (switchName: string, value?: string) => void;
    };
    on: (event: string, listener: (...args: unknown[]) => void) => void;
    quit: () => void;
    relaunch?: (options?: { args?: string[]; execPath?: string }) => void;
    exit?: (exitCode?: number) => void;
    requestSingleInstanceLock?: () => boolean;
    setAppUserModelId?: (id: string) => void;
    setAsDefaultProtocolClient?: (protocol: string, path?: string, args?: string[]) => boolean;
    isDefaultProtocolClient?: (protocol: string, path?: string, args?: string[]) => boolean;
    dock?: {
      setIcon: (image: ElectronNativeImage | string) => void;
    };
  };
  session?: {
    defaultSession?: {
      clearCache?: () => Promise<void>;
      clearCodeCaches?: (options: Record<string, unknown>) => Promise<void>;
      setProxy?: (config: Record<string, unknown>) => Promise<void>;
    };
  };
  BrowserWindow: new (options: Record<string, unknown>) => ElectronBrowserWindow;
  Tray: new (image: ElectronNativeImage | string) => ElectronTray;
  Menu: {
    buildFromTemplate: (template: Array<Record<string, unknown>>) => unknown;
  };
  nativeImage: {
    createFromPath: (imagePath: string) => ElectronNativeImage;
    createFromDataURL: (dataUrl: string) => ElectronNativeImage;
  };
  screen: {
    getPrimaryDisplay: () => ElectronDisplayInfo;
    getAllDisplays?: () => ElectronDisplayInfo[];
    getCursorScreenPoint?: () => { x: number; y: number };
    getDisplayNearestPoint?: (point: { x: number; y: number }) => ElectronDisplayInfo;
  };
  globalShortcut?: {
    register: (accelerator: string, callback: () => void) => boolean;
    unregister: (accelerator: string) => void;
    unregisterAll: () => void;
    isRegistered: (accelerator: string) => boolean;
  };
  desktopCapturer?: {
    getSources: (options: {
      types: Array<'screen' | 'window'>;
      thumbnailSize?: { width: number; height: number };
      fetchWindowIcons?: boolean;
    }) => Promise<
      Array<{
        id: string;
        name: string;
        display_id?: string;
        thumbnail: ElectronNativeImage;
      }>
    >;
  };
  dialog: {
    showOpenDialog: (
      options: Record<string, unknown>,
    ) => Promise<{ canceled: boolean; filePaths: string[] }>;
    showSaveDialog: (
      options: Record<string, unknown>,
    ) => Promise<{ canceled: boolean; filePath?: string }>;
    showMessageBox?: (
      windowOrOptions: ElectronBrowserWindow | Record<string, unknown>,
      options?: Record<string, unknown>,
    ) => Promise<{ response: number; checkboxChecked?: boolean }>;
  };
  shell: {
    openExternal: (url: string) => Promise<void>;
    openPath: (fullPath: string) => Promise<string>;
    showItemInFolder: (fullPath: string) => void;
  };
  clipboard: {
    readText: () => string;
    writeText: (text: string) => void;
    writeImage?: (image: ElectronNativeImage) => void;
  };
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, ...args: unknown[]) => unknown) => void;
  };
  protocol?: {
    registerSchemesAsPrivileged?: (
      customSchemes: Array<{
        scheme: string;
        privileges?: {
          standard?: boolean;
          secure?: boolean;
          bypassCSP?: boolean;
          allowServiceWorkers?: boolean;
          supportFetchAPI?: boolean;
          corsEnabled?: boolean;
          stream?: boolean;
        };
      }>,
    ) => void;
    handle?: (
      scheme: string,
      handler: (request: { url: string }) => Response | Promise<Response>,
    ) => void;
  };
}

export interface RawScannedExtensionEntry {
  folderName: string;
  extensionDir: string;
  manifestPath: string;
  manifestRaw: string;
  entryFiles: Record<string, string>;
  i18nFiles: Record<string, string>;
  origin: 'system' | 'user';
  entryBaseUrl?: string;
  error?: string;
}

export type NotificationTone = 'info' | 'success' | 'warning' | 'error';

export interface NotificationActionItem {
  id: string;
  label: string;
  primary?: boolean;
}

export interface DesktopNotificationOptions {
  id?: string;
  title?: string;
  subtitle?: string;
  body?: string;
  tone?: NotificationTone;
  icon?: string;
  actions?: NotificationActionItem[];
  customHtml?: string;
  width?: number;
  height?: number;
  durationMs?: number;
  sticky?: boolean;
  source?: string;
}

export interface DesktopNotificationItem extends DesktopNotificationOptions {
  id: string;
  createdAt: number;
}

export interface DesktopNotificationActionEvent {
  id: string;
  actionId: string;
  payload?: unknown;
  source?: string;
}

export interface ChildWindowOpenOptions {
  id?: string;
  title?: string;
  width?: number;
  height?: number;
  minWidth?: number;
  minHeight?: number;
  x?: number;
  y?: number;
  resizable?: boolean;
  alwaysOnTop?: boolean;
  modal?: boolean;
  frame?: boolean;
  transparent?: boolean;
  hasShadow?: boolean;
  skipTaskbar?: boolean;
  url?: string;
  html?: string;
  appId?: string;
  extensionId?: string;
  standaloneProcess?: boolean;
  hardwareAcceleration?: boolean;
  themeId?: string;
  glassTint?: string;
  locale?: string;
  fontSize?: number;
  iconDataUrl?: string;
}

export interface LauncherDispatchPayload {
  kind: 'command' | 'app' | 'view' | 'theme' | 'locale';
  targetId: string;
  restoreMain?: boolean;
}

export type WindowCloseAction = 'tray' | 'quit';

export interface WindowPreferences {
  closeAction: WindowCloseAction;
  quickLauncherEnabled: boolean;
  quickLauncherOpenOnClose: boolean;
  hardwareAccelerationEnabled: boolean;
  hardwareAccelerationExtensions: string[];
}
