import type { ComponentType } from 'react';

export type LocaleCode = 'zh-CN' | 'en-US' | 'ja-JP';

export type LocalizedText = string | Partial<Record<LocaleCode, string>>;

export type AppLaunchMode = 'window' | 'modal' | 'embedded';

export type ExtensionSource = 'system' | 'user' | 'dynamic';

export type ExtensionCategory =
  | 'system'
  | 'developer'
  | 'utilities'
  | 'productivity'
  | 'themes'
  | 'custom';

export interface ActivityBarContribution {
  id: string;
  title: LocalizedText;
  icon: string;
  order?: number;
  position?: 'top' | 'bottom';
  actionType: 'view' | 'app';
  targetId: string;
}

export interface ViewContribution {
  id: string;
  title: LocalizedText;
  entry?: string;
  component?: ComponentType;
}

export interface CommandContribution {
  command: string;
  title: LocalizedText;
  category?: LocalizedText;
  icon?: string;
}

export interface StatusBarContribution {
  id: string;
  alignment: 'left' | 'right';
  priority?: number;
  icon?: string;
  text: LocalizedText;
  tooltip?: LocalizedText;
  widgetEntry?: string;
  render?: ComponentType<{ onAction?: () => void }>;
  onClick?: (api: WorkbenchRuntimeActions) => void;
  /** Any built-in or extension-registered command ID (e.g. `obox.openApp`, `myExt.run`) */
  command?: string;
  commandArg?: string;
  commandArgs?: unknown[];
}

export interface AppContribution {
  id: string;
  name: LocalizedText;
  shortDescription: LocalizedText;
  icon: string;
  category: ExtensionCategory;
  defaultLaunchMode?: AppLaunchMode;
  defaultSize?: { width: number; height: number };
  entry?: string;
  component?: ComponentType<MicroAppProps>;
  remoteUrl?: string;
  /** Loopback HTTP URL serving Vite-compiled extension bundles (dist/index.html + assets) */
  localBundleUrl?: string;
  inlineHtml?: string;
  i18nBundles?: Partial<Record<LocaleCode, Record<string, string>>>;
  /** Automatically attached by the host from the owning extension */
  extensionId?: string;
  /** When true, app is launchable by ID (e.g. desktop pet window) but hidden from App Center & launcher */
  hidden?: boolean;
}

export interface ThemeTokens {
  bg: string;
  surface: string;
  surfaceElevated: string;
  surfaceHover: string;
  titlebar: string;
  activitybar: string;
  sidebar: string;
  statusbar: string;
  statusbarText: string;
  border: string;
  borderStrong: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentHover: string;
  accentFg: string;
  accentSoft: string;
  inputBg: string;
  /** Optional Liquid Glass optical tokens (used when `theme.glass === true`) */
  glassBlur?: string;
  glassSaturate?: string;
  glassSpecular?: string;
  glassRim?: string;
  glassTint?: string;
  glassCaustic?: string;
  glassBackdrop?: string;
  glassShadow?: string;
}

export type GlassTintPreset =
  | 'auto'
  | 'ocean'
  | 'aurora'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'neutral';

export interface ThemeContribution {
  id: string;
  label: LocalizedText;
  description?: LocalizedText;
  type: 'dark' | 'light';
  /** Enables Apple-inspired Liquid Glass optical blur & specular refraction */
  glass?: boolean;
  /** Enables pointer-reactive optical refraction and directional specular sheen */
  glassDynamic?: boolean;
  /** Enables ambient light/dark environment adaptation (follows OS color scheme & ambient tint) */
  glassAdaptive?: boolean;
  /** Optional light/dark adaptive token overrides when `glassAdaptive === true` */
  adaptiveTokens?: {
    light?: Partial<ThemeTokens>;
    dark?: Partial<ThemeTokens>;
  };
  tokens: ThemeTokens;
}

