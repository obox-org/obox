import { Copy, Minus, Pin, PinOff, Square, Wrench, X } from 'lucide-react';
import { Component, Suspense, lazy, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ExtensionContextProvider } from './api/context/ExtensionReactContext';
import { ActivityBar } from './components/ActivityBar';

const ExtensionDebugPanel = lazy(() => import('./components/ExtensionDebugPanel'));
const CommandPalette = lazy(() =>
  import('./components/CommandPalette').then((m) => ({ default: m.CommandPalette })),
);
const NotificationCenterWindow = lazy(() =>
  import('./components/NotificationCenterWindow').then((m) => ({
    default: m.NotificationCenterWindow,
  })),
);
const OboxApiOverlays = lazy(() =>
  import('./components/OboxApiOverlays').then((m) => ({ default: m.OboxApiOverlays })),
);
const QuickLauncherBar = lazy(() =>
  import('./components/QuickLauncherBar').then((m) => ({ default: m.QuickLauncherBar })),
);
const RecordingFrameWindow = lazy(() =>
  import('./components/ScreenOverlayWindow').then((m) => ({ default: m.RecordingFrameWindow })),
);
const ScreenOverlayWindow = lazy(() =>
  import('./components/ScreenOverlayWindow').then((m) => ({ default: m.ScreenOverlayWindow })),
);
const SystemTrayDock = lazy(() =>
  import('./components/SystemTrayDock').then((m) => ({ default: m.SystemTrayDock })),
);
const TrayContextMenuWindow = lazy(() =>
  import('./components/TrayContextMenuWindow').then((m) => ({ default: m.TrayContextMenuWindow })),
);
const WindowManager = lazy(() =>
  import('./components/WindowManager').then((m) => ({ default: m.WindowManager })),
);
const UpdateConfirmModal = lazy(() =>
  import('./components/UpdateConfirmModal').then((m) => ({ default: m.UpdateConfirmModal })),
);
import { SandboxMicroApp } from './components/SandboxMicroApp';
import { StatusBar } from './components/StatusBar';
import { TitleBar } from './components/TitleBar';
import { WorkbenchProvider, useWorkbench } from './core/ExtensionHost';
import { usePaletteActions } from './core/hooks/usePaletteActions';
import { WorkbenchIcon } from './core/iconRegistry';
import { renderIconToPngDataUrl } from './core/iconToDataUrl';

/**
 * Standalone top-level window view when Electron opens an independent floating window process
 * (`--obox-floating-window` -> `#window?appId=...`).
 */
