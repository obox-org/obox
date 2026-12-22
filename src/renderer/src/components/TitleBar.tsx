import { Copy, Minus, Pin, PinOff, Search, Square, Wrench, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useWorkbench } from '../core/ExtensionHost';
import { OboxBrandIcon } from './OboxBrandIcon';

export function TitleBar({
  isCompactPreview,
  onToggleCompactPreview,
  onEnterLauncherMode,
}: {
  isCompactPreview: boolean;
  onToggleCompactPreview: () => void;
  onEnterLauncherMode: () => void;
}) {
  const {
    activeView,
    embeddedAppId,
    registeredApps,
    registeredViews,
    setCommandPaletteOpen,
    settings,
    electronBridge,
    t,
    rt,
    notify,
  } = useWorkbench();

  const [isMaximized, setIsMaximized] = useState(!electronBridge.isElectron);
  const [isPinned, setIsPinned] = useState(false);

  useEffect(() => {
    void electronBridge.getWindowState().then((state) => {
      setIsMaximized(state.isMaximized);
      setIsPinned(state.isPinned);
    });
    return electronBridge.onMaximizeChange((max) => setIsMaximized(max));
  }, [electronBridge]);

  const activeBreadcrumb = (() => {
    const viewDef = registeredViews.find((v) => v.id === activeView);
    const viewLabel = viewDef ? rt(viewDef.title) : activeView;
    if (activeView === 'apps' && embeddedAppId) {
      const found = registeredApps.find((item) => item.app.id === embeddedAppId);
      return found ? `${viewLabel} / ${rt(found.app.name)}` : viewLabel;
    }
    return viewLabel;
  })();

  const handleToggleDevTools = async () => {
    if (electronBridge.isElectron) {
      await electronBridge.toggleDevTools();
    } else {
      notify(t('titlebar.webDevtoolsNotice'), 'info');
    }
  };

  const handleTogglePin = async () => {
    const next = await electronBridge.togglePin();
    setIsPinned(next);
    notify(t(next ? 'titlebar.pinnedOn' : 'titlebar.pinnedOff'), 'info');
  };

  const handleMinimize = async () => {
    if (electronBridge.isElectron) {
      await electronBridge.minimize();
    } else {
      notify(t('titlebar.webMinimizeNotice'), 'info');
    }
  };

  const handleMaximize = async () => {
    if (electronBridge.isElectron) {
      const next = await electronBridge.toggleMaximize();
      setIsMaximized(next);
    } else {
      onToggleCompactPreview();
      setIsMaximized((prev) => !prev);
    }
  };

  const handleClose = async () => {
    if (electronBridge.isElectron) {
      await electronBridge.close();
    } else if (settings['window.closeAction'] === 'quit') {
      notify(t('tray.quitWebNotice'), 'info');
    } else {
      onEnterLauncherMode();
    }
  };

  return (
    <header className="h-10 shrink-0 flex items-center justify-between gap-4 pl-3.5 pr-0 bg-[var(--wb-titlebar)] border-b border-[var(--wb-border)] electron-drag select-none">
      {/* Left: obox Brand Icon + Active System Extension View */}
      <div className="flex items-center gap-2.5 min-w-0 shrink-0">
        <OboxBrandIcon className="w-5 h-5" />
        <span className="text-[13px] font-semibold tracking-tight text-[var(--wb-text)] whitespace-nowrap">
          {t('app.brand')}
        </span>
        <span className="text-[var(--wb-text-muted)] text-xs hidden sm:inline" aria-hidden="true">
          /
        </span>
        <span className="text-xs text-[var(--wb-text-secondary)] truncate max-w-[200px] hidden sm:inline">
          {activeBreadcrumb}
        </span>
      </div>

      {/* Center: Quick Command Palette Trigger */}
      <div className="flex-1 flex justify-center max-w-md mx-2 electron-no-drag">
        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          className="w-full h-7 px-3 rounded-md border border-[var(--wb-border)] bg-[var(--wb-surface)] hover:bg-[var(--wb-surface-hover)] hover:border-[var(--wb-border-strong)] flex items-center justify-between gap-2 text-xs text-[var(--wb-text-muted)] transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 truncate">
            <Search className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{t('titlebar.searchPlaceholder')}</span>
          </span>
          <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--wb-bg)] border border-[var(--wb-border)] text-[var(--wb-text-secondary)] shrink-0">
            Ctrl K
          </kbd>
        </button>
      </div>

      {/* Right: Custom Frameless Window Controls */}
      <div className="flex items-center h-full shrink-0 electron-no-drag">
        <button
          type="button"
          onClick={handleToggleDevTools}
          title={t('titlebar.devtools')}
          aria-label={t('titlebar.devtools')}
          className="w-10 h-full inline-flex items-center justify-center text-[var(--wb-text-secondary)] hover:bg-[var(--wb-surface-hover)] hover:text-[var(--wb-text)] transition-colors cursor-pointer"
        >
          <Wrench className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={handleTogglePin}
          title={t(isPinned ? 'titlebar.unpin' : 'titlebar.pin')}
          aria-label={t(isPinned ? 'titlebar.unpin' : 'titlebar.pin')}
          className={`w-10 h-full inline-flex items-center justify-center transition-colors cursor-pointer ${
            isPinned
              ? 'text-[var(--wb-accent)] bg-[var(--wb-accent-soft)]'
              : 'text-[var(--wb-text-secondary)] hover:bg-[var(--wb-surface-hover)] hover:text-[var(--wb-text)]'
          }`}
        >
          {isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
        </button>
        <button
          type="button"
          onClick={handleMinimize}
          title={t('titlebar.minimize')}
          aria-label={t('titlebar.minimize')}
          className="w-11 h-full inline-flex items-center justify-center text-[var(--wb-text-secondary)] hover:bg-[var(--wb-surface-hover)] hover:text-[var(--wb-text)] transition-colors cursor-pointer"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={handleMaximize}
          title={t(isMaximized && !isCompactPreview ? 'titlebar.restore' : 'titlebar.maximize')}
          aria-label={t(isMaximized && !isCompactPreview ? 'titlebar.restore' : 'titlebar.maximize')}
          className="w-11 h-full inline-flex items-center justify-center text-[var(--wb-text-secondary)] hover:bg-[var(--wb-surface-hover)] hover:text-[var(--wb-text)] transition-colors cursor-pointer"
        >
          {isMaximized && !isCompactPreview ? (
            <Copy className="w-3 h-3" />
          ) : (
            <Square className="w-3 h-3" />
          )}
        </button>
        <button
          type="button"
          onClick={handleClose}
          title={t('titlebar.close')}
          aria-label={t('titlebar.close')}
          className="w-11 h-full inline-flex items-center justify-center text-[var(--wb-text-secondary)] hover:bg-red-600 hover:text-white transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </header>
  );
}
