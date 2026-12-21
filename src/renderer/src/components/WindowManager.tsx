import { AppWindow, PanelRight, PictureInPicture2 } from 'lucide-react';
import { Suspense, useCallback } from 'react';
import { ExtensionContextProvider } from '../api/context/ExtensionReactContext';
import type { CustomWindowRecord } from '../api/types';
import { useWorkbench } from '../core/ExtensionHost';
import type { AppContribution, OpenWindowInstance } from '../core/types';
import { SandboxMicroApp } from './SandboxMicroApp';
import { DraggableWindowFrame } from './window/DraggableWindowFrame';
import { ModalDialogFrame } from './window/ModalDialogFrame';

function MicroAppSurface({
  app,
  extensionId,
  instanceId,
  mode,
  onClose,
  onSwitchMode,
}: {
  app: AppContribution;
  extensionId: string;
  instanceId: string;
  mode: 'window' | 'modal';
  onClose: () => void;
  onSwitchMode: (next: 'window' | 'modal' | 'embedded') => void;
}) {
  const { locale, activeTheme, getExtensionContext } = useWorkbench();
  const extContext = getExtensionContext(extensionId);

  if (app.component) {
    const Comp = app.component;
    return (
      <ExtensionContextProvider value={extContext}>
        <Suspense
          fallback={
            <div className="h-full flex items-center justify-center text-xs text-[var(--wb-text-muted)]">
              Loading...
            </div>
          }
        >
          <Comp
            appId={app.id}
            instanceId={instanceId}
            mode={mode}
            locale={locale}
            themeType={activeTheme.type}
            context={extContext ?? undefined}
            close={onClose}
            switchMode={onSwitchMode}
          />
        </Suspense>
      </ExtensionContextProvider>
    );
  }

  return <SandboxMicroApp app={app} theme={activeTheme} locale={locale} />;
}

function CustomWindowSurface({ win }: { win: CustomWindowRecord }) {
  const { registeredApps, locale, activeTheme, closeCustomWindow } = useWorkbench();

  if (win.appId) {
    const found = registeredApps.find((item) => item.app.id === win.appId);
    if (found) {
      return (
        <MicroAppSurface
          app={found.app}
          extensionId={found.extensionId}
          instanceId={win.id}
          mode={win.target === 'modal' ? 'modal' : 'window'}
          onClose={() => closeCustomWindow(win.id)}
          onSwitchMode={() => {}}
        />
      );
    }
  }

  const syntheticApp: AppContribution = {
    id: win.id,
    name: win.title,
    shortDescription: '',
    icon: win.icon ?? 'AppWindow',
    category: 'custom',
    inlineHtml: win.html,
    remoteUrl: win.url,
  };

  return <SandboxMicroApp app={syntheticApp} theme={activeTheme} locale={locale} />;
}

function CustomWindowItem({ win }: { win: CustomWindowRecord }) {
  const {
    closeCustomWindow,
    focusCustomWindow,
    minimizeCustomWindow,
    toggleMaximizeCustomWindow,
    moveCustomWindow,
    settings,
    t,
  } = useWorkbench();

  const handleMove = useCallback(
    (x: number, y: number) => moveCustomWindow(win.id, x, y),
    [moveCustomWindow, win.id],
  );

  if (win.minimized) return null;

  if (win.target === 'modal') {
    return (
      <ModalDialogFrame
        title={win.title}
        icon={win.icon ?? 'AppWindow'}
        width={Math.max(win.width, 640)}
        height={Math.max(win.height, 440)}
        zIndex={win.zIndex}
        backdropBlur={Boolean(settings['apps.backdropBlur'])}
        closeTitle={t('common.close')}
        headerSize="compact"
        onClose={() => closeCustomWindow(win.id)}
      >
        <CustomWindowSurface win={win} />
      </ModalDialogFrame>
    );
  }

  return (
    <DraggableWindowFrame
      title={win.title}
      icon={win.icon ?? 'AppWindow'}
      x={win.x}
      y={win.y}
      width={win.width}
      height={win.height}
      zIndex={win.zIndex}
      maximized={win.maximized}
      alwaysOnTop={win.alwaysOnTop}
      minimizeTitle={t('titlebar.minimize')}
      maximizeTitle={t('titlebar.maximize')}
      restoreTitle={t('titlebar.restore')}
      closeTitle={t('common.close')}
      onFocus={() => focusCustomWindow(win.id)}
      onMove={handleMove}
      onMinimize={() => minimizeCustomWindow(win.id)}
      onToggleMaximize={() => toggleMaximizeCustomWindow(win.id)}
      onClose={() => closeCustomWindow(win.id)}
    >
      <CustomWindowSurface win={win} />
    </DraggableWindowFrame>
  );
}

