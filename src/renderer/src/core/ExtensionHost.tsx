import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Uri } from '../api/primitives/Uri';
import { createOboxRuntime } from '../api/runtime/createOboxRuntime';
import type { OboxRuntimeController } from '../api/runtime/hostBridge';
import { bindGlobalOboxAPI } from '../api/runtime/singleton';
import type {
  CustomWindowRecord,
  DynamicStatusBarRecord,
  ExtensionContext,
  ExtensionInfo,
  InputBoxRequest,
  OboxAPI,
  ProgressNotificationItem,
  QuickPickItem,
  QuickPickRequest,
  RemoteOpenDialogResult,
  RemotePickerRequest,
} from '../api/types';
import { getElectronBridge } from './electronBridge';
import type { ExtensionLoadDiagnostic } from './pluginLoader';
import { collectExtensionContributions } from './state/extensionSelectors';
import { registerBuiltinCommands } from './state/registerBuiltinCommands';
import { useExtensionLifecycle } from './state/useExtensionLifecycle';
import {
  useExtensionsState,
  type OixInstallActionResult,
  type RegisteredAppItem,
  type RegisteredViewItem,
} from './state/useExtensionsState';
import { useKeybindingsState } from './state/useKeybindingsState';
import { useOverlaysState } from './state/useOverlaysState';
import { useProtocolDeepLink } from './state/useProtocolDeepLink';
import { DEFAULT_SETTINGS, useSettingsState } from './state/useSettingsState';
import { useTrayMenuState } from './state/useTrayMenuState';
import { useWindowState } from './state/useWindowState';
import { getLocaleMessages } from './i18n';
import {
  FALLBACK_THEME,
  GLASS_TINT_PRESETS,
  applyResolvedThemeToDocument,
  attachLiquidGlassMotion,
  buildResolvedThemePayload,
} from './themes';
import type { TrayMenuItemIpcPayload } from '../../../preload/index.d';
import type {
  ActivityBarContribution,
  AppLaunchMode,
  CommandContribution,
  ExtensionRecord,
  KeybindingScope,
  LocaleCode,
  LocalizedText,
  MarketplaceProviderContribution,
  OpenWindowInstance,
  ResolvedKeybinding,
  SearchProviderContribution,
  SettingSchemaContribution,
  StatusBarContribution,
  ThemeContribution,
  UpdateProviderContribution,
  WorkbenchRuntimeActions,
  WorkbenchSettings,
  WorkbenchToast,
} from './types';

export { DEFAULT_SETTINGS } from './state/useSettingsState';
export type { RegisteredAppItem, RegisteredViewItem } from './state/useExtensionsState';

export interface WorkbenchContextValue {
  oboxApi: OboxAPI;
  getExtensionContext: (extensionId: string) => ExtensionContext | null;
  activeView: string;
  setActiveView: (viewId: string) => void;
  embeddedAppId: string | null;
  setEmbeddedAppId: (appId: string | null) => void;
  settingsSection: string;
  setSettingsSection: (section: string) => void;
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;
  debugPanelOpen: boolean;
  setDebugPanelOpen: (open: boolean) => void;
  debugTargetExtId: string | null;
  setDebugTargetExtId: (extId: string | null) => void;

  settings: WorkbenchSettings;
  updateSetting: <K extends keyof WorkbenchSettings>(key: K, value: WorkbenchSettings[K]) => void;
  replaceSettings: (next: WorkbenchSettings) => void;
  resetSetting: (key: keyof WorkbenchSettings) => void;
  resetAllSettings: () => void;
  locale: LocaleCode;
  t: (key: string, params?: Record<string, string | number>) => string;
  rt: (value: LocalizedText) => string;

  extensions: ExtensionRecord[];
  toggleExtensionEnabled: (extId: string) => void;
  installOixFile: (file: File) => Promise<OixInstallActionResult>;
  pickAndInstallOixFile: () => Promise<OixInstallActionResult>;
  uninstallExtension: (extId: string) => Promise<void>;
  extensionsDirectory: string;
  userExtensionsDirectory: string;
  extensionDiagnostics: ExtensionLoadDiagnostic[];
  restartRequiredExtIds: string[];
  restartApp: () => Promise<void>;
  rescanLocalExtensions: (silent?: boolean) => Promise<void>;
  deactivateAllExtensions: () => Promise<void>;

  activityBarItems: ActivityBarContribution[];
  registeredViews: RegisteredViewItem[];
  registeredCommands: CommandContribution[];
  statusBarItems: StatusBarContribution[];
  dynamicStatusBarItems: DynamicStatusBarRecord[];
  registeredApps: RegisteredAppItem[];
  registeredThemes: ThemeContribution[];
  activeTheme: ThemeContribution;
  extensionSettingSchemas: SettingSchemaContribution[];
  registeredSearchProviders: SearchProviderContribution[];
  registeredMarketplaceProviders: MarketplaceProviderContribution[];
  registeredUpdateProviders: UpdateProviderContribution[];
  pendingUpdatePrompt: {
    checkResult: import('./types').AppUpdateCheckResult;
    providerId: string;
    asset?: import('./types').AppUpdateAsset;
  } | null;
  openUpdatePrompt: (
    checkResult: import('./types').AppUpdateCheckResult,
    providerId: string,
    asset?: import('./types').AppUpdateAsset,
  ) => void;
  dismissUpdatePrompt: () => void;
  resolvedKeybindings: ResolvedKeybinding[];
  updateKeybinding: (id: string, key: string, scope?: KeybindingScope) => void;
  updateKeybindingScope: (id: string, scope: KeybindingScope) => void;
  clearKeybinding: (id: string) => void;
  resetKeybinding: (id: string) => void;
  resetAllKeybindings: () => void;
  setRecordingKeybinding: (active: boolean) => void;
  registeredTrayMenuItems: TrayMenuItemIpcPayload[];

