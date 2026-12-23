import path from 'node:path';
import type {
  DesktopNotificationActionEvent,
  DesktopNotificationItem,
  DesktopNotificationOptions,
  ElectronBrowserWindow,
  ElectronModule,
  ElectronNativeImage,
} from '../types';

const DEFAULT_WIDTH = 384;
const MIN_WIDTH = 280;
const MAX_WIDTH = 520;
const INITIAL_HEIGHT = 120;
const MIN_HEIGHT = 64;
const MAX_HEIGHT = 720;
const EDGE_MARGIN = 16;
const MAX_VISIBLE = 5;
const DEFAULT_DURATION_MS = 6000;

/**
 * Manages the frameless, transparent, non-focus-stealing bottom-right desktop
 * notification/reminder overlay window (`#notification` renderer route).
 *
 * - Supports both fixed structured notification cards and custom HTML UI cards.
 * - Anchors cleanly to the bottom-right corner of the primary display workArea.
 * - Never calls `setResizable()` on a transparent window (avoids Windows DWM opaque frame bug).
 */
export function createNotificationWindowManager(deps: {
  app: ElectronModule['app'];
  BrowserWindow: ElectronModule['BrowserWindow'];
  screen: ElectronModule['screen'];
  preloadPath: string;
  rendererHtmlPath: string;
  appIcon?: ElectronNativeImage | string | null;
  onDispatchAction: (event: DesktopNotificationActionEvent) => void;
  onMemoryReclaimHint?: () => void;
}) {
  let notifWindow: ElectronBrowserWindow | null = null;
  let readyLoaded = false;
  let idleDestroyTimer: ReturnType<typeof setTimeout> | null = null;
  let currentWidth = DEFAULT_WIDTH;
  let currentHeight = INITIAL_HEIGHT;
  let seq = 0;

  const items: DesktopNotificationItem[] = [];
  const autoCloseTimers = new Map<string, ReturnType<typeof setTimeout>>();

  const cancelIdleDestroy = () => {
    if (idleDestroyTimer) {
      clearTimeout(idleDestroyTimer);
      idleDestroyTimer = null;
    }
  };

  const clearItemTimer = (id: string) => {
    const timer = autoCloseTimers.get(id);
    if (timer) {
      clearTimeout(timer);
      autoCloseTimers.delete(id);
    }
  };

  const computeBottomRightBounds = (width: number, height: number) => {
    const workArea = deps.screen.getPrimaryDisplay().workArea;
    const clampedW = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.ceil(width)));
    const clampedH = Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, Math.ceil(height)));
    const x = Math.round(workArea.x + workArea.width - clampedW - EDGE_MARGIN);
    const y = Math.round(workArea.y + workArea.height - clampedH - EDGE_MARGIN);
    return { x, y, width: clampedW, height: clampedH };
  };

  const applyBounds = (win: ElectronBrowserWindow, width: number, height: number) => {
    if (win.isDestroyed()) return;
    const bounds = computeBottomRightBounds(width, height);
    currentWidth = bounds.width;
    currentHeight = bounds.height;
    win.setMinimumSize?.(MIN_WIDTH, MIN_HEIGHT);
    win.setMaximumSize?.(MAX_WIDTH, MAX_HEIGHT);
    if (typeof win.setBounds === 'function') {
      win.setBounds(bounds, false);
    } else if (typeof win.setContentBounds === 'function') {
      win.setContentBounds(bounds, false);
    } else {
      win.setPosition(bounds.x, bounds.y, false);
      win.setSize(bounds.width, bounds.height, false);
    }
  };

  const pushStateToWindow = () => {
    if (!notifWindow || notifWindow.isDestroyed() || !readyLoaded) return;
    try {
      notifWindow.webContents.send('notification:update', [...items]);
    } catch {
      // Ignore send error while closing
    }
  };

  const hideIfEmpty = () => {
    if (items.length > 0) return;
    if (notifWindow && !notifWindow.isDestroyed()) {
      if (notifWindow.isVisible()) {
        notifWindow.hide();
      }
      deps.onMemoryReclaimHint?.();
      cancelIdleDestroy();
      const target = notifWindow;
      idleDestroyTimer = setTimeout(() => {
        idleDestroyTimer = null;
        if (notifWindow === target && items.length === 0 && !target.isDestroyed() && !target.isVisible()) {
          target.destroy();
          deps.onMemoryReclaimHint?.();
        }
      }, 25_000);
    }
  };

  const ensureCreated = async (): Promise<ElectronBrowserWindow> => {
    if (notifWindow && !notifWindow.isDestroyed()) {
      return notifWindow;
    }

    const initialBounds = computeBottomRightBounds(currentWidth, currentHeight);
    notifWindow = new deps.BrowserWindow({
      title: 'obox Notifications',
      width: initialBounds.width,
      height: initialBounds.height,
      minWidth: MIN_WIDTH,
      minHeight: MIN_HEIGHT,
      maxWidth: MAX_WIDTH,
      maxHeight: MAX_HEIGHT,
      x: initialBounds.x,
      y: initialBounds.y,
      frame: false,
      transparent: true,
      hasShadow: false,
      thickFrame: false,
      roundedCorners: false,
      backgroundColor: '#00000000',
      backgroundMaterial: 'none',
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      show: false,
      ...(deps.appIcon ? { icon: deps.appIcon } : {}),
      webPreferences: {
        preload: deps.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        backgroundThrottling: true,
        enableWebSQL: false,
      },
    });
    notifWindow.setBackgroundColor?.('#00000000');

    notifWindow.on('closed', () => {
      cancelIdleDestroy();
      notifWindow = null;
      readyLoaded = false;
    });

    const hash = 'notification';
    if (!deps.app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
      await notifWindow.loadURL(`${process.env['ELECTRON_RENDERER_URL']}#${hash}`);
    } else {
      await notifWindow.loadFile(path.resolve(deps.rendererHtmlPath), { hash });
    }
    readyLoaded = true;
    return notifWindow;
  };

  const closeById = (id: string): boolean => {
    clearItemTimer(id);
    const idx = items.findIndex((item) => item.id === id);
    if (idx < 0) return false;
    items.splice(idx, 1);
    pushStateToWindow();
    hideIfEmpty();
    return true;
  };

  return {
    getWindow(): ElectronBrowserWindow | null {
      return notifWindow && !notifWindow.isDestroyed() ? notifWindow : null;
    },

    async show(options: DesktopNotificationOptions): Promise<{ ok: boolean; id: string }> {
      cancelIdleDestroy();
      const id =
        typeof options.id === 'string' && options.id.trim().length > 0
          ? options.id.trim()
          : `notif-${Date.now()}-${++seq}`;

      const item: DesktopNotificationItem = {
        ...options,
        id,
        tone: options.tone ?? 'info',
        createdAt: Date.now(),
      };

      const existingIdx = items.findIndex((entry) => entry.id === id);
      if (existingIdx >= 0) {
        clearItemTimer(id);
        items[existingIdx] = item;
      } else {
        items.push(item);
        while (items.length > MAX_VISIBLE) {
          const evicted = items.shift();
          if (evicted) clearItemTimer(evicted.id);
        }
      }

      const desiredWidth = Math.max(
        DEFAULT_WIDTH,
        ...items.map((n) => (typeof n.width === 'number' && Number.isFinite(n.width) ? n.width + 16 : DEFAULT_WIDTH)),
      );
      const estimatedHeight = Math.max(
        INITIAL_HEIGHT,
        items.reduce((acc, n) => acc + (typeof n.height === 'number' && n.height > 0 ? n.height + 16 : 116), 16),
      );

      const win = await ensureCreated();
      applyBounds(win, desiredWidth, estimatedHeight);
      pushStateToWindow();
      win.setAlwaysOnTop(true, 'screen-saver');
      if (!win.isVisible()) {
        if (typeof win.showInactive === 'function') {
          win.showInactive();
        } else {
          win.show();
        }
      }

      const sticky = Boolean(options.sticky);
      const durationMs =
        typeof options.durationMs === 'number' && Number.isFinite(options.durationMs)
          ? options.durationMs
          : DEFAULT_DURATION_MS;
      if (!sticky && durationMs > 0) {
        clearItemTimer(id);
        const timer = setTimeout(() => {
          autoCloseTimers.delete(id);
          closeById(id);
        }, Math.max(1200, Math.min(600_000, durationMs)));
        autoCloseTimers.set(id, timer);
      }

      return { ok: true, id };
    },

    close(id: string): boolean {
      return closeById(id);
    },

    resize(width: number, height: number): void {
      if (!notifWindow || notifWindow.isDestroyed()) return;
      const nextW = Number.isFinite(width) && width > 0 ? width : currentWidth;
      const nextH = Number.isFinite(height) && height > 0 ? height : currentHeight;
      applyBounds(notifWindow, nextW, nextH);
    },

    dispatchAction(event: DesktopNotificationActionEvent): void {
      deps.onDispatchAction(event);
    },

    destroy(): void {
      cancelIdleDestroy();
      for (const timer of autoCloseTimers.values()) {
        clearTimeout(timer);
      }
      autoCloseTimers.clear();
      items.length = 0;
      if (notifWindow && !notifWindow.isDestroyed()) {
        notifWindow.destroy();
      }
      notifWindow = null;
      readyLoaded = false;
    },
  };
}
