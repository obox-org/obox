export interface RawExtensionScanEntry {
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

export interface ExtensionScanResponse {
  /** System extensions directory (`<obox-install-dir>/extensions` in packaged app, `./extensions` in dev) */
  directory: string;
  /** User extensions directory (`~/obox/extensions`) */
  userDirectory: string;
  /** Loopback HTTP base URL serving Vite-compiled extension static assets (`http://127.0.0.1:<port>/ext-web/<nonce>`) */
  webBaseUrl?: string;
  entries: RawExtensionScanEntry[];
}

export interface InstallUserExtensionPayload {
  extensionName: string;
  author: string;
  manifestRaw: string;
  entryFiles?: Record<string, string>;
  i18nFiles?: Record<string, string>;
}

export interface NativeWindowCustomizationPatch {
  title?: string;
  iconDataUrl?: string;
  opacity?: number;
  backgroundColor?: string;
  backgroundMaterial?: 'auto' | 'none' | 'mica' | 'acrylic' | 'tabbed';
  vibrancy?: string | null;
  alwaysOnTop?: boolean;
  alwaysOnTopLevel?:
    | 'normal'
    | 'floating'
    | 'torn-off-menu'
    | 'modal-panel'
    | 'main-menu'
    | 'status'
    | 'pop-up-menu'
    | 'screen-saver';
  resizable?: boolean;
  movable?: boolean;
  minimizable?: boolean;
  maximizable?: boolean;
  closable?: boolean;
  skipTaskbar?: boolean;
  hasShadow?: boolean;
  contentProtection?: boolean;
  ignoreMouseEvents?: boolean;
  ignoreMouseForward?: boolean;
  minWidth?: number;
  minHeight?: number;
  maxWidth?: number;
  maxHeight?: number;
  width?: number;
  height?: number;
  x?: number;
  y?: number;
  titleBarOverlay?: { color?: string; symbolColor?: string; height?: number };
  accentColor?: string;
  borderColor?: string;
  cornerRadius?: number;
  center?: boolean;
  flashFrame?: boolean;
}

export interface NativeChildWindowOptions {
  id?: string;
  title?: string;
  width?: number;
  height?: number;
  minWidth?: number;
  minHeight?: number;
  maxWidth?: number;
  maxHeight?: number;
  x?: number;
  y?: number;
  resizable?: boolean;
  movable?: boolean;
  minimizable?: boolean;
  maximizable?: boolean;
  closable?: boolean;
  alwaysOnTop?: boolean;
  alwaysOnTopLevel?: NativeWindowCustomizationPatch['alwaysOnTopLevel'];
  modal?: boolean;
  frame?: boolean;
  transparent?: boolean;
  hasShadow?: boolean;
  roundedCorners?: boolean;
  opacity?: number;
  backgroundColor?: string;
  backgroundMaterial?: 'auto' | 'none' | 'mica' | 'acrylic' | 'tabbed';
  vibrancy?: string;
  titleBarStyle?: 'default' | 'hidden' | 'hiddenInset' | 'customButtonsOnHover';
  titleBarOverlay?: boolean | { color?: string; symbolColor?: string; height?: number };
  accentColor?: string;
  borderColor?: string;
  cornerRadius?: number;
  contentProtection?: boolean;
  ignoreMouseEvents?: boolean;
  ignoreMouseForward?: boolean;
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
  fontFamily?: string;
  fontSize?: number;
  iconDataUrl?: string;
}

export interface NativeFsStat {
  isFile: boolean;
  isDirectory: boolean;
  size: number;
  ctime: number;
  mtime: number;
}

export interface NativeFsDirectoryEntry {
  name: string;
  type: 'file' | 'directory' | 'symlink';
}

export interface LauncherActionPayload {
  kind: 'command' | 'app' | 'view' | 'theme' | 'locale';
  targetId: string;
  restoreMain?: boolean;
}

export interface OixAutoInstallEvent {
  ok: boolean;
  filePath?: string;
  fileName?: string;
  extensionId?: string;
  folderName?: string;
  manifestRaw?: string;
  entryFiles?: Record<string, string>;
  i18nFiles?: Record<string, string>;
  isUpdate?: boolean;
  requiresRestart?: boolean;
  error?: string;
}

export interface OboxElectronAPI {
  isElectron: boolean;
  platform: string;
  minimize: () => Promise<void>;
  toggleMaximize: () => Promise<boolean>;
  close: () => Promise<void>;
  showMainWindow: () => Promise<void>;
  showLauncher: () => Promise<void>;
  hideLauncher: () => Promise<void>;
  resizeLauncher: (height: number) => Promise<void>;
  updateWindowPreferences: (prefs: {
    closeAction?: 'tray' | 'quit';
    quickLauncherEnabled?: boolean;
    quickLauncherOpenOnClose?: boolean;
    hardwareAccelerationEnabled?: boolean;
    hardwareAccelerationExtensions?: string[];
  }) => Promise<void>;
  dispatchLauncherAction: (payload: LauncherActionPayload) => Promise<boolean>;
  onLauncherAction: (callback: (payload: LauncherActionPayload) => void) => () => void;
  onLauncherShown: (callback: () => void) => () => void;
  quitApp: () => Promise<void>;
  restartApp: () => Promise<void>;
  togglePin: () => Promise<boolean>;
  getWindowState: () => Promise<{
    isMaximized: boolean;
    isPinned: boolean;
    platform: string;
    hardwareAccelerationActive?: boolean;
  }>;
  getWindowBounds: () => Promise<{
    x: number;
    y: number;
    width: number;
    height: number;
    workArea: { x: number; y: number; width: number; height: number };
  } | null>;
  setWindowBounds: (bounds: {
    x?: number;
    y?: number;
    width?: number;
    height?: number;
  }) => Promise<boolean>;
  customizeCurrentWindow: (
    patch: NativeWindowCustomizationPatch,
    extensionId?: string,
  ) => Promise<boolean>;
  onWindowAppearanceChange?: (
    callback: (payload: { accentColor?: string; borderColor?: string; cornerRadius?: number }) => void,
  ) => () => void;
  onMaximizeChange: (callback: (isMaximized: boolean) => void) => () => void;

  // Native child / standalone independent process window API
  openChildWindow: (
    options: NativeChildWindowOptions,
  ) => Promise<{ ok: boolean; id: string; reused?: boolean; pid?: number; error?: string }>;
  closeChildWindow: (id: string) => Promise<boolean>;
  focusChildWindow: (id: string) => Promise<boolean>;
  updateChildWindow: (
    payload: NativeWindowCustomizationPatch & {
      id: string;
      action?: 'minimize' | 'maximize' | 'unmaximize';
    },
  ) => Promise<boolean>;
  postMessageToChildWindow: (id: string, message: unknown) => Promise<boolean>;
  listChildWindows: () => Promise<string[]>;
  executeHostCommand: (commandId: string, arg?: unknown) => Promise<unknown>;
  onFloatingCommandRequest: (
    callback: (payload: {
      windowId: string;
      requestId: string;
      commandId: string;
      arg?: unknown;
    }) => void,
  ) => () => void;
  replyFloatingCommandResult: (payload: {
    windowId: string;
    requestId: string;
    ok: boolean;
    result?: unknown;
    error?: string;
  }) => Promise<boolean>;
  onChildWindowClosed: (callback: (windowId: string) => void) => () => void;
  onChildWindowMessage?: (callback: (message: unknown) => void) => () => void;

  // Custom `obox://` OS Protocol Deep-Link API
  consumePendingProtocolUrls: () => Promise<string[]>;
  onProtocolUrl: (callback: (url: string) => void) => () => void;

  // OS `.oix` file association double-click auto-install events
  consumePendingOixAutoInstalls: () => Promise<OixAutoInstallEvent[]>;
  onOixAutoInstalled: (callback: (payload: OixAutoInstallEvent) => void) => () => void;

  // Bottom-right Desktop Reminder / Notification Window API (`obox.window.showNotification`)
  showNotification: (options: DesktopNotificationOptions) => Promise<{ ok: boolean; id: string }>;
  closeNotification: (id: string) => Promise<boolean>;
  resizeNotificationWindow: (width: number, height: number) => Promise<void>;
  dispatchNotificationAction: (payload: DesktopNotificationActionEvent) => Promise<boolean>;
  onNotificationUpdate: (callback: (items: DesktopNotificationItem[]) => void) => () => void;
  onNotificationAction: (callback: (payload: DesktopNotificationActionEvent) => void) => () => void;

  // Dialogs, Shell, Clipboard
  showOpenDialog: (
    options?: Record<string, unknown>,
  ) => Promise<{ canceled: boolean; filePaths: string[] }>;
  showSaveDialog: (
    options?: Record<string, unknown>,
  ) => Promise<{ canceled: boolean; filePath?: string }>;
  openExternal: (url: string) => Promise<boolean>;
  openPath: (targetPath: string) => Promise<{ ok: boolean; error?: string }>;
  showItemInFolder: (targetPath: string) => Promise<boolean>;
  readClipboardText: () => Promise<string>;
  writeClipboardText: (text: string) => Promise<void>;
  writeClipboardImage: (dataUrl: string) => Promise<boolean>;
  listSystemFonts: (forceRefresh?: boolean) => Promise<SystemFontsListResponse>;
  listCaptureSources: (options?: {
    includeWindows?: boolean;
    thumbWidth?: number;
    thumbHeight?: number;
  }) => Promise<CaptureSourcesResponse>;
  captureScreen: (options?: CaptureScreenOptions) => Promise<CaptureScreenResponse>;
  selectScreenRegion: (
    options?: ScreenRegionSelectionOptions,
  ) => Promise<ScreenRegionSelectionResult>;
  completeScreenRegionSelection: (payload: ScreenRegionCompletePayload) => Promise<boolean>;
  cancelScreenRegionSelection: (sessionId?: string) => Promise<boolean>;
  setRecordingIndicator: (options: RecordingIndicatorOptions) => Promise<boolean>;
  onRecordingIndicatorUpdate?: (
    callback: (payload: RecordingIndicatorUpdateEvent) => void,
  ) => () => void;
  onRecordingIndicatorHotkey?: (
    callback: (payload: { action: 'escape' | 'toggle-pause' }) => void,
  ) => () => void;
  launchMstsc: (options: MstscLaunchOptions) => Promise<MstscLaunchResult>;

  // Workspace FileSystem
  fsReadFile: (filePath: string, extensionId?: string) => Promise<string>;
  fsWriteFile: (filePath: string, content: string, extensionId?: string) => Promise<boolean>;
  fsWriteBase64File: (filePath: string, base64: string, extensionId?: string) => Promise<boolean>;
  fsStat: (filePath: string, extensionId?: string) => Promise<NativeFsStat>;
  fsReadDirectory: (dirPath: string, extensionId?: string) => Promise<NativeFsDirectoryEntry[]>;
  fsCreateDirectory: (dirPath: string, extensionId?: string) => Promise<boolean>;
  fsDelete: (targetPath: string, recursive?: boolean, extensionId?: string) => Promise<boolean>;
  fsCopy: (srcPath: string, dstPath: string, extensionId?: string) => Promise<boolean>;
  fsMove: (srcPath: string, dstPath: string, extensionId?: string) => Promise<boolean>;

  // Remote SSH/SFTP File & Directory Operations
  sftpConnectTest: (
    conn: SftpConnectionConfig,
    extensionId?: string,
  ) => Promise<SftpConnectTestResult>;
  sftpListDirectory: (
    conn: SftpConnectionConfig,
    remotePath?: string,
    options?: { showHidden?: boolean },
    extensionId?: string,
  ) => Promise<SftpListDirResult>;
  sftpMakeDirectory: (
    conn: SftpConnectionConfig,
    remotePath: string,
    extensionId?: string,
  ) => Promise<SftpSimpleResult>;
  sftpStatPath: (
    conn: SftpConnectionConfig,
    remotePath: string,
    extensionId?: string,
  ) => Promise<SftpStatResult>;

  // iOS/Android-Style Extension Permission System
  permissionsListDefinitions: () => Promise<PermissionDefinitionItem[]>;
  permissionsListAll: (
    knownExtensionIds?: string[],
  ) => Promise<ExtensionPermissionSnapshot[]>;
  permissionsGetExtension: (extensionId: string) => Promise<ExtensionPermissionSnapshot>;
  permissionsSet: (payload: {
    extensionId: string;
    permission: string;
    mode: PermissionModeValue;
  }) => Promise<ExtensionPermissionSnapshot | null>;
  permissionsReset: (extensionId: string) => Promise<ExtensionPermissionSnapshot | null>;
  permissionsRegister: (payload: {
    extensionId: string;
    definition: CustomPermissionRegisterPayload;
  }) => Promise<{ ok: boolean; definition?: PermissionDefinitionItem; error?: string }>;
  permissionsSyncManifest: (payload: {
    extensionId: string;
    extensionName?: string;
    runtime?: 'js' | 'rust' | 'python' | 'theme';
    permissions?: string[];
    customPermissions?: CustomPermissionRegisterPayload[];
  }) => Promise<boolean>;
  permissionsCheck: (payload: {
    extensionId: string;
    permission: string;
  }) => Promise<PermissionCheckOutcome>;
  permissionsRequest: (payload: {
    extensionId: string;
    permission: string;
    rationale?: string;
    target?: string;
  }) => Promise<PermissionRequestOutcome>;
  permissionsRequestMany: (payload: {
    extensionId: string;
    permissions: string[];
    rationale?: string;
  }) => Promise<Record<string, PermissionRequestOutcome>>;
  permissionsShouldShowRationale: (payload: {
    extensionId: string;
    permission: string;
  }) => Promise<boolean>;
  permissionsGetAuditLog: (extensionId?: string) => Promise<PermissionAuditLogItem[]>;
  onPermissionsChanged: (
    callback: (payload: { extensionId?: string; permission?: string }) => void,
  ) => () => void;

  // Isolated Node.js Extension Sandbox (Main Process)
  sandboxActivateExtension: (
    payload: NodeSandboxActivateRequest,
  ) => Promise<NodeSandboxActivateResult>;
  sandboxInvokeExtensionCommand: (payload: {
    extensionId: string;
    commandId: string;
    args?: unknown[];
    settings?: Record<string, unknown>;
  }) => Promise<NodeSandboxInvokeResult>;
  sandboxDeactivateExtension: (extensionId: string) => Promise<boolean>;
  sandboxListActive: () => Promise<string[]>;

  // Extensions & ~/obox directory migration
  getExtensionsDirectory: () => Promise<string>;
  getUserExtensionsDirectory: () => Promise<string>;
  getOboxHomeDirectory: () => Promise<{
    homeDir: string;
    userExtensionsDir: string;
    defaultHomeDir: string;
    isValidOboxDir: boolean;
    validationError?: string;
  }>;
  pickOboxHomeMigrationTarget: () => Promise<{
    canceled: boolean;
    pickedDir?: string;
    resolvedTargetDir?: string;
    valid?: boolean;
    error?: string;
  }>;
  migrateOboxHomeDirectory: (targetDir: string) => Promise<{
    ok: boolean;
    previousHomeDir?: string;
    newHomeDir?: string;
    newUserExtensionsDir?: string;
    requiresRestart?: boolean;
    cleanupPending?: boolean;
    error?: string;
  }>;
  scanExtensionsDirectory: () => Promise<ExtensionScanResponse>;
  chooseExtensionsDirectory: () => Promise<{ canceled: boolean } & ExtensionScanResponse>;
  installUserExtension: (
    payload: InstallUserExtensionPayload,
  ) => Promise<{ ok: boolean; installedDir?: string; folderName?: string; error?: string }>;
  pickAndInstallOix: () => Promise<OixInstallResponse>;
  installOixBuffer: (fileName: string, bytes: Uint8Array) => Promise<OixInstallResponse>;
  installOixFromPath: (filePath: string) => Promise<OixInstallResponse>;
  downloadAndInstallOix?: (payload: {
    url: string;
    fileName?: string;
    expectedSha256?: string;
    headers?: Record<string, string>;
    extensionId?: string;
    timeoutMs?: number;
  }) => Promise<OixInstallResponse>;
  readExtensionReadme: (
    target: string | { extensionId?: string; folderName?: string },
  ) => Promise<ExtensionReadmeResponse>;
  uninstallUserExtension: (
    payload: string | { folderName: string; extensionId?: string; appIds?: string[] },
  ) => Promise<{ ok: boolean; error?: string }>;
  onExtensionsChanged: (callback: (payload: ExtensionScanResponse) => void) => () => void;

  // Python 3.14t + Rust Middleware -> PyO3 (`libs/py` obox_py.pyd) + Matplotlib WebAgg + pip + Nuitka
  pyExec: (payload: PyExecPayload) => Promise<PyExecResponse>;
  pyGetRuntimeInfo: () => Promise<PyRuntimeInfoResponse>;
  pyWebAggCommand: (command: Record<string, unknown>) => Promise<PyWebAggResponse>;
  pyListPackages: () => Promise<PyPackageListResponse>;
  pyInstallPackage: (pkgSpec: string) => Promise<PyPipActionResponse>;
  pyUninstallPackage: (pkgName: string) => Promise<PyPipActionResponse>;
  pyCallFile: (payload: PyCallFileOptions) => Promise<PyCallFileResult>;
  pyRunFile: (payload: { filePath: string } & PyRunFileOptions) => Promise<PyExecResponse>;
  pyCompileToPyd: (payload: PyCompilePydOptions) => Promise<PyCompilePydResult>;
  pyAnalyzeOix: (oixPath: string) => Promise<PyAnalyzeOixResult>;
  pyCompileOix: (payload: PyCompileOixOptions) => Promise<PyCompileOixResult>;

  // Global Proxy & Proxy-Aware Network Fetch (`obox.net`)
  getProxyConfig: () => Promise<ProxyConfig>;
  setProxyConfig: (config: Partial<ProxyConfig>) => Promise<ProxyConfig>;
  testProxyConnection: (
    config?: Partial<ProxyConfig>,
    targetUrl?: string,
  ) => Promise<ProxyTestResult>;
  netFetch: (url: string, options?: NetFetchOptions) => Promise<NetFetchResponse>;
  netDownloadFile: (
    url: string,
    destPath: string,
    options?: NetDownloadOptions,
  ) => Promise<NetDownloadResult>;
  onNetDownloadProgress: (callback: (progress: NetDownloadProgress) => void) => () => void;

  // Application Update Staging & Installation (`obox.updater`)
  updaterGetAppInfo: () => Promise<AppUpdateRuntimeInfo>;
  updaterDownloadToStaging: (
    options: UpdaterDownloadToStagingOptions,
  ) => Promise<UpdaterDownloadToStagingResult>;
  updaterInstallDownloaded: (
    options: UpdaterInstallDownloadedOptions,
  ) => Promise<UpdaterInstallDownloadedResult>;
  onUpdaterDownloadProgress: (callback: (progress: NetDownloadProgress) => void) => () => void;

  // Single-Turn AI Service (`obox.ai`, OpenAI & Anthropic + Vision)
  setAiConfig: (config: Partial<AiConfig>) => Promise<AiPublicConfig>;
  getAiConfig: () => Promise<AiPublicConfig>;
  aiListModels: (override?: Partial<AiConfig>) => Promise<AiListModelsResponse>;
  aiChat: (request: AiChatRequest, override?: Partial<AiConfig>) => Promise<AiChatResponse>;

  // Extension Debugger & DevTools (`obox.debug`)
  openDevTools: (mode?: 'right' | 'bottom' | 'undocked' | 'detach') => Promise<boolean>;
  closeDevTools: () => Promise<boolean>;
  toggleDevTools: () => Promise<boolean>;
  getProcessMetrics: () => Promise<DebugProcessMetrics>;

  // Rust NAPI Native Status, Background Task Queue (`obox-tasks`) & Offscreen Renderer (`obox-render`)
  getNativeInfo: () => Promise<NativeRuntimeStatus>;
  submitBackgroundTask: (kind: string, payload?: unknown) => Promise<BackgroundTaskSnapshot>;
  getBackgroundTask: (taskId: string) => Promise<BackgroundTaskSnapshot | null>;
  listBackgroundTasks: () => Promise<BackgroundTaskSnapshot[]>;
  cancelBackgroundTask: (taskId: string) => Promise<boolean>;
  clearFinishedBackgroundTasks: () => Promise<number>;
  renderWaveformOffscreen: (options: OffscreenWaveformOptions) => Promise<OffscreenRenderFrame>;
  renderHeatmapOffscreen: (options: OffscreenHeatmapOptions) => Promise<OffscreenRenderFrame>;
  processRgbaOffscreen: (
    rgba: Uint8Array,
    width: number,
    height: number,
    options: OffscreenImageFilterOptions,
  ) => Promise<OffscreenRenderFrame>;
  encodeRgbaToPng: (rgba: Uint8Array, width: number, height: number) => Promise<Uint8Array>;

  // Native Rust (`index.dll`/`index.so`/`index.dylib`) & Python Nuitka (`index.pyd`/`index.so`) Extension Host
  activateNativeExtension: (payload: {
    extensionId: string;
    runtime: 'rust' | 'python';
    extensionDir: string;
    entryRel?: string;
    contextJson: string;
  }) => Promise<NativeExtActionOutcome>;
  invokeNativeExtensionCommand: (payload: {
    extensionId: string;
    runtime: 'rust' | 'python';
    commandId: string;
    argsJson: string;
    contextJson?: string;
  }) => Promise<NativeExtActionOutcome>;
  deactivateNativeExtension: (payload: {
    extensionId: string;
    runtime: 'rust' | 'python';
  }) => Promise<NativeExtActionOutcome>;

  // Local SQLite3 database API (auto-created inside extension directory)
  dbOpen: (payload: { extensionId: string; dbName?: string }) => Promise<DbOpenResponse>;
  dbExec: (payload: {
    extensionId: string;
    sql: string;
    dbName?: string;
  }) => Promise<DbExecResponse>;
  dbRun: (payload: {
    extensionId: string;
    sql: string;
    params?: unknown[];
    dbName?: string;
  }) => Promise<DbRunResponse>;
  dbQuery: (payload: {
    extensionId: string;
    sql: string;
    params?: unknown[];
    dbName?: string;
  }) => Promise<DbQueryResponse>;
  dbGet: (payload: {
    extensionId: string;
    sql: string;
    params?: unknown[];
    dbName?: string;
  }) => Promise<DbGetResponse>;
  dbClose: (payload: { extensionId: string; dbName?: string }) => Promise<DbCloseResponse>;

  // Built-in Web Service System Extension (`web.obox`)
  webServerGetStatus: () => Promise<WebServerStatus>;
  webServerStart: (options?: WebServerStartOptions) => Promise<WebServerStatus>;
  webServerStop: () => Promise<WebServerStatus>;
  webServerToggle: (options?: WebServerStartOptions) => Promise<WebServerStatus>;
  webServerRotateToken: () => Promise<WebServerStatus>;
  webServerSyncState: (state: WebServerSyncedState) => Promise<boolean>;
  onWebServerStatusChange: (callback: (status: WebServerStatus) => void) => () => void;
  onWebServerSettingUpdated: (
    callback: (payload: WebServerSettingUpdateEvent) => void,
  ) => () => void;
  onWebServerCommandRequest: (
    callback: (payload: WebServerCommandRequestEvent) => void,
  ) => () => void;
  replyWebServerCommandResult: (payload: WebServerCommandReplyPayload) => Promise<boolean>;

  // Global Shortcuts & Custom-Drawn System Tray Context Menu
  syncGlobalShortcuts: (
    registrations: GlobalShortcutRegistrationPayload[],
  ) => Promise<GlobalShortcutSyncResponse>;
  onGlobalShortcutTriggered: (
    callback: (payload: GlobalShortcutTriggeredEvent) => void,
  ) => () => void;
  syncTrayMenuItems: (items: TrayMenuItemIpcPayload[]) => Promise<boolean>;
  syncTrayMenuAppearance: (opts: {
    locale?: string;
    themeId?: string;
    resolvedTheme?: TrayMenuResolvedThemeIpcPayload;
    fontSize?: number;
    fontFamily?: string;
  }) => Promise<boolean>;
  getTrayMenuState: () => Promise<TrayMenuStateIpcPayload>;
  resizeTrayMenu: (width: number, height: number) => Promise<boolean>;
  triggerTrayMenuItem: (id: string) => Promise<boolean>;
  hideTrayMenu: () => Promise<boolean>;
  onTrayMenuUpdate: (callback: (state: TrayMenuStateIpcPayload) => void) => () => void;
  onTrayMenuCommand: (callback: (payload: TrayMenuCommandEvent) => void) => () => void;
}

export interface DebugProcessMetrics {
  pid: number;
  platform: string;
  arch: string;
  uptimeSec: number;
  nodeVersion: string;
  electronVersion: string | null;
  isPackaged: boolean;
  heapUsedMb: number;
  heapTotalMb: number;
  rssMb: number;
}

export interface NativeRuntimeStatus {
  loaded: boolean;
  addonPath: string | null;
  version?: string;
  os: string;
  arch: string;
  crates: string[];
}

export type BackgroundTaskStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface BackgroundTaskSnapshot {
  id: string;
  kind: string;
  status: BackgroundTaskStatus;
  progress: number;
  message?: string;
  createdAtMs: number;
  startedAtMs?: number;
  finishedAtMs?: number;
  resultJson?: string;
  error?: string;
}

export interface OffscreenWaveformOptions {
  width: number;
  height: number;
  samples: number[];
  bgRgba?: [number, number, number, number];
  lineRgba?: [number, number, number, number];
  gridRgba?: [number, number, number, number];
  showGrid?: boolean;
  fillUnderCurve?: boolean;
}

export interface OffscreenHeatmapOptions {
  width: number;
  height: number;
  cols: number;
  rows: number;
  values: number[];
  colormap?: 'viridis' | 'plasma' | 'inferno' | 'coolwarm' | 'grayscale';
  minVal?: number;
  maxVal?: number;
}

export interface OffscreenImageFilterOptions {
  targetWidth?: number;
  targetHeight?: number;
  grayscale?: boolean;
  invert?: boolean;
  brightness?: number;
  contrast?: number;
  blurRadius?: number;
}

export interface OffscreenRenderFrame {
  width: number;
  height: number;
  rgba: Uint8Array;
  durationMs: number;
  renderer: string;
}

export interface PyExecPayload {
  code: string;
  globals?: Record<string, unknown>;
  timeoutMs?: number;
  forceNative?: boolean;
}

export interface PyExecResponse {
  ok: boolean;
  stdout: string;
  stderr: string;
  resultRepr?: string | null;
  usesMatplotlib: boolean;
  recommendedBackend: 'python3.14t-pyo3' | 'matplotlib-webagg';
  durationMs: number;
  runtime: string;
  error?: string;
}

export interface PyRuntimeInfoResponse {
  pythonDir: string;
  pythonExecutable: string | null;
  pydPath: string | null;
  ready: boolean;
  pythonVersion?: string;
  freeThreaded?: boolean;
  packages: {
    numpy: string | null;
    pandas: string | null;
    matplotlib: string | null;
    pip: string | null;
    paramiko: string | null;
    nuitka: string | null;
  };
  error?: string;
}

export interface PyPackageEntry {
  name: string;
  version: string;
}

export interface PyPackageListResponse {
  ok: boolean;
  pythonPath: string | null;
  pythonVersion?: string;
  pipVersion?: string | null;
  packages: PyPackageEntry[];
  error?: string;
}

export interface PyPipActionResponse {
  ok: boolean;
  package: string;
  stdout: string;
  stderr: string;
  durationMs: number;
  error?: string;
}

export interface PyCompilePydOptions {
  /** Absolute path to the `.py` file or Python package directory to compile with Nuitka */
  sourcePath: string;
  /** Output directory for the compiled `.pyd` (Windows) / `.so` (macOS/Linux). Defaults to source directory. */
  outputDir?: string;
  /** Optional module name override (valid Python identifier). */
  outputName?: string;
  /** Extra Python packages to bundle into the extension (`--include-package`). */
  includePackages?: string[];
  /** Remove temporary `*.build` directory after compilation (default: true). */
  removeOutput?: boolean;
  /** Skip generating `.pyi` stub file (default: true). */
  noPyiFile?: boolean;
  /** Parallel compiler jobs (`--jobs=N`). */
  jobs?: number;
  /** Preferred C compiler backend (`'auto' | 'mingw64' | 'msvc' | 'clang' | 'gcc'`). */
  compiler?: 'auto' | 'mingw64' | 'msvc' | 'clang' | 'gcc';
  /** Auto-approve Nuitka compiler/tool downloads when needed (default: true). */
  assumeYesForDownloads?: boolean;
  /** Compilation timeout in milliseconds (default: 300000). */
  timeoutMs?: number;
}

export interface PyCompilePydResult {
  ok: boolean;
  sourcePath: string;
  outputDir: string;
  outputPath: string | null;
  moduleName: string;
  stdout: string;
  stderr: string;
  durationMs: number;
  error?: string;
}

export interface PyOixFileEntry {
  relPath: string;
  sizeBytes: number;
  moduleName: string;
  packageDir: string | null;
  isEntry: boolean;
  isInit: boolean;
}

export interface PyOixManifestSummary {
  id: string;
  name: string;
  version: string;
  author: string;
  runtime: string;
  main: string | null;
  target: string | null;
  description: string;
}

export interface PyAnalyzeOixResult {
  ok: boolean;
  oixPath: string;
  fileName: string;
  archiveSizeBytes: number;
  rootPrefix: string;
  manifest: PyOixManifestSummary | null;
  pythonFiles: PyOixFileEntry[];
  existingBinaries: string[];
  totalEntries: number;
  otherFilesCount: number;
  pythonReady: boolean;
  nuitkaVersion: string | null;
  pythonVersion: string | null;
  targetPlatform: string;
  binaryExt: '.pyd' | '.so';
  error?: string;
}

export interface PyCompileOixOptions {
  sourceOixPath: string;
  outputOixPath?: string;
  compiler?: 'auto' | 'mingw64' | 'msvc' | 'clang' | 'gcc';
  jobs?: number;
  includePackages?: string[];
  timeoutMs?: number;
}

export interface PyCompiledOixModuleItem {
  sourceRelPath: string;
  kind: 'file' | 'package';
  moduleName: string;
  outputRelPath: string | null;
  sizeBytes: number;
  durationMs: number;
  ok: boolean;
  error?: string;
}

export interface PyCompileOixResult {
  ok: boolean;
  sourceOixPath: string;
  outputOixPath: string | null;
  outputSizeBytes: number;
  compiledModules: PyCompiledOixModuleItem[];
  removedPyCount: number;
  remainingPyCount: number;
  manifestUpdated: boolean;
  updatedMain: string | null;
  totalDurationMs: number;
  logs: string;
  error?: string;
}

export interface PyCallFileOptions {
  /** Absolute path to a `.py` file or a compiled `.pyd` / `.so` Python extension module */
  filePath: string;
  /** Function name or dotted callable path (e.g. `"add"`, `"Service.run"`) */
  functionName: string;
  /** Positional arguments passed to the Python function */
  args?: unknown[];
  /** Keyword arguments passed to the Python function */
  kwargs?: Record<string, unknown>;
  /** Optional explicit module name override (inferred automatically from filename) */
  moduleName?: string;
  /** Additional directories to prepend to `sys.path` */
  sysPaths?: string[];
  /** Force reload the `.py` or `.pyd`/`.so` module before calling */
  reload?: boolean;
  /** Optional working directory override during execution */
  cwd?: string;
  /** Execution timeout in milliseconds (default: 30000) */
  timeoutMs?: number;
}

export interface PyCallFileResult<T = unknown> {
  ok: boolean;
  result: T | null;
  resultRepr?: string | null;
  stdout: string;
  stderr: string;
  filePath: string;
  fileType: 'py' | 'pyd';
  moduleName: string;
  functionName: string;
  durationMs: number;
  runtime: string;
  error?: string;
}

export interface PyRunFileOptions {
  globals?: Record<string, unknown>;
  args?: string[];
  sysPaths?: string[];
  cwd?: string;
  timeoutMs?: number;
}

export interface ProxyConfig {
  enabled: boolean;
  url: string;
  strictSSL: boolean;
  bypassList: string;
}

export interface NetFetchOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array;
  timeoutMs?: number;
  responseType?: 'text' | 'json' | 'base64';
  maxRedirects?: number;
  extensionId?: string;
}

