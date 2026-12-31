import type { GlobalShortcutRegistration } from '../system/shortcutManager';
import type {
  TrayMenuItemPayload,
  TrayMenuResolvedThemePayload,
} from '../tray/trayMenuWindow';
import { asRecord, type RegisterIpcDeps } from './types';

export function registerShortcutsAndTrayIpcHandlers(deps: RegisterIpcDeps): void {
  const { ipcMain } = deps;

  ipcMain.handle('shortcuts:sync-global', (_event, rawRegistrations) => {
    const list = Array.isArray(rawRegistrations)
      ? (rawRegistrations as GlobalShortcutRegistration[])
      : [];
    return deps.onSyncGlobalShortcuts?.(list) ?? { registered: [], failed: {} };
  });

  ipcMain.handle('tray-menu:sync-items', (_event, rawItems) => {
    const items = Array.isArray(rawItems) ? (rawItems as TrayMenuItemPayload[]) : [];
    deps.onSyncTrayMenuItems?.(items);
    return true;
  });

  ipcMain.handle('tray-menu:sync-appearance', (_event, rawOpts) => {
    const opts = asRecord<{
      locale?: string;
      themeId?: string;
      resolvedTheme?: TrayMenuResolvedThemePayload;
      fontSize?: number;
      fontFamily?: string;
    }>(rawOpts);
    deps.onSyncTrayMenuAppearance?.(opts);
    return true;
  });

  ipcMain.handle('tray-menu:get-state', () => {
    return deps.onGetTrayMenuState?.() ?? { items: [], locale: 'zh-CN', themeId: 'obsidian-slate' };
  });

  ipcMain.handle('tray-menu:resize', (_event, rawBounds) => {
    const b = asRecord<{ width?: number; height?: number }>(rawBounds);
    if (typeof b.width === 'number' && typeof b.height === 'number') {
      deps.onResizeTrayMenu?.(b.width, b.height);
    }
    return true;
  });

  ipcMain.handle('tray-menu:trigger', (_event, rawId) => {
    return deps.onTriggerTrayMenuItem?.(String(rawId ?? '')) ?? false;
  });

  ipcMain.handle('tray-menu:hide', () => {
    deps.onHideTrayMenu?.();
    return true;
  });
}
