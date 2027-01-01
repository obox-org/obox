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
  installOixFileFromDiskAsync,
  peekOixExtensionIdFromFile,
} from './extensions/oixInstaller';
import {
  invalidateExtensionScanCache,
  resolveSystemExtensionsDir,
  scanExtensionsDirectoryOnDiskAsync,
} from './extensions/scanner';
import { registerAllIpcHandlers, type ExtensionScanBundle } from './ipc/registerIpc';
import { getOboxElectronFastAddon } from './native/oboxElectronFast';
import { getOboxNativeAddon } from './native/oboxNative';
import { disposePythonRuntime } from './python/pyRuntime';
import {
  disposeInternalHostBridge,
  getExtensionWebBaseUrl,
  startInternalHostBridge,
  updateInternalHostBridgeOptions,
} from './system/internalBridge';
import { createNodeExtensionSandbox } from './sandbox/nodeExtensionSandbox';
import { cleanupCompletedUpdateInstallers } from './system/appUpdater';
import { createExtensionFsGuard } from './system/fsGuard';
import { resolveOboxHomeDir } from './system/oboxHome';
import { createPermissionManager } from './system/permissionManager';
import { createGlobalShortcutManager } from './system/shortcutManager';
import {
  createWebServerManager,
  type WebServerCommandDispatchResult,
} from './system/webServer';
import { createTrayManager } from './tray/trayManager';
import type {
  DesktopNotificationOptions,
  ElectronBrowserWindow,
  ElectronModule,
  WindowCustomizationPatch,
  WindowPreferences,
} from './types';
import {
  applyWindowCustomization,
  createChildWindowManager,
  isSafeExternalUrl,
  parseFloatingWindowArgv,
  writeTempFloatingHtmlFile,
  type StandaloneFloatingWindowPayload,
} from './windows/childWindowManager';
import { createLauncherWindowManager } from './windows/launcherWindowManager';
import { createNotificationWindowManager } from './windows/notificationWindowManager';
import {
  createScreenOverlayManager,
  type RecordingIndicatorOptions,
  type ScreenRegionSelectionOptions,
  type ScreenRegionSelectionResult,
} from './windows/screenOverlayWindow';
import { extractOboxProtocolUrlFromArgv, parseOboxProtocolUrl } from '../shared/protocolUrl';

export { scanExtensionsDirectoryOnDisk } from './extensions/scanner';
export type { RawScannedExtensionEntry } from './types';

const nodeRequire = createRequire(import.meta.url);
const currentDir = path.dirname(fileURLToPath(import.meta.url));

const DEFAULT_WINDOW_PREFERENCES: WindowPreferences = {
  closeAction: 'tray',
  quickLauncherEnabled: true,
  quickLauncherOpenOnClose: false,
  hardwareAccelerationEnabled: false,
  hardwareAccelerationExtensions: [],
};

function sanitizeExtensionIdList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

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
      quickLauncherOpenOnClose:
        typeof parsed.quickLauncherOpenOnClose === 'boolean'
          ? parsed.quickLauncherOpenOnClose
          : false,
      hardwareAccelerationEnabled:
        typeof parsed.hardwareAccelerationEnabled === 'boolean'
          ? parsed.hardwareAccelerationEnabled
          : false,
      hardwareAccelerationExtensions: sanitizeExtensionIdList(parsed.hardwareAccelerationExtensions),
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
 * Enforces strict V8 heap caps, disables the GPU process by default (saving 250-500 MB RAM
 * since obox UI & extensions do not use WebGL/3D), disables OOPIF site-isolation processes
 * for micro-app iframes, and turns off memory-hungry Chromium background subsystems before
 * Chromium initializes.
 */
function applyLowMemorySwitches(
  app: ElectronModule['app'],
  isFloatingProcess: boolean,
  enableHardwareAcceleration: boolean,
): void {
  if (!enableHardwareAcceleration) {
    try {
      app.disableHardwareAcceleration?.();
    } catch {
      // Ignore if called in a test harness without GPU init
    }
  }
  const cmd = app.commandLine;
  if (!cmd || typeof cmd.appendSwitch !== 'function') return;
  const maxOldSpaceMb = isFloatingProcess ? 48 : 64;
  const maxSemiSpaceMb = isFloatingProcess ? 2 : 4;
  cmd.appendSwitch(
    'js-flags',
    `--max-old-space-size=${maxOldSpaceMb} --max-semi-space-size=${maxSemiSpaceMb} --optimize-for-size`,
  );
  cmd.appendSwitch('v8-cache-options', 'none');
  cmd.appendSwitch('disable-site-isolation-trials');
  cmd.appendSwitch('process-per-site');
  cmd.appendSwitch('renderer-process-limit', isFloatingProcess ? '1' : '2');
  cmd.appendSwitch('disk-cache-size', '1');
  cmd.appendSwitch('disable-http-cache');
  cmd.appendSwitch('autoplay-policy', 'no-user-gesture-required');
  if (!enableHardwareAcceleration) {
    cmd.appendSwitch('disable-gpu-shader-disk-cache');
    cmd.appendSwitch('disable-gpu-program-cache');
    cmd.appendSwitch('disable-webgl');
    cmd.appendSwitch('disable-webgl2');
    cmd.appendSwitch('disable-3d-apis');
  }
  if (process.platform === 'linux') {
    cmd.appendSwitch('disable-dev-shm-usage');
  }
  cmd.appendSwitch('disable-extensions');
  cmd.appendSwitch('disable-background-networking');
  cmd.appendSwitch('disable-component-update');
  cmd.appendSwitch('disable-default-apps');
  cmd.appendSwitch('disable-sync');
  cmd.appendSwitch('disable-domain-reliability');
  cmd.appendSwitch('disable-print-preview');
  cmd.appendSwitch('no-pings');
  cmd.appendSwitch('disable-breakpad');
  cmd.appendSwitch('disable-crash-reporter');
  cmd.appendSwitch(
    'disable-features',
    [
      'SitePerProcess',
      'IsolateOrigins',
      'OriginKeyedProcessesByDefault',
      'StrictOriginIsolation',
      'SpareRendererForSitePerProcess',
      'BackForwardCache',
      'Translate',
      'OptimizationHints',
      'MediaRouter',
      'AutofillServerCommunication',
      'PaintHolding',
    ].join(','),
  );
}

interface MemoryReclaimController {
  reclaimNow: (opts?: { aggressive?: boolean }) => void;
  schedule: (delayMs?: number, opts?: { aggressive?: boolean }) => void;
  startPeriodicSweep: () => void;
  dispose: () => void;
}

