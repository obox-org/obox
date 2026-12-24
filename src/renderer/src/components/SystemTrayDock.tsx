import { ChevronUp } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import type { TrayMenuItemIpcPayload } from '../../../preload/index.d';
import { useWorkbench } from '../core/ExtensionHost';
import { OboxBrandIcon } from './OboxBrandIcon';
import { TrayMenuCard } from './TrayContextMenuWindow';

/**
 * Simulated desktop System Tray dock for non-Electron web preview, mirroring the native
 * Electron OS Tray icon & custom-drawn `#tray-menu` when the user closes the main window.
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
  const { t, notify, oboxApi, registeredTrayMenuItems, electronBridge } = useWorkbench();
  const [menuOpen, setMenuOpen] = useState(false);

  const items = useMemo<TrayMenuItemIpcPayload[]>(() => {
    const list: TrayMenuItemIpcPayload[] = [
      {
        id: '__builtin__.openMain',
        label: t('tray.openMain'),
        builtInAction: 'open-main',
      },
    ];
    if (showQuickLauncherAction) {
      list.push({
        id: '__builtin__.showLauncher',
        label: t('tray.quickLauncher'),
        builtInAction: 'show-launcher',
      });
    }

    if (registeredTrayMenuItems.length > 0) {
      registeredTrayMenuItems.forEach((extItem, idx) => {
        list.push({
          ...extItem,
          separatorBefore: idx === 0 ? true : extItem.separatorBefore,
        });
      });
    }

    list.push({
      id: '__builtin__.quit',
      label: t('tray.quit'),
      builtInAction: 'quit',
      danger: true,
      separatorBefore: true,
    });
    return list;
  }, [registeredTrayMenuItems, showQuickLauncherAction, t]);

  const handleSelect = useCallback(
    (item: TrayMenuItemIpcPayload) => {
      setMenuOpen(false);
      if (item.builtInAction === 'open-main') {
        onOpenMain();
        return;
      }
      if (item.builtInAction === 'show-launcher') {
        onFocusLauncher();
        return;
      }
      if (item.builtInAction === 'quit') {
        notify(t('tray.quitWebNotice'), 'info');
        return;
      }
      if (item.command) {
        onOpenMain();
        void oboxApi.commands
          .executeCommand(item.command, ...(item.args ?? []))
          .catch((err) => {
            notify(err instanceof Error ? err.message : String(err), 'error');
          });
      }
    },
    [notify, oboxApi.commands, onFocusLauncher, onOpenMain, t],
  );

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col items-end gap-2 select-none">
      {menuOpen && (
        <TrayMenuCard
          items={items}
          platform={electronBridge.platform}
          onSelect={handleSelect}
          onDismiss={() => setMenuOpen(false)}
        />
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