export interface NetFetchResponse {
  ok: boolean;
  status: number;
  statusText: string;
  url: string;
  headers: Record<string, string>;
  body: string;
  proxied: boolean;
  error?: string;
}

export interface ProxyTestResult {
  ok: boolean;
  proxied: boolean;
  latencyMs: number;
  status?: number;
  message: string;
  error?: string;
}

export type AiProvider = 'openai' | 'anthropic';

export interface AiConfig {
  provider: AiProvider;
  baseUrl: string;
  apiKey: string;
  model: string;
  contextLength: number;
  maxTokens: number;
  temperature: number;
  systemPrompt: string;
}

export interface AiPublicConfig {
  provider: AiProvider;
  baseUrl: string;
  model: string;
  contextLength: number;
  maxTokens: number;
  temperature: number;
  systemPrompt: string;
  configured: boolean;
}

export interface AiImageInputObject {
  dataUrl?: string;
  base64?: string;
  mediaType?: string;
  url?: string;
}

export type AiImageInput = string | AiImageInputObject;

export interface AiChatRequest {
  prompt: string;
  systemPrompt?: string;
  images?: AiImageInput[];
  model?: string;
  maxTokens?: number;
  temperature?: number;
  contextLength?: number;
}

export interface AiChatResponse {
  ok: boolean;
  content: string;
  provider: AiProvider;
  model: string;
  finishReason?: string;
  usage?: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
  durationMs: number;
  error?: string;
}

