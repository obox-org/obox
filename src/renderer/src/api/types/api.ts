import type {
  AppContribution,
  AppLaunchMode,
  AppUpdateAsset,
  AppUpdateCheckResult,
  AppUpdateDownloadResult,
  KeybindingContribution,
  LocaleCode,
  LocalizedText,
  MarketplaceBatchUpdateResponse,
  MarketplaceCheckUpdatesResponse,
  MarketplaceExtensionItem,
  MarketplaceExtensionUpdateInfo,
  MarketplaceInstallResponse,
  MarketplaceListResponse,
  MarketplaceProviderContribution,
  ResolvedKeybinding,
  SearchProviderContribution,
  ThemeContribution,
  TrayMenuContribution,
  UpdateProviderContribution,
} from '../../core/types';
import type {
  ColorThemeKind,
  ConfigurationTarget,
  DisposableLike,
  Event,
  ExtensionMode,
  LogLevel,
  ProgressLocation,
  StatusBarAlignment,
  ViewColumn,
} from './common';
import type {
  AiChatRequest,
  AiChatResponse,
  AiConfig,
  AiImageInput,
  AiImageInputObject,
  AiListModelsResponse,
  AiModelInfo,
  AiProvider,
  AiPublicConfig,
  AppUpdateRuntimeInfo,
  CaptureScreenOptions,
  CaptureScreenResponse,
  CaptureSourceItem,
  CaptureSourcesResponse,
  ExtensionReadmeResponse,
  NetDownloadOptions,
  NetDownloadProgress,
  NetDownloadResult,
  NetFetchOptions,
  NetFetchResponse,
  OixInstallResponse,
  ProxyConfig,
  ProxyTestResult,
  UpdaterDownloadToStagingOptions,
  UpdaterDownloadToStagingResult,
  UpdaterInstallDownloadedOptions,
  UpdaterInstallDownloadedResult,
  PyAnalyzeOixResult,
  PyCallFileOptions,
  PyCallFileResult,
  PyCompileOixOptions,
  PyCompileOixResult,
  PyCompilePydOptions,
  PyCompilePydResult,
  PyCompiledOixModuleItem,
  PyOixFileEntry,
  PyOixManifestSummary,
  PyPackageEntry,
  PyPackageListResponse,
  PyPipActionResponse,
  PyRunFileOptions,
  PyWebAggResponse,
  RecordingIndicatorOptions,
  ScreenRegionDisplayInfo,
  ScreenRegionRect,
  ScreenRegionSelectionOptions,
  ScreenRegionSelectionResult,
} from '../../../../preload/index.d';

export type {
  AiChatRequest,
  AiChatResponse,
  AiConfig,
  AiImageInput,
  AiImageInputObject,
  AiListModelsResponse,
  AiModelInfo,
  AiProvider,
  AiPublicConfig,
  AppUpdateRuntimeInfo,
  CaptureScreenOptions,
  CaptureScreenResponse,
  CaptureSourceItem,
  CaptureSourcesResponse,
  ExtensionReadmeResponse,
  NetDownloadOptions,
  NetDownloadProgress,
  NetDownloadResult,
  NetFetchOptions,
  NetFetchResponse,
  OixInstallResponse,
  ProxyConfig,
  ProxyTestResult,
  UpdaterDownloadToStagingOptions,
  UpdaterDownloadToStagingResult,
  UpdaterInstallDownloadedOptions,
  UpdaterInstallDownloadedResult,
  PyAnalyzeOixResult,
  PyCallFileOptions,
  PyCallFileResult,
  PyCompileOixOptions,
  PyCompileOixResult,
  PyCompilePydOptions,
  PyCompilePydResult,
  PyCompiledOixModuleItem,
  PyOixFileEntry,
  PyOixManifestSummary,
  PyPackageEntry,
  PyPackageListResponse,
  PyPipActionResponse,
  PyRunFileOptions,
  RecordingIndicatorOptions,
  ScreenRegionDisplayInfo,
  ScreenRegionRect,
  ScreenRegionSelectionOptions,
  ScreenRegionSelectionResult,
};
import type {
  MplLoadProgress,
  MplRenderPngOptions,
  MplRenderPngResult,
  MplRenderResult,
  MplSubplotParams,
  MplThemeStyle,
  MplToolbarState,
} from '../../core/webaggMplEngine';
import type { ExtensionInfo, OboxL10nAPI } from './context';
import type { OboxWindowAPI } from './window';
import type { OboxWorkspaceAPI } from './workspace';

export type {
  MplLoadProgress,
  MplRenderPngOptions,
  MplRenderPngResult,
  MplRenderResult,
  MplSubplotParams,
  MplThemeStyle,
  MplToolbarMode,
  MplToolbarState,
} from '../../core/webaggMplEngine';

export interface OboxCommandsAPI {
  registerCommand(command: string, callback: (...args: unknown[]) => unknown): DisposableLike;
  executeCommand<T = unknown>(command: string, ...args: unknown[]): Promise<T | undefined>;
  getCommands(filterInternal?: boolean): Promise<string[]>;
}