export interface SettingSchemaContribution {
  key: string;
  section: 'appearance' | 'localization' | 'windows' | 'web' | 'extensions';
  title: LocalizedText;
  description: LocalizedText;
  type: 'boolean' | 'string' | 'number' | 'select' | 'color' | 'directory' | 'timeList';
  defaultValue: boolean | string | number;
  options?: { value: string; label: LocalizedText }[];
  min?: number;
  max?: number;
  step?: number;
  placeholder?: LocalizedText;
  /** Render as read-only diagnostic/status field populated by the extension */
  readOnly?: boolean;
  /** Automatically attached by the host from the owning extension */
  extensionId?: string;
  /** Automatically attached by the host from the owning extension */
  extensionName?: LocalizedText;
}

export type ExtensionRuntime = 'js' | 'ts' | 'python' | 'rust';

export interface SearchProviderContribution {
  id: string;
  title: LocalizedText;
  placeholder?: LocalizedText;
  searchCommand: string;
  openCommand?: string;
  revealCommand?: string;
  statusCommand?: string;
  incrementalCommand?: string;
  rebuildCommand?: string;
  priority?: number;
  /** Automatically attached by the host from the owning extension */
  extensionId?: string;
}

export interface SearchProviderEntry {
  id?: string;
  name: string;
  path: string;
  parentDir: string;
  isDir: boolean;
  ext: string;
  size: number;
  modifiedMs: number;
  score: number;
  detail?: string;
  providerId?: string;
  kind?: 'file' | 'folder' | 'app' | string;
  iconDataUrl?: string;
}

export interface SearchProviderResponse {
  query: string;
  entries: SearchProviderEntry[];
  totalMatches: number;
  indexedCount: number;
  indexing: boolean;
  buildMode?: 'idle' | 'full' | 'incremental';
  durationMs: number;
}

export interface SearchIndexStatus {
  ready: boolean;
  indexing: boolean;
  buildMode?: 'idle' | 'full' | 'incremental';
  lastBuildMode?: 'none' | 'full' | 'incremental';
  hasFullIndex?: boolean;
  indexedCount: number;
  scannedCount?: number;
  scannedDirs?: number;
  reusedDirs?: number;
  changedDirs?: number;
  addedCount?: number;
  updatedCount?: number;
  removedCount?: number;
  roots: string[];
  lastDurationMs: number;
  lastBuildAt?: number;
  lastFullBuildAt?: number;
  nextScheduledBuildAt?: number;
  dailyAutoEnabled?: boolean;
  dailyIntervalHours?: number;
  error?: string;
}

export type KeybindingScope = 'internal' | 'global';

export interface KeybindingContribution {
  /** Unique shortcut ID (defaults to `${extensionId ?? 'ext'}:${command}:${index}`) */
  id?: string;
  command: string;
  title?: LocalizedText;
  /** Default accelerator string (e.g. `Ctrl+Shift+A`, `Alt+Space`, `F12`) */
  key: string;
  /** Optional macOS-specific default accelerator */
  mac?: string;
  /** `internal` (active when obox focused) or `global` (OS-wide hotkey) */
  scope?: KeybindingScope;
  args?: unknown[];
  /** Automatically attached by the host from the owning extension */
  extensionId?: string;
  /** Automatically attached by the host from the owning extension */
  extensionName?: LocalizedText;
  /** Source classification for settings UI & conflict resolution */
  sourceType?: 'builtin' | 'system' | 'user';
}

export interface KeybindingConflictInfo {
  id: string;
  command: string;
  title: string;
  sourceName: string;
  sourceType: 'builtin' | 'system' | 'user' | 'os';
  scope: KeybindingScope;
  key: string;
}

export interface ResolvedKeybinding {
  id: string;
  command: string;
  title: string;
  args?: unknown[];
  defaultKey: string;
  key: string;
  defaultScope: KeybindingScope;
  scope: KeybindingScope;
  modified: boolean;
  effective: boolean;
  conflicted: boolean;
  conflictWith?: KeybindingConflictInfo;
  osConflict?: string;
  sourceId: string;
  sourceName: string;
  sourceType: 'builtin' | 'system' | 'user';
  order: number;
}

