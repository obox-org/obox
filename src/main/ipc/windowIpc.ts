import { OBOX_PERMISSIONS } from '../system/permissionManager';
import type { ChildWindowOpenOptions, LauncherDispatchPayload, WindowCustomizationPatch } from '../types';
import { applyWindowCustomization } from '../windows/childWindowManager';
import { asRecord, type RegisterIpcDeps } from './types';

function registerMainWindowHandlers(deps: RegisterIpcDeps): void {
  const { ipcMain } = deps;
  const sendingChild = (event: unknown) => {
    const { sender } = asRecord<{ sender: unknown }>(event);
    return deps.childManager.getWindows().find((win) => win.webContents === sender);
  };
  const targetWindow = (event: unknown) => sendingChild(event) ?? deps.getMainWindow();

  ipcMain.handle('window:minimize', (event) => {
    targetWindow(event)?.minimize();
  });

  ipcMain.handle('window:toggle-maximize', (event) => {
    const win = targetWindow(event);
    if (!win) return false;
    if (win.isMaximized()) {
      win.unmaximize();
      return false;
    }
    win.maximize();
    return true;
  });

  ipcMain.handle('window:close', async (event) => {
    const child = sendingChild(event);
    if (child) return child.close();
    return deps.onHandleMainWindowClose();
  });
  ipcMain.handle('window:show-main', () => deps.onShowMainWindow());
  ipcMain.handle('window:show-launcher', async () => deps.onEnterLauncherMode());
  ipcMain.handle('window:hide-launcher', () => deps.onHideLauncher());
  ipcMain.handle('window:update-preferences', (_event, rawPrefs) => {
    const prefs = asRecord<{
      closeAction?: string;
      quickLauncherEnabled?: boolean;
      quickLauncherOpenOnClose?: boolean;
      hardwareAccelerationEnabled?: boolean;
      hardwareAccelerationExtensions?: unknown;
    }>(rawPrefs);
    deps.onUpdateWindowPreferences({
      ...(prefs.closeAction === 'quit' || prefs.closeAction === 'tray'
        ? { closeAction: prefs.closeAction }
        : {}),
      ...(typeof prefs.quickLauncherEnabled === 'boolean'
        ? { quickLauncherEnabled: prefs.quickLauncherEnabled }
        : {}),
      ...(typeof prefs.quickLauncherOpenOnClose === 'boolean'
        ? { quickLauncherOpenOnClose: prefs.quickLauncherOpenOnClose }
        : {}),
      ...(typeof prefs.hardwareAccelerationEnabled === 'boolean'
        ? { hardwareAccelerationEnabled: prefs.hardwareAccelerationEnabled }
        : {}),
      ...(Array.isArray(prefs.hardwareAccelerationExtensions)
        ? {
            hardwareAccelerationExtensions: prefs.hardwareAccelerationExtensions.filter(
              (item): item is string => typeof item === 'string' && item.trim().length > 0,
            ),
          }
        : {}),
    });
  });
  ipcMain.handle('app:quit', () => deps.onQuitApp());
  ipcMain.handle('app:restart', () => deps.onRestartApp());
  ipcMain.handle('protocol:consume-pending', () => deps.onConsumePendingProtocolUrls?.() ?? []);

  ipcMain.handle('window:resize-launcher', (_event, rawHeight) => {
    const height = Number(rawHeight);
    if (!Number.isNaN(height) && height > 0) {
      deps.onResizeLauncher(height);
    }
  });

  ipcMain.handle('launcher:dispatch-action', (_event, rawPayload) => {
    const payload = (rawPayload && typeof rawPayload === 'object'
      ? rawPayload
      : null) as LauncherDispatchPayload | null;
    if (!payload) return false;
    if (payload.restoreMain) deps.onShowMainWindow();
    deps.getMainWindow()?.webContents.send('launcher:action', payload);
    return true;
  });

  ipcMain.handle('window:toggle-pin', (event) => {
    const win = targetWindow(event);
    if (!win) return false;
    const next = !win.isAlwaysOnTop();
    win.setAlwaysOnTop(next);
    return next;
  });

  ipcMain.handle('window:get-state', (event) => {
    const win = targetWindow(event);
    return {
      isMaximized: win?.isMaximized() ?? false,
      isPinned: win?.isAlwaysOnTop() ?? false,
      platform: process.platform,
      hardwareAccelerationActive: Boolean(deps.isHardwareAccelerationActive?.()),
    };
  });

  ipcMain.handle('window:get-bounds', (event) => {
    const win = targetWindow(event);
    if (!win || win.isDestroyed()) return null;
    const b = win.getBounds();
    const center = { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) };
    const disp =
      deps.screen?.getDisplayNearestPoint?.(center) ?? deps.screen?.getPrimaryDisplay?.();
    const wa = disp?.workArea ?? disp?.bounds ?? { x: 0, y: 0, width: 1920, height: 1080 };
    return {
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      workArea: { x: wa.x, y: wa.y, width: wa.width, height: wa.height },
    };
  });

  ipcMain.handle('window:set-bounds', (event, rawBounds) => {
    const win = targetWindow(event);
    if (!win || win.isDestroyed()) return false;
    const input = asRecord<{ x?: unknown; y?: unknown; width?: unknown; height?: unknown }>(
      rawBounds,
    );
    const cur = win.getBounds();
    const x =
      typeof input.x === 'number' && Number.isFinite(input.x) ? Math.round(input.x) : cur.x;
    const y =
      typeof input.y === 'number' && Number.isFinite(input.y) ? Math.round(input.y) : cur.y;
    const hasWidth = typeof input.width === 'number' && Number.isFinite(input.width);
    const hasHeight = typeof input.height === 'number' && Number.isFinite(input.height);
    if (!hasWidth && !hasHeight) {
      win.setPosition(x, y, false);
      return true;
    }
    const width = hasWidth
      ? Math.max(48, Math.min(3840, Math.round(input.width as number)))
      : cur.width;
    const height = hasHeight
      ? Math.max(48, Math.min(2160, Math.round(input.height as number)))
      : cur.height;
    if (typeof win.setBounds === 'function') {
      win.setBounds({ x, y, width, height }, false);
    } else {
      win.setPosition(x, y, false);
      win.setSize(width, height, false);
    }
    return true;
  });

  ipcMain.handle('window:customize-current', async (event, rawPatch, rawExtensionId) => {
    const win = targetWindow(event);
    if (!win || win.isDestroyed()) return false;
    const patch = asRecord<WindowCustomizationPatch & { extensionId?: string }>(rawPatch);
    const extId =
      typeof rawExtensionId === 'string' && rawExtensionId.trim()
        ? rawExtensionId.trim()
        : typeof patch.extensionId === 'string' && patch.extensionId.trim()
          ? patch.extensionId.trim()
          : undefined;
    if (extId && deps.permissionManager) {
      await deps.permissionManager.enforcePermission(extId, OBOX_PERMISSIONS.WINDOW_CUSTOMIZE);
    }
    applyWindowCustomization(win, patch, (url) => {
      if (url && deps.nativeImage && url.startsWith('data:image/')) {
        try {
          const img = deps.nativeImage.createFromDataURL(url);
          return img && !img.isEmpty() ? img : undefined;
        } catch {
          return undefined;
        }
      }
      return undefined;
    });
    return true;
  });
}