function createMemoryReclaimController(
  electron: ElectronModule,
  getMainWindow?: () => ElectronBrowserWindow | null,
): MemoryReclaimController {
  let pendingTimer: ReturnType<typeof setTimeout> | null = null;
  let periodicTimer: ReturnType<typeof setInterval> | null = null;
  let disposed = false;

  const isMainWindowForeground = (): boolean => {
    try {
      const mainWin = getMainWindow?.();
      return Boolean(mainWin && !mainWin.isDestroyed() && mainWin.isVisible());
    } catch {
      return false;
    }
  };

  const reclaimNow = (opts?: { aggressive?: boolean }) => {
    if (disposed) return;
    const foreground = isMainWindowForeground();
    // Never wipe V8 code caches or call EmptyWorkingSet on a visible foreground window:
    // on Windows, paging out the active renderer's working set & fonts causes multi-second stalls.
    const shouldTrimOsWorkingSet = Boolean(opts?.aggressive) || !foreground;

    try {
      const defaultSession = electron.session?.defaultSession;
      if (defaultSession?.clearCache) {
        void defaultSession.clearCache().catch(() => {});
      }
      if (shouldTrimOsWorkingSet && defaultSession?.clearCodeCaches) {
        void defaultSession.clearCodeCaches({}).catch(() => {});
      }
    } catch {
      // Ignore session cache errors during shutdown
    }
    try {
      const mainWin = getMainWindow?.();
      if (mainWin && !mainWin.isDestroyed() && !mainWin.isVisible()) {
        const wc = mainWin.webContents as { clearHistory?: () => void };
        if (typeof wc.clearHistory === 'function') {
          wc.clearHistory();
        }
      }
    } catch {
      // Ignore hidden webContents history trim failure
    }
    try {
      const maybeGc = (globalThis as { gc?: () => void }).gc;
      if (typeof maybeGc === 'function') {
        maybeGc();
      }
    } catch {
      // Ignore optional V8 gc trigger failure
    }
    if (shouldTrimOsWorkingSet) {
      try {
        const electronFast = getOboxElectronFastAddon();
        const addon = getOboxNativeAddon();
        const trimFn = electronFast?.trimProcessMemory ?? addon?.trimProcessMemory;
        if (trimFn) {
          const metrics = electron.app.getAppMetrics?.() ?? [];
          const pids = metrics
            .map((m) => m.pid)
            .filter((pid): pid is number => typeof pid === 'number' && pid > 0);
          trimFn(pids);
        }
      } catch {
        // Ignore native working-set trim failure
      }
    }
  };

  const schedule = (delayMs = 1500, opts?: { aggressive?: boolean }) => {
    if (disposed) return;
    if (pendingTimer) clearTimeout(pendingTimer);
    pendingTimer = setTimeout(() => {
      pendingTimer = null;
      reclaimNow(opts);
    }, delayMs);
    if (typeof (pendingTimer as { unref?: () => void }).unref === 'function') {
      (pendingTimer as { unref: () => void }).unref();
    }
  };

  const startPeriodicSweep = () => {
    if (disposed || periodicTimer) return;
    periodicTimer = setInterval(() => {
      reclaimNow();
    }, 60_000);
    if (typeof (periodicTimer as { unref?: () => void }).unref === 'function') {
      (periodicTimer as { unref: () => void }).unref();
    }
  };

  const dispose = () => {
    disposed = true;
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    if (periodicTimer) {
      clearInterval(periodicTimer);
      periodicTimer = null;
    }
  };

  return { reclaimNow, schedule, startPeriodicSweep, dispose };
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

function computeExtensionsDirSignature(dir: string): string {
  const electronFast = getOboxElectronFastAddon();
  if (electronFast?.computeExtensionsDirSignature) {
    try {
      return electronFast.computeExtensionsDirSignature(dir);
    } catch {
      // Fall through to obox-napi / JS
    }
  }
  const addon = getOboxNativeAddon();
  if (addon?.computeExtensionsDirSignature) {
    try {
      return addon.computeExtensionsDirSignature(dir);
    } catch {
      // Fall back to pure Node.js directory scan
    }
  }
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const parts: string[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const manifestPath = path.join(dir, entry.name, 'manifest.json');
      try {
        const st = fs.statSync(manifestPath);
        parts.push(`${entry.name}:${Math.trunc(st.mtimeMs)}:${st.size}`);
      } catch {
        parts.push(`${entry.name}:none`);
      }
    }
    parts.sort();
    return parts.join('|');
  } catch {
    return '';
  }
}