export interface TrayMenuActionItem {
  id: string;
  label: LocalizedText;
  icon: string;
  shortcut?: string;
  command: string;
  args?: unknown[];
  danger?: boolean;
}

export interface TrayMenuContribution {
  id: string;
  label: LocalizedText;
  icon?: string;
  shortcut?: string;
  command?: string;
  args?: unknown[];
  /** Optional single-row horizontal icon-only button bar with hover tooltips (name + shortcut) */
  actions?: TrayMenuActionItem[];
  order?: number;
  separatorBefore?: boolean;
  separatorAfter?: boolean;
  danger?: boolean;
  /** Optional self-drawn custom row HTML rendered inside the tray popup menu */
  customHtml?: string;
  height?: number;
  /** Automatically attached by the host from the owning extension */
  extensionId?: string;
  /** Automatically attached by the host from the owning extension */
  extensionName?: LocalizedText;
}

export interface MarketplaceProviderContribution {
  id: string;
  name: LocalizedText;
  description?: LocalizedText;
  icon?: string;
  /** Command returning `MarketplaceListResponse` or `MarketplaceExtensionItem[]` */
  listCommand: string;
  /** Optional command returning enriched item detail and/or README markdown */
  detailCommand?: string;
  /** Optional command returning `{ readme: string }` or `string` for an extension item */
  readmeCommand?: string;
  /** Command that prepares/downloads an extension `.oix` and returns `{ ok, filePath?, bytesBase64?, fileName?, downloadUrl?, expectedSha256?, installed?, error? }` */
  downloadCommand?: string;
  /** Alias for `downloadCommand` (backwards-compatible) */
  installCommand?: string;
  /** Optional command checking installed user extensions for available updates -> returns `MarketplaceCheckUpdatesResponse` or `MarketplaceExtensionUpdateInfo[]` */
  checkUpdatesCommand?: string;
  /** Optional command downloading/updating a specific installed extension -> returns the same download payload as `downloadCommand` */
  updateCommand?: string;
  priority?: number;
  /** Automatically attached by the host from the owning extension */
  extensionId?: string;
  /** Automatically attached by the host from the owning extension */
  extensionName?: LocalizedText;
}

export interface MarketplaceExtensionItem {
  id: string;
  name: LocalizedText;
  author: string;
  version: string;
  description: LocalizedText;
  category?: ExtensionCategory;
  /** Whether this extension is a theme package */
  isTheme?: boolean;
  /** Supported OS platforms if platform-specific (e.g. ['win32', 'darwin', 'linux']) */
  platforms?: string[];
  icon?: string;
  runtime?: ExtensionRuntime;
  tags?: string[];
  homepage?: string;
  repository?: string;
  readme?: string;
  readmeUrl?: string;
  downloadUrl?: string;
  fileName?: string;
  expectedSha256?: string;
  size?: number;
  updatedAt?: string;
  providerId?: string;
  extra?: Record<string, unknown>;
}

export interface MarketplaceListResponse {
  ok?: boolean;
  items: MarketplaceExtensionItem[];
  total?: number;
  error?: string;
}

export interface MarketplaceInstallResponse {
  ok: boolean;
  extensionId?: string;
  isUpdate?: boolean;
  requiresRestart?: boolean;
  error?: string;
}

export interface MarketplaceExtensionUpdateInfo {
  id: string;
  currentVersion: string;
  latestVersion: string;
  providerId: string;
  name?: LocalizedText;
  downloadUrl?: string;
  fileName?: string;
  expectedSha256?: string;
  size?: number;
  releaseNotes?: string;
  updatedAt?: string;
  item?: MarketplaceExtensionItem;
}

export interface MarketplaceCheckUpdatesResponse {
  ok: boolean;
  updates: MarketplaceExtensionUpdateInfo[];
  checkedCount: number;
  providerId?: string;
  error?: string;
}

