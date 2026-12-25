/**
 * @obox/api — Official VS Code-Style Extension SDK for obox
 *
 * Extensions developed under `/extensions/<name>/` import exclusively from `@obox/api`:
 *
 *   // Style A: VS Code namespace import
 *   import * as obox from '@obox/api';
 *   export function activate(context: obox.ExtensionContext) {
 *     const cmd = obox.commands.registerCommand('myExt.hello', () => {
 *       obox.window.showInformationMessage('Hello from obox!');
 *     });
 *     context.subscriptions.push(cmd);
 *   }
 *
 *   // Style B: Direct named imports (React micro-apps or lifecycle modules)
 *   import { window, commands, Uri, useExtensionContext, type ExtensionContext } from '@obox/api';
 */

// Primitives & classes (VS Code compatible)
export { CancellationTokenSource } from './primitives/CancellationToken';
export { Disposable } from './primitives/Disposable';
export { EventEmitter } from './primitives/EventEmitter';
export { ThemeIcon } from './primitives/ThemeIcon';
export { Uri } from './primitives/Uri';

// VS Code-style top-level namespace exports + `obox` facade
export {
  ai,
  apps,
  commands,
  db,
  debug,
  env,
  extensions,
  keybindings,
  l10n,
  native,
  net,
  obox,
  python,
  search,
  themes,
  tray,
  windowApi as window,
  workspace,
} from './runtime/singleton';

// React ExtensionContext hook & provider
export {
  ExtensionContextProvider,
  useExtensionContext,
} from './context/ExtensionReactContext';

// Enums
export {
  ColorThemeKind,
  ConfigurationTarget,
  ExtensionMode,
  LogLevel,
  ProgressLocation,
  StatusBarAlignment,
  ViewColumn,
} from './types';

// API & ExtensionContext types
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
  BackgroundTaskKind,
  BackgroundTaskSnapshot,
  BackgroundTaskStatus,
  BackgroundTaskWaitOptions,
  CancellationToken,
  ColorTheme,
  ComputeBackendInfo,
  ComputeBackendKind,
  ConfigurationChangeEvent,
  CustomWindowRecord,
  DebugCommandEvalResult,
  DebugLogEntry,
  DebugLogLevel,
  DebugRuntimeMetrics,
  DebugSessionConfig,
  DisposableLike,
  DynamicStatusBarRecord,
  Event,
  ExtensionActivationModule,
  ExtensionContext,
  ExtensionDebugSession,
  ExtensionDebugSnapshot,
  ExtensionInfo,
  ExtensionLogger,
  FileStat,
  FuzzySearchMatch,
  GlobalMemento,
  InputBoxOptions,
  InputBoxRequest,
  InteractiveMessageRequest,
  JsonFormatResult,
  LineFilterResult,
  LttbDownsampleResult,
  Memento,
  MplLoadProgress,
  MplRenderResult,
  MplSubplotParams,
  MplThemeStyle,
  MplToolbarMode,
  MplToolbarState,
  NativeRuntimeStatus,
  NetFetchOptions,
  NetFetchResponse,
  DbCloseResponse,
  DbExecResponse,
  DbGetResponse,
  DbOpenResponse,
  DbQueryResponse,
  DbRunResponse,
  MstscLaunchOptions,
  MstscLaunchResult,
  CaptureScreenOptions,
  CaptureScreenResponse,
  CaptureSourceItem,
  CaptureSourcesResponse,
  OboxAPI,
  OboxAiAPI,
  OboxAppsAPI,
  OboxCommandsAPI,
  OboxDatabaseHandle,
  OboxDbAPI,
  OboxDebugAPI,
  OboxEnvAPI,
  OboxExtensionsAPI,
  OboxKeybindingsAPI,
  OboxL10nAPI,
  OboxNativeAPI,
  OboxNativeComputeAPI,
  OboxNativeRenderAPI,
  OboxNativeTasksAPI,
  OboxNetAPI,
  OboxPythonAPI,
  OboxSearchAPI,
  OboxThemesAPI,
  OboxTrayAPI,
  OboxWindowAPI,
  OboxWindowHandle,
  OboxWorkspaceAPI,
  OffscreenHeatmapOptions,
  OffscreenImageFilterOptions,
  OffscreenRenderFrame,
  OffscreenWaveformOptions,
  OpenDialogOptions,
  OpenNewWindowOptions,
  OpenWindowTarget,
  OutputChannel,
  PathInput,
  Progress,
  ProgressNotificationItem,
  ProgressOptions,
  ProxyConfig,
  ProxyTestResult,
  PyCallFileOptions,
  PyCallFileResult,
  PyCompilePydOptions,
  PyCompilePydResult,
  PyExecOptions,
  PyExecResult,
  PyPackageEntry,
  PyPackageListResponse,
  PyPipActionResponse,
  PyRunFileOptions,
  PyRuntimeInfo,
  QuickPickItem,
  QuickPickOptions,
  QuickPickRequest,
  SaveDialogOptions,
  SearchCandidateInput,
  SecretStorage,
  StatusBarItem,
  UriLike,
  WebviewPanel,
  WebviewPanelOptions,
  WindowState,
  WorkspaceConfiguration,
  WorkspaceFileSystem,
} from './types';

// Workbench & UI helpers for React micro-app & system extensions
export {
  DEFAULT_SETTINGS,
  useObox,
  useWorkbench,
  type RegisteredAppItem,
} from '../core/ExtensionHost';
export { SandboxMicroApp } from '../components/SandboxMicroApp';
export { VirtualList, type VirtualListProps } from '../components/VirtualList';
export {
  LazyImage,
  useOffscreenCanvasRelease,
  useOffscreenVisibility,
  type LazyImageProps,
} from '../components/LazyMedia';
export { WorkbenchIcon } from '../core/iconRegistry';
export { SUPPORTED_LOCALES } from '../core/i18n';
export { GLASS_TINT_PRESETS, type GlassTintPresetInfo } from '../core/themes';
export {
  formatKeybindingParts,
  keyEventToAccelerator,
  normalizeKeybinding,
} from '../core/keybindingUtils';
export type {
  ActivityBarContribution,
  AppContribution,
  AppLaunchMode,
  ExtensionCategory,
  ExtensionManifest,
  ExtensionRecord,
  ExtensionRuntime,
  GlassTintPreset,
  KeybindingConflictInfo,
  KeybindingContribution,
  KeybindingScope,
  LocaleCode,
  LocalizedText,
  MicroAppProps,
  ResolvedKeybinding,
  SearchIndexStatus,
  SearchProviderContribution,
  SearchProviderEntry,
  SearchProviderResponse,
  SettingSchemaContribution,
  StatusBarContribution,
  ThemeContribution,
  ThemeTokens,
  TrayMenuContribution,
  ViewContribution,
  WorkbenchSettings,
} from '../core/types';