function registerChildWindowHandlers(deps: RegisterIpcDeps): void {
  const { ipcMain, childManager } = deps;

  ipcMain.handle('window:open-child', async (_event, rawOptions) =>
    childManager.open(asRecord<ChildWindowOpenOptions>(rawOptions)),
  );
  ipcMain.handle('window:close-child', (_event, rawId) =>
    childManager.close(String(rawId || '')),
  );
  ipcMain.handle('window:focus-child', (_event, rawId) =>
    childManager.focus(String(rawId || '')),
  );
  ipcMain.handle('window:update-child', (_event, rawPayload) =>
    childManager.update(
      asRecord<
        WindowCustomizationPatch & {
          id?: string;
          action?: 'minimize' | 'maximize' | 'unmaximize';
        }
      >(rawPayload),
    ),
  );
  ipcMain.handle('window:post-message-child', (_event, rawPayload) => {
    const payload = asRecord<{ id?: string; message?: unknown }>(rawPayload);
    return childManager.postMessage(payload.id || '', payload.message);
  });
  const inProcessPendingCmds = new Map<
    string,
    { resolve: (value: unknown) => void; reject: (err: Error) => void; timer: ReturnType<typeof setTimeout> }
  >();
  let inProcessCmdSeq = 0;

  ipcMain.handle('window:list-children', () => childManager.list());
  if (!process.argv.includes('--obox-floating-window')) {
    ipcMain.handle('window:execute-host-command', (_event, rawPayload) => {
      const mainWin = deps.getMainWindow();
      if (!mainWin || mainWin.isDestroyed()) return Promise.resolve(null);
      const payload = asRecord<{ commandId?: string; arg?: unknown }>(rawPayload);
      const commandId = String(payload.commandId || '').trim();
      if (!commandId) return Promise.resolve(null);
      const requestId = `incmd-${Date.now()}-${++inProcessCmdSeq}`;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          inProcessPendingCmds.delete(requestId);
          resolve(null);
        }, 30000);
        inProcessPendingCmds.set(requestId, { resolve, reject, timer });
        mainWin.webContents.send('window:floating-exec-command', {
          windowId: '__inprocess__',
          requestId,
          commandId,
          arg: payload.arg,
        });
      });
    });
  }
  ipcMain.handle('window:floating-exec-command-reply', (_event, rawPayload) => {
    const payload = asRecord<{
      windowId?: string;
      requestId?: string;
      ok?: boolean;
      result?: unknown;
      error?: string;
    }>(rawPayload);
    if (!payload.windowId || !payload.requestId) return false;
    if (payload.windowId === '__inprocess__') {
      const entry = inProcessPendingCmds.get(String(payload.requestId));
      if (!entry) return false;
      clearTimeout(entry.timer);
      inProcessPendingCmds.delete(String(payload.requestId));
      if (payload.ok) entry.resolve(payload.result);
      else entry.reject(new Error(typeof payload.error === 'string' ? payload.error : 'Host command failed'));
      return true;
    }
    return childManager.replyFloatingCommand(String(payload.windowId), {
      requestId: String(payload.requestId),
      ok: Boolean(payload.ok),
      result: payload.result,
      error: typeof payload.error === 'string' ? payload.error : undefined,
    });
  });
}