export interface AiModelInfo {
  id: string;
  name?: string;
}

export interface AiListModelsResponse {
  ok: boolean;
  unsupported?: boolean;
  provider: AiProvider;
  models: AiModelInfo[];
  error?: string;
}

export type PyWebAggMessage =
  | { kind: 'json'; data: Record<string, unknown> }
  | { kind: 'binary'; mime: string; data: string };

export interface PyWebAggResponse {
  ok: boolean;
  stdout?: string;
  stderr?: string;
  error?: string | null;
  durationMs?: number;
  figureCount?: number;
  width?: number;
  height?: number;
  dpr?: number;
  subplots?: {
    left: number;
    right: number;
    bottom: number;
    top: number;
    wspace: number;
    hspace: number;
  };
  toolbarState?: {
    mode: 'none' | 'pan' | 'zoom';
    canBack: boolean;
    canForward: boolean;
    subplots: {
      left: number;
      right: number;
      bottom: number;
      top: number;
      wspace: number;
      hspace: number;
    };
  };
  messages?: PyWebAggMessage[];
  pngBase64?: string;
  base64?: string;
  dataUrl?: string;
  dpi?: number;
  backend?: string;
}

export interface NativeHostCall {
  method: string;
  paramsJson: string;
}

export interface NativeExtActionOutcome {
  ok: boolean;
  entryPath?: string;
  registeredCommands: string[];
  hostCalls: NativeHostCall[];
  resultJson?: string;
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

export interface OixInstallResponse {
  ok: boolean;
  canceled?: boolean;
  installedDir?: string;
  folderName?: string;
  extensionId?: string;
  extensionName?: string;
  author?: string;
  manifestRaw?: string;
  entryFiles?: Record<string, string>;
  i18nFiles?: Record<string, string>;
  isUpdate?: boolean;
  requiresRestart?: boolean;
  error?: string;
}

export interface DbOpenResponse {
  ok: boolean;
  dbPath: string;
  engine: 'rust-rusqlite' | 'node-sqlite' | 'web-localstorage';
}

export interface DbExecResponse {
  ok: boolean;
  dbPath: string;
}

export interface DbRunResponse {
  ok: boolean;
  changes: number;
  lastInsertRowid: number;
  dbPath: string;
}

export interface DbQueryResponse<T = Record<string, unknown>> {
  ok: boolean;
  rows: T[];
  dbPath: string;
}

export interface DbGetResponse<T = Record<string, unknown>> {
  ok: boolean;
  row: T | null;
  dbPath: string;
}

export interface DbCloseResponse {
  ok: boolean;
  closed: boolean;
}

export interface MstscLaunchOptions {
  host: string;
  port?: number;
  username?: string;
  password?: string;
  domain?: string;
  saveCredentials?: boolean;
  screenMode?: 'fullscreen' | 'windowed';
  fullscreen?: boolean;
  desktopWidth?: number;
  desktopHeight?: number;
  smartSizing?: boolean;
  dynamicResolution?: boolean;
  multimon?: boolean;
  span?: boolean;
  colorDepth?: number;
  desktopScaleFactor?: number;
  displayConnectionBar?: boolean;
  pinConnectionBar?: boolean;
  audioMode?: number;
  audioCaptureMode?: boolean;
  keyboardHook?: number;
  redirectClipboard?: boolean;
  redirectPrinters?: boolean;
  redirectComPorts?: boolean;
  redirectSmartCards?: boolean;
  redirectPosDevices?: boolean;
  redirectDrives?: string;
  redirectWebAuthn?: boolean;
  compression?: boolean;
  bitmapCache?: boolean;
  allowFontSmoothing?: boolean;
  allowDesktopComposition?: boolean;
  disableWallpaper?: boolean;
  disableFullWindowDrag?: boolean;
  disableMenuAnims?: boolean;
  disableThemes?: boolean;
  autoReconnection?: boolean;
  networkAutoDetect?: boolean;
  connectionType?: number;
  admin?: boolean;
  publicMode?: boolean;
  restrictedAdmin?: boolean;
  remoteGuard?: boolean;
  promptForCredentials?: boolean;
  authenticationLevel?: number;
  enableCredSspSupport?: boolean;
  negotiateSecurityLayer?: boolean;
  gatewayHostname?: string;
  gatewayUsageMethod?: number;
  gatewayCredentialSource?: number;
  gatewayProfileUsageMethod?: number;
  gatewayBypassLocal?: boolean;
  alternateShell?: string;
  shellWorkingDirectory?: string;
  extraRdpLines?: string;
}

export interface MstscLaunchResult {
  ok: boolean;
  pid?: number;
  address?: string;
  rdpFile?: string;
  error?: string;
}

export type WebServerState = 'stopped' | 'starting' | 'running' | 'stopping' | 'error';

export interface WebServerStatus {
  state: WebServerState;
  running: boolean;
  host: string;
  port: number;
  url: string | null;
  startedAt: number | null;
  commandApiEnabled: boolean;
  apiToken: string | null;
  commandEndpoint: string | null;
  error?: string;
}

export interface WebServerStartOptions {
  host?: string;
  port?: number;
  commandApiEnabled?: boolean;
}

export interface WebServerCommandItem {
  command: string;
  title?: string;
  category?: string;
  extensionId?: string;
  source?: 'builtin' | 'extension' | 'sandbox' | 'native';
}

export interface WebServerCommandRequestEvent {
  requestId: string;
  command: string;
  args: unknown[];
}

export interface WebServerCommandReplyPayload {
  requestId: string;
  ok: boolean;
  found: boolean;
  result?: unknown;
  error?: string;
}

export interface WebServerThemePresetItem {
  id: string;
  label: string;
  description?: string;
  type: 'dark' | 'light';
  glass?: boolean;
  glassDynamic?: boolean;
  glassAdaptive?: boolean;
  tokens: Record<string, string>;
}

export interface WebServerGlassTintPresetItem {
  id: string;
  label: string;
  swatch: string;
}

export interface WebServerExtensionSettingSchema {
  key: string;
  section: string;
  title: string;
  description: string;
  type: 'boolean' | 'string' | 'number' | 'select' | 'color' | 'directory' | 'timeList';
  defaultValue: boolean | string | number;
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
  step?: number;
  placeholder?: string;
  readOnly?: boolean;
  extensionId?: string;
  extensionName?: string;
}

export interface WebServerExtensionSummary {
  id: string;
  name: string;
  version: string;
  author: string;
  system?: boolean;
  enabled: boolean;
}

export interface WebServerSettingUpdateEvent {
  action?: 'set' | 'reset' | 'resetAll' | 'replace';
  key?: string;
  value?: unknown;
  settings?: Record<string, unknown>;
}

export interface WebServerSyncedState {
  locale?: string;
  fontSize?: number;
  glassTint?: string;
  hardwareAccelerationActive?: boolean;
  theme?: {
    themeId: string;
    themeType: 'dark' | 'light';
    glass?: boolean;
    glassDynamic?: boolean;
    glassAdaptive?: boolean;
    glassTint?: string;
    tokens: Record<string, string>;
  };
  themes?: WebServerThemePresetItem[];
  glassTintPresets?: WebServerGlassTintPresetItem[];
  i18n?: Record<string, string>;
  extensionSettingSchemas?: WebServerExtensionSettingSchema[];
  extensions?: WebServerExtensionSummary[];
  commands?: WebServerCommandItem[];
  disabledExtensionIds?: string[];
  settings?: Record<string, unknown>;
}

export interface SystemFontsListResponse {
  ok: boolean;
  platform: string;
  fonts: string[];
  error?: string;
}

export interface CaptureSourceItem {
  id: string;
  name: string;
  displayId: string;
  kind: 'screen' | 'window';
  thumbnailDataUrl?: string;
}

export interface CaptureSourcesResponse {
  ok: boolean;
  sources: CaptureSourceItem[];
  error?: string;
}

export interface CaptureScreenOptions {
  sourceId?: string;
  displayId?: string;
  maxWidth?: number;
  maxHeight?: number;
  includeWindows?: boolean;
}

export interface CaptureScreenResponse {
  ok: boolean;
  sourceId?: string;
  name?: string;
  displayId?: string;
  width?: number;
  height?: number;
  scaleFactor?: number;
  dataUrl?: string;
  sources?: CaptureSourceItem[];
  error?: string;
}

export interface GlobalShortcutRegistrationPayload {
  id: string;
  accelerator: string;
  command: string;
  args?: unknown[];
}

export interface GlobalShortcutSyncResponse {
  registered: string[];
  failed: Record<string, string>;
}

export interface GlobalShortcutTriggeredEvent {
  id: string;
  accelerator: string;
  command: string;
  args?: unknown[];
}

export interface ScreenRegionRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ScreenRegionDisplayInfo {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  scaleFactor: number;
  isPrimary: boolean;
}

export interface ScreenOverlayEffectRegion {
  kind: 'blur' | 'mosaic' | 'cover';
  x: number;
  y: number;
  width: number;
  height: number;
  strength?: number;
  color?: string;
}

export interface ScreenRegionSelectionOptions {
  mode?: 'capture' | 'record' | 'scroll' | 'ocr' | 'mask' | 'rec-annotate';
  locale?: string;
  maskKind?: 'blur' | 'cover' | 'mosaic';
  defaultColor?: string;
  defaultStrokeWidth?: number;
  defaultAction?: string;
  maskOpacity?: number;
  blurStrength?: number;
  mosaicBlockSize?: number;
  coverColor?: string;
  initialBounds?: ScreenRegionRect;
}

export interface ScreenRegionCompletePayload {
  sessionId?: string;
  action?: string;
  displayId?: string;
  localBounds?: ScreenRegionRect;
  allMonitors?: boolean;
  overlayDataUrl?: string;
  effectRegions?: ScreenOverlayEffectRegion[];
}

export interface ScreenRegionSelectionResult {
  ok: boolean;
  canceled: boolean;
  sessionId?: string;
  action?: string;
  displayId?: string;
  scaleFactor?: number;
  bounds?: ScreenRegionRect;
  displayBounds?: ScreenRegionRect;
  localBounds?: ScreenRegionRect;
  physicalBounds?: ScreenRegionRect;
  allDisplays?: ScreenRegionDisplayInfo[];
  overlayDataUrl?: string;
  effectRegions?: ScreenOverlayEffectRegion[];
  error?: string;
}

export interface RecordingMaskOverlayItem {
  id: string;
  kind: 'blur' | 'cover' | 'mosaic';
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
  strength?: number;
  label?: string;
}

export interface RecordingAnnotationOverlayItem {
  id: string;
  dataUrl: string;
}

export interface RecordingIndicatorOptions {
  active: boolean;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  label?: string;
  paused?: boolean;
  status?: 'countdown' | 'recording' | 'paused' | 'scroll-countdown' | 'scrolling';
  countdown?: number | null;
  escHint?: string;
  borderColor?: string;
  masks?: RecordingMaskOverlayItem[];
  annotations?: RecordingAnnotationOverlayItem[];
}

export interface RecordingIndicatorUpdateEvent {
  label?: string;
  paused?: boolean;
  status?: 'countdown' | 'recording' | 'paused' | 'scroll-countdown' | 'scrolling';
  countdown?: number | null;
  countdownEndMs?: number | null;
  countdownTotalSec?: number | null;
  escHint?: string;
  borderColor?: string;
  edgePos?: 'top' | 'bottom';
  stripH?: number;
  masks?: RecordingMaskOverlayItem[];
  annotations?: RecordingAnnotationOverlayItem[];
}

export interface TrayMenuActionIpcPayload {
  id: string;
  label: string;
  icon: string;
  shortcut?: string;
  command: string;
  args?: unknown[];
  danger?: boolean;
}

export interface TrayMenuItemIpcPayload {
  id: string;
  extensionId?: string;
  label: string;
  icon?: string;
  shortcut?: string;
  command?: string;
  args?: unknown[];
  order?: number;
  separatorBefore?: boolean;
  separatorAfter?: boolean;
  danger?: boolean;
  customHtml?: string;
  height?: number;
  actions?: TrayMenuActionIpcPayload[];
  builtInAction?: 'open-main' | 'show-launcher' | 'quit';
}

export interface TrayMenuResolvedThemeIpcPayload {
  themeId: string;
  themeType: 'dark' | 'light';
  glass: boolean;
  glassDynamic: boolean;
  glassAdaptive: boolean;
  glassTint: string;
  tokens: Record<string, string>;
}

export interface TrayMenuStateIpcPayload {
  items: TrayMenuItemIpcPayload[];
  locale: string;
  themeId: string;
  resolvedTheme?: TrayMenuResolvedThemeIpcPayload;
  fontSize?: number;
  fontFamily?: string;
}

export interface TrayMenuCommandEvent {
  id: string;
  command: string;
  args?: unknown[];
  extensionId?: string;
}

export interface SftpConnectionConfig {
  host: string;
  port?: number;
  username: string;
  authType?: 'password' | 'privateKey';
  password?: string;
  privateKey?: string;
  privateKeyContent?: string;
  privateKeyPath?: string;
  passphrase?: string;
  timeoutSec?: number;
  timeoutMs?: number;
}

export interface RemoteFsEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  isSymlink: boolean;
  size: number;
  mtime: number;
  permissions: string;
  extension?: string;
  mode?: number;
}

