import path from 'node:path';
import type {
  ElectronBrowserWindow,
  ElectronModule,
  ElectronNativeImage,
} from '../types';

export interface TrayMenuActionPayload {
  id: string;
  label: string;
  icon: string;
  shortcut?: string;
  command: string;
  args?: unknown[];
  danger?: boolean;
}

export interface TrayMenuItemPayload {
  id: string;
  extensionId?: string;
  label: string;
  icon?: string;
  shortcut?: string;
  command?: string;
  args?: unknown[];
  actions?: TrayMenuActionPayload[];
  order?: number;
  separatorBefore?: boolean;
  separatorAfter?: boolean;
  danger?: boolean;
  customHtml?: string;
  height?: number;
  builtInAction?: 'open-main' | 'show-launcher' | 'quit';
}

export interface TrayMenuResolvedThemePayload {
  themeId: string;
  themeType: 'dark' | 'light';
  glass: boolean;
  glassDynamic: boolean;
  glassAdaptive: boolean;
  glassTint: string;
  tokens: Record<string, string>;
}

export interface TrayMenuStatePayload {
  items: TrayMenuItemPayload[];
  locale: string;
  themeId: string;
  resolvedTheme?: TrayMenuResolvedThemePayload;
  fontSize?: number;
  fontFamily?: string;
}

const DEFAULT_MENU_WIDTH = 256;
const MIN_MENU_WIDTH = 210;
const MAX_MENU_WIDTH = 340;
const MIN_MENU_HEIGHT = 48;
const MAX_MENU_HEIGHT = 640;
const EDGE_GAP = 8;

/**
 * Manages the custom-drawn frameless transparent popup window (`#tray-menu`)
 * displayed when the user right-clicks the Electron system tray icon.
 *
 * - Strictly honors obox low-memory & transparency invariants:
 *   - Reuses a single lightweight window and destroys it after idle timeout.
 *   - Never toggles `setResizable()` at runtime (prevents Windows DWM opaque border artifacts).
 *   - Positions cleanly within the display `workArea` near the tray icon or cursor.
 */
