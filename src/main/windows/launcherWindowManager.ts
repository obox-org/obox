import fs from 'node:fs';
import path from 'node:path';
import type { ElectronBrowserWindow, ElectronModule, ElectronNativeImage } from '../types';

const LAUNCHER_WIDTH = 600;
const LAUNCHER_INITIAL_HEIGHT = 56;
const LAUNCHER_MIN_HEIGHT = 44;
const LAUNCHER_MAX_HEIGHT = 480;

interface SavedPosition {
  x: number;
  y: number;
}

/**
 * Manages the frameless, background-free Quick Launcher search box window.
 * - Strictly sizes the BrowserWindow to the exact pixel bounds of visible content
 *   so zero extra/transparent area is ever occupied on desktop.
 * - Remembers the user's dragged (x, y) position across hide/show and app restarts.
 */
export function createLauncherWindowManager(deps: {
  app: ElectronModule['app'];
  BrowserWindow: ElectronModule['BrowserWindow'];
  screen: ElectronModule['screen'];
  preloadPath: string;
  rendererHtmlPath: string;
  appIcon?: ElectronNativeImage | string | null;
  onMemoryReclaimHint?: () => void;
}) {
  let launcherWindow: ElectronBrowserWindow | null = null;
  let readyLoaded = false;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  const cancelIdleRelease = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null;
  };
  let lastAppliedHeight = LAUNCHER_INITIAL_HEIGHT;
  let saveTimer: ReturnType<typeof setTimeout> | null = null;

  const getPositionFilePath = () => path.join(deps.app.getPath('userData'), 'launcher-position.json');

  const loadSavedPosition = (): SavedPosition | null => {
    try {
      const filePath = getPositionFilePath();
      if (!fs.existsSync(filePath)) return null;
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Partial<SavedPosition>;
      if (typeof parsed.x === 'number' && Number.isFinite(parsed.x) && typeof parsed.y === 'number' && Number.isFinite(parsed.y)) {
        return { x: Math.round(parsed.x), y: Math.round(parsed.y) };
      }
      return null;
    } catch {
      return null;
    }
  };

  let savedPosition: SavedPosition | null = loadSavedPosition();

  const writePositionSync = (pos: SavedPosition) => {
    try {
      const filePath = getPositionFilePath();
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, JSON.stringify(pos, null, 2), 'utf-8');
    } catch {
      // Ignore disk write failure on read-only userData
    }
  };

  const persistSavedPosition = (pos: SavedPosition, immediate = false) => {
    savedPosition = pos;
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (immediate) {
      writePositionSync(pos);
      return;
    }
    saveTimer = setTimeout(() => {
      saveTimer = null;
      writePositionSync(pos);
    }, 120);
  };

  const computeTopCenterPosition = (): SavedPosition => {
    const workArea = deps.screen.getPrimaryDisplay().workArea;
    const x = Math.round(workArea.x + (workArea.width - LAUNCHER_WIDTH) / 2);
    const y = Math.round(workArea.y + Math.min(140, Math.max(48, workArea.height * 0.16)));
    return { x, y };
  };

  const isPositionVisibleOnAnyDisplay = (pos: SavedPosition): boolean => {
    const displays =
      typeof deps.screen.getAllDisplays === 'function'
        ? deps.screen.getAllDisplays()
        : [deps.screen.getPrimaryDisplay()];
    return displays.some(({ workArea }) => {
      const visibleX = pos.x + LAUNCHER_WIDTH > workArea.x + 60 && pos.x < workArea.x + workArea.width - 60;
      const visibleY = pos.y + LAUNCHER_INITIAL_HEIGHT > workArea.y + 20 && pos.y < workArea.y + workArea.height - 20;
      return visibleX && visibleY;
    });
  };

  const resolvePosition = (): SavedPosition => {
    if (savedPosition && isPositionVisibleOnAnyDisplay(savedPosition)) {
      return savedPosition;
    }
    return computeTopCenterPosition();
  };

  const captureCurrentPosition = (win: ElectronBrowserWindow, immediate = false) => {
    if (win.isDestroyed()) return;
    const bounds = win.getBounds();
    if (Number.isFinite(bounds.x) && Number.isFinite(bounds.y)) {
      persistSavedPosition({ x: Math.round(bounds.x), y: Math.round(bounds.y) }, immediate);
    }
  };

  const applyExactHeight = (win: ElectronBrowserWindow, rawHeight: number) => {
    const clamped = Math.max(
      LAUNCHER_MIN_HEIGHT,
      Math.min(LAUNCHER_MAX_HEIGHT, Math.ceil(rawHeight)),
    );
    const currentBounds = win.getBounds();
    if (clamped === lastAppliedHeight && currentBounds.height === clamped && currentBounds.width === LAUNCHER_WIDTH) {
      return;
    }
    lastAppliedHeight = clamped;

    const { x, y } = currentBounds;
    // IMPORTANT: Never toggle `setResizable(true/false)` on a `transparent: true` window on Windows!
    // Toggling `setResizable` re-adds `WS_THICKFRAME` and breaks per-pixel alpha transparency
    // (Electron #48421), causing opaque rectangular fills around CSS rounded corners.
    win.setMinimumSize?.(LAUNCHER_WIDTH, LAUNCHER_MIN_HEIGHT);
    win.setMaximumSize?.(LAUNCHER_WIDTH, LAUNCHER_MAX_HEIGHT);
    if (typeof win.setBounds === 'function') {
      win.setBounds({ x, y, width: LAUNCHER_WIDTH, height: clamped }, false);
    } else if (typeof win.setContentBounds === 'function') {
      win.setContentBounds({ x, y, width: LAUNCHER_WIDTH, height: clamped }, false);
    } else {
      win.setSize(LAUNCHER_WIDTH, clamped, false);
    }
  };

  const ensureCreated = async (): Promise<ElectronBrowserWindow> => {
    if (launcherWindow && !launcherWindow.isDestroyed()) {
      return launcherWindow;
    }

    const { x, y } = resolvePosition();
    launcherWindow = new deps.BrowserWindow({
      title: 'obox Quick Launcher',
      width: LAUNCHER_WIDTH,
      height: LAUNCHER_INITIAL_HEIGHT,
      minWidth: LAUNCHER_WIDTH,
      minHeight: LAUNCHER_MIN_HEIGHT,
      maxWidth: LAUNCHER_WIDTH,
      maxHeight: LAUNCHER_MAX_HEIGHT,
      x,
      y,
      frame: false,
      transparent: true,
      hasShadow: false,
      thickFrame: false,
      roundedCorners: false,
      backgroundColor: '#00000000',
      backgroundMaterial: 'none',
      resizable: false,
      movable: true,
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
    launcherWindow.setBackgroundColor?.('#00000000');
    lastAppliedHeight = LAUNCHER_INITIAL_HEIGHT;

    launcherWindow.on('moved', () => {
      if (launcherWindow) captureCurrentPosition(launcherWindow);
    });
    launcherWindow.on('move', () => {
      if (launcherWindow) captureCurrentPosition(launcherWindow);
    });
    launcherWindow.on('closed', () => {
      cancelIdleRelease();
      launcherWindow = null;
      readyLoaded = false;
    });

    const hash = 'launcher';
    if (!deps.app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
      await launcherWindow.loadURL(`${process.env['ELECTRON_RENDERER_URL']}#${hash}`);
    } else {
      await launcherWindow.loadFile(path.resolve(deps.rendererHtmlPath), { hash });
    }
    readyLoaded = true;
    return launcherWindow;
  };

  return {
    getWindow(): ElectronBrowserWindow | null {
      return launcherWindow && !launcherWindow.isDestroyed() ? launcherWindow : null;
    },

    async show(): Promise<void> {
      cancelIdleRelease();
      const win = await ensureCreated();
      const { x, y } = resolvePosition();
      win.setPosition(x, y, false);
      applyExactHeight(win, LAUNCHER_INITIAL_HEIGHT);
      win.setAlwaysOnTop(true, 'floating');
      win.show();
      win.focus();
      if (readyLoaded) {
        win.webContents.send('launcher:shown');
      }
    },

    hide(): void {
      if (launcherWindow && !launcherWindow.isDestroyed()) {
        captureCurrentPosition(launcherWindow, true);
        if (launcherWindow.isVisible()) {
          launcherWindow.hide();
        }
        deps.onMemoryReclaimHint?.();
        // Keep rapid toggles responsive, but release the hidden renderer quickly after idle.
        cancelIdleRelease();
        const hidden = launcherWindow;
        idleTimer = setTimeout(() => {
          idleTimer = null;
          if (launcherWindow === hidden && !hidden.isDestroyed() && !hidden.isVisible()) {
            hidden.destroy();
            deps.onMemoryReclaimHint?.();
          }
        }, 20_000);
      }
    },

    resize(height: number): void {
      if (!launcherWindow || launcherWindow.isDestroyed()) return;
      if (!Number.isFinite(height) || height <= 0) return;
      applyExactHeight(launcherWindow, height);
    },

    destroy(): void {
      cancelIdleRelease();
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      if (launcherWindow && !launcherWindow.isDestroyed()) {
        captureCurrentPosition(launcherWindow, true);
        launcherWindow.destroy();
      }
      launcherWindow = null;
    },
  };
}