  openWindows: OpenWindowInstance[];
  customWindows: CustomWindowRecord[];
  closeCustomWindow: (id: string) => void;
  focusCustomWindow: (id: string) => void;
  minimizeCustomWindow: (id: string) => void;
  toggleMaximizeCustomWindow: (id: string) => void;
  moveCustomWindow: (id: string, x: number, y: number) => void;
  pinnedAppIds: string[];
  togglePinApp: (appId: string) => void;
  openApp: (appId: string, preferredMode?: AppLaunchMode) => void;
  closeWindow: (instanceId: string) => void;
  focusWindow: (instanceId: string) => void;
  minimizeWindow: (instanceId: string) => void;
  toggleMaximizeWindow: (instanceId: string) => void;
  moveWindow: (instanceId: string, x: number, y: number) => void;
  switchWindowMode: (instanceId: string, nextMode: AppLaunchMode) => void;

  quickPickRequest: QuickPickRequest | null;
  resolveQuickPick: (item: QuickPickItem | string | undefined) => void;
  inputBoxRequest: InputBoxRequest | null;
  resolveInputBox: (value: string | undefined) => void;
  remotePickerRequest: RemotePickerRequest | null;
  resolveRemotePicker: (result: RemoteOpenDialogResult) => void;
  progressItems: ProgressNotificationItem[];

  electronBridge: ReturnType<typeof getElectronBridge>;
  runtimeActions: WorkbenchRuntimeActions;
  toasts: WorkbenchToast[];
  notify: (message: string, tone?: WorkbenchToast['tone']) => void;
  dismissToast: (id: string) => void;
}

const WorkbenchContext = createContext<WorkbenchContextValue | null>(null);