function createDirectoryWatcher(dir: string, onChange: () => void): DirectoryWatcherHandle | null {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  try {
    let lastSignature = computeExtensionsDirSignature(dir);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const watcher = fs.watch(dir, { recursive: false }, () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        const nextSignature = computeExtensionsDirSignature(dir);
        if (nextSignature === lastSignature) return;
        lastSignature = nextSignature;
        onChange();
      }, 350);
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
  const webBaseUrl = getExtensionWebBaseUrl();
  const attachBaseUrl = <
    T extends {
      origin: 'system' | 'user';
      folderName: string;
      entryFiles?: Record<string, string>;
    },
  >(
    entry: T,
  ) => {
    if (!webBaseUrl) return entry;
    // When served via loopback HTTP, keep only lightweight presence markers ('') for HTML entries
    // so multi-megabyte HTML bundles are never serialized over IPC or retained in renderer RAM.
    let compactedEntryFiles = entry.entryFiles;
    if (entry.entryFiles) {
      let hasHtml = false;
      for (const rel of Object.keys(entry.entryFiles)) {
        if (/\.html?$/i.test(rel)) {
          hasHtml = true;
          break;
        }
      }
      if (hasHtml) {
        const nextFiles: Record<string, string> = {};
        for (const [rel, content] of Object.entries(entry.entryFiles)) {
          nextFiles[rel] = /\.html?$/i.test(rel) ? '' : content;
        }
        compactedEntryFiles = nextFiles;
      }
    }
    return {
      ...entry,
      entryFiles: compactedEntryFiles,
      entryBaseUrl: `${webBaseUrl}/${entry.origin}/${encodeURIComponent(entry.folderName)}`,
    };
  };
  const systemEntries = rawSystemEntries
    .filter((entry) => entry.origin === 'system')
    .map(attachBaseUrl);
  const mappedUserEntries = userEntries.map(attachBaseUrl);
  return {
    directory: systemDir,
    userDirectory: userDir,
    webBaseUrl,
    entries: [...systemEntries, ...mappedUserEntries],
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

  const floatingHwAccel =
    process.env['OBOX_HARDWARE_ACCELERATION'] === '1' ||
    Boolean(floatingOpts.hardwareAcceleration);
  applyLowMemorySwitches(app, true, floatingHwAccel);

  // Resolve configured ~/obox home directory BEFORE changing userData to floating session subdir
  let activeOboxHomeDir = resolveOboxHomeDir(app);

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
  await startInternalHostBridge(app);

  const systemExtensionsDir = resolveSystemExtensionsDir(app);
  let activeUserExtensionsDir = path.join(activeOboxHomeDir, 'extensions');
  let floatingWin: ElectronBrowserWindow | null = null;
  let broadcastToAllWindowsRef: (channel: string, payload?: unknown) => void = () => {};
  const floatingPermissionManager = createPermissionManager({
    dialog,
    getMainWindow: () => floatingWin,
    getOboxHomeDir: () => activeOboxHomeDir,
    onPermissionsChanged: ({ extensionId, permission }) =>
      broadcastToAllWindowsRef('permissions:changed', { extensionId, permission }),
  });
  const nativeExtManager = createNativeExtensionManager({
    app,
    systemExtensionsDir,
    getUserExtensionsDir: () => activeUserExtensionsDir,
    getGrantedPermissions: (extId) => floatingPermissionManager.getGrantedPermissions(extId),
  });
  const sqliteManager = createExtensionSqliteManager({
    systemExtensionsDir,
    getUserExtensionsDir: () => activeUserExtensionsDir,
  });
  const preloadPath = resolvePreloadPath();
  const rendererHtmlPath = path.join(currentDir, '../renderer/index.html');
  const icons = resolveAppIcons(electron);

  const memoryReclaim = createMemoryReclaimController(electron);
  const childManager = createChildWindowManager({
    app,
    BrowserWindow,
    nativeImage: electron.nativeImage,
    defaultIcon: icons.appIconImage ?? icons.appIconPath ?? undefined,
    preloadPath,
    rendererHtmlPath,
    getMainWindow: () => floatingWin,
    isMainHardwareAccelerationEnabled: () => floatingHwAccel,
    onMemoryReclaimHint: () => memoryReclaim.schedule(1500),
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
  broadcastToAllWindowsRef = broadcastToAllWindows;

  const notificationManager = createNotificationWindowManager({
    app,
    BrowserWindow,
    screen: electron.screen,
    preloadPath,
    rendererHtmlPath,
    appIcon: icons.appIconImage ?? icons.appIconPath,
    onDispatchAction: (event) => broadcastToAllWindows('notification:action', event),
    onMemoryReclaimHint: () => memoryReclaim.schedule(1500),
  });

  const screenOverlayManager = createScreenOverlayManager({
    app,
    BrowserWindow,
    screen: electron.screen,
    globalShortcut: electron.globalShortcut,
    preloadPath,
    rendererHtmlPath,
  });

  const writeClipboardImageFromDataUrl = (rawDataUrl: string): boolean => {
    const raw = String(rawDataUrl ?? '').trim();
    if (!raw || !electron.nativeImage || typeof clipboard.writeImage !== 'function') {
      return false;
    }
    const dataUrl = raw.startsWith('data:') ? raw : `data:image/png;base64,${raw}`;
    const img = electron.nativeImage.createFromDataURL(dataUrl);
    if (!img || img.isEmpty()) return false;
    clipboard.writeImage(img);
    return true;
  };

  const floatingFsGuard = createExtensionFsGuard({
    dialog,
    getMainWindow: () => floatingWin,
    systemExtensionsDir,
    getUserExtensionsDir: () => activeUserExtensionsDir,
    getOboxHomeDir: () => activeOboxHomeDir,
    permissionManager: floatingPermissionManager,
  });

  const floatingNodeSandbox = createNodeExtensionSandbox({
    app,
    permissionManager: floatingPermissionManager,
    fsGuard: floatingFsGuard,
    sqliteManager,
    systemExtensionsDir,
    getUserExtensionsDir: () => activeUserExtensionsDir,
    getOboxHomeDir: () => activeOboxHomeDir,
    onShowNotification: (opts) =>
      notificationManager.show(opts as unknown as DesktopNotificationOptions),
    onCloseNotification: (id) => notificationManager.close(id),
  });

  updateInternalHostBridgeOptions({
    app,
    systemExtensionsDir,
    getUserExtensionsDir: () => activeUserExtensionsDir,
    permissionManager: floatingPermissionManager,
    onShowNotification: (opts) =>
      notificationManager.show(opts as unknown as DesktopNotificationOptions),
    onCloseNotification: (id) => notificationManager.close(id),
    onSelectScreenRegion: async (opts) =>
      (await screenOverlayManager.selectRegion(
        opts as unknown as ScreenRegionSelectionOptions,
      )) as unknown as Record<string, unknown>,
    onSetRecordingIndicator: (opts) =>
      screenOverlayManager.setRecordingIndicator(opts as unknown as RecordingIndicatorOptions),
    onWriteClipboardImage: writeClipboardImageFromDataUrl,
    onShowSaveDialog: (opts) => dialog.showSaveDialog(opts ?? {}),
    onAuthorizeFsAccess: (req) => floatingFsGuard.authorize(req),
  });

  const cleanupAndQuit = () => {
    memoryReclaim.dispose();
    screenOverlayManager.destroy();
    notificationManager.destroy();
    childManager.destroyAll();
    floatingNodeSandbox.disposeAll();
    sqliteManager.dispose();
    nativeExtManager.dispose();
    disposePythonRuntime();
    disposeInternalHostBridge();
    app.quit();
  };

  registerAllIpcHandlers({
    app,
    session: electron.session?.defaultSession,
    ipcMain,
    dialog,
    shell,
    clipboard,
    nativeImage: electron.nativeImage,
    desktopCapturer: electron.desktopCapturer,
    screen: electron.screen,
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
    isHardwareAccelerationActive: () => floatingHwAccel,
    onQuitApp: cleanupAndQuit,
    onRestartApp: () => {
      cleanupAndQuit();
    },
    onShowNotification: (opts) => notificationManager.show(opts),
    onCloseNotification: (id) => notificationManager.close(id),
    onResizeNotificationWindow: (w, h) => notificationManager.resize(w, h),
    onDispatchNotificationAction: (event) => notificationManager.dispatchAction(event),
    onSelectScreenRegion: async (opts) =>
      (await screenOverlayManager.selectRegion(
        opts as unknown as ScreenRegionSelectionOptions,
      )) as unknown as Record<string, unknown>,
    onCompleteScreenRegion: (payload) =>
      screenOverlayManager.completeSelection(payload as unknown as ScreenRegionSelectionResult),
    onCancelScreenRegion: (sessionId) => screenOverlayManager.cancelSelection(sessionId),
    onSetRecordingIndicator: (opts) =>
      screenOverlayManager.setRecordingIndicator(opts as unknown as RecordingIndicatorOptions),
    systemExtensionsDir,
    getOboxHomeDir: () => activeOboxHomeDir,
    setOboxHomeDir: (dir: string) => {
      activeOboxHomeDir = dir;
    },
    getUserExtensionsDir: () => activeUserExtensionsDir,
    setUserExtensionsDir: (dir: string) => {
      activeUserExtensionsDir = dir;
    },
    collectAllExtensions,
    nativeExtManager,
    sqliteManager,
    fsGuard: floatingFsGuard,
    permissionManager: floatingPermissionManager,
    nodeSandbox: floatingNodeSandbox,
  });

  let desiredFloatingTitle = (floatingOpts.title || floatingOpts.appId || 'obox').trim();
  const isDefaultFloatingShellTitle = (rawTitle: unknown) => {
    if (typeof rawTitle !== 'string') return true;
    const trimmed = rawTitle.trim();
    return !trimmed || trimmed === 'obox' || trimmed.startsWith('obox —') || trimmed.startsWith('obox -');
  };

  let resolvedFloatingIcon: import('./types').ElectronNativeImage | string | undefined =
    icons.appIconImage ?? icons.appIconPath ?? undefined;
  if (
    typeof floatingOpts.iconDataUrl === 'string' &&
    floatingOpts.iconDataUrl.startsWith('data:image/')
  ) {
    try {
      const customImg = electron.nativeImage.createFromDataURL(floatingOpts.iconDataUrl);
      if (customImg && !customImg.isEmpty()) resolvedFloatingIcon = customImg;
    } catch {
      // Keep default icon
    }
  }

  const isTransparentFloating = Boolean(floatingOpts.transparent);
  const useFloatingFrame = isTransparentFloating ? false : (floatingOpts.frame ?? false);
  const floatWidth = floatingOpts.width ?? 860;
  const floatHeight = floatingOpts.height ?? 600;
  const isFixedTransparentFloating = isTransparentFloating && !(floatingOpts.resizable ?? false);
  floatingWin = new BrowserWindow({
    title: desiredFloatingTitle,
    width: floatWidth,
    height: floatHeight,
    minWidth: floatingOpts.minWidth ?? (isTransparentFloating ? floatWidth : 400),
    minHeight: floatingOpts.minHeight ?? (isTransparentFloating ? floatHeight : 280),
    ...(isFixedTransparentFloating
      ? { maxWidth: floatWidth, maxHeight: floatHeight }
      : {
          ...(typeof floatingOpts.maxWidth === 'number' ? { maxWidth: floatingOpts.maxWidth } : {}),
          ...(typeof floatingOpts.maxHeight === 'number' ? { maxHeight: floatingOpts.maxHeight } : {}),
        }),
    ...(typeof floatingOpts.x === 'number' ? { x: floatingOpts.x } : {}),
    ...(typeof floatingOpts.y === 'number' ? { y: floatingOpts.y } : {}),
    resizable: isTransparentFloating
      ? (floatingOpts.resizable ?? false)
      : (floatingOpts.resizable ?? true),
    ...(typeof floatingOpts.movable === 'boolean' ? { movable: floatingOpts.movable } : {}),
    ...(typeof floatingOpts.minimizable === 'boolean' ? { minimizable: floatingOpts.minimizable } : {}),
    ...(typeof floatingOpts.maximizable === 'boolean' ? { maximizable: floatingOpts.maximizable } : {}),
    ...(typeof floatingOpts.closable === 'boolean' ? { closable: floatingOpts.closable } : {}),
    alwaysOnTop: Boolean(floatingOpts.alwaysOnTop),
    skipTaskbar: Boolean(floatingOpts.skipTaskbar),
    frame: useFloatingFrame,
    autoHideMenuBar: true,
    ...(typeof floatingOpts.roundedCorners === 'boolean'
      ? { roundedCorners: floatingOpts.roundedCorners }
      : {}),
    ...(floatingOpts.backgroundMaterial && !isTransparentFloating
      ? { backgroundMaterial: floatingOpts.backgroundMaterial }
      : {}),
    ...(floatingOpts.vibrancy && !isTransparentFloating
      ? { vibrancy: floatingOpts.vibrancy }
      : {}),
    ...(floatingOpts.titleBarStyle ? { titleBarStyle: floatingOpts.titleBarStyle } : {}),
    ...(floatingOpts.titleBarOverlay !== undefined
      ? { titleBarOverlay: floatingOpts.titleBarOverlay }
      : {}),
    ...(isTransparentFloating
      ? {
          transparent: true,
          thickFrame: false,
          roundedCorners: floatingOpts.roundedCorners ?? false,
          backgroundMaterial: 'none',
          minimizable: false,
          maximizable: false,
          fullscreenable: false,
        }
      : {}),
    ...(typeof floatingOpts.hasShadow === 'boolean'
      ? { hasShadow: floatingOpts.hasShadow }
      : isTransparentFloating
        ? { hasShadow: false }
        : {}),
    ...(process.platform === 'darwin' && !useFloatingFrame && !floatingOpts.titleBarStyle
      ? { titleBarStyle: 'hidden' }
      : {}),
    backgroundColor: isTransparentFloating
      ? '#00000000'
      : typeof floatingOpts.backgroundColor === 'string' &&
          /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(floatingOpts.backgroundColor.trim())
        ? floatingOpts.backgroundColor.trim()
        : '#121417',
    show: !isTransparentFloating,
    ...(resolvedFloatingIcon ? { icon: resolvedFloatingIcon } : {}),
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
  applyWindowCustomization(floatingWin, {
    opacity: floatingOpts.opacity,
    alwaysOnTop: floatingOpts.alwaysOnTop,
    alwaysOnTopLevel: floatingOpts.alwaysOnTopLevel,
    contentProtection: floatingOpts.contentProtection,
    ignoreMouseEvents: floatingOpts.ignoreMouseEvents,
    ignoreMouseForward: floatingOpts.ignoreMouseForward,
  });
  if (isTransparentFloating) {
    floatingWin.setBackgroundColor?.('#00000000');
    floatingWin.setMenuBarVisibility?.(false);
    const transparentFloat = floatingWin;
    let revealedFloat = false;
    const revealFloat = () => {
      if (revealedFloat || transparentFloat.isDestroyed()) return;
      revealedFloat = true;
      if (typeof transparentFloat.showInactive === 'function') {
        transparentFloat.showInactive();
      } else {
        transparentFloat.show();
      }
    };
    transparentFloat.once?.('ready-to-show', revealFloat);
    const floatRevealTimer = setTimeout(revealFloat, 650);
    transparentFloat.on('closed', () => clearTimeout(floatRevealTimer));
  }

  floatingWin.on('page-title-updated', (rawEvent: unknown, rawTitle: unknown) => {
    if (
      desiredFloatingTitle &&
      !isDefaultFloatingShellTitle(desiredFloatingTitle) &&
      isDefaultFloatingShellTitle(rawTitle)
    ) {
      (rawEvent as { preventDefault?: () => void })?.preventDefault?.();
      floatingWin?.setTitle(desiredFloatingTitle);
    } else if (typeof rawTitle === 'string' && rawTitle.trim() && !isDefaultFloatingShellTitle(rawTitle)) {
      desiredFloatingTitle = rawTitle.trim();
    }
  });
  floatingWin.on('maximize', () => floatingWin?.webContents.send('window:maximize-changed', true));
  floatingWin.on('unmaximize', () =>
    floatingWin?.webContents.send('window:maximize-changed', false),
  );
  floatingWin.on('minimize', () => memoryReclaim.schedule(1000));
  floatingWin.on('hide', () => memoryReclaim.schedule(1000));
  let floatingTmpHtmlPath: string | null = null;
  floatingWin.on('closed', () => {
    if (floatingTmpHtmlPath) {
      try {
        fs.unlinkSync(floatingTmpHtmlPath);
      } catch {
        // Ignore cleanup failure
      }
      floatingTmpHtmlPath = null;
    }
    floatingWin = null;
    cleanupAndQuit();
  });
  memoryReclaim.schedule(8000);
  memoryReclaim.startPeriodicSweep();

  if (floatingOpts.url && isSafeExternalUrl(floatingOpts.url)) {
    await floatingWin.loadURL(floatingOpts.url);
  } else if (floatingOpts.html) {
    floatingTmpHtmlPath = writeTempFloatingHtmlFile(floatingOpts.html);
    await floatingWin.loadFile(floatingTmpHtmlPath);
  } else {
    const qs = new URLSearchParams({
      windowId: floatingOpts.windowId,
      standaloneProcess: '1',
    });
    if (floatingOpts.appId) qs.set('appId', floatingOpts.appId);
    if (desiredFloatingTitle && !isDefaultFloatingShellTitle(desiredFloatingTitle)) {
      qs.set('title', desiredFloatingTitle);
    }
    if (floatingOpts.themeId) qs.set('theme', floatingOpts.themeId);
    if (floatingOpts.glassTint) qs.set('glassTint', floatingOpts.glassTint);
    if (floatingOpts.locale) qs.set('locale', floatingOpts.locale);
    if (typeof floatingOpts.fontSize === 'number') {
      qs.set('fontSize', String(floatingOpts.fontSize));
    }
    if (isTransparentFloating) qs.set('transparent', '1');
    if (isTransparentFloating || floatingOpts.frame === false) qs.set('frameless', '1');
    const hash = `window?${qs.toString()}`;
    if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
      await floatingWin.loadURL(`${process.env['ELECTRON_RENDERER_URL']}#${hash}`);
    } else {
      await floatingWin.loadFile(rendererHtmlPath, { hash });
    }
  }

  if (floatingWin && !floatingWin.isDestroyed() && !isDefaultFloatingShellTitle(desiredFloatingTitle)) {
    floatingWin.setTitle(desiredFloatingTitle);
  }

  const pendingHostCommands = new Map<
    string,
    { resolve: (value: unknown) => void; reject: (err: Error) => void; timer: ReturnType<typeof setTimeout> }
  >();
  let hostCmdSeq = 0;

  ipcMain.handle('window:execute-host-command', (_event, rawPayload) => {
    if (typeof process.send !== 'function') {
      return Promise.resolve(null);
    }
    const payload = (rawPayload && typeof rawPayload === 'object' ? rawPayload : {}) as {
      commandId?: string;
      arg?: unknown;
    };
    const commandId = String(payload.commandId || '').trim();
    if (!commandId) return Promise.resolve(null);
    const requestId = `fcmd-${Date.now()}-${++hostCmdSeq}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingHostCommands.delete(requestId);
        resolve(null);
      }, 30000);
      pendingHostCommands.set(requestId, { resolve, reject, timer });
      try {
        process.send?.({
          type: 'execute-host-command',
          requestId,
          commandId,
          arg: payload.arg,
        });
      } catch (err) {
        clearTimeout(timer);
        pendingHostCommands.delete(requestId);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  });

  // Handle optional control messages from the spawning obox process (focus / close / update / broadcast / command reply)
  process.on('message', (rawMsg: unknown) => {
    if (!rawMsg || typeof rawMsg !== 'object') return;
    const msg = rawMsg as {
      type?: string;
      requestId?: string;
      ok?: boolean;
      result?: unknown;
      error?: string;
      payload?: {
        title?: string;
        alwaysOnTop?: boolean;
        action?: 'minimize' | 'maximize' | 'unmaximize';
      };
      message?: unknown;
      channel?: string;
    };
    if (msg.type === 'execute-host-command-reply' && msg.requestId) {
      const entry = pendingHostCommands.get(msg.requestId);
      if (entry) {
        clearTimeout(entry.timer);
        pendingHostCommands.delete(msg.requestId);
        if (msg.ok) entry.resolve(msg.result);
        else entry.reject(new Error(msg.error || 'Host command failed'));
      }
      return;
    }
    if (!floatingWin || floatingWin.isDestroyed()) return;
    if (msg.type === 'focus') {
      if (!floatingWin.isVisible()) floatingWin.show();
      floatingWin.focus();
    } else if (msg.type === 'close') {
      floatingWin.close();
    } else if (msg.type === 'update' && msg.payload) {
      const updatePatch = msg.payload as WindowCustomizationPatch & {
        action?: 'minimize' | 'maximize' | 'unmaximize';
      };
      if (typeof updatePatch.title === 'string' && updatePatch.title.trim()) {
        desiredFloatingTitle = updatePatch.title.trim();
      }
      applyWindowCustomization(floatingWin, updatePatch, (url) => {
        if (url && url.startsWith('data:image/')) {
          try {
            const customImg = electron.nativeImage.createFromDataURL(url);
            return customImg && !customImg.isEmpty() ? customImg : undefined;
          } catch {
            return undefined;
          }
        }
        return undefined;
      });
      if (updatePatch.action === 'minimize') floatingWin.minimize();
      if (updatePatch.action === 'maximize') floatingWin.maximize();
      if (updatePatch.action === 'unmaximize') floatingWin.unmaximize();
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

  const initialWindowPreferences = loadWindowPreferences(app);
  const mainHwAccel =
    process.env['OBOX_HARDWARE_ACCELERATION'] === '1' ||
    initialWindowPreferences.hardwareAccelerationEnabled;
  applyLowMemorySwitches(app, false, mainHwAccel);

  if (typeof app.requestSingleInstanceLock === 'function' && !app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }

  if (process.platform === 'win32' && typeof app.setAppUserModelId === 'function') {
    app.setAppUserModelId('com.obox.desktop');
  }

  // Register `obox://` OS deep-link protocol handler (packaged + dev mode)
  if (typeof app.setAsDefaultProtocolClient === 'function') {
    try {
      const isDefaultApp = Boolean((process as NodeJS.Process & { defaultApp?: boolean }).defaultApp);
      if (isDefaultApp && process.argv.length >= 2) {
        app.setAsDefaultProtocolClient('obox', process.execPath, [path.resolve(process.argv[1])]);
      } else {
        app.setAsDefaultProtocolClient('obox');
      }
    } catch (err) {
      console.warn('[obox:protocol] Failed to register obox:// protocol client:', err);
    }
  }

  const extractOixFilePathsFromArgv = (argv: readonly unknown[]): string[] => {
    const found: string[] = [];
    const seen = new Set<string>();
    for (let i = 1; i < argv.length; i++) {
      const raw = argv[i];
      if (typeof raw !== 'string') continue;
      let candidate = raw.trim().replace(/^["']|["']$/g, '');
      if (!candidate || candidate.startsWith('-') || /^obox:\/\//i.test(candidate)) continue;
      if (/^file:\/\//i.test(candidate)) {
        try {
          candidate = fileURLToPath(candidate);
        } catch {
          continue;
        }
      }
      if (!candidate.toLowerCase().endsWith('.oix')) continue;
      try {
        const resolved = fs.realpathSync(path.resolve(candidate));
        const st = fs.statSync(resolved);
        if (!st.isFile()) continue;
        const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
        if (seen.has(key)) continue;
        seen.add(key);
        found.push(resolved);
      } catch {
        // Ignore non-existent or inaccessible paths
      }
    }
    return found;
  };

  let mainWindow: ElectronBrowserWindow | null = null;
  let isQuitting = false;
  let activeWatcher: DirectoryWatcherHandle | null = null;
  let protocolRendererReady = false;
  let oixAutoInstallRendererReady = false;
  const pendingProtocolUrls: string[] = [];
  const pendingExternalOixPaths: string[] = [];
  const pendingOixAutoInstallEvents: Record<string, unknown>[] = [];
  const MAX_PENDING_PROTOCOL_URLS = 16;

  const enqueuePendingProtocolUrl = (rawUrl: string) => {
    const parsed = parseOboxProtocolUrl(rawUrl);
    if (!parsed) return;
    if (pendingProtocolUrls.length >= MAX_PENDING_PROTOCOL_URLS) {
      pendingProtocolUrls.shift();
    }
    pendingProtocolUrls.push(parsed.rawUrl);
  };

  const enqueuePendingExternalOixPath = (rawFilePath: string) => {
    const trimmed = String(rawFilePath ?? '').trim();
    if (!trimmed || !trimmed.toLowerCase().endsWith('.oix')) return;
    if (pendingExternalOixPaths.length >= MAX_PENDING_PROTOCOL_URLS) {
      pendingExternalOixPaths.shift();
    }
    pendingExternalOixPaths.push(trimmed);
  };

  // Capture initial `obox://...` URL and double-clicked `.oix` files on cold start (Windows / Linux)
  const initialProtocolUrl = extractOboxProtocolUrlFromArgv(process.argv);
  if (initialProtocolUrl) {
    enqueuePendingProtocolUrl(initialProtocolUrl);
  }
  for (const oixPath of extractOixFilePathsFromArgv(process.argv)) {
    enqueuePendingExternalOixPath(oixPath);
  }

  // Capture macOS `open-url` and `open-file` events before `whenReady()` resolves as well as at runtime
  let dispatchProtocolUrl: (rawUrl: string) => void = enqueuePendingProtocolUrl;
  let dispatchExternalOixFile: (rawPath: string) => void = enqueuePendingExternalOixPath;
  app.on('open-url', (rawEvent, rawUrl) => {
    const evt = rawEvent as { preventDefault?: () => void } | undefined;
    evt?.preventDefault?.();
    if (typeof rawUrl === 'string') {
      dispatchProtocolUrl(rawUrl);
    }
  });
  app.on('open-file', (rawEvent, rawFilePath) => {
    if (typeof rawFilePath === 'string' && rawFilePath.toLowerCase().endsWith('.oix')) {
      const evt = rawEvent as { preventDefault?: () => void } | undefined;
      evt?.preventDefault?.();
      dispatchExternalOixFile(rawFilePath);
    }
  });

  await app.whenReady();

  let windowPreferences = initialWindowPreferences;
  const systemExtensionsDir = resolveSystemExtensionsDir(app);
  let activeOboxHomeDir = resolveOboxHomeDir(app);
  let activeUserExtensionsDir = path.join(activeOboxHomeDir, 'extensions');

  // Parallelize loopback HTTP host bridge startup with initial extension disk scan warm-up
  // so scanned extension metadata is already cached in memory before the renderer requests it.
  const sameStartupExtDir =
    path.resolve(activeUserExtensionsDir) === path.resolve(systemExtensionsDir);
  await Promise.all([
    startInternalHostBridge(app),
    scanExtensionsDirectoryOnDiskAsync(systemExtensionsDir, 'system').catch(() => []),
    sameStartupExtDir
      ? Promise.resolve([])
      : scanExtensionsDirectoryOnDiskAsync(activeUserExtensionsDir, 'user').catch(() => []),
  ]);
  let mainBroadcastRef: (channel: string, payload?: unknown) => void = () => {};
  const permissionManager = createPermissionManager({
    dialog,
    getMainWindow: () => mainWindow,
    getOboxHomeDir: () => activeOboxHomeDir,
    onPermissionsChanged: ({ extensionId, permission }) =>
      mainBroadcastRef('permissions:changed', { extensionId, permission }),
  });
  const nativeExtManager = createNativeExtensionManager({
    app,
    systemExtensionsDir,
    getUserExtensionsDir: () => activeUserExtensionsDir,
    getGrantedPermissions: (extId) => permissionManager.getGrantedPermissions(extId),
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

  const memoryReclaim = createMemoryReclaimController(electron, () => mainWindow);

  const launcherManager = createLauncherWindowManager({
    app,
    BrowserWindow,
    screen,
    preloadPath,
    rendererHtmlPath,
    appIcon: icons.appIconImage ?? icons.appIconPath,
    onMemoryReclaimHint: () => memoryReclaim.schedule(1500),
  });

  const childManager = createChildWindowManager({
    app,
    BrowserWindow,
    nativeImage: electron.nativeImage,
    defaultIcon: icons.appIconImage ?? icons.appIconPath ?? undefined,
    preloadPath,
    rendererHtmlPath,
    getMainWindow: () => mainWindow,
    isMainHardwareAccelerationEnabled: () => mainHwAccel,
    getHardwareAccelerationExtensions: () => windowPreferences.hardwareAccelerationExtensions,
    onMemoryReclaimHint: () => memoryReclaim.schedule(1500),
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
  mainBroadcastRef = broadcastToAllWindows;

  const notificationManager = createNotificationWindowManager({
    app,
    BrowserWindow,
    screen,
    preloadPath,
    rendererHtmlPath,
    appIcon: icons.appIconImage ?? icons.appIconPath,
    onDispatchAction: (event) => broadcastToAllWindows('notification:action', event),
    onMemoryReclaimHint: () => memoryReclaim.schedule(1500),
  });

  const screenOverlayManager = createScreenOverlayManager({
    app,
    BrowserWindow,
    screen,
    globalShortcut: electron.globalShortcut,
    preloadPath,
    rendererHtmlPath,
  });

  const writeClipboardImageFromDataUrl = (rawDataUrl: string): boolean => {
    const raw = String(rawDataUrl ?? '').trim();
    if (!raw || !electron.nativeImage || typeof clipboard.writeImage !== 'function') {
      return false;
    }
    const dataUrl = raw.startsWith('data:') ? raw : `data:image/png;base64,${raw}`;
    const img = electron.nativeImage.createFromDataURL(dataUrl);
    if (!img || img.isEmpty()) return false;
    clipboard.writeImage(img);
    return true;
  };

  const fsGuard = createExtensionFsGuard({
    dialog,
    getMainWindow: () => mainWindow,
    systemExtensionsDir,
    getUserExtensionsDir: () => activeUserExtensionsDir,
    getOboxHomeDir: () => activeOboxHomeDir,
    permissionManager,
  });

  const nodeSandbox = createNodeExtensionSandbox({
    app,
    permissionManager,
    fsGuard,
    sqliteManager,
    systemExtensionsDir,
    getUserExtensionsDir: () => activeUserExtensionsDir,
    getOboxHomeDir: () => activeOboxHomeDir,
    onBroadcast: broadcastToAllWindows,
    onShowNotification: (opts) =>
      notificationManager.show(opts as unknown as DesktopNotificationOptions),
    onCloseNotification: (id) => notificationManager.close(id),
  });

  updateInternalHostBridgeOptions({
    app,
    systemExtensionsDir,
    getUserExtensionsDir: () => activeUserExtensionsDir,
    permissionManager,
    onShowNotification: (opts) =>
      notificationManager.show(opts as unknown as DesktopNotificationOptions),
    onCloseNotification: (id) => notificationManager.close(id),
    onSelectScreenRegion: async (opts) =>
      (await screenOverlayManager.selectRegion(
        opts as unknown as ScreenRegionSelectionOptions,
      )) as unknown as Record<string, unknown>,
    onSetRecordingIndicator: (opts) =>
      screenOverlayManager.setRecordingIndicator(opts as unknown as RecordingIndicatorOptions),
    onWriteClipboardImage: writeClipboardImageFromDataUrl,
    onShowSaveDialog: (opts) => dialog.showSaveDialog(opts ?? {}),
    onAuthorizeFsAccess: (req) => fsGuard.authorize(req),
  });

  let webServerCmdSeq = 0;
  const webServerPendingCmds = new Map<
    string,
    {
      resolve: (res: WebServerCommandDispatchResult) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();

  const dispatchWebServerCommand = (
    command: string,
    args: unknown[],
    timeoutMs: number,
  ): Promise<WebServerCommandDispatchResult> => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return Promise.resolve({ ok: false, found: false });
    }
    const requestId = `ws_cmd_${Date.now()}_${++webServerCmdSeq}`;
    const boundedTimeout = Math.max(1000, Math.min(60000, Math.floor(timeoutMs) || 30000));
    return new Promise<WebServerCommandDispatchResult>((resolve) => {
      const timer = setTimeout(() => {
        webServerPendingCmds.delete(requestId);
        resolve({
          ok: false,
          found: true,
          error: `Command '${command}' timed out after ${boundedTimeout}ms`,
        });
      }, boundedTimeout);
      webServerPendingCmds.set(requestId, { resolve, timer });
      try {
        mainWindow!.webContents.send('web-server:exec-command', {
          requestId,
          command,
          args,
        });
      } catch (err) {
        clearTimeout(timer);
        webServerPendingCmds.delete(requestId);
        resolve({
          ok: false,
          found: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    });
  };

  const replyWebServerCommandResult = (payload: {
    requestId: string;
    ok: boolean;
    found: boolean;
    result?: unknown;
    error?: string;
  }): boolean => {
    const pending = webServerPendingCmds.get(payload.requestId);
    if (!pending) return false;
    clearTimeout(pending.timer);
    webServerPendingCmds.delete(payload.requestId);
    pending.resolve({
      ok: payload.ok,
      found: payload.found,
      result: payload.result,
      error: payload.error,
    });
    return true;
  };

  const webServerManager = createWebServerManager({
    app,
    shell,
    clipboard,
    systemExtensionsDir,
    getUserExtensionsDir: () => activeUserExtensionsDir,
    nativeExtManager,
    sqliteManager,
    nodeSandbox,
    onExecuteCommand: dispatchWebServerCommand,
    onShowNotification: (opts) =>
      notificationManager.show(opts as unknown as DesktopNotificationOptions),
    onCloseNotification: (id) => notificationManager.close(id),
    onStatusChanged: (nextStatus) => broadcastToAllWindows('web-server:status-changed', nextStatus),
    onSettingUpdated: (payload) =>
      broadcastToAllWindows('web-server:setting-updated', payload),
    onMemoryReclaimHint: () => memoryReclaim.schedule(500),
  });

  let deferredWatcherTimer: ReturnType<typeof setTimeout> | null = null;
  const watchExtensionsDir = (dir: string) => {
    if (deferredWatcherTimer) {
      clearTimeout(deferredWatcherTimer);
      deferredWatcherTimer = null;
    }
    activeWatcher?.close();
    activeWatcher = createDirectoryWatcher(dir, () => {
      invalidateExtensionScanCache(dir);
      void collectAllExtensions().then((payload) => {
        broadcastToAllWindows('extensions:changed', payload);
      });
    });
  };

  let cleanedUp = false;
  const cleanupResources = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    for (const [reqId, pending] of webServerPendingCmds.entries()) {
      clearTimeout(pending.timer);
      pending.resolve({ ok: false, found: true, error: 'obox is shutting down' });
      webServerPendingCmds.delete(reqId);
    }
    memoryReclaim.dispose();
    shortcutManager.dispose();
    webServerManager.dispose();
    screenOverlayManager.destroy();
    notificationManager.destroy();
    childManager.destroyAll();
    nodeSandbox.disposeAll();
    sqliteManager.dispose();
    nativeExtManager.dispose();
    disposePythonRuntime();
    disposeInternalHostBridge();
    launcherManager.destroy();
    trayManager.destroy();
    if (deferredWatcherTimer) {
      clearTimeout(deferredWatcherTimer);
      deferredWatcherTimer = null;
    }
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

  const restartApp = () => {
    if (isQuitting) return;
    isQuitting = true;
    cleanupResources();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.destroy();
      mainWindow = null;
    }
    try {
      app.relaunch?.();
    } catch (err) {
      console.error('[obox:main] Failed to schedule app relaunch:', err);
    }
    if (typeof app.exit === 'function') {
      app.exit(0);
    } else {
      app.quit();
    }
  };

  const enterLauncherMode = async () => {
    if (!windowPreferences.quickLauncherEnabled) {
      launcherManager.hide();
      return;
    }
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
    if (windowPreferences.quickLauncherEnabled && windowPreferences.quickLauncherOpenOnClose) {
      await launcherManager.show();
    } else {
      launcherManager.hide();
    }
  };

  const openMainWindow = () => {
    protocolRendererReady = false;
    oixAutoInstallRendererReady = false;
    mainWindow = createMainBrowserWindow({
      app,
      BrowserWindow,
      preloadPath,
      rendererHtmlPath,
      icons,
      isQuitting: () => isQuitting,
      onCloseRequested: handleMainWindowClose,
    });
    mainWindow.on('minimize', () => memoryReclaim.schedule(1000));
    mainWindow.on('hide', () => memoryReclaim.schedule(1000));
  };

  const showMainWindow = () => {
    if (isQuitting) return;
    if (!mainWindow || mainWindow.isDestroyed()) {
      openMainWindow();
      return;
    }
    if (mainWindow.isMinimized?.()) {
      mainWindow.restore?.();
    }
    if (mainWindow.webContents.isCrashed?.()) {
      protocolRendererReady = false;
      oixAutoInstallRendererReady = false;
      if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
        void mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL']);
      } else {
        void mainWindow.loadFile(rendererHtmlPath);
      }
    }
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
  };

  const handleIncomingProtocolUrl = (rawUrl: string) => {
    const parsed = parseOboxProtocolUrl(rawUrl);
    if (!parsed || isQuitting) return;
    showMainWindow();
    if (protocolRendererReady && mainWindow && !mainWindow.isDestroyed()) {
      try {
        mainWindow.webContents.send('protocol:open-url', parsed.rawUrl);
        return;
      } catch {
        // Fall through to queue if mainWindow is mid-reload
      }
    }
    enqueuePendingProtocolUrl(parsed.rawUrl);
  };
  dispatchProtocolUrl = handleIncomingProtocolUrl;

  const consumePendingProtocolUrls = (): string[] => {
    protocolRendererReady = true;
    if (pendingProtocolUrls.length === 0) return [];
    return pendingProtocolUrls.splice(0, pendingProtocolUrls.length);
  };

  const emitOixAutoInstallEvent = (payload: Record<string, unknown>) => {
    if (oixAutoInstallRendererReady && mainWindow && !mainWindow.isDestroyed()) {
      try {
        mainWindow.webContents.send('extensions:oix-auto-installed', payload);
        return;
      } catch {
        // Fall through to queue if mainWindow is mid-reload
      }
    }
    if (pendingOixAutoInstallEvents.length >= MAX_PENDING_PROTOCOL_URLS) {
      pendingOixAutoInstallEvents.shift();
    }
    pendingOixAutoInstallEvents.push(payload);
  };

  let externalOixInstallChain: Promise<void> = Promise.resolve();
  const handleIncomingExternalOixFile = (rawFilePath: string) => {
    if (isQuitting) return;
    let candidate = String(rawFilePath ?? '').trim().replace(/^["']|["']$/g, '');
    if (!candidate) return;
    if (/^file:\/\//i.test(candidate)) {
      try {
        candidate = fileURLToPath(candidate);
      } catch {
        return;
      }
    }
    if (!candidate.toLowerCase().endsWith('.oix')) return;
    showMainWindow();

    externalOixInstallChain = externalOixInstallChain
      .then(async () => {
        let resolvedFile: string;
        try {
          resolvedFile = fs.realpathSync(path.resolve(candidate));
          if (!fs.statSync(resolvedFile).isFile()) {
            emitOixAutoInstallEvent({
              ok: false,
              filePath: candidate,
              fileName: path.basename(candidate),
              error: '找不到指定的 .oix 文件。',
            });
            return;
          }
        } catch {
          emitOixAutoInstallEvent({
            ok: false,
            filePath: candidate,
            fileName: path.basename(candidate),
            error: '找不到指定的 .oix 文件。',
          });
          return;
        }

        const fileName = path.basename(resolvedFile);
        try {
          const targetExtId = peekOixExtensionIdFromFile(resolvedFile);
          const wasReleased = targetExtId
            ? await nativeExtManager.releaseForOverwrite(targetExtId).catch(() => false)
            : false;
          const result = await installOixFileFromDiskAsync(activeUserExtensionsDir, resolvedFile);
          if (!result.ok) {
            emitOixAutoInstallEvent({
              ok: false,
              filePath: resolvedFile,
              fileName,
              error: result.error || '安装 .oix 扩展失败。',
            });
            return;
          }
          const extId = result.extensionId || result.folderName || '';
          const wasLoadedNative = Boolean(
            wasReleased || (extId && nativeExtManager.isLoaded(extId)),
          );
          const requiresRestart = Boolean(result.requiresRestart || wasLoadedNative);
          invalidateExtensionScanCache();
          broadcastToAllWindows('extensions:changed', await collectAllExtensions());
          emitOixAutoInstallEvent({
            ...result,
            filePath: resolvedFile,
            fileName,
            requiresRestart,
          });
        } catch (err) {
          emitOixAutoInstallEvent({
            ok: false,
            filePath: resolvedFile,
            fileName,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      })
      .catch(() => {});
  };
  dispatchExternalOixFile = handleIncomingExternalOixFile;

  const consumePendingOixAutoInstalls = (): Record<string, unknown>[] => {
    oixAutoInstallRendererReady = true;
    if (pendingOixAutoInstallEvents.length === 0) return [];
    return pendingOixAutoInstallEvents.splice(0, pendingOixAutoInstallEvents.length);
  };

  const shortcutManager = createGlobalShortcutManager({
    globalShortcut: electron.globalShortcut,
    onTrigger: (reg) => {
      if (reg.command === 'obox.showQuickLauncher') {
        void enterLauncherMode();
        return;
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        try {
          mainWindow.webContents.send('shortcuts:triggered', {
            id: reg.id,
            accelerator: reg.accelerator,
            command: reg.command,
            args: reg.args ?? [],
          });
        } catch {
          // Ignore send error while closing
        }
      }
    },
  });

  const trayManager = createTrayManager({
    app,
    BrowserWindow,
    screen,
    Tray,
    Menu,
    preloadPath,
    rendererHtmlPath,
    trayIcon: icons.trayIconImage ?? icons.trayIconPath,
    appIcon: icons.appIconImage ?? icons.appIconPath,
    quickLauncherEnabled: windowPreferences.quickLauncherEnabled,
    onOpenMainWindow: showMainWindow,
    onShowLauncher: () => void enterLauncherMode(),
    onQuitApp: quitApp,
    onInvokeCommand: (payload) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        try {
          mainWindow.webContents.send('tray-menu:command', payload);
        } catch {
          // Ignore send error
        }
      }
    },
    onMemoryReclaimHint: () => memoryReclaim.schedule(1500),
  });

  const updateWindowPreferences = (patch: Partial<WindowPreferences>) => {
    windowPreferences = {
      closeAction: patch.closeAction ?? windowPreferences.closeAction,
      quickLauncherEnabled:
        typeof patch.quickLauncherEnabled === 'boolean'
          ? patch.quickLauncherEnabled
          : windowPreferences.quickLauncherEnabled,
      quickLauncherOpenOnClose:
        typeof patch.quickLauncherOpenOnClose === 'boolean'
          ? patch.quickLauncherOpenOnClose
          : windowPreferences.quickLauncherOpenOnClose,
      hardwareAccelerationEnabled:
        typeof patch.hardwareAccelerationEnabled === 'boolean'
          ? patch.hardwareAccelerationEnabled
          : windowPreferences.hardwareAccelerationEnabled,
      hardwareAccelerationExtensions: Array.isArray(patch.hardwareAccelerationExtensions)
        ? sanitizeExtensionIdList(patch.hardwareAccelerationExtensions)
        : windowPreferences.hardwareAccelerationExtensions,
    };
    saveWindowPreferences(app, windowPreferences);
    trayManager.setQuickLauncherEnabled(windowPreferences.quickLauncherEnabled);
    if (!windowPreferences.quickLauncherEnabled) {
      launcherManager.hide();
    }
  };

  registerAllIpcHandlers({
    app,
    session: electron.session?.defaultSession,
    ipcMain,
    dialog,
    shell,
    clipboard,
    nativeImage: electron.nativeImage,
    desktopCapturer: electron.desktopCapturer,
    screen,
    getMainWindow: () => mainWindow,
    broadcastToAllWindows,
    childManager,
    onHandleMainWindowClose: handleMainWindowClose,
    onEnterLauncherMode: enterLauncherMode,
    onHideLauncher: () => launcherManager.hide(),
    onShowMainWindow: showMainWindow,
    onResizeLauncher: (height) => launcherManager.resize(height),
    onUpdateWindowPreferences: updateWindowPreferences,
    isHardwareAccelerationActive: () => mainHwAccel,
    onQuitApp: quitApp,
    onRestartApp: restartApp,
    onShowNotification: (opts) => notificationManager.show(opts),
    onCloseNotification: (id) => notificationManager.close(id),
    onResizeNotificationWindow: (w, h) => notificationManager.resize(w, h),
    onDispatchNotificationAction: (event) => notificationManager.dispatchAction(event),
    onSyncGlobalShortcuts: (regs) => shortcutManager.sync(regs),
    onSyncTrayMenuItems: (items) => trayManager.setExtensionItems(items),
    onSyncTrayMenuAppearance: (opts) => trayManager.setAppearance(opts),
    onGetTrayMenuState: () => trayManager.getMenuState(),
    onResizeTrayMenu: (w, h) => trayManager.resizeMenu(w, h),
    onTriggerTrayMenuItem: (id) => trayManager.triggerItem(id),
    onHideTrayMenu: () => trayManager.hideMenu(),
    onSelectScreenRegion: async (opts) =>
      (await screenOverlayManager.selectRegion(
        opts as unknown as ScreenRegionSelectionOptions,
      )) as unknown as Record<string, unknown>,
    onCompleteScreenRegion: (payload) =>
      screenOverlayManager.completeSelection(payload as unknown as ScreenRegionSelectionResult),
    onCancelScreenRegion: (sessionId) => screenOverlayManager.cancelSelection(sessionId),
    onSetRecordingIndicator: (opts) =>
      screenOverlayManager.setRecordingIndicator(opts as unknown as RecordingIndicatorOptions),
    systemExtensionsDir,
    getOboxHomeDir: () => activeOboxHomeDir,
    setOboxHomeDir: (dir: string) => {
      activeOboxHomeDir = dir;
    },
    stopExtensionsWatcher: () => {
      activeWatcher?.close();
      activeWatcher = null;
    },
    getUserExtensionsDir: () => activeUserExtensionsDir,
    setUserExtensionsDir: (dir: string) => {
      activeUserExtensionsDir = dir;
      watchExtensionsDir(dir);
    },
    collectAllExtensions,
    nativeExtManager,
    sqliteManager,
    fsGuard,
    permissionManager,
    nodeSandbox,
    webServerManager,
    replyWebServerCommandResult,
    onConsumePendingProtocolUrls: consumePendingProtocolUrls,
    onOpenProtocolUrl: handleIncomingProtocolUrl,
    onConsumePendingOixAutoInstalls: consumePendingOixAutoInstalls,
  });

  // Create & load the main window FIRST to minimize time-to-first-frame, then defer
  // non-critical background initialization (tray, dock icon, fs watcher, memory sweeper).
  openMainWindow();

  // Process any `.oix` files opened via cold-start argv or early macOS `open-file`
  if (pendingExternalOixPaths.length > 0) {
    const queuedOixFiles = pendingExternalOixPaths.splice(0, pendingExternalOixPaths.length);
    for (const oixPath of queuedOixFiles) {
      handleIncomingExternalOixFile(oixPath);
    }
  }

  setImmediate(() => {
    if (isQuitting) return;
    if (process.platform === 'darwin' && icons.appIconImage && app.dock) {
      app.dock.setIcon(icons.appIconImage);
    }
    try {
      trayManager.init();
    } catch (err) {
      console.error('[obox:tray] Failed to initialize system tray:', err);
    }
    memoryReclaim.schedule(8000);
    memoryReclaim.startPeriodicSweep();
  });

  deferredWatcherTimer = setTimeout(() => {
    deferredWatcherTimer = null;
    if (!isQuitting && !activeWatcher) {
      watchExtensionsDir(activeUserExtensionsDir);
    }
    if (!isQuitting) {
      void cleanupCompletedUpdateInstallers(activeOboxHomeDir, activeUserExtensionsDir).catch(
        () => {},
      );
    }
  }, 1500);
  if (typeof (deferredWatcherTimer as { unref?: () => void }).unref === 'function') {
    (deferredWatcherTimer as { unref: () => void }).unref();
  }

  app.on('second-instance', (_event, rawCommandLine) => {
    if (isQuitting) return;
    const argv = Array.isArray(rawCommandLine) ? rawCommandLine : [];
    const oixFiles = extractOixFilePathsFromArgv(argv);
    if (oixFiles.length > 0) {
      for (const oixPath of oixFiles) {
        handleIncomingExternalOixFile(oixPath);
      }
      return;
    }
    const protocolUrl = extractOboxProtocolUrlFromArgv(argv);
    if (protocolUrl) {
      handleIncomingProtocolUrl(protocolUrl);
      return;
    }
    showMainWindow();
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