export interface MarketplaceBatchUpdateResponse {
  ok: boolean;
  updated: string[];
  failed: Array<{ id: string; error: string }>;
  requiresRestart: boolean;
  results: Array<{
    id: string;
    ok: boolean;
    fromVersion?: string;
    toVersion?: string;
    requiresRestart?: boolean;
    error?: string;
  }>;
  error?: string;
}

export interface UpdateProviderContribution {
  id: string;
  name: LocalizedText;
  description?: LocalizedText;
  icon?: string;
  /** Command checking for updates -> returns `AppUpdateCheckResult` */
  checkCommand: string;
  /** Command downloading an update asset -> returns `AppUpdateDownloadResult` */
  downloadCommand: string;
  priority?: number;
  /** Automatically attached by the host from the owning extension */
  extensionId?: string;
  /** Automatically attached by the host from the owning extension */
  extensionName?: LocalizedText;
}

export interface AppUpdateAsset {
  name: string;
  downloadUrl: string;
  size?: number;
  platform?: string;
  arch?: string;
  sha256?: string;
  contentType?: string;
}

export interface AppUpdateCheckResult {
  ok: boolean;
  providerId?: string;
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  versionIsNewer?: boolean;
  noCompatibleAsset?: boolean;
  platform?: string;
  arch?: string;
  releaseName?: string;
  releaseNotes?: string;
  publishedAt?: string;
  releaseUrl?: string;
  recommendedAsset?: AppUpdateAsset;
  assets?: AppUpdateAsset[];
  error?: string;
}

export interface AppUpdateDownloadResult {
  ok: boolean;
  filePath?: string;
  fileName?: string;
  size?: number;
  sha256?: string;
  verified?: boolean;
  error?: string;
}

export interface ExtensionContributes {
  activityBar?: ActivityBarContribution[];
  views?: ViewContribution[];
  commands?: CommandContribution[];
  statusBar?: StatusBarContribution[];
  apps?: AppContribution[];
  themes?: ThemeContribution[];
  settings?: SettingSchemaContribution[];
  searchProviders?: SearchProviderContribution[];
  marketplaceProviders?: MarketplaceProviderContribution[];
  updateProviders?: UpdateProviderContribution[];
  keybindings?: KeybindingContribution[];
  trayMenus?: TrayMenuContribution[];
}

export interface ExtensionManifest {
  /** Canonical extension identifier (`{name}.{author}`, e.g. `apps.obox`) */
  id: string;
  /** Base extension name used as dev directory name under `./extensions/{name}` (without author) */
  extensionName?: string;
  name: LocalizedText;
  /** Author identifier: `obox` = System Extension, all others = User Extension */
  author: string;
  publisher: string;
  version: string;
  description: LocalizedText;
  icon: string;
  category: ExtensionCategory;
  source: ExtensionSource;
  /** Extension implementation runtime (`js`/`ts` default, `python` Nuitka `.pyd`/`.so`, or `rust` `.dll`/`.so`/`.dylib`/`.rlib`) */
  runtime?: ExtensionRuntime;
  /** Declared target platform/arch (required for `rust` and `python`, omitted for `ts`/`js`) */
  target?: string;
  /** Optional list of supported target platforms/arches for native extensions */
  targets?: string[];
  /** Optional list of supported operating systems (e.g. `["win32"]` for Windows-only extensions) */
  platforms?: string[];
  /** Optional lifecycle entrypoint (`extensions.js` for JS/TS; `index.dll`/`.so`/`.dylib`/`.rlib` or `index.pyd`/`.so` for Rust/Python) */
  main?: string;
  /** Resolved JS/TS `extensions.js` lifecycle source code (unused for Rust/Python native extensions) */
  lifecycleScript?: string;
  /** Relative path of the resolved JS/TS lifecycle script (e.g. `extensions.js`) */
  lifecycleScriptPath?: string;
  /** Whether this extension starts installed by default (marketplace templates set `false`) */
  defaultInstalled?: boolean;
  /** Actual scanned folder name (`{name}` in dev, `{name}.{author}` when packaged/installed) */
  folderName?: string;
  /** Real absolute directory path on disk when scanned in Electron */
  extensionDir?: string;
  /** Target installation path (`<obox>/extensions/{name}.obox` or `~/obox/extensions/{name}.{author}`) */
  installPath?: string;
  /** True when `author === 'obox'` (System Extension); false for User Extensions */
  system?: boolean;
  /** Core system extensions (`apps`, `extensions`, `settings`) cannot be disabled/uninstalled */
  locked?: boolean;
  /** True when installing/updating this extension requires restarting obox */
  requiresRestart?: boolean;
  /** Declared built-in or custom permission IDs requested by the extension */
  permissions?: string[];
  /** Custom Android-style permission definitions registered by the extension manifest */
  customPermissions?: import('../../../preload/index.d').CustomPermissionRegisterPayload[];
  /** Extension-scoped i18n bundles loaded from `i18n/<locale>.json` */
  i18nBundles?: Partial<Record<LocaleCode, Record<string, string>>>;
  contributes: ExtensionContributes;
}

