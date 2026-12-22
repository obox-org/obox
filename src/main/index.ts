/**
 * obox — Electron Main Process Entry (electron-vite: src/main/index.ts)
 * Supports both:
 *   1. Main workbench process (single-instance lock + tray + quick launcher)
 *   2. Standalone floating window processes (`--obox-floating-window`), each running
 *      as an independent OS process with its own top-level OS window and Chromium userData session.
 */

import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveAppIcons, type ResolvedAppIcons } from './assets/iconResolver';
import { createExtensionSqliteManager } from './db/sqliteManager';
import { createNativeExtensionManager } from './extensions/nativeExtManager';
import {
  resolveSystemExtensionsDir,
  scanExtensionsDirectoryOnDiskAsync,
} from './extensions/scanner';
import { registerAllIpcHandlers, type ExtensionScanBundle } from './ipc/registerIpc';
import { disposePythonRuntime } from './python/pyRuntime';
import { createTrayManager } from './tray/trayManager';
import type { ElectronBrowserWindow, ElectronModule, WindowPreferences } from './types';
import {
  createChildWindowManager,
  isSafeExternalUrl,
  parseFloatingWindowArgv,
  type StandaloneFloatingWindowPayload,
} from './windows/childWindowManager';
import { createLauncherWindowManager } from './windows/launcherWindowManager';

export { scanExtensionsDirectoryOnDisk } from './extensions/scanner';
export type { RawScannedExtensionEntry } from './types';

const nodeRequire = createRequire(import.meta.url);
const currentDir = path.dirname(fileURLToPath(import.meta.url));

const DEFAULT_WINDOW_PREFERENCES: WindowPreferences = {
  closeAction: 'tray',
  quickLauncherEnabled: true,
};

function getWindowPreferencesPath(app: ElectronModule['app']): string {
  return path.join(app.getPath('userData'), 'window-preferences.json');
}

function loadWindowPreferences(app: ElectronModule['app']): WindowPreferences {
  try {
    const filePath = getWindowPreferencesPath(app);
    if (!fs.existsSync(filePath)) return { ...DEFAULT_WINDOW_PREFERENCES };
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Partial<WindowPreferences>;
    return {
      closeAction: parsed.closeAction === 'quit' ? 'quit' : 'tray',
      quickLauncherEnabled:
        typeof parsed.quickLauncherEnabled === 'boolean' ? parsed.quickLauncherEnabled : true,
    };
  } catch {
    return { ...DEFAULT_WINDOW_PREFERENCES };
  }
}

function saveWindowPreferences(app: ElectronModule['app'], prefs: WindowPreferences): void {
  try {
    const filePath = getWindowPreferencesPath(app);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(prefs, null, 2), 'utf-8');
  } catch {
    // Ignore disk write failure on read-only userData
  }
}

function resolvePreloadPath(): string {
  const candidates = [
    path.join(currentDir, '../preload/index.cjs'),
    path.join(currentDir, '../preload/index.js'),
    path.join(currentDir, '../preload/index.mjs'),
  ];
  return candidates.find((p) => fs.existsSync(p)) ?? candidates[0];
}

function sanitizeSessionSegment(value: string): string {
  const cleaned = value.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 64);
  return cleaned || `win-${Date.now()}`;
}

/**
 * Enforces strict V8 heap caps and disables Chromium memory-hungry background features
 * (spare renderer pre-spawn, BackForwardCache, HTTP cache, spellcheck dictionaries)
 * before Electron initializes Chromium.
 */
function applyLowMemorySwitches(app: ElectronModule['app'], isFloatingProcess: boolean): void {
  const cmd = app.commandLine;
  if (!cmd || typeof cmd.appendSwitch !== 'function') return;
  const maxOldSpaceMb = isFloatingProcess ? 96 : 160;
  cmd.appendSwitch('js-flags', `--max-old-space-size=${maxOldSpaceMb}`);
  cmd.appendSwitch('disk-cache-size', '8388608');
  cmd.appendSwitch('media-cache-size', '4194304');
  cmd.appendSwitch('disable-http-cache');
  cmd.appendSwitch('renderer-process-limit', isFloatingProcess ? '2' : '4');
  cmd.appendSwitch(
    'disable-features',
    'SpareRendererForSitePerProcess,BackForwardCache,Translate,OptimizationHints,MediaRouter',
  );
}