function ChildAppWindowShell({
  appId,
  windowId,
  initialTitle,
  transparent = false,
  frameless = false,
}: {
  appId: string;
  windowId?: string;
  initialTitle?: string;
  transparent?: boolean;
  frameless?: boolean;
}) {
  const {
    registeredApps,
    extensions,
    activeTheme,
    locale,
    electronBridge,
    getExtensionContext,
    quickPickRequest,
    inputBoxRequest,
    remotePickerRequest,
    progressItems,
    rt,
    t,
  } = useWorkbench();
  const hasActiveApiOverlays = Boolean(
    quickPickRequest || inputBoxRequest || remotePickerRequest || progressItems.length > 0,
  );
  const entry = registeredApps.find((item) => item.app.id === appId);
  const app = entry?.app;
  const parentExt = entry
    ? extensions.find((rec) => rec.manifest.id === entry.extensionId)
    : undefined;
  const resolvedIcon = app?.icon || parentExt?.manifest.icon || 'AppWindow';
  const extContext = entry ? getExtensionContext(entry.extensionId) : null;
  const windowTitle = (app ? rt(app.name) : initialTitle) || appId;

  const [isMaximized, setIsMaximized] = useState(false);
  const [isPinned, setIsPinned] = useState(false);

  useEffect(() => {
    document.title = windowTitle;
    let cancelled = false;
    void renderIconToPngDataUrl(resolvedIcon, { accentColor: activeTheme.tokens.accent }).then(
      (iconDataUrl) => {
        if (cancelled) return;
        if (iconDataUrl) {
          let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
          if (!link) {
            link = document.createElement('link');
            link.rel = 'icon';
            document.head.appendChild(link);
          }
          link.href = iconDataUrl;
        }
        if (windowId && electronBridge.isElectron) {
          void electronBridge
            .updateChildWindow({
              id: windowId,
              title: windowTitle,
              ...(iconDataUrl ? { iconDataUrl } : {}),
            })
            .catch(() => {});
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [activeTheme.tokens.accent, electronBridge, resolvedIcon, windowId, windowTitle]);

  useEffect(() => {
    void electronBridge
      .getWindowState()
      .then((state) => {
        setIsMaximized(state.isMaximized);
        setIsPinned(state.isPinned);
      })
      .catch(() => {});
    return electronBridge.onMaximizeChange((max) => setIsMaximized(max));
  }, [electronBridge]);

  const handleTogglePin = async () => {
    const next = await electronBridge.togglePin();
    setIsPinned(next);
  };

  const handleToggleMaximize = async () => {
    const next = await electronBridge.toggleMaximize();
    setIsMaximized(next);
  };

  useEffect(() => {
    if (!transparent || typeof document === 'undefined') return;
    document.documentElement.classList.add('transparent-child-window');
    document.documentElement.style.background = 'transparent';
    document.documentElement.style.backgroundColor = 'rgba(0, 0, 0, 0)';
    document.documentElement.style.colorScheme = 'normal';
    document.body.style.background = 'transparent';
    document.body.style.backgroundColor = 'rgba(0, 0, 0, 0)';
    return () => {
      document.documentElement.classList.remove('transparent-child-window');
    };
  }, [transparent]);

  return (
    <div
      className={`h-screen w-screen flex flex-col overflow-hidden ${
        transparent ? 'bg-transparent' : 'bg-[var(--wb-bg)] text-[var(--wb-text)]'
      }`}
    >
      {!transparent && !frameless && (
      <header
        onDoubleClick={() => void handleToggleMaximize()}
        className="h-9 shrink-0 px-3 flex items-center justify-between gap-2 bg-[var(--wb-titlebar)] border-b border-[var(--wb-border)] select-none electron-drag"
      >
        <div className="flex items-center gap-2 min-w-0">
          <WorkbenchIcon
            name={resolvedIcon}
            className="w-4 h-4 text-[var(--wb-accent)] shrink-0"
          />
          <span className="text-xs font-semibold truncate">{windowTitle}</span>
        </div>

        <div className="flex items-center gap-0.5 shrink-0 electron-no-drag">
          <button
            type="button"
            onClick={() => void electronBridge.toggleDevTools()}
            title={t('titlebar.devtools')}
            aria-label={t('titlebar.devtools')}
            className="p-1.5 rounded text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)] transition-colors cursor-pointer"
          >
            <Wrench className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void handleTogglePin()}
            title={isPinned ? t('titlebar.unpin') : t('titlebar.pin')}
            className={`p-1.5 rounded transition-colors cursor-pointer ${
              isPinned
                ? 'text-[var(--wb-accent)] bg-[var(--wb-accent-soft)]'
                : 'text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)]'
            }`}
          >
            {isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => void electronBridge.minimize()}
            title={t('titlebar.minimize')}
            className="p-1.5 rounded text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)] transition-colors cursor-pointer"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void handleToggleMaximize()}
            title={isMaximized ? t('titlebar.restore') : t('titlebar.maximize')}
            className="p-1.5 rounded text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)] transition-colors cursor-pointer"
          >
            {isMaximized ? <Copy className="w-3 h-3" /> : <Square className="w-3 h-3" />}
          </button>
          <button
            type="button"
            onClick={() => void electronBridge.close()}
            title={t('common.close')}
            className="p-1.5 rounded text-[var(--wb-text-secondary)] hover:text-white hover:bg-red-600 transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>
      )}
      <main className={`flex-1 min-h-0 overflow-hidden ${transparent ? 'bg-transparent' : ''}`}>
        {app ? (
          app.component ? (
            <ExtensionContextProvider value={extContext}>
              <Suspense
                fallback={
                  transparent ? null : (
                    <div className="h-full flex items-center justify-center text-xs text-[var(--wb-text-muted)]">
                      Loading {windowTitle}...
                    </div>
                  )
                }
              >
                <app.component
                  appId={app.id}
                  instanceId={`native-${app.id}`}
                  mode="window"
                  locale={locale}
                  themeType={activeTheme.type}
                  context={extContext ?? undefined}
                  close={() => void electronBridge.close()}
                  switchMode={() => {}}
                />
              </Suspense>
            </ExtensionContextProvider>
          ) : (
            <SandboxMicroApp app={app} theme={activeTheme} locale={locale} transparent={transparent} />
          )
        ) : transparent ? null : (
          <div className="h-full flex items-center justify-center text-xs text-[var(--wb-text-muted)]">
            Loading {windowTitle}...
          </div>
        )}
      </main>
      {!transparent && hasActiveApiOverlays && (
        <Suspense fallback={null}>
          <OboxApiOverlays />
        </Suspense>
      )}
    </div>
  );
}

function OboxWorkbenchShell() {
  const {
    activeView,
    registeredViews,
    getExtensionContext,
    debugPanelOpen,
    commandPaletteOpen,
    openWindows,
    customWindows,
    quickPickRequest,
    inputBoxRequest,
    remotePickerRequest,
    progressItems,
    settings,
    electronBridge,
    toasts,
    dismissToast,
  } = useWorkbench();
  const hasOpenWindows = openWindows.length > 0 || customWindows.length > 0;
  const hasActiveApiOverlays = Boolean(
    quickPickRequest || inputBoxRequest || remotePickerRequest || progressItems.length > 0,
  );
  const { executePayload } = usePaletteActions();

  const [compactPreview, setCompactPreview] = useState(false);
  const [launcherOnlyMode, setLauncherOnlyMode] = useState(false);
  const [launcherBarVisible, setLauncherBarVisible] = useState(true);
  const [launcherFocusKey, setLauncherFocusKey] = useState(0);

  const [locationHash, setLocationHash] = useState(() =>
    typeof window === 'undefined' ? '' : window.location.hash,
  );

  useEffect(() => {
    const onHashChange = () => setLocationHash(window.location.hash);
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const routeMode = useMemo(() => {
    if (locationHash === '#launcher') return { type: 'launcher' as const };
    if (locationHash === '#notification') return { type: 'notification' as const };
    if (locationHash === '#tray-menu') return { type: 'tray-menu' as const };
    if (locationHash === '#record-frame' || locationHash.startsWith('#record-frame?')) {
      return { type: 'record-frame' as const };
    }
    if (locationHash === '#screen-overlay' || locationHash.startsWith('#screen-overlay?')) {
      return { type: 'screen-overlay' as const };
    }
    if (locationHash.startsWith('#window?')) {
      const params = new URLSearchParams(locationHash.slice('#window?'.length));
      const appId = params.get('appId');
      if (appId) {
        return {
          type: 'child' as const,
          appId,
          windowId: params.get('windowId') || undefined,
          initialTitle: params.get('title') || undefined,
          transparent: params.get('transparent') === '1',
          frameless: params.get('frameless') === '1',
        };
      }
    }
    return { type: 'main' as const };
  }, [locationHash]);

  // Listen to commands dispatched from Electron's standalone `#launcher` window
  useEffect(() => {
    if (routeMode.type !== 'main') return;
    return electronBridge.onLauncherAction((payload) => {
      executePayload(payload);
    });
  }, [electronBridge, executePayload, routeMode.type]);

  if (routeMode.type === 'launcher') {
    return (
      <Suspense fallback={null}>
        <QuickLauncherBar standalone />
      </Suspense>
    );
  }

  if (routeMode.type === 'notification') {
    return (
      <Suspense fallback={null}>
        <NotificationCenterWindow mode="window" />
      </Suspense>
    );
  }

  if (routeMode.type === 'tray-menu') {
    return (
      <Suspense fallback={null}>
        <TrayContextMenuWindow />
      </Suspense>
    );
  }

  if (routeMode.type === 'screen-overlay') {
    return (
      <Suspense fallback={null}>
        <ScreenOverlayWindow />
      </Suspense>
    );
  }

  if (routeMode.type === 'record-frame') {
    return (
      <Suspense fallback={null}>
        <RecordingFrameWindow />
      </Suspense>
    );
  }

  if (routeMode.type === 'child') {
    return (
      <ChildAppWindowShell
        appId={routeMode.appId}
        windowId={routeMode.windowId}
        initialTitle={routeMode.initialTitle}
        transparent={routeMode.transparent}
        frameless={routeMode.frameless}
      />
    );
  }

  // Web preview: clicking Close hides the full workbench to Tray (and shows Quick Launcher if enabled)
  if (!electronBridge.isElectron && launcherOnlyMode) {
    const showQuickLauncher = Boolean(settings['window.quickLauncher.enabled']) && launcherBarVisible;
    return (
      <div className="h-screen w-screen relative overflow-hidden bg-[var(--wb-bg)] text-[var(--wb-text)] flex flex-col items-center pt-[16vh] px-4">
        <Suspense fallback={null}>
          {showQuickLauncher && (
            <QuickLauncherBar
              key={launcherFocusKey}
              standalone={false}
              onRestoreMain={() => setLauncherOnlyMode(false)}
              onCloseLauncher={() => setLauncherBarVisible(false)}
            />
          )}

          <SystemTrayDock
            isMainVisible={false}
            showQuickLauncherAction={Boolean(settings['window.quickLauncher.enabled'])}
            onOpenMain={() => setLauncherOnlyMode(false)}
            onFocusLauncher={() => {
              setLauncherBarVisible(true);
              setLauncherFocusKey((k) => k + 1);
            }}
          />
        </Suspense>
      </div>
    );
  }

  const activeViewDef =
    registeredViews.find((v) => v.id === activeView) ?? registeredViews[0];
  const ActiveViewComponent = activeViewDef?.component;
  const activeViewContext = activeViewDef ? getExtensionContext(activeViewDef.extensionId) : null;

  return (
    <div
      className={`h-screen w-screen flex items-center justify-center bg-[var(--wb-titlebar)] transition-[padding] duration-200 ${
        compactPreview ? 'p-6' : 'p-0'
      }`}
    >
      <div
        className={`flex flex-col w-full h-full bg-[var(--wb-bg)] text-[var(--wb-text)] overflow-hidden ${
          compactPreview
            ? 'max-w-[1200px] max-h-[780px] rounded-xl border border-[var(--wb-border-strong)] shadow-2xl'
            : ''
        }`}
      >
        {/* Top: Custom Frameless Title Bar */}
        <TitleBar
          isCompactPreview={compactPreview}
          onToggleCompactPreview={() => setCompactPreview((prev) => !prev)}
          onEnterLauncherMode={() => {
            setLauncherBarVisible(
              Boolean(settings['window.quickLauncher.enabled']) &&
                Boolean(settings['window.quickLauncher.openOnClose']),
            );
            setLauncherOnlyMode(true);
          }}
        />

        {/* Middle: Icon-Only Left Activity Bar + Right System-Extension Content Area */}
        <div className="flex-1 min-h-0 flex overflow-hidden relative">
          <ActivityBar />

          <main className="flex-1 min-w-0 h-full overflow-hidden bg-[var(--wb-bg)]">
            {ActiveViewComponent ? (
              <ExtensionContextProvider value={activeViewContext}>
                <Suspense
                  fallback={
                    <div className="h-full flex items-center justify-center text-xs text-[var(--wb-text-muted)]">
                      Loading view...
                    </div>
                  }
                >
                  <ActiveViewComponent />
                </Suspense>
              </ExtensionContextProvider>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-[var(--wb-text-muted)]">
                Loading obox extensions...
              </div>
            )}
          </main>
        </div>

        {/* Bottom: Extensible Status Bar */}
        <StatusBar />
      </div>

      {/* Independent Floating Windows, Modal Dialogs, and `obox.window.openWindow` Windows */}
      {hasOpenWindows && (
        <Suspense fallback={null}>
          <WindowManager />
        </Suspense>
      )}

      {/* Quick Command Palette (Ctrl+K) */}
      {commandPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette />
        </Suspense>
      )}

      {/* On-demand Extension Debugger (Ctrl+Shift+D) */}
      {debugPanelOpen && (
        <Suspense fallback={null}>
          <ExtensionDebugPanel />
        </Suspense>
      )}

      {/* Interactive API Overlays (QuickPick, InputBox, Progress) */}
      {hasActiveApiOverlays && (
        <Suspense fallback={null}>
          <OboxApiOverlays />
        </Suspense>
      )}

      {/* App Update Confirmation Modal */}
      <Suspense fallback={null}>
        <UpdateConfirmModal />
      </Suspense>

      {/* Workbench Toasts & Actionable Notifications (`obox.window.show*Message`) */}
      {toasts.length > 0 && (
        <div className="fixed bottom-10 right-4 z-50 flex flex-col gap-2 max-w-sm">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="px-3.5 py-2.5 rounded-lg border border-[var(--wb-border-strong)] bg-[var(--wb-surface-elevated)] text-[var(--wb-text)] text-xs shadow-xl flex flex-col gap-2"
            >
              <div className="flex items-center justify-between gap-3">
                <span>{toast.message}</span>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  className="text-[var(--wb-text-muted)] hover:text-[var(--wb-text)] cursor-pointer shrink-0"
                  aria-label="Dismiss"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              {toast.actions && toast.actions.length > 0 && (
                <div className="flex items-center justify-end gap-1.5">
                  {toast.actions.map((action) => (
                    <button
                      key={action}
                      type="button"
                      onClick={() => toast.onAction?.(action)}
                      className="px-2.5 py-1 rounded bg-[var(--wb-accent)] text-[var(--wb-accent-fg)] hover:bg-[var(--wb-accent-hover)] text-[11px] font-medium cursor-pointer"
                    >
                      {action}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Web preview bottom-right desktop notifications overlay */}
      {!electronBridge.isElectron && (
        <Suspense fallback={null}>
          <NotificationCenterWindow mode="overlay" />
        </Suspense>
      )}
    </div>
  );
}

class WorkbenchErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('[obox:ui] Uncaught render error:', error);
  }

  render() {
    if (!this.state.error) {
      return this.props.children;
    }
    return (
      <div className="h-screen w-screen flex flex-col items-center justify-center gap-4 p-6 bg-[#121417] text-[#eef1f6]">
        <div className="max-w-md w-full rounded-xl border border-[#353c48] bg-[#181b20] p-5 flex flex-col gap-3 shadow-2xl">
          <h2 className="text-sm font-semibold">obox 界面渲染异常 / UI Render Error</h2>
          <p className="text-xs text-[#a8b0be] font-mono break-all">
            {this.state.error.message || String(this.state.error)}
          </p>
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                try {
                  localStorage.removeItem('obox.extensions.state.v1');
                  localStorage.removeItem('obox.extensions.oix.v1');
                } catch {
                  // Ignore storage clear error
                }
                window.location.reload();
              }}
              className="px-3 py-1.5 rounded-md border border-[#353c48] bg-[#20242b] hover:bg-[#262b33] text-xs cursor-pointer"
            >
              重置缓存并重载
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-3 py-1.5 rounded-md bg-[#3b82f6] hover:bg-[#2563eb] text-white text-xs font-medium cursor-pointer"
            >
              重新加载
            </button>
          </div>
        </div>
      </div>
    );
  }
}

export default function App() {
  return (
    <WorkbenchErrorBoundary>
      <WorkbenchProvider>
        <OboxWorkbenchShell />
      </WorkbenchProvider>
    </WorkbenchErrorBoundary>
  );
}