export interface OboxExtensionsAPI {
  readonly all: readonly ExtensionInfo[];
  getExtension<T = unknown>(extensionId: string): ExtensionInfo<T> | undefined;
  readonly onDidChange: Event<void>;
  rescan(): Promise<void>;
  readReadme(
    target: string | { extensionId?: string; folderName?: string },
  ): Promise<ExtensionReadmeResponse>;
  installOixFromPath(filePath: string): Promise<OixInstallResponse>;
}

export interface OboxEnvAPI {
  readonly appName: string;
  readonly language: LocaleCode;
  readonly platform: string;
  readonly isElectron: boolean;
  readonly machineId: string;
  readonly sessionId: string;
  readonly clipboard: {
    readText(): Promise<string>;
    writeText(value: string): Promise<void>;
    writeImage(dataUrl: string): Promise<{ ok: boolean; error?: string }>;
  };
  listCaptureSources(options?: {
    includeWindows?: boolean;
    thumbnailWidth?: number;
    thumbnailHeight?: number;
  }): Promise<CaptureSourcesResponse>;
  captureScreen(options?: CaptureScreenOptions): Promise<CaptureScreenResponse>;
  selectScreenRegion(
    options?: ScreenRegionSelectionOptions,
  ): Promise<ScreenRegionSelectionResult>;
  setRecordingIndicator(options: RecordingIndicatorOptions): Promise<boolean>;
  saveBase64File(filePath: string, base64Data: string): Promise<{ ok: boolean; bytes?: number; error?: string }>;
  openExternal(uri: string): Promise<boolean>;
  openPath(targetPath: string): Promise<{ ok: boolean; error?: string }>;
  showItemInFolder(targetPath: string): Promise<boolean>;
  launchMstsc(
    options: import('./db').MstscLaunchOptions,
  ): Promise<import('./db').MstscLaunchResult>;
  readonly onDidChangeLanguage: Event<LocaleCode>;
}

export interface OboxKeybindingsAPI {
  register(binding: KeybindingContribution): DisposableLike;
  unregister(id: string): boolean;
  list(): readonly ResolvedKeybinding[];
  getRegistered(): readonly KeybindingContribution[];
  getConflicts(): readonly ResolvedKeybinding[];
  readonly onDidChange: Event<void>;
}

export interface OboxTrayAPI {
  registerMenuItem(item: TrayMenuContribution): DisposableLike;
  unregisterMenuItem(id: string): boolean;
  listMenuItems(): readonly TrayMenuContribution[];
  readonly onDidChange: Event<void>;
}

export interface OboxSearchAPI {
  registerSearchProvider(provider: SearchProviderContribution): DisposableLike;
  getProviders(): readonly SearchProviderContribution[];
  readonly onDidChangeProviders: Event<void>;
}

export interface OboxAppsAPI {
  getAll(): ReadonlyArray<{
    app: AppContribution;
    extensionId: string;
    extensionName: LocalizedText;
  }>;
  open(appId: string, mode?: AppLaunchMode): Promise<void>;
  pin(appId: string): void;
  unpin(appId: string): void;
  readonly onDidChangeApps: Event<void>;
}

export interface OboxThemesAPI {
  getAll(): readonly ThemeContribution[];
  getActiveTheme(): ThemeContribution;
  setTheme(themeId: string): void;
  readonly onDidChangeTheme: Event<ThemeContribution>;
}

export interface PyExecOptions {
  globals?: Record<string, unknown>;
  timeoutMs?: number;
  forceNative?: boolean;
}