function createMainBrowserWindow(params: {
  app: ElectronModule['app'];
  BrowserWindow: ElectronModule['BrowserWindow'];
  preloadPath: string;
  rendererHtmlPath: string;
  icons: ResolvedAppIcons;
  isQuitting: () => boolean;
  onCloseRequested: () => Promise<void>;
}): ElectronBrowserWindow {
  const { app, BrowserWindow, preloadPath, rendererHtmlPath, icons } = params;
  const win = new BrowserWindow({
    title: 'obox',
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    frame: false,
    ...(process.platform === 'darwin' ? { titleBarStyle: 'hidden' } : {}),
    backgroundColor: '#121417',
    show: false,
    ...(icons.appIconImage || icons.appIconPath
      ? { icon: icons.appIconImage ?? icons.appIconPath }
      : {}),
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: true,
      enableWebSQL: false,
    },
  });

  const loadRenderer = () => {
    if (win.isDestroyed()) return;
    const p =
      !app.isPackaged && process.env['ELECTRON_RENDERER_URL']
        ? win.loadURL(process.env['ELECTRON_RENDERER_URL'])
        : win.loadFile(rendererHtmlPath);
    void p.catch((err) => {
      console.error('[obox:main] Failed to load main renderer:', err);
    });
  };

  let shown = false;
  const revealWindow = () => {
    if (shown || win.isDestroyed() || params.isQuitting()) return;
    shown = true;
    win.show();
  };

  if (typeof win.once === 'function') {
    win.once('ready-to-show', revealWindow);
  }
  const pendingTimers = new Set<ReturnType<typeof setTimeout>>();
  const scheduleTracked = (fn: () => void, delayMs: number) => {
    const id = setTimeout(() => {
      pendingTimers.delete(id);
      fn();
    }, delayMs);
    pendingTimers.add(id);
  };
  // Safety fallback so window is always shown even if ready-to-show is delayed
  scheduleTracked(revealWindow, 1200);
  win.on('closed', () => {
    for (const id of pendingTimers) clearTimeout(id);
    pendingTimers.clear();
  });

  // Auto-recover from transient load errors or renderer crashes (prevents permanent black screen on restart)
  let loadRetryCount = 0;
  let crashRetryCount = 0;
  win.webContents.on?.('did-finish-load', () => {
    loadRetryCount = 0;
    revealWindow();
  });
  win.webContents.on?.('did-fail-load', (_event, errorCode) => {
    // Ignore benign ERR_ABORTED (-3)
    if (Number(errorCode) === -3 || params.isQuitting() || win.isDestroyed()) return;
    if (loadRetryCount < 3) {
      loadRetryCount += 1;
      scheduleTracked(loadRenderer, 400 * loadRetryCount);
    }
  });
  win.webContents.on?.('render-process-gone', (_event, rawDetails) => {
    const details = rawDetails as { reason?: string } | undefined;
    console.error('[obox:main] Main renderer process gone:', details?.reason ?? 'unknown');
    if (params.isQuitting() || win.isDestroyed()) return;
    if (details?.reason !== 'clean-exit' && crashRetryCount < 3) {
      crashRetryCount += 1;
      scheduleTracked(loadRenderer, 300 * crashRetryCount);
    }
  });

  loadRenderer();

  win.on('close', (rawEvent: unknown) => {
    if (params.isQuitting()) return;
    (rawEvent as { preventDefault?: () => void })?.preventDefault?.();
    void params.onCloseRequested();
  });
  win.on('maximize', () => win.webContents.send('window:maximize-changed', true));
  win.on('unmaximize', () => win.webContents.send('window:maximize-changed', false));

  return win;
}

interface DirectoryWatcherHandle {
  close: () => void;
}

function createDirectoryWatcher(dir: string, onChange: () => void): DirectoryWatcherHandle | null {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  try {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const watcher = fs.watch(dir, { recursive: false }, () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        onChange();
      }, 250);
    });
    return {
      close: () => {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        watcher.close();
      },
    };
  } catch {
    return null;
  }
}