export interface SftpConnectTestResult {
  ok: boolean;
  homeDir?: string;
  banner?: string;
  serverBanner?: string;
  error?: string;
}

export interface SftpListDirResult {
  ok: boolean;
  path?: string;
  cwd?: string;
  homeDir?: string;
  parent?: string | null;
  entries: RemoteFsEntry[];
  error?: string;
}

export interface SftpStatResult {
  ok: boolean;
  entry?: RemoteFsEntry;
  error?: string;
}

export interface SftpSimpleResult {
  ok: boolean;
  path?: string;
  error?: string;
}

export type PermissionModeValue = 'allow_always' | 'allow_while_using' | 'allow_once' | 'ask' | 'deny';
export type PermissionGrantStatusValue = 'granted' | 'denied' | 'prompt';
export type PermissionRiskValue = 'low' | 'medium' | 'high' | 'critical';
export type PermissionGroupValue = 'filesystem' | 'network' | 'compute' | 'system' | 'window' | 'custom';

export interface PermissionDefinitionItem {
  id: string;
  name: string;
  nameZh: string;
  description: string;
  descriptionZh: string;
  group: PermissionGroupValue;
  risk: PermissionRiskValue;
  defaultMode: PermissionModeValue;
  builtIn: boolean;
  ownerExtensionId?: string;
}