export function createTrayMenuWindowManager(deps: {
  app: ElectronModule['app'];
  BrowserWindow: ElectronModule['BrowserWindow'];
  screen: ElectronModule['screen'];
  preloadPath: string;
  rendererHtmlPath: string;
  appIcon?: ElectronNativeImage | string | null;
  onMemoryReclaimHint?: () => void;
}) {
  let menuWindow: ElectronBrowserWindow | null = null;
  let readyLoaded = false;
  let idleDestroyTimer: ReturnType<typeof setTimeout> | null = null;
  let lastAnchor: { x: number; y: number } = { x: 0, y: 0 };
  let lastWidth = DEFAULT_MENU_WIDTH;
  let lastHeight = 160;
  let lastPayload: TrayMenuStatePayload = { items: [], locale: 'zh-CN', themeId: 'obsidian-slate' };

  const cancelIdleDestroy = () => {
    if (idleDestroyTimer) {
      clearTimeout(idleDestroyTimer);
      idleDestroyTimer = null;
    }
  };

  const scheduleIdleDestroy = () => {
    cancelIdleDestroy();
    const target = menuWindow;
    if (!target) return;
    idleDestroyTimer = setTimeout(() => {
      idleDestroyTimer = null;
      if (menuWindow === target && !target.isDestroyed() && !target.isVisible()) {
        target.destroy();
        deps.onMemoryReclaimHint?.();
      }
    }, 35_000);
  };

  const computePopupBounds = (anchor: { x: number; y: number }, width: number, height: number) => {
    const display =
      deps.screen.getDisplayNearestPoint?.(anchor) ?? deps.screen.getPrimaryDisplay();
    const work = display.workArea;
    const clampedW = Math.max(MIN_MENU_WIDTH, Math.min(MAX_MENU_WIDTH, Math.ceil(width)));
    const clampedH = Math.max(MIN_MENU_HEIGHT, Math.min(MAX_MENU_HEIGHT, Math.ceil(height)));

    // Prefer opening above the taskbar if anchor is in the lower half, or below if in top menu bar (macOS)
    const openUpward = anchor.y > work.y + work.height * 0.5;
    let x = Math.round(anchor.x - clampedW / 2);
    let y = openUpward ? Math.round(anchor.y - clampedH - EDGE_GAP) : Math.round(anchor.y + EDGE_GAP);

    if (x + clampedW > work.x + work.width - EDGE_GAP) {
      x = Math.round(work.x + work.width - clampedW - EDGE_GAP);
    }
    if (x < work.x + EDGE_GAP) {
      x = Math.round(work.x + EDGE_GAP);
    }
    if (y + clampedH > work.y + work.height - EDGE_GAP) {
      y = Math.round(work.y + work.height - clampedH - EDGE_GAP);
    }
    if (y < work.y + EDGE_GAP) {
      y = Math.round(work.y + EDGE_GAP);
    }

    return { x, y, width: clampedW, height: clampedH };
  };

  const applyBounds = (win: ElectronBrowserWindow, width: number, height: number) => {
    if (win.isDestroyed()) return;
    const bounds = computePopupBounds(lastAnchor, width, height);
    lastWidth = bounds.width;
    lastHeight = bounds.height;
    win.setMinimumSize?.(MIN_MENU_WIDTH, MIN_MENU_HEIGHT);
    win.setMaximumSize?.(MAX_MENU_WIDTH, MAX_MENU_HEIGHT);
    if (typeof win.setBounds === 'function') {
      win.setBounds(bounds, false);
    } else {
      win.setPosition(bounds.x, bounds.y, false);
      win.setSize(bounds.width, bounds.height, false);
    }
  };

  const hide = () => {
    if (menuWindow && !menuWindow.isDestroyed() && menuWindow.isVisible()) {
      menuWindow.hide();
      deps.onMemoryReclaimHint?.();
      scheduleIdleDestroy();
    }
  };

  const pushState = () => {
    if (!menuWindow || menuWindow.isDestroyed() || !readyLoaded) return;
    try {
      menuWindow.webContents.send('tray-menu:update', lastPayload);
    } catch {
      // Ignore send error while closing
    }
  };

  const ensureCreated = async (): Promise<ElectronBrowserWindow> => {
    if (menuWindow && !menuWindow.isDestroyed()) {
      return menuWindow;
    }

    const initialBounds = computePopupBounds(lastAnchor, lastWidth, lastHeight);
    menuWindow = new deps.BrowserWindow({
      title: 'obox Tray Menu',
      width: initialBounds.width,
      height: initialBounds.height,
      minWidth: MIN_MENU_WIDTH,
      minHeight: MIN_MENU_HEIGHT,
      maxWidth: MAX_MENU_WIDTH,
      maxHeight: MAX_MENU_HEIGHT,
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
    menuWindow.setBackgroundColor?.('#00000000');

    menuWindow.on('blur', () => {
      hide();
    });
    menuWindow.on('closed', () => {
      cancelIdleDestroy();
      menuWindow = null;
      readyLoaded = false;
    });
    menuWindow.webContents.on?.('did-finish-load', () => {
      readyLoaded = true;
      pushState();
    });

    const hash = 'tray-menu';
    if (!deps.app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
      await menuWindow.loadURL(`${process.env['ELECTRON_RENDERER_URL']}#${hash}`);
    } else {
      await menuWindow.loadFile(path.resolve(deps.rendererHtmlPath), { hash });
    }
    readyLoaded = true;
    return menuWindow;
  };

  const estimateHeight = (items: TrayMenuItemPayload[]): number => {
    let h = 16; // top/bottom container padding + border
    for (const item of items) {
      if (item.separatorBefore) h += 9;
      if (Array.isArray(item.actions) && item.actions.length > 0) {
        h += 62;
      } else {
        h += typeof item.height === 'number' && item.height >= 24 ? Math.min(96, item.height) : 34;
      }
      if (item.separatorAfter) h += 9;
    }
    return Math.max(MIN_MENU_HEIGHT, Math.min(MAX_MENU_HEIGHT, h));
  };

  return {
    getWindow(): ElectronBrowserWindow | null {
      return menuWindow && !menuWindow.isDestroyed() ? menuWindow : null;
    },

    getState(): TrayMenuStatePayload {
      return lastPayload;
    },

    updateState(payload: TrayMenuStatePayload): void {
      lastPayload = payload;
      pushState();
    },

    async toggleAt(anchor: { x: number; y: number }, payload: TrayMenuStatePayload): Promise<void> {
      cancelIdleDestroy();
      lastPayload = payload;
      lastAnchor = anchor;

      if (menuWindow && !menuWindow.isDestroyed() && menuWindow.isVisible()) {
        hide();
        return;
      }

      const estH = estimateHeight(payload.items);
      const win = await ensureCreated();
      applyBounds(win, DEFAULT_MENU_WIDTH, estH);
      pushState();
      win.setAlwaysOnTop(true, 'pop-up-menu');
      win.show();
      win.focus();
    },

    resize(width: number, height: number): void {
      if (!menuWindow || menuWindow.isDestroyed()) return;
      const w = Number.isFinite(width) && width > 0 ? width : lastWidth;
      const h = Number.isFinite(height) && height > 0 ? height : lastHeight;
      applyBounds(menuWindow, w, h);
    },

    hide,

    destroy(): void {
      cancelIdleDestroy();
      if (menuWindow && !menuWindow.isDestroyed()) {
        menuWindow.destroy();
      }
      menuWindow = null;
      readyLoaded = false;
    },
  };
}