async function scanAllExtensionDirs(
  systemDir: string,
  userDir: string,
): Promise<ExtensionScanBundle> {
  const sameDir = path.resolve(userDir) === path.resolve(systemDir);
  const [rawSystemEntries, userEntries] = await Promise.all([
    scanExtensionsDirectoryOnDiskAsync(systemDir, 'system'),
    sameDir ? Promise.resolve([]) : scanExtensionsDirectoryOnDiskAsync(userDir, 'user'),
  ]);
  // System directory must strictly yield system extensions (author === "obox");
  // user extensions (e.g. file-search) only load after being installed into ~/obox/extensions.
  const systemEntries = rawSystemEntries.filter((entry) => entry.origin === 'system');
  return {
    directory: systemDir,
    userDirectory: userDir,
    entries: [...systemEntries, ...userEntries],
  };
}

/**
 * Runs a completely independent OS process for a single detached floating window.
 * No single-instance lock, no duplicate tray icon, isolated Chromium session dir,
 * and full access to all obox IPC / SQLite / Rust / Python WebAgg APIs.
 */
async function bootstrapFloatingWindowProcess(
  electron: ElectronModule,
  floatingOpts: StandaloneFloatingWindowPayload,
): Promise<void> {
  const { app, BrowserWindow, dialog, ipcMain, shell, clipboard } = electron;

  applyLowMemorySwitches(app, true);

  // Give each independent floating process its own Chromium userData subdir to avoid profile locks
  if (typeof app.setPath === 'function') {
    try {
      const baseUserData = app.getPath('userData');
      const sessionDir = path.join(
        baseUserData,
        'floating-sessions',
        `${sanitizeSessionSegment(floatingOpts.windowId)}-${process.pid}`,
      );
      fs.mkdirSync(sessionDir, { recursive: true });
      app.setPath('userData', sessionDir);
    } catch {
      // Ignore if setPath fails
    }
  }

  if (process.platform === 'win32' && typeof app.setAppUserModelId === 'function') {
    app.setAppUserModelId('com.obox.desktop');
  }

  await app.whenReady();

  const systemExtensionsDir = resolveSystemExtensionsDir(app);
  let activeUserExtensionsDir = path.join(os.homedir(), 'obox', 'extensions');
  const nativeExtManager = createNativeExtensionManager({
    app,
    systemExtensionsDir,
    getUserExtensionsDir: () => activeUserExtensionsDir,
  });
  const sqliteManager = createExtensionSqliteManager({
    systemExtensionsDir,
    getUserExtensionsDir: () => activeUserExtensionsDir,
  });
  const preloadPath = resolvePreloadPath();
  const rendererHtmlPath = path.join(currentDir, '../renderer/index.html');
  const icons = resolveAppIcons(electron);

  let floatingWin: ElectronBrowserWindow | null = null;
  const childManager = createChildWindowManager({
    app,
    BrowserWindow,
    preloadPath,
    rendererHtmlPath,
    getMainWindow: () => floatingWin,
  });

  const collectAllExtensions = () =>
    scanAllExtensionDirs(systemExtensionsDir, activeUserExtensionsDir);

  const broadcastToAllWindows = (channel: string, payload?: unknown) => {
    const targets: Array<ElectronBrowserWindow | null | undefined> = [
      floatingWin,
      ...childManager.getWindows(),
    ];
    for (const win of targets) {
      if (win && !win.isDestroyed()) {
        try {
          win.webContents.send(channel, payload);
        } catch {
          // Ignore send error on closing window
        }
      }
    }
    childManager.broadcastToFloatingProcesses(channel, payload);
  };

  const cleanupAndQuit = () => {
    childManager.destroyAll();
    sqliteManager.dispose();
    nativeExtManager.dispose();
    disposePythonRuntime();
    app.quit();
  };

  registerAllIpcHandlers({
    app,
    ipcMain,
    dialog,
    shell,
    clipboard,
    getMainWindow: () => floatingWin,
    broadcastToAllWindows,
    childManager,
    onHandleMainWindowClose: async () => {
      if (floatingWin && !floatingWin.isDestroyed()) {
        floatingWin.close();
      } else {
        cleanupAndQuit();
      }
    },
    onEnterLauncherMode: async () => {},
    onHideLauncher: () => {},
    onShowMainWindow: () => {
      if (floatingWin && !floatingWin.isDestroyed()) {
        floatingWin.show();
        floatingWin.focus();
      }
    },
    onResizeLauncher: () => {},
    onUpdateWindowPreferences: () => {},
    onQuitApp: cleanupAndQuit,
    systemExtensionsDir,
    getUserExtensionsDir: () => activeUserExtensionsDir,
    setUserExtensionsDir: (dir: string) => {
      activeUserExtensionsDir = dir;
    },
    collectAllExtensions,
    nativeExtManager,
    sqliteManager,
  });

  floatingWin = new BrowserWindow({
    title: floatingOpts.title || 'obox',
    width: floatingOpts.width ?? 860,
    height: floatingOpts.height ?? 600,
    minWidth: floatingOpts.minWidth ?? 400,
    minHeight: floatingOpts.minHeight ?? 280,
    ...(typeof floatingOpts.x === 'number' ? { x: floatingOpts.x } : {}),
    ...(typeof floatingOpts.y === 'number' ? { y: floatingOpts.y } : {}),
    resizable: floatingOpts.resizable ?? true,
    alwaysOnTop: Boolean(floatingOpts.alwaysOnTop),
    frame: floatingOpts.frame ?? false,
    ...(process.platform === 'darwin' && !(floatingOpts.frame ?? false)
      ? { titleBarStyle: 'hidden' }
      : {}),
    backgroundColor: '#121417',
    show: true,
    ...(icons.appIconImage || icons.appIconPath
      ? { icon: icons.appIconImage ?? icons.appIconPath }
      : {}),
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: true,
      enableWebSQL: false,
    },
  });

  floatingWin.on('maximize', () => floatingWin?.webContents.send('window:maximize-changed', true));
  floatingWin.on('unmaximize', () =>
    floatingWin?.webContents.send('window:maximize-changed', false),
  );
  floatingWin.on('closed', () => {
    floatingWin = null;
    cleanupAndQuit();
  });

  if (floatingOpts.url && isSafeExternalUrl(floatingOpts.url)) {
    await floatingWin.loadURL(floatingOpts.url);
  } else if (floatingOpts.html) {
    const encoded = Buffer.from(floatingOpts.html, 'utf-8').toString('base64');
    await floatingWin.loadURL(`data:text/html;charset=utf-8;base64,${encoded}`);
  } else {
    const qs = new URLSearchParams({
      windowId: floatingOpts.windowId,
      standaloneProcess: '1',
    });
    if (floatingOpts.appId) qs.set('appId', floatingOpts.appId);
    if (floatingOpts.title) qs.set('title', floatingOpts.title);
    if (floatingOpts.themeId) qs.set('theme', floatingOpts.themeId);
    if (floatingOpts.locale) qs.set('locale', floatingOpts.locale);
    if (typeof floatingOpts.fontSize === 'number') {
      qs.set('fontSize', String(floatingOpts.fontSize));
    }
    const hash = `window?${qs.toString()}`;
    if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
      await floatingWin.loadURL(`${process.env['ELECTRON_RENDERER_URL']}#${hash}`);
    } else {
      await floatingWin.loadFile(rendererHtmlPath, { hash });
    }
  }

  // Handle optional control messages from the spawning obox process (focus / close / update / broadcast)
  process.on('message', (rawMsg: unknown) => {
    if (!floatingWin || floatingWin.isDestroyed() || !rawMsg || typeof rawMsg !== 'object') return;
    const msg = rawMsg as {
      type?: string;
      payload?: {
        title?: string;
        alwaysOnTop?: boolean;
        action?: 'minimize' | 'maximize' | 'unmaximize';
      };
      message?: unknown;
      channel?: string;
    };
    if (msg.type === 'focus') {
      if (!floatingWin.isVisible()) floatingWin.show();
      floatingWin.focus();
    } else if (msg.type === 'close') {
      floatingWin.close();
    } else if (msg.type === 'update' && msg.payload) {
      if (typeof msg.payload.title === 'string') floatingWin.setTitle(msg.payload.title);
      if (typeof msg.payload.alwaysOnTop === 'boolean') {
        floatingWin.setAlwaysOnTop(msg.payload.alwaysOnTop);
      }
      if (msg.payload.action === 'minimize') floatingWin.minimize();
      if (msg.payload.action === 'maximize') floatingWin.maximize();
      if (msg.payload.action === 'unmaximize') floatingWin.unmaximize();
    } else if (msg.type === 'message') {
      floatingWin.webContents.send('window:child-message', msg.message);
    } else if (msg.type === 'broadcast' && typeof msg.channel === 'string') {
      floatingWin.webContents.send(msg.channel, msg.payload);
    }
  });

  // Stay alive independently even if the spawning main obox process exits
  process.on('disconnect', () => {});

  app.on('before-quit', () => {
    sqliteManager.dispose();
    nativeExtManager.dispose();
    disposePythonRuntime();
  });
  app.on('window-all-closed', () => {
    app.quit();
  });
}