export interface CustomPermissionRegisterPayload {
  id: string;
  name: string;
  nameZh?: string;
  description?: string;
  descriptionZh?: string;
  group?: PermissionGroupValue;
  risk?: PermissionRiskValue;
  defaultMode?: PermissionModeValue;
}

export interface EffectivePermissionEntryItem {
  mode: PermissionModeValue;
  status: PermissionGrantStatusValue;
  declared: boolean;
  lastRequestedAt?: number;
  lastTarget?: string;
  deniedCount: number;
}

export interface ExtensionPermissionSnapshot {
  extensionId: string;
  extensionName?: string;
  runtime?: 'js' | 'rust' | 'python' | 'theme';
  isSystem: boolean;
  declaredPermissions: string[];
  persistedModes: Record<string, PermissionModeValue>;
  sessionModes: Record<string, PermissionModeValue>;
  effective: Record<string, EffectivePermissionEntryItem>;
}

export interface PermissionCheckOutcome {
  permission: string;
  status: PermissionGrantStatusValue;
  mode: PermissionModeValue;
  granted: boolean;
  implicit?: boolean;
  rationale?: string;
}

export interface PermissionRequestOutcome extends PermissionCheckOutcome {
  prompted: boolean;
  decision?: 'allow_always' | 'allow_while_using' | 'allow_once' | 'deny';
}