export function WorkbenchProvider({ children }: { children: ReactNode }) {
  const electronBridge = useMemo(() => getElectronBridge(), []);
  const [activeView, setActiveView] = useState<string>('apps');
  const [embeddedAppId, setEmbeddedAppId] = useState<string | null>(null);
  const [settingsSection, setSettingsSection] = useState<string>('common');
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [debugPanelOpen, setDebugPanelOpen] = useState(false);
  const [debugTargetExtId, setDebugTargetExtId] = useState<string | null>(null);

  const [windowHash, setWindowHash] = useState<string>(() =>
    typeof window === 'undefined' ? '' : window.location.hash,
  );
  useEffect(() => {
    const onHashChange = () => setWindowHash(window.location.hash);
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const isOverlayUtilityWindow =
    windowHash === '#screen-overlay' ||
    windowHash.startsWith('#screen-overlay?') ||
    windowHash === '#record-frame' ||
    windowHash.startsWith('#record-frame?');

  const settingsState = useSettingsState();
  const overlays = useOverlaysState();
  const handleExternalOixInstalled = useCallback(() => {
    setActiveView('extensions');
  }, []);

  const extState = useExtensionsState({
    electronBridge,
    locale: settingsState.locale,
    t: settingsState.t,
    rt: settingsState.rt,
    notify: overlays.notify,
    skipScan: isOverlayUtilityWindow,
    onExternalOixInstalled: handleExternalOixInstalled,
  });

  // Live ref bridge so singleton OboxRuntime always reads fresh React state
  const exportsLookupRef = useRef<(extId: string) => unknown>(() => undefined);
  const contextLookupRef = useRef<(extId: string) => ExtensionContext | null>(() => null);
  const metricsLookupRef = useRef<
    (extId: string) => { activationMs?: number; lastError?: string } | undefined
  >(() => undefined);
  const reloadExtRef = useRef<(extId: string) => Promise<boolean>>(async () => false);
  const ensureActivatedRef = useRef<(extId: string) => Promise<boolean>>(async () => false);
  const activatedIdsRef = useRef<ReadonlySet<string>>(new Set());
  const openSettingsSection = useCallback((section: string) => {
    setSettingsSection(section);
    setActiveView('settings');
  }, []);

  const bridgeRef = useRef<{
    settings: WorkbenchSettings;
    locale: LocaleCode;
    activeTheme: ThemeContribution;
    registeredThemes: ThemeContribution[];
    registeredApps: RegisteredAppItem[];
    extensions: ExtensionRecord[];
    extensionsDirectory: string;
    userExtensionsDirectory: string;
    openApp: (appId: string, preferredMode?: AppLaunchMode) => void;
    pinApp: (appId: string) => void;
    unpinApp: (appId: string) => void;
    openWorkbenchWindow: ReturnType<typeof useWindowState>['openWorkbenchWindow'];
    updateSetting: <K extends keyof WorkbenchSettings>(key: K, value: WorkbenchSettings[K]) => void;
    rescanLocalExtensions: (silent?: boolean) => Promise<void>;
    registerInstalledOixManifest: (payload: {
      folderName?: string;
      manifestRaw: string;
      entryFiles?: Record<string, string>;
      i18nFiles?: Record<string, string>;
      isUpdate?: boolean;
      requiresRestart?: boolean;
      silent?: boolean;
    }) => unknown;
    setActiveView: (viewId: string) => void;
    openSettingsSection: (section: string) => void;
    cycleLocale: () => void;
    resolvedKeybindings: ResolvedKeybinding[];
    manifestMarketplaceProviders: MarketplaceProviderContribution[];
    manifestUpdateProviders: UpdateProviderContribution[];
  }>({
    settings: settingsState.settings,
    locale: settingsState.locale,
    activeTheme: FALLBACK_THEME,
    registeredThemes: [FALLBACK_THEME],
    registeredApps: [],
    extensions: extState.extensions,
    extensionsDirectory: extState.extensionsDirectory,
    userExtensionsDirectory: extState.userExtensionsDirectory,
    openApp: () => {},
    pinApp: () => {},
    unpinApp: () => {},
    openWorkbenchWindow: () => ({
      id: '',
      target: 'floating',
      close: () => {},
      focus: () => {},
      minimize: () => {},
      maximize: () => {},
      setTitle: () => {},
      setHtml: () => {},
      setAlwaysOnTop: () => {},
      onClose: () => {},
    }),
    updateSetting: settingsState.updateSetting,
    rescanLocalExtensions: extState.rescanLocalExtensions,
    registerInstalledOixManifest: extState.registerInstalledOixManifest,
    setActiveView,
    openSettingsSection,
    cycleLocale: settingsState.cycleLocale,
    resolvedKeybindings: [],
    manifestMarketplaceProviders: [],
    manifestUpdateProviders: [],
  });

  const runtimeRef = useRef<OboxRuntimeController | null>(null);
  if (!runtimeRef.current) {
    runtimeRef.current = createOboxRuntime({
      electronBridge,
      getSettings: () => bridgeRef.current.settings,
      getDefaultSettings: () => DEFAULT_SETTINGS,
      updateSetting: (key, value) => bridgeRef.current.updateSetting(key, value),
      getLocale: () => bridgeRef.current.locale,
      getActiveTheme: () => bridgeRef.current.activeTheme,
      getRegisteredThemes: () => bridgeRef.current.registeredThemes,
      setTheme: (themeId) => bridgeRef.current.updateSetting('workbench.colorTheme', themeId),
      getRegisteredApps: () => bridgeRef.current.registeredApps,
      openApp: (appId, mode) => bridgeRef.current.openApp(appId, mode),
      pinApp: (appId) => bridgeRef.current.pinApp(appId),
      unpinApp: (appId) => bridgeRef.current.unpinApp(appId),
      getExtensionsInfo: (): ExtensionInfo[] =>
        bridgeRef.current.extensions.map((rec) => {
          const extPath =
            rec.manifest.installPath ?? `./extensions/${rec.manifest.folderName ?? rec.manifest.id}`;
          return {
            id: rec.manifest.id,
            extensionName: rec.manifest.extensionName ?? rec.manifest.folderName ?? rec.manifest.id,
            author: rec.manifest.author,
            isSystem: Boolean(rec.manifest.system),
            extensionPath: extPath,
            extensionUri: Uri.file(extPath),
            isActive: activatedIdsRef.current.has(rec.manifest.id),
            packageJSON: rec.manifest,
            exports: exportsLookupRef.current(rec.manifest.id),
          };
        }),
      getExtensionsDirectory: () => bridgeRef.current.extensionsDirectory,
      getUserExtensionsDirectory: () => bridgeRef.current.userExtensionsDirectory,
      rescanExtensions: (silent = false) => bridgeRef.current.rescanLocalExtensions(silent),
      onOixInstalled: (payload) => {
        if (payload?.manifestRaw) {
          bridgeRef.current.registerInstalledOixManifest({
            folderName: payload.folderName,
            manifestRaw: payload.manifestRaw,
            entryFiles: payload.entryFiles,
            i18nFiles: payload.i18nFiles,
            isUpdate: payload.isUpdate,
            requiresRestart: payload.requiresRestart,
            silent: true,
          });
        }
      },
      getWindowState: () => ({
        focused: typeof document !== 'undefined' ? document.hasFocus() : true,
        maximized: true,
        pinned: false,
      }),
      showMessage: overlays.showInteractiveMessage,
      showQuickPick: overlays.openQuickPick,
      showInputBox: overlays.openInputBox,
      showRemoteOpenDialog: overlays.openRemotePicker,
      beginProgress: overlays.beginProgress,
      upsertStatusBarItem: overlays.upsertStatusBarItem,
      removeStatusBarItem: overlays.removeStatusBarItem,
      openWorkbenchWindow: (opts) => bridgeRef.current.openWorkbenchWindow(opts),
      getExtensionContext: (extId) => contextLookupRef.current(extId),
      getExtensionLifecycleMetrics: (extId) => metricsLookupRef.current(extId),
      reloadExtension: (extId) => reloadExtRef.current(extId),
      setDebugPanelState: (open, extId) => {
        if (extId) setDebugTargetExtId(extId);
        setDebugPanelOpen(open);
      },
      getResolvedKeybindings: () => bridgeRef.current.resolvedKeybindings,
      getManifestMarketplaceProviders: () => bridgeRef.current.manifestMarketplaceProviders,
      getManifestUpdateProviders: () => bridgeRef.current.manifestUpdateProviders,
      ensureExtensionActivated: (extId) => ensureActivatedRef.current(extId),
    });
    bindGlobalOboxAPI(runtimeRef.current.api);
  }

  const oboxRuntime = runtimeRef.current;
  const oboxApi = oboxRuntime.api;

  // Only the workbench and launcher need all command providers. A floating app
  // needs its own activation and the installed themes, even in standalone mode.
  const isThemeOnlyWindow = windowHash === '#notification' || windowHash === '#tray-menu';

  const windowExtensions = useMemo(() => {
    if (isOverlayUtilityWindow || isThemeOnlyWindow) {
      return [];
    }
    const appId = windowHash.startsWith('#window?')
      ? new URLSearchParams(windowHash.slice('#window?'.length)).get('appId')
      : null;
    if (!appId) return extState.enabledExtensions;
    return extState.enabledExtensions.filter(({ manifest }) =>
      manifest.contributes?.apps?.some((app) => app.id === appId) ||
      Boolean(manifest.contributes?.themes?.length),
    );
  }, [extState.enabledExtensions, isOverlayUtilityWindow, isThemeOnlyWindow, windowHash]);

  const lifecycle = useExtensionLifecycle({
    enabledExtensions: windowExtensions,
    electronBridge,
    settings: settingsState.settings,
    oboxRuntime,
    oboxApi,
    notify: overlays.notify,
  });
  exportsLookupRef.current = lifecycle.getExtensionExports;
  contextLookupRef.current = lifecycle.getExtensionContext;
  metricsLookupRef.current = lifecycle.getExtensionLifecycleMetrics;
  reloadExtRef.current = lifecycle.reloadExtension;
  ensureActivatedRef.current = lifecycle.ensureExtensionActivated;
  activatedIdsRef.current = lifecycle.activatedIds;

  // Only extensions loaded through their own activate() lifecycle contribute to obox;
  // disabling or uninstalling triggers deactivate() and unloads their contributions immediately.
  // Lightweight theme-only windows (`#notification`, `#tray-menu`) skip lifecycle VM boot
  // and directly consume declarative theme manifests from enabled extensions.
  const activeExtensions = useMemo(
    () =>
      isThemeOnlyWindow
        ? extState.enabledExtensions
        : extState.enabledExtensions.filter((rec) => lifecycle.activatedIds.has(rec.manifest.id)),
    [extState.enabledExtensions, isThemeOnlyWindow, lifecycle.activatedIds],
  );
  const contributions = useMemo(
    () => collectExtensionContributions(activeExtensions),
    [activeExtensions],
  );

  const colorThemeId = settingsState.settings['workbench.colorTheme'];
  const fontSizeSetting = settingsState.settings['workbench.fontSize'];
  const fontFamilySetting = settingsState.settings['workbench.fontFamily'];
  const glassTintSetting = settingsState.settings['workbench.glassTint'];

  const activeTheme: ThemeContribution = useMemo(() => {
    return (
      contributions.registeredThemes.find((th) => th.id === colorThemeId) ??
      contributions.registeredThemes[0] ??
      FALLBACK_THEME
    );
  }, [contributions.registeredThemes, colorThemeId]);

  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : true,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => setSystemPrefersDark(event.matches);
    setSystemPrefersDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const resolvedThemePayload = useMemo(
    () =>
      buildResolvedThemePayload(activeTheme, {
        glassTint: glassTintSetting,
        prefersDark: systemPrefersDark,
      }),
    [activeTheme, glassTintSetting, systemPrefersDark],
  );

  const [hwAccelActive, setHwAccelActive] = useState<boolean>(() => !electronBridge.isElectron);

  useLayoutEffect(() => {
    if (typeof document === 'undefined') return;
    const nextVal = hwAccelActive ? 'true' : 'false';
    if (document.documentElement.dataset.hwAccel !== nextVal) {
      document.documentElement.dataset.hwAccel = nextVal;
    }
  }, [hwAccelActive]);

  useLayoutEffect(() => {
    if (
      windowHash === '#tray-menu' &&
      typeof document !== 'undefined' &&
      document.documentElement.dataset.trayThemeSynced === 'true'
    ) {
      return;
    }
    applyResolvedThemeToDocument(resolvedThemePayload, fontSizeSetting, fontFamilySetting);
  }, [resolvedThemePayload, fontSizeSetting, fontFamilySetting, windowHash]);

  useEffect(() => {
    const enableDynamicGlass =
      hwAccelActive && Boolean(activeTheme.glass) && activeTheme.glassDynamic !== false;
    return attachLiquidGlassMotion(enableDynamicGlass);
  }, [activeTheme.glass, activeTheme.glassDynamic, hwAccelActive]);

  useEffect(() => {
    if (!electronBridge.onWindowAppearanceChange || typeof document === 'undefined') return;
    return electronBridge.onWindowAppearanceChange((payload) => {
      const root = document.documentElement;
      if (typeof payload.accentColor === 'string' && payload.accentColor.trim()) {
        root.style.setProperty('--wb-accent', payload.accentColor.trim());
      }
      if (typeof payload.borderColor === 'string' && payload.borderColor.trim()) {
        root.style.setProperty('--wb-border', payload.borderColor.trim());
      }
      if (typeof payload.cornerRadius === 'number' && Number.isFinite(payload.cornerRadius)) {
        root.style.setProperty('--wb-window-radius', `${Math.max(0, Math.min(32, payload.cornerRadius))}px`);
      }
    });
  }, [electronBridge]);

  const isMainWorkbenchWindow =
    typeof window === 'undefined' ||
    (windowHash !== '#launcher' &&
      windowHash !== '#notification' &&
      windowHash !== '#tray-menu' &&
      !windowHash.startsWith('#window?') &&
      !isOverlayUtilityWindow);

  useProtocolDeepLink({
    enabled: isMainWorkbenchWindow,
    electronBridge,
    oboxApi,
    extensions: extState.extensions,
    activatedIds: lifecycle.activatedIds,
    getExtensionRegisteredCommands: lifecycle.getExtensionRegisteredCommands,
    notify: overlays.notify,
  });

  useEffect(() => {
    if (isOverlayUtilityWindow) return;
    let mounted = true;
    void electronBridge
      .getWindowState()
      .then((state) => {
        if (mounted && typeof state.hardwareAccelerationActive === 'boolean') {
          setHwAccelActive(state.hardwareAccelerationActive);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [electronBridge, isOverlayUtilityWindow]);

  useEffect(() => {
    if (!isMainWorkbenchWindow) return;
    const hwExts = Array.isArray(settingsState.settings['window.hardwareAcceleration.extensions'])
      ? settingsState.settings['window.hardwareAcceleration.extensions']
      : [];
    void electronBridge.updateWindowPreferences({
      closeAction: settingsState.settings['window.closeAction'],
      quickLauncherEnabled: Boolean(settingsState.settings['window.quickLauncher.enabled']),
      quickLauncherOpenOnClose: Boolean(settingsState.settings['window.quickLauncher.openOnClose']),
      hardwareAccelerationEnabled: Boolean(
        settingsState.settings['window.hardwareAcceleration.enabled'],
      ),
      hardwareAccelerationExtensions: hwExts,
    });
  }, [
    electronBridge,
    isMainWorkbenchWindow,
    settingsState.settings['window.closeAction'],
    settingsState.settings['window.quickLauncher.enabled'],
    settingsState.settings['window.quickLauncher.openOnClose'],
    settingsState.settings['window.hardwareAcceleration.enabled'],
    settingsState.settings['window.hardwareAcceleration.extensions'],
  ]);

  // Authoritative bidirectional Web Server sync split into two channels:
  // 1) Heavy structural catalog (locale, i18n, theme list, schemas, extensions, commands)
  //    — never rebuilt on simple theme/setting toggles.
  // 2) Lightweight appearance & settings patch (active resolved theme, fontSize, glassTint, settings).
  useEffect(() => {
    if (!isMainWorkbenchWindow) return;
    let cancelled = false;
    const syncTimer = setTimeout(() => {
      if (cancelled) return;
      const themes = contributions.registeredThemes.map((th) => {
        const thResolved = buildResolvedThemePayload(th, {
          glassTint: glassTintSetting,
          prefersDark: systemPrefersDark,
        });
        return {
          id: th.id,
          label: settingsState.rt(th.label),
          description: th.description ? settingsState.rt(th.description) : undefined,
          type: th.type,
          glass: Boolean(th.glass),
          glassDynamic: th.glassDynamic !== false,
          glassAdaptive: Boolean(th.glassAdaptive),
          tokens: thResolved.tokens,
        };
      });
      const glassTintPresets = GLASS_TINT_PRESETS.map((preset) => ({
        id: preset.id,
        label: settingsState.rt(preset.label),
        swatch: preset.swatch,
      }));
      const extensionSettingSchemas = contributions.extensionSettingSchemas.map((schema) => ({
        key: schema.key,
        section: schema.section,
        title: settingsState.rt(schema.title),
        description: settingsState.rt(schema.description),
        type: schema.type,
        defaultValue: schema.defaultValue,
        options: schema.options?.map((opt) => ({
          value: opt.value,
          label: settingsState.rt(opt.label),
        })),
        min: schema.min,
        max: schema.max,
        step: schema.step,
        placeholder: schema.placeholder ? settingsState.rt(schema.placeholder) : undefined,
        readOnly: schema.readOnly,
        extensionId: schema.extensionId,
        extensionName: schema.extensionName ? settingsState.rt(schema.extensionName) : undefined,
      }));
      const extSummaries = extState.extensions
        .filter((rec) => rec.installed)
        .map((rec) => ({
          id: rec.manifest.id,
          name: settingsState.rt(rec.manifest.name),
          version: rec.manifest.version,
          author: rec.manifest.author,
          system: Boolean(rec.manifest.system),
          enabled: rec.enabled,
        }));
      const cmdExtMap = new Map<string, string>();
      for (const rec of extState.extensions) {
        if (!rec.installed || !rec.enabled) continue;
        const manifestCmds = rec.manifest.contributes?.commands ?? [];
        for (const mc of manifestCmds) {
          if (mc.command) cmdExtMap.set(mc.command, rec.manifest.id);
        }
      }
      const contribCmdMap = new Map<string, { title?: string; category?: string }>();
      for (const cc of contributions.registeredCommands) {
        contribCmdMap.set(cc.command, {
          title: settingsState.rt(cc.title),
          category: cc.category ? settingsState.rt(cc.category) : undefined,
        });
      }
      void oboxApi.commands
        .getCommands(true)
        .catch(() => [] as string[])
        .then((liveIds) => {
          if (cancelled) return;
          const mergedIds = new Set<string>(liveIds);
          for (const cc of contributions.registeredCommands) {
            if (cc.command && !cc.command.startsWith('_')) {
              mergedIds.add(cc.command);
            }
          }
          const commands = Array.from(mergedIds)
            .sort()
            .map((cmdId) => {
              const meta = contribCmdMap.get(cmdId);
              const extId = cmdExtMap.get(cmdId);
              return {
                command: cmdId,
                title: meta?.title,
                category: meta?.category,
                extensionId: extId,
                source: (extId ? 'extension' : 'builtin') as 'builtin' | 'extension',
              };
            });
          return electronBridge.webServerSyncState({
            locale: settingsState.locale,
            themes,
            glassTintPresets,
            i18n: getLocaleMessages(settingsState.locale),
            extensionSettingSchemas,
            extensions: extSummaries,
            commands,
            disabledExtensionIds: extState.extensions
              .filter((ext) => !ext.enabled)
              .map((ext) => ext.manifest.id),
          });
        })
        .catch(() => {});
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(syncTimer);
    };
  }, [
    contributions.extensionSettingSchemas,
    contributions.registeredCommands,
    contributions.registeredThemes,
    electronBridge,
    extState.extensions,
    glassTintSetting,
    isMainWorkbenchWindow,
    oboxApi,
    settingsState.locale,
    settingsState.rt,
    systemPrefersDark,
  ]);

  useEffect(() => {
    if (!isMainWorkbenchWindow) return;
    const syncTimer = setTimeout(() => {
      const safeSettings: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(settingsState.settings)) {
        const low = k.toLowerCase();
        if (k === 'ai.apiKey' || k === 'web.apiToken' || low.includes('apikey') || low.includes('apitoken')) {
          continue;
        }
        safeSettings[k] = v;
      }
      void electronBridge
        .webServerSyncState({
          fontSize: fontSizeSetting,
          glassTint: glassTintSetting,
          hardwareAccelerationActive: hwAccelActive,
          theme: resolvedThemePayload,
          settings: safeSettings,
        })
        .catch(() => {});
    }, 80);
    return () => {
      clearTimeout(syncTimer);
    };
  }, [
    electronBridge,
    fontSizeSetting,
    glassTintSetting,
    hwAccelActive,
    isMainWorkbenchWindow,
    resolvedThemePayload,
    settingsState.settings,
  ]);

  useEffect(() => {
    if (!isMainWorkbenchWindow) return;
    const isBlockedWebSettingKey = (k: string) => {
      const low = k.toLowerCase();
      return k === 'ai.apiKey' || k === 'web.apiToken' || low.includes('apikey') || low.includes('apitoken');
    };
    const unsub = electronBridge.onWebServerSettingUpdated((payload) => {
      if (!payload || typeof payload !== 'object') return;
      if (payload.action === 'resetAll') {
        const preservedKey = bridgeRef.current.settings['ai.apiKey'];
        settingsState.resetAllSettings();
        if (preservedKey) {
          settingsState.updateSetting('ai.apiKey', preservedKey);
        }
        return;
      }
      if (payload.action === 'reset' && typeof payload.key === 'string') {
        if (isBlockedWebSettingKey(payload.key)) return;
        if (payload.key in DEFAULT_SETTINGS) {
          settingsState.resetSetting(payload.key as keyof WorkbenchSettings);
        } else {
          const schema = contributions.extensionSettingSchemas.find((s) => s.key === payload.key);
          if (schema) {
            settingsState.updateSetting(payload.key, schema.defaultValue);
          }
        }
        return;
      }
      if (payload.action === 'replace' && payload.settings && typeof payload.settings === 'object') {
        const sanitized: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(payload.settings)) {
          if (isBlockedWebSettingKey(k)) continue;
          sanitized[k] = v;
        }
        sanitized['ai.apiKey'] = bridgeRef.current.settings['ai.apiKey'];
        settingsState.replaceSettings(sanitized as WorkbenchSettings);
        return;
      }
      if (typeof payload.key === 'string' && payload.key && !isBlockedWebSettingKey(payload.key)) {
        settingsState.updateSetting(payload.key as keyof WorkbenchSettings, payload.value as never);
      }
    });
    return () => unsub();
  }, [
    contributions.extensionSettingSchemas,
    electronBridge,
    isMainWorkbenchWindow,
    settingsState.replaceSettings,
    settingsState.resetAllSettings,
    settingsState.resetSetting,
    settingsState.updateSetting,
  ]);

  useEffect(() => {
    if (!isMainWorkbenchWindow) return;
    void electronBridge
      .setProxyConfig({
        enabled: Boolean(settingsState.settings['proxy.enabled']),
        url: String(settingsState.settings['proxy.url'] ?? ''),
        strictSSL: settingsState.settings['proxy.strictSSL'] !== false,
        bypassList: String(settingsState.settings['proxy.bypassList'] ?? ''),
      })
      .catch(() => {});
  }, [
    electronBridge,
    isMainWorkbenchWindow,
    settingsState.settings['proxy.enabled'],
    settingsState.settings['proxy.url'],
    settingsState.settings['proxy.strictSSL'],
    settingsState.settings['proxy.bypassList'],
  ]);

  useEffect(() => {
    if (!isMainWorkbenchWindow) return;
    void electronBridge
      .setAiConfig({
        provider: settingsState.settings['ai.provider'] === 'anthropic' ? 'anthropic' : 'openai',
        baseUrl: String(settingsState.settings['ai.baseUrl'] ?? ''),
        apiKey: String(settingsState.settings['ai.apiKey'] ?? ''),
        model: String(settingsState.settings['ai.model'] ?? ''),
        contextLength: Number(settingsState.settings['ai.contextLength'] ?? 128000),
        maxTokens: Number(settingsState.settings['ai.maxTokens'] ?? 4096),
        temperature: Number(settingsState.settings['ai.temperature'] ?? 0.7),
        systemPrompt: String(settingsState.settings['ai.systemPrompt'] ?? ''),
      })
      .catch(() => {});
  }, [
    electronBridge,
    isMainWorkbenchWindow,
    settingsState.settings['ai.provider'],
    settingsState.settings['ai.baseUrl'],
    settingsState.settings['ai.apiKey'],
    settingsState.settings['ai.model'],
    settingsState.settings['ai.contextLength'],
    settingsState.settings['ai.maxTokens'],
    settingsState.settings['ai.temperature'],
    settingsState.settings['ai.systemPrompt'],
  ]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && commandPaletteOpen) {
        setCommandPaletteOpen(false);
      } else if (e.key === 'Escape' && debugPanelOpen) {
        setDebugPanelOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commandPaletteOpen, debugPanelOpen]);

  const winState = useWindowState({
    registeredApps: contributions.registeredApps,
    settings: settingsState.settings,
    electronBridge,
    rt: settingsState.rt,
    setActiveView,
    setEmbeddedAppId,
  });

  const runtimeActions: WorkbenchRuntimeActions = useMemo(
    () => ({
      setActiveView,
      openApp: winState.openApp,
      openSettingsSection,
      cycleLocale: settingsState.cycleLocale,
      notify: overlays.notify,
    }),
    [openSettingsSection, overlays.notify, settingsState.cycleLocale, winState.openApp],
  );

  const keybindingsState = useKeybindingsState({
    oboxApi,
    electronBridge,
    extensions: extState.extensions,
    registeredCommands: contributions.registeredCommands,
    manifestKeybindings: contributions.manifestKeybindings,
    t: settingsState.t,
    rt: settingsState.rt,
  });

  const trayMenuState = useTrayMenuState({
    oboxApi,
    electronBridge,
    manifestTrayMenus: contributions.manifestTrayMenus,
    resolvedKeybindings: keybindingsState.resolvedKeybindings,
    locale: settingsState.locale,
    activeThemeId: activeTheme.id,
    resolvedTheme: resolvedThemePayload,
    fontSize: fontSizeSetting,
    fontFamily: fontFamilySetting,
    rt: settingsState.rt,
  });

  bridgeRef.current = {
    settings: settingsState.settings,
    locale: settingsState.locale,
    activeTheme,
    registeredThemes: contributions.registeredThemes,
    registeredApps: contributions.registeredApps,
    extensions: extState.extensions,
    extensionsDirectory: extState.extensionsDirectory,
    userExtensionsDirectory: extState.userExtensionsDirectory,
    openApp: winState.openApp,
    pinApp: winState.pinApp,
    unpinApp: winState.unpinApp,
    openWorkbenchWindow: winState.openWorkbenchWindow,
    updateSetting: settingsState.updateSetting,
    rescanLocalExtensions: extState.rescanLocalExtensions,
    registerInstalledOixManifest: extState.registerInstalledOixManifest,
    setActiveView,
    openSettingsSection,
    cycleLocale: settingsState.cycleLocale,
    resolvedKeybindings: keybindingsState.resolvedKeybindings,
    manifestMarketplaceProviders: contributions.manifestMarketplaceProviders,
    manifestUpdateProviders: contributions.manifestUpdateProviders,
  };

  const [runtimeSearchVersion, setRuntimeSearchVersion] = useState(0);
  const [runtimeMarketplaceVersion, setRuntimeMarketplaceVersion] = useState(0);
  const [runtimeUpdaterVersion, setRuntimeUpdaterVersion] = useState(0);
  useEffect(() => {
    const dispSearch = oboxApi.search.onDidChangeProviders(() => {
      setRuntimeSearchVersion((v) => v + 1);
    });
    const dispMarket = oboxApi.marketplace.onDidChangeProviders(() => {
      setRuntimeMarketplaceVersion((v) => v + 1);
    });
    const dispUpdater = oboxApi.updater.onDidChangeProviders(() => {
      setRuntimeUpdaterVersion((v) => v + 1);
    });
    return () => {
      dispSearch.dispose();
      dispMarket.dispose();
      dispUpdater.dispose();
    };
  }, [oboxApi]);

  const registeredSearchProviders = useMemo(() => {
    void runtimeSearchVersion;
    const merged = new Map<string, SearchProviderContribution>();
    for (const p of contributions.manifestSearchProviders) {
      merged.set(p.id, p);
    }
    for (const p of oboxApi.search.getProviders()) {
      const existing = merged.get(p.id);
      merged.set(p.id, existing ? { ...existing, ...p, title: existing.title || p.title } : p);
    }
    return Array.from(merged.values()).sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  }, [contributions.manifestSearchProviders, oboxApi, runtimeSearchVersion]);

  const registeredMarketplaceProviders = useMemo(() => {
    void runtimeMarketplaceVersion;
    return [...oboxApi.marketplace.getProviders()];
  }, [contributions.manifestMarketplaceProviders, oboxApi, runtimeMarketplaceVersion]);

  const registeredUpdateProviders = useMemo(() => {
    void runtimeUpdaterVersion;
    return [...oboxApi.updater.getProviders()];
  }, [contributions.manifestUpdateProviders, oboxApi, runtimeUpdaterVersion]);

  const [pendingUpdatePrompt, setPendingUpdatePrompt] = useState<{
    checkResult: import('./types').AppUpdateCheckResult;
    providerId: string;
    asset?: import('./types').AppUpdateAsset;
  } | null>(null);

  const openUpdatePrompt = useCallback(
    (
      checkResult: import('./types').AppUpdateCheckResult,
      providerId: string,
      asset?: import('./types').AppUpdateAsset,
    ) => {
      setPendingUpdatePrompt({ checkResult, providerId, asset });
    },
    [],
  );

  const dismissUpdatePrompt = useCallback(() => {
    setPendingUpdatePrompt(null);
  }, []);

  const autoUpdateCheckedRef = useRef(false);
  useEffect(() => {
    if (!isMainWorkbenchWindow || autoUpdateCheckedRef.current) return;
    if (!settingsState.settings['updater.autoCheck']) return;
    const configuredId = String(settingsState.settings['updater.providerId'] ?? '').trim();
    const matchedProvider =
      (configuredId &&
        registeredUpdateProviders.find(
          (p) => p.id === configuredId || p.extensionId === configuredId,
        )) ||
      (!configuredId && registeredUpdateProviders.length === 1
        ? registeredUpdateProviders[0]
        : undefined);
    if (!matchedProvider) return;
    const providerId = matchedProvider.id;
    autoUpdateCheckedRef.current = true;
    const timer = setTimeout(() => {
      void oboxApi.updater
        .checkForUpdates(providerId)
        .then((res) => {
          if (res.ok && res.hasUpdate && res.recommendedAsset) {
            setPendingUpdatePrompt({
              checkResult: res,
              providerId,
              asset: res.recommendedAsset,
            });
          }
        })
        .catch(() => {});
    }, 6000);
    return () => clearTimeout(timer);
  }, [
    isMainWorkbenchWindow,
    oboxApi,
    registeredUpdateProviders,
    settingsState.settings['updater.autoCheck'],
    settingsState.settings['updater.providerId'],
  ]);

  useEffect(() => {
    const disposables = registerBuiltinCommands(oboxApi, () => ({
      setActiveView: bridgeRef.current.setActiveView,
      openApp: bridgeRef.current.openApp,
      openSettingsSection: bridgeRef.current.openSettingsSection,
      cycleLocale: bridgeRef.current.cycleLocale,
      setTheme: (themeId) => bridgeRef.current.updateSetting('workbench.colorTheme', themeId),
      rescanLocalExtensions: bridgeRef.current.rescanLocalExtensions,
      showCommandPalette: () => setCommandPaletteOpen((open) => !open),
      showQuickLauncher: () => {
        void electronBridge.showLauncher();
      },
      openDebugPanel: (extId) => {
        if (extId) setDebugTargetExtId(extId);
        setDebugPanelOpen((open) => !open);
      },
      reloadExtension: (extId) => reloadExtRef.current(extId),
    }));
    const unsubChildClosed = electronBridge.onChildWindowClosed((windowId) => {
      oboxRuntime.notifyNativeChildClosed(windowId);
    });
    const unsubFloatingCmd = electronBridge.onFloatingCommandRequest((req) => {
      void Promise.resolve(
        req.arg === undefined
          ? oboxApi.commands.executeCommand(req.commandId)
          : oboxApi.commands.executeCommand(req.commandId, req.arg),
      )
        .then((result) =>
          electronBridge.replyFloatingCommandResult({
            windowId: req.windowId,
            requestId: req.requestId,
            ok: true,
            result,
          }),
        )
        .catch((err) =>
          electronBridge.replyFloatingCommandResult({
            windowId: req.windowId,
            requestId: req.requestId,
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          }),
        );
    });
    const unsubWebServerCmd = electronBridge.onWebServerCommandRequest((req) => {
      void (async () => {
        try {
          const registered = await oboxApi.commands.getCommands(false);
          if (!registered.includes(req.command)) {
            await electronBridge.replyWebServerCommandResult({
              requestId: req.requestId,
              ok: false,
              found: false,
            });
            return;
          }
          const callArgs = Array.isArray(req.args) ? req.args : [];
          const result = await oboxApi.commands.executeCommand(req.command, ...callArgs);
          await electronBridge.replyWebServerCommandResult({
            requestId: req.requestId,
            ok: true,
            found: true,
            result,
          });
        } catch (err) {
          await electronBridge.replyWebServerCommandResult({
            requestId: req.requestId,
            ok: false,
            found: true,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      })();
    });
    const unsubNotifAction = electronBridge.onNotificationAction((event) => {
      oboxRuntime.notifyNotificationAction(event);
    });
    return () => {
      disposables.forEach((d) => d.dispose());
      unsubChildClosed();
      unsubFloatingCmd();
      unsubWebServerCmd();
      unsubNotifAction();
    };
  }, [electronBridge, oboxApi, oboxRuntime]);

  const prevSettingsRef = useRef<WorkbenchSettings | null>(null);
  useEffect(() => {
    const prev = prevSettingsRef.current;
    prevSettingsRef.current = settingsState.settings;
    if (!prev) return;
    const allKeys = new Set<string>([
      ...Object.keys(prev),
      ...Object.keys(settingsState.settings),
    ]);
    const changed: string[] = [];
    for (const key of allKeys) {
      if (
        prev[key as keyof WorkbenchSettings] !==
        settingsState.settings[key as keyof WorkbenchSettings]
      ) {
        changed.push(key);
      }
    }
    if (changed.length > 0) {
      oboxRuntime.fireConfigChanged(changed);
    }
  }, [oboxRuntime, settingsState.settings]);

  useEffect(() => {
    oboxRuntime.fireThemeChanged(activeTheme);
  }, [activeTheme, oboxRuntime]);

  useEffect(() => {
    oboxRuntime.fireLanguageChanged(settingsState.locale);
  }, [oboxRuntime, settingsState.locale]);

  useEffect(() => {
    oboxRuntime.fireExtensionsChanged();
    oboxRuntime.fireAppsChanged();
  }, [activeExtensions, oboxRuntime]);

  const value: WorkbenchContextValue = {
    oboxApi,
    getExtensionContext: lifecycle.getExtensionContext,
    activeView,
    setActiveView,
    embeddedAppId,
    setEmbeddedAppId,
    settingsSection,
    setSettingsSection,
    commandPaletteOpen,
    setCommandPaletteOpen,
    debugPanelOpen,
    setDebugPanelOpen,
    debugTargetExtId,
    setDebugTargetExtId,
    ...settingsState,
    ...extState,
    deactivateAllExtensions: lifecycle.deactivateAllExtensions,
    ...contributions,
    registeredSearchProviders,
    registeredMarketplaceProviders,
    registeredUpdateProviders,
    pendingUpdatePrompt,
    openUpdatePrompt,
    dismissUpdatePrompt,
    ...keybindingsState,
    registeredTrayMenuItems: trayMenuState.registeredTrayMenuItems,
    activeTheme,
    ...winState,
    dynamicStatusBarItems: overlays.dynamicStatusBarItems,
    quickPickRequest: overlays.quickPickRequest,
    resolveQuickPick: overlays.resolveQuickPick,
    inputBoxRequest: overlays.inputBoxRequest,
    resolveInputBox: overlays.resolveInputBox,
    remotePickerRequest: overlays.remotePickerRequest,
    resolveRemotePicker: overlays.resolveRemotePicker,
    progressItems: overlays.progressItems,
    toasts: overlays.toasts,
    notify: overlays.notify,
    dismissToast: overlays.dismissToast,
    electronBridge,
    runtimeActions,
  };

  return <WorkbenchContext.Provider value={value}>{children}</WorkbenchContext.Provider>;
}

export function useWorkbench(): WorkbenchContextValue {
  const ctx = useContext(WorkbenchContext);
  if (!ctx) {
    throw new Error('useWorkbench must be used inside WorkbenchProvider');
  }
  return ctx;
}

export function useObox(): OboxAPI {
  return useWorkbench().oboxApi;
}