function registerNotificationHandlers(deps: RegisterIpcDeps): void {
  const { ipcMain } = deps;
  ipcMain.handle('notification:show', async (_event, rawOptions) =>
    deps.onShowNotification(asRecord<Record<string, unknown>>(rawOptions)),
  );
  ipcMain.handle('notification:close', (_event, rawId) =>
    deps.onCloseNotification(String(rawId || '')),
  );
  ipcMain.handle('notification:resize', (_event, rawSize) => {
    const size = asRecord<{ width?: number; height?: number }>(rawSize);
    const width = Number(size.width);
    const height = Number(size.height);
    if (!Number.isNaN(width) && !Number.isNaN(height) && width > 0 && height > 0) {
      deps.onResizeNotificationWindow(width, height);
    }
  });
  ipcMain.handle('notification:dispatch-action', (_event, rawPayload) => {
    const payload = asRecord<{
      id?: string;
      actionId?: string;
      payload?: unknown;
      source?: string;
    }>(rawPayload);
    if (!payload.id || !payload.actionId) return false;
    deps.onDispatchNotificationAction({
      id: String(payload.id),
      actionId: String(payload.actionId),
      payload: payload.payload,
      source: typeof payload.source === 'string' ? payload.source : undefined,
    });
    return true;
  });
}

export function registerWindowIpcHandlers(deps: RegisterIpcDeps): void {
  registerMainWindowHandlers(deps);
  registerChildWindowHandlers(deps);
  registerNotificationHandlers(deps);
}