function FloatingAppWindow({
  win,
  app,
  extensionId,
}: {
  win: OpenWindowInstance;
  app: AppContribution;
  extensionId: string;
}) {
  const {
    closeWindow,
    focusWindow,
    minimizeWindow,
    toggleMaximizeWindow,
    moveWindow,
    switchWindowMode,
    rt,
    t,
  } = useWorkbench();

  const handleMove = useCallback(
    (x: number, y: number) => moveWindow(win.instanceId, x, y),
    [moveWindow, win.instanceId],
  );

  if (win.minimized) return null;

  return (
    <DraggableWindowFrame
      title={rt(app.name)}
      icon={app.icon}
      x={win.x}
      y={win.y}
      width={win.width}
      height={win.height}
      zIndex={win.zIndex}
      maximized={win.maximized}
      minimizeTitle={t('titlebar.minimize')}
      maximizeTitle={t('titlebar.maximize')}
      restoreTitle={t('titlebar.restore')}
      closeTitle={t('common.close')}
      onFocus={() => focusWindow(win.instanceId)}
      onMove={handleMove}
      onMinimize={() => minimizeWindow(win.instanceId)}
      onToggleMaximize={() => toggleMaximizeWindow(win.instanceId)}
      onClose={() => closeWindow(win.instanceId)}
      extraActions={
        <>
          <button
            type="button"
            onClick={() => switchWindowMode(win.instanceId, 'embedded')}
            title={t('apps.dockWorkspace')}
            className="p-1.5 rounded text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)] transition-colors cursor-pointer"
          >
            <PanelRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => switchWindowMode(win.instanceId, 'modal')}
            title={t('apps.switchModal')}
            className="p-1.5 rounded text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)] transition-colors cursor-pointer"
          >
            <PictureInPicture2 className="w-3.5 h-3.5" />
          </button>
        </>
      }
    >
      <MicroAppSurface
        app={app}
        extensionId={extensionId}
        instanceId={win.instanceId}
        mode="window"
        onClose={() => closeWindow(win.instanceId)}
        onSwitchMode={(next) => switchWindowMode(win.instanceId, next)}
      />
    </DraggableWindowFrame>
  );
}

function ModalAppDialog({
  win,
  app,
  extensionId,
}: {
  win: OpenWindowInstance;
  app: AppContribution;
  extensionId: string;
}) {
  const { closeWindow, switchWindowMode, settings, rt, t } = useWorkbench();

  if (win.minimized) return null;

  return (
    <ModalDialogFrame
      title={rt(app.name)}
      icon={app.icon}
      width={Math.max(win.width, 760)}
      height={Math.max(win.height, 520)}
      zIndex={win.zIndex}
      backdropBlur={Boolean(settings['apps.backdropBlur'])}
      closeTitle={t('common.close')}
      onClose={() => closeWindow(win.instanceId)}
      extraActions={
        <>
          <button
            type="button"
            onClick={() => switchWindowMode(win.instanceId, 'window')}
            title={t('apps.popoutWindow')}
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)] transition-colors cursor-pointer"
          >
            <AppWindow className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t('apps.openWindow')}</span>
          </button>
          <button
            type="button"
            onClick={() => switchWindowMode(win.instanceId, 'embedded')}
            title={t('apps.dockWorkspace')}
            className="p-1.5 rounded text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)] transition-colors cursor-pointer"
          >
            <PanelRight className="w-3.5 h-3.5" />
          </button>
        </>
      }
    >
      <MicroAppSurface
        app={app}
        extensionId={extensionId}
        instanceId={win.instanceId}
        mode="modal"
        onClose={() => closeWindow(win.instanceId)}
        onSwitchMode={(next) => switchWindowMode(win.instanceId, next)}
      />
    </ModalDialogFrame>
  );
}

export function WindowManager() {
  const { openWindows, customWindows, registeredApps } = useWorkbench();

  if (openWindows.length === 0 && customWindows.length === 0) return null;

  return (
    <>
      {openWindows.map((win) => {
        const entry = registeredApps.find((item) => item.app.id === win.appId);
        if (!entry) return null;
        return win.mode === 'modal' ? (
          <ModalAppDialog
            key={win.instanceId}
            win={win}
            app={entry.app}
            extensionId={entry.extensionId}
          />
        ) : (
          <FloatingAppWindow
            key={win.instanceId}
            win={win}
            app={entry.app}
            extensionId={entry.extensionId}
          />
        );
      })}
      {customWindows.map((win) => (
        <CustomWindowItem key={win.id} win={win} />
      ))}
    </>
  );
}