export interface PyExecResult {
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

export interface PyRuntimeInfo {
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

export interface OboxPythonAPI {
  usesMatplotlib(code: string): boolean;
  getRuntimeInfo(): Promise<PyRuntimeInfo>;
  exec(code: string, options?: PyExecOptions): Promise<PyExecResult>;
  callFile<T = unknown>(options: PyCallFileOptions): Promise<PyCallFileResult<T>>;
  runFile(filePath: string, options?: PyRunFileOptions): Promise<PyExecResult>;
  compileToPyd(options: PyCompilePydOptions): Promise<PyCompilePydResult>;
  analyzeOix(oixPath: string): Promise<PyAnalyzeOixResult>;
  compileOix(options: PyCompileOixOptions): Promise<PyCompileOixResult>;
  listPackages(): Promise<PyPackageListResponse>;
  installPackage(pkgSpec: string): Promise<PyPipActionResponse>;
  uninstallPackage(pkgName: string): Promise<PyPipActionResponse>;
  readonly matplotlib: {
    webaggCommand(command: Record<string, unknown>): Promise<PyWebAggResponse>;
    renderPng(options: MplRenderPngOptions): Promise<MplRenderPngResult>;
    renderToCanvas(options: {
      code: string;
      container: HTMLElement;
      theme?: MplThemeStyle | { classic: true };
      onCoordinatesChange?: (coords: string) => void;
      onToolbarStateChange?: (state: MplToolbarState) => void;
    }): Promise<MplRenderResult>;
    toolbarAction(action: 'home' | 'back' | 'forward' | 'pan' | 'zoom'): Promise<MplToolbarState>;
    getToolbarState(): Promise<MplToolbarState>;
    adjustSubplots(params: MplSubplotParams): Promise<MplToolbarState>;
    toggleGrid(enabled: boolean): Promise<void>;
    exportPngBase64(dpi?: number): Promise<string>;
    dispose(): Promise<void>;
    onLoadProgress(listener: (progress: MplLoadProgress) => void): () => void;
  };
}

export interface OboxNetAPI {
  fetch(url: string, options?: NetFetchOptions): Promise<NetFetchResponse>;
  downloadFile(
    url: string,
    destPath: string,
    options?: NetDownloadOptions,
  ): Promise<NetDownloadResult>;
  onDownloadProgress(listener: (progress: NetDownloadProgress) => void): DisposableLike;
  getProxyConfig(): Promise<ProxyConfig>;
}

export interface OboxMarketplaceAPI {
  registerProvider(provider: MarketplaceProviderContribution): DisposableLike;
  getProviders(): readonly MarketplaceProviderContribution[];
  listExtensions(
    providerId?: string,
    query?: { search?: string; category?: string; forceRefresh?: boolean },
  ): Promise<MarketplaceListResponse>;
  getDetail(
    item: MarketplaceExtensionItem,
    providerId?: string,
  ): Promise<{ ok: boolean; item: MarketplaceExtensionItem; readme: string; error?: string }>;
  getReadme(
    item: MarketplaceExtensionItem,
    providerId?: string,
  ): Promise<{ ok: boolean; content: string; error?: string }>;
  installExtension(
    item: MarketplaceExtensionItem,
    providerId?: string,
  ): Promise<MarketplaceInstallResponse>;
  checkUpdates(
    providerId?: string,
    options?: { forceRefresh?: boolean; extensionIds?: string[] },
  ): Promise<MarketplaceCheckUpdatesResponse>;
  updateExtension(
    target: string | MarketplaceExtensionItem | MarketplaceExtensionUpdateInfo,
    providerId?: string,
  ): Promise<MarketplaceInstallResponse>;
  updateAllExtensions(
    providerId?: string,
    options?: { forceRefresh?: boolean; extensionIds?: string[] },
  ): Promise<MarketplaceBatchUpdateResponse>;
  readonly onDidChangeProviders: Event<void>;
}

export interface OboxUpdaterAPI {
  registerProvider(provider: UpdateProviderContribution): DisposableLike;
  getProviders(): readonly UpdateProviderContribution[];
  getAppInfo(): Promise<AppUpdateRuntimeInfo>;
  getConfiguredProviderId(): string;
  setConfiguredProviderId(providerId: string): void;
  checkForUpdates(providerId?: string): Promise<AppUpdateCheckResult>;
  downloadToStaging(
    options: UpdaterDownloadToStagingOptions,
  ): Promise<UpdaterDownloadToStagingResult>;
  downloadUpdate(options: {
    providerId?: string;
    asset?: AppUpdateAsset;
    version?: string;
  }): Promise<AppUpdateDownloadResult>;
  installDownloadedUpdate(
    options: UpdaterInstallDownloadedOptions,
  ): Promise<UpdaterInstallDownloadedResult>;
  readonly onDidChangeProviders: Event<void>;
  onDownloadProgress(listener: (progress: NetDownloadProgress) => void): DisposableLike;
}

export interface OboxAiAPI {
  chat(request: AiChatRequest): Promise<AiChatResponse>;
  getConfig(): Promise<AiPublicConfig>;
  listModels(): Promise<AiListModelsResponse>;
}

export interface OboxAPI {
  readonly version: string;
  readonly commands: OboxCommandsAPI;
  readonly window: OboxWindowAPI;
  readonly workspace: OboxWorkspaceAPI;
  readonly extensions: OboxExtensionsAPI;
  readonly env: OboxEnvAPI;
  readonly l10n: OboxL10nAPI;
  readonly apps: OboxAppsAPI;
  readonly themes: OboxThemesAPI;
  readonly search: OboxSearchAPI;
  readonly marketplace: OboxMarketplaceAPI;
  readonly updater: OboxUpdaterAPI;
  readonly keybindings: OboxKeybindingsAPI;
  readonly tray: OboxTrayAPI;
  readonly python: OboxPythonAPI;
  readonly net: OboxNetAPI;
  readonly ai: OboxAiAPI;
  readonly debug: import('./debug').OboxDebugAPI;
  readonly native: import('./native').OboxNativeAPI;
  readonly db: import('./db').OboxDbAPI;
  readonly permissions: import('./permissions').OboxPermissionsAPI;
  readonly StatusBarAlignment: typeof StatusBarAlignment;
  readonly ColorThemeKind: typeof ColorThemeKind;
  readonly ProgressLocation: typeof ProgressLocation;
  readonly ExtensionMode: typeof ExtensionMode;
  readonly ViewColumn: typeof ViewColumn;
  readonly ConfigurationTarget: typeof ConfigurationTarget;
  readonly LogLevel: typeof LogLevel;
}
