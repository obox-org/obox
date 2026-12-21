import { AppWindow, ChevronUp, Power, Terminal } from 'lucide-react';
import { useState } from 'react';
import { useWorkbench } from '../core/ExtensionHost';
import { OboxBrandIcon } from './OboxBrandIcon';

/**
 * Simulated desktop System Tray dock for non-Electron web preview, mirroring the native
 * Electron OS Tray icon & menu when the user closes the main window to the Quick Launcher bar.
 */
export function SystemTrayDock({
  isMainVisible,
  showQuickLauncherAction = true,
  onOpenMain,
  onFocusLauncher,
}: {
  isMainVisible: boolean;
  showQuickLauncherAction?: boolean;
  onOpenMain: () => void;
  onFocusLauncher: () => void;
}) {
  const { t, notify } = useWorkbench();
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col items-end gap-2 select-none">
      {menuOpen && (
        <div className="w-52 rounded-lg border border-[var(--wb-border-strong)] bg-[var(--wb-surface-elevated)] shadow-2xl py-1 text-xs text-[var(--wb-text)]">
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              onOpenMain();
            }}
            className="w-full px-3 py-2 flex items-center gap-2.5 hover:bg-[var(--wb-surface-hover)] text-left cursor-pointer"
          >
            <AppWindow className="w-3.5 h-3.5 text-[var(--wb-accent)]" />
            <span>{t('tray.openMain')}</span>
          </button>
          {showQuickLauncherAction && (
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onFocusLauncher();
              }}
              className="w-full px-3 py-2 flex items-center gap-2.5 hover:bg-[var(--wb-surface-hover)] text-left cursor-pointer"
            >
              <Terminal className="w-3.5 h-3.5 text-[var(--wb-text-secondary)]" />
              <span>{t('tray.quickLauncher')}</span>
            </button>
          )}
          <div className="my-1 border-t border-[var(--wb-border)]" />
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              notify(t('tray.quitWebNotice'), 'info');
            }}
            className="w-full px-3 py-2 flex items-center gap-2.5 text-red-400 hover:bg-red-500/10 text-left cursor-pointer"
          >
            <Power className="w-3.5 h-3.5" />
            <span>{t('tray.quit')}</span>
          </button>
        </div>
      )}

      <div className="flex items-center rounded-lg border border-[var(--wb-border-strong)] bg-[var(--wb-titlebar)]/95 backdrop-blur-md shadow-xl overflow-hidden">
        <button
          type="button"
          onClick={onOpenMain}
          onContextMenu={(e) => {
            e.preventDefault();
            setMenuOpen((prev) => !prev);
          }}
          title={t('tray.tooltip')}
          className="px-2.5 py-1.5 flex items-center gap-2 hover:bg-[var(--wb-surface-hover)] transition-colors cursor-pointer"
        >
          <OboxBrandIcon className="w-4 h-4" />
          <span className="text-[11px] font-medium text-[var(--wb-text)]">obox</span>
          {!isMainVisible && (
            <span className="text-[10px] text-[var(--wb-text-muted)]">· {t('tray.minimized')}</span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-label="Tray Menu"
          className="px-1.5 py-1.5 border-l border-[var(--wb-border)] text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)] transition-colors cursor-pointer"
        >
          <ChevronUp className={`w-3.5 h-3.5 transition-transform ${menuOpen ? 'rotate-180' : ''}`} />
        </button>
      </div>
    </div>
  );
}