export interface ExtensionRecord {
  manifest: ExtensionManifest;
  installed: boolean;
  enabled: boolean;
  installedAt: number;
}

export type WindowCloseAction = 'tray' | 'quit';

export type FontFamilyPreset = 'harmonyos' | 'system' | (string & {});

export interface WorkbenchSettings {
  'workbench.locale': LocaleCode;
  'workbench.colorTheme': string;
  'workbench.glassTint': GlassTintPreset;
  'workbench.fontFamily': FontFamilyPreset;
  'workbench.fontSize': number;
  'workbench.statusBar.visible': boolean;
  'workbench.activityBar.tooltipDelay': number;
  'apps.defaultLaunchMode': AppLaunchMode;
  'apps.backdropBlur': boolean;
  'window.closeAction': WindowCloseAction;
  'window.quickLauncher.enabled': boolean;
  'window.quickLauncher.openOnClose': boolean;
  'window.hardwareAcceleration.enabled': boolean;
  'window.hardwareAcceleration.extensions': string[];
  'localization.use24HourClock': boolean;
  'extensions.allowDynamicMicroApps': boolean;
  'proxy.enabled': boolean;
  'proxy.url': string;
  'proxy.strictSSL': boolean;
  'proxy.bypassList': string;
  'ai.provider': 'openai' | 'anthropic';
  'ai.baseUrl': string;
  'ai.apiKey': string;
  'ai.model': string;
  'ai.contextLength': number;
  'ai.maxTokens': number;
  'ai.temperature': number;
  'ai.systemPrompt': string;
  'web.host': string;
  'web.port': number;
  'web.commandApiEnabled': boolean;
  'updater.providerId': string;
  'updater.autoCheck': boolean;
  [customKey: string]: unknown;
}

export interface OpenWindowInstance {
  instanceId: string;
  appId: string;
  mode: 'window' | 'modal';
  minimized: boolean;
  maximized: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
}

export interface MicroAppProps {
  appId: string;
  instanceId: string;
  mode: AppLaunchMode;
  locale: LocaleCode;
  themeType: 'dark' | 'light';
  /** VS Code-style ExtensionContext scoped to the owning extension */
  context?: import('../api/types').ExtensionContext;
  close: () => void;
  switchMode: (mode: AppLaunchMode) => void;
}

export interface WorkbenchToast {
  id: string;
  message: string;
  tone?: 'info' | 'success' | 'warning' | 'error';
  actions?: string[];
  onAction?: (action: string | undefined) => void;
}

export interface WorkbenchRuntimeActions {
  setActiveView: (viewId: string) => void;
  openApp: (appId: string, preferredMode?: AppLaunchMode) => void;
  openSettingsSection: (section: string) => void;
  cycleLocale: () => void;
  notify: (message: string, tone?: WorkbenchToast['tone']) => void;
}