export async function bootstrapOboxMain(): Promise<void> {
  const electron = nodeRequire('electron') as ElectronModule;
  const { app, BrowserWindow, Tray, Menu, screen, dialog, ipcMain, shell, clipboard } = electron;

  // Standalone independent floating window process mode (`--obox-floating-window`)
  const floatingOpts = parseFloatingWindowArgv(process.argv);
  if (floatingOpts) {
    await bootstrapFloatingWindowProcess(electron, floatingOpts);
    return;
  }

  applyLowMemorySwitches(app, false);

  if (typeof app.requestSingleInstanceLock === 'function' && !app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }

  if (process.platform === 'win32' && typeof app.setAppUserModelId === 'function') {
    app.setAppUserModelId('com.obox.desktop');
  }

  let mainWindow: ElectronBrowserWindow | null = null;
  let isQuitting = false;
  let activeWatcher: DirectoryWatcherHandle | null = null;

  await app.whenReady();

  let windowPreferences = loadWindowPreferences(app);
  const systemExtensionsDir = resolveSystemExtensionsDir(app);
  let activeUserExtensionsDir = path.join(os.homedir(), 'obox', 'extensions');
  const nativeExtManager = createNativeExtensionManager({
    app,
    systemExtensionsDir,
    getUserExtensionsDir: () => activeUserExtensionsDir,
  });
  const sqliteManager = createExtensionSqliteManager({
    systemExtensionsDir,
    getUserExtensionsDir: () => activeUserExtensionsDir,
  });
  const preloadPath = resolvePreloadPath();
  const rendererHtmlPath = path.join(currentDir, '../renderer/index.html');
  const icons = resolveAppIcons(electron);

  const collectAllExtensions = () =>
    scanAllExtensionDirs(systemExtensionsDir, activeUserExtensionsDir);

  const launcherManager = createLauncherWindowManager({
    app,
    BrowserWindow,
    screen,
    preloadPath,
    rendererHtmlPath,
    appIcon: icons.appIconImage ?? icons.appIconPath,
  });

  const childManager = createChildWindowManager({
    app,
    BrowserWindow,
    preloadPath,
    rendererHtmlPath,
    getMainWindow: () => mainWindow,
  });

  const broadcastToAllWindows = (channel: string, payload?: unknown) => {
    const targets: Array<ElectronBrowserWindow | null | undefined> = [
      mainWindow,
      launcherManager.getWindow(),
      ...childManager.getWindows(),
    ];
    for (const win of targets) {
      if (win && !win.isDestroyed()) {
        try {
          win.webContents.send(channel, payload);
        } catch {
          // Ignore send error on closing window
        }
      }
    }
    childManager.broadcastToFloatingProcesses(channel, payload);
  };

  const watchExtensionsDir = (dir: string) => {
    activeWatcher?.close();
    activeWatcher = createDirectoryWatcher(dir, () => {
      void collectAllExtensions().then((payload) => {
        broadcastToAllWindows('extensions:changed', payload);
      });
    });
  };

  let cleanedUp = false;
  const cleanupResources = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    childManager.destroyAll();
    sqliteManager.dispose();
    nativeExtManager.dispose();
    disposePythonRuntime();
    launcherManager.destroy();
    trayManager.destroy();
    activeWatcher?.close();
    activeWatcher = null;
  };

  const quitApp = () => {
    if (isQuitting) return;
    isQuitting = true;
    cleanupResources();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.destroy();
      mainWindow = null;
    }
    app.quit();
    // Guarantee clean exit so no lingering handle keeps single-instance lock alive across fast restarts
    if (typeof app.exit === 'function') {
      const forceExitTimer = setTimeout(() => {
        app.exit?.(0);
      }, 1500);
      if (typeof (forceExitTimer as { unref?: () => void }).unref === 'function') {
        (forceExitTimer as { unref: () => void }).unref();
      }
    }
  };

  const enterLauncherMode = async () => {
    if (!windowPreferences.quickLauncherEnabled) {
      launcherManager.hide();
      return;
    }
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) mainWindow.hide();
    await launcherManager.show();
  };

  const handleMainWindowClose = async () => {
    if (windowPreferences.closeAction === 'quit') {
      quitApp();
      return;
    }
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
      mainWindow.hide();
    }
    if (windowPreferences.quickLauncherEnabled) {
      await launcherManager.show();
    } else {
      launcherManager.hide();
    }
  };

  const openMainWindow = () => {
    mainWindow = createMainBrowserWindow({
      app,
      BrowserWindow,
      preloadPath,
      rendererHtmlPath,
      icons,
      isQuitting: () => isQuitting,
      onCloseRequested: handleMainWindowClose,
    });
    watchExtensionsDir(activeUserExtensionsDir);
  };

  const showMainWindow = () => {
    if (isQuitting) return;
    launcherManager.hide();
    if (!mainWindow || mainWindow.isDestroyed()) {
      openMainWindow();
      return;
    }
    if (mainWindow.isMinimized?.()) {
      mainWindow.restore?.();
    }
    if (mainWindow.webContents.isCrashed?.()) {
      if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
        void mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL']);
      } else {
        void mainWindow.loadFile(rendererHtmlPath);
      }
    }
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
  };

  const trayManager = createTrayManager({
    Tray,
    Menu,
    trayIcon: icons.trayIconImage ?? icons.trayIconPath,
    quickLauncherEnabled: windowPreferences.quickLauncherEnabled,
    onOpenMainWindow: showMainWindow,
    onShowLauncher: () => void enterLauncherMode(),
    onQuitApp: quitApp,
  });

  const updateWindowPreferences = (patch: Partial<WindowPreferences>) => {
    windowPreferences = {
      closeAction: patch.closeAction ?? windowPreferences.closeAction,
      quickLauncherEnabled:
        typeof patch.quickLauncherEnabled === 'boolean'
          ? patch.quickLauncherEnabled
          : windowPreferences.quickLauncherEnabled,
    };
    saveWindowPreferences(app, windowPreferences);
    trayManager.setQuickLauncherEnabled(windowPreferences.quickLauncherEnabled);
    if (!windowPreferences.quickLauncherEnabled) {
      launcherManager.hide();
    }
  };

  registerAllIpcHandlers({
    app,
    ipcMain,
    dialog,
    shell,
    clipboard,
    getMainWindow: () => mainWindow,
    broadcastToAllWindows,
    childManager,
    onHandleMainWindowClose: handleMainWindowClose,
    onEnterLauncherMode: enterLauncherMode,
    onHideLauncher: () => launcherManager.hide(),
    onShowMainWindow: showMainWindow,
    onResizeLauncher: (height) => launcherManager.resize(height),
    onUpdateWindowPreferences: updateWindowPreferences,
    onQuitApp: quitApp,
    systemExtensionsDir,
    getUserExtensionsDir: () => activeUserExtensionsDir,
    setUserExtensionsDir: (dir: string) => {
      activeUserExtensionsDir = dir;
      watchExtensionsDir(dir);
    },
    collectAllExtensions,
    nativeExtManager,
    sqliteManager,
  });

  if (process.platform === 'darwin' && icons.appIconImage && app.dock) {
    app.dock.setIcon(icons.appIconImage);
  }
  try {
    trayManager.init();
  } catch (err) {
    console.error('[obox:tray] Failed to initialize system tray:', err);
  }
  openMainWindow();

  app.on('second-instance', () => {
    if (!isQuitting) {
      showMainWindow();
    }
  });
  app.on('activate', () => {
    if (!isQuitting) {
      showMainWindow();
    }
  });
  app.on('child-process-gone', (_event, rawDetails) => {
    const details = rawDetails as { type?: string; reason?: string } | undefined;
    if (details?.type === 'GPU' && !isQuitting && mainWindow && !mainWindow.isDestroyed()) {
      console.warn('[obox:main] Chromium GPU process gone, refreshing main window surface:', details.reason);
      if (mainWindow.isVisible()) {
        mainWindow.webContents.reload?.();
      }
    }
  });
  app.on('before-quit', () => {
    isQuitting = true;
    cleanupResources();
  });
  app.on('window-all-closed', () => {
    if (isQuitting) {
      cleanupResources();
      app.quit();
    }
  });
}

if (typeof process !== 'undefined' && process.versions?.electron) {
  void bootstrapOboxMain().catch((err) => {
    console.error('[obox:main] Fatal startup error:', err);
  });
}