export interface PermissionAuditLogItem {
  id: string;
  timestamp: number;
  extensionId: string;
  permission: string;
  action: 'check' | 'request' | 'enforce' | 'set' | 'reset' | 'register';
  allowed: boolean;
  mode: PermissionModeValue;
  prompted?: boolean;
  target?: string;
  reason?: string;
}

export interface NodeSandboxActivateRequest {
  extensionId: string;
  extensionName: string;
  extensionDir?: string;
  sourceCode: string;
  locale?: string;
  version?: string;
  isSystem?: boolean;
  permissions?: string[];
  settings?: Record<string, unknown>;
}

export interface NodeSandboxActivateResult {
  ok: boolean;
  extensionId: string;
  registeredCommands: string[];
  error?: string;
}

export interface NodeSandboxInvokeResult {
  ok: boolean;
  result?: unknown;
  error?: string;
}

export interface ExtensionReadmeResponse {
  ok: boolean;
  found: boolean;
  content: string;
  path?: string;
  error?: string;
}

export interface NetDownloadProgress {
  downloadId: string;
  url: string;
  fileName: string;
  bytesReceived: number;
  totalBytes: number;
  percent: number;
}

export interface NetDownloadOptions {
  downloadId?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
  maxRedirects?: number;
  maxDownloadBytes?: number;
  expectedSha256?: string;
  extensionId?: string;
}

export interface NetDownloadResult {
  ok: boolean;
  status: number;
  url: string;
  filePath: string;
  fileName: string;
  size: number;
  sha256?: string;
  verified?: boolean;
  proxied: boolean;
  error?: string;
}

export interface AppUpdateRuntimeInfo {
  appVersion: string;
  platform: string;
  arch: string;
  isPackaged: boolean;
  updatesDir: string;
}

export interface UpdaterDownloadToStagingOptions {
  url: string;
  fileName: string;
  expectedSha256?: string;
  downloadId?: string;
  extensionId?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export interface UpdaterDownloadToStagingResult {
  ok: boolean;
  filePath: string;
  fileName: string;
  size: number;
  sha256?: string;
  verified?: boolean;
  status?: number;
  error?: string;
}

export interface UpdaterInstallDownloadedOptions {
  filePath: string;
  expectedSha256?: string;
  quitAfterLaunch?: boolean;
}

export interface UpdaterInstallDownloadedResult {
  ok: boolean;
  launched: boolean;
  filePath: string;
  sha256?: string;
  verified?: boolean;
  willQuit?: boolean;
  message?: string;
  error?: string;
}

declare global {
  interface Window {
    electronAPI?: OboxElectronAPI;
  }
}
