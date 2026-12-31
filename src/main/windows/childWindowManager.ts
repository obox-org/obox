import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  ChildWindowOpenOptions,
  ElectronBrowserWindow,
  ElectronModule,
  ElectronNativeImage,
  WindowCustomizationPatch,
} from '../types';

export const FLOATING_WINDOW_FLAG = '--obox-floating-window';
export const FLOATING_PAYLOAD_PREFIX = '--obox-window-payload=';
export const FLOATING_PAYLOAD_FILE_PREFIX = '--obox-window-payload-file=';

export function applyWindowCustomization(
  win: ElectronBrowserWindow,
  patch: WindowCustomizationPatch,
  resolveIcon?: (iconDataUrl?: string) => ElectronNativeImage | string | undefined,
): void {
  if (!win || win.isDestroyed()) return;
  if (typeof patch.title === 'string' && patch.title.trim()) {
    win.setTitle(patch.title.trim());
  }
  if (typeof patch.iconDataUrl === 'string' && patch.iconDataUrl.startsWith('data:image/') && resolveIcon) {
    const img = resolveIcon(patch.iconDataUrl);
    if (img) win.setIcon?.(img);
  }
  if (typeof patch.opacity === 'number' && Number.isFinite(patch.opacity)) {
    const clamped = Math.max(0.2, Math.min(1, patch.opacity));
    win.setOpacity?.(clamped);
  }
  if (typeof patch.backgroundColor === 'string' && /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(patch.backgroundColor.trim())) {
    win.setBackgroundColor?.(patch.backgroundColor.trim());
  }
  if (
    patch.backgroundMaterial &&
    ['auto', 'none', 'mica', 'acrylic', 'tabbed'].includes(patch.backgroundMaterial)
  ) {
    try {
      win.setBackgroundMaterial?.(patch.backgroundMaterial);
    } catch {
      // Unsupported on non-Windows 11 platforms
    }
  }
  if (patch.vibrancy !== undefined) {
    try {
      win.setVibrancy?.(patch.vibrancy);
    } catch {
      // Unsupported on non-macOS platforms
    }
  }
  if (typeof patch.alwaysOnTop === 'boolean') {
    win.setAlwaysOnTop(patch.alwaysOnTop, patch.alwaysOnTopLevel);
  }
  if (typeof patch.resizable === 'boolean') win.setResizable?.(patch.resizable);
  if (typeof patch.movable === 'boolean') win.setMovable?.(patch.movable);
  if (typeof patch.minimizable === 'boolean') win.setMinimizable?.(patch.minimizable);
  if (typeof patch.maximizable === 'boolean') win.setMaximizable?.(patch.maximizable);
  if (typeof patch.closable === 'boolean') win.setClosable?.(patch.closable);
  if (typeof patch.skipTaskbar === 'boolean') win.setSkipTaskbar?.(patch.skipTaskbar);
  if (typeof patch.hasShadow === 'boolean') win.setHasShadow?.(patch.hasShadow);
  if (typeof patch.contentProtection === 'boolean') win.setContentProtection?.(patch.contentProtection);
  if (typeof patch.ignoreMouseEvents === 'boolean') {
    win.setIgnoreMouseEvents?.(patch.ignoreMouseEvents, {
      forward: Boolean(patch.ignoreMouseForward),
    });
  }
  if (
    typeof patch.minWidth === 'number' &&
    typeof patch.minHeight === 'number' &&
    patch.minWidth >= 100 &&
    patch.minHeight >= 80
  ) {
    win.setMinimumSize?.(Math.round(patch.minWidth), Math.round(patch.minHeight));
  }
  if (
    typeof patch.maxWidth === 'number' &&
    typeof patch.maxHeight === 'number' &&
    patch.maxWidth >= 100 &&
    patch.maxHeight >= 80
  ) {
    win.setMaximumSize?.(Math.round(patch.maxWidth), Math.round(patch.maxHeight));
  }
  if (
    typeof patch.width === 'number' ||
    typeof patch.height === 'number' ||
    typeof patch.x === 'number' ||
    typeof patch.y === 'number'
  ) {
    const cur = win.getBounds();
    const nextBounds = {
      x: typeof patch.x === 'number' && Number.isFinite(patch.x) ? Math.round(patch.x) : cur.x,
      y: typeof patch.y === 'number' && Number.isFinite(patch.y) ? Math.round(patch.y) : cur.y,
      width:
        typeof patch.width === 'number' && Number.isFinite(patch.width)
          ? Math.max(120, Math.min(3840, Math.round(patch.width)))
          : cur.width,
      height:
        typeof patch.height === 'number' && Number.isFinite(patch.height)
          ? Math.max(80, Math.min(2160, Math.round(patch.height)))
          : cur.height,
    };
    win.setBounds?.(nextBounds, false);
  }
  if (patch.titleBarOverlay && typeof patch.titleBarOverlay === 'object') {
    try {
      win.setTitleBarOverlay?.(patch.titleBarOverlay);
    } catch {
      // Unsupported on platforms without titleBarOverlay
    }
  }
  if (patch.center) {
    win.center?.();
  }
  if (typeof patch.flashFrame === 'boolean') {
    win.flashFrame?.(patch.flashFrame);
  }
  if (
    patch.accentColor !== undefined ||
    patch.borderColor !== undefined ||
    patch.cornerRadius !== undefined
  ) {
    try {
      win.webContents.send('window:appearance-changed', {
        accentColor: patch.accentColor,
        borderColor: patch.borderColor,
        cornerRadius: patch.cornerRadius,
      });
    } catch {
      // Ignore send error
    }
  }
}

export interface StandaloneFloatingWindowPayload extends ChildWindowOpenOptions {
  windowId: string;
}

export function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:' ||
      parsed.protocol === 'mailto:'
    );
  } catch {
    return false;
  }
}

export function encodeFloatingWindowPayload(payload: StandaloneFloatingWindowPayload): string {
  return Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
}

export function writeTempFloatingHtmlFile(html: string): string {
  const fileName = `obox-float-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.html`;
  const tmpPath = path.join(os.tmpdir(), fileName);
  fs.writeFileSync(tmpPath, html, { encoding: 'utf-8', mode: 0o600 });
  return tmpPath;
}

export function parseFloatingWindowArgv(argv: string[]): StandaloneFloatingWindowPayload | null {
  if (!argv.includes(FLOATING_WINDOW_FLAG)) return null;
  let rawJson: string | null = null;
  const payloadFileArg = argv.find((arg) => arg.startsWith(FLOATING_PAYLOAD_FILE_PREFIX));
  if (payloadFileArg) {
    const filePath = payloadFileArg.slice(FLOATING_PAYLOAD_FILE_PREFIX.length);
    try {
      rawJson = fs.readFileSync(filePath, 'utf-8');
    } catch {
      rawJson = null;
    } finally {
      try {
        fs.unlinkSync(filePath);
      } catch {
        // Ignore cleanup failure
      }
    }
  } else {
    const payloadArg = argv.find((arg) => arg.startsWith(FLOATING_PAYLOAD_PREFIX));
    if (payloadArg) {
      try {
        rawJson = Buffer.from(
          payloadArg.slice(FLOATING_PAYLOAD_PREFIX.length),
          'base64url',
        ).toString('utf-8');
      } catch {
        rawJson = null;
      }
    }
  }
  if (!rawJson) return null;
  try {
    const parsed = JSON.parse(rawJson) as Partial<StandaloneFloatingWindowPayload>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      ...parsed,
      windowId:
        typeof parsed.windowId === 'string' && parsed.windowId.trim()
          ? parsed.windowId
          : `obox-float-${Date.now()}`,
    };
  } catch {
    return null;
  }
}

function buildFloatingProcessArgs(
  app: ElectronModule['app'],
  payload: StandaloneFloatingWindowPayload,
): string[] {
  const args: string[] = [];
  if (!app.isPackaged) {
    // Preserve Electron dev entry argument (e.g. out/main/index.js or ".")
    const entryArg = process.argv[1];
    if (entryArg && !entryArg.startsWith('-')) {
      args.push(entryArg);
    }
  }
  args.push(FLOATING_WINDOW_FLAG);
  const serialized = JSON.stringify(payload);
  if (serialized.length > 2048) {
    const fileName = `obox-float-payload-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`;
    const tmpPath = path.join(os.tmpdir(), fileName);
    fs.writeFileSync(tmpPath, serialized, { encoding: 'utf-8', mode: 0o600 });
    args.push(`${FLOATING_PAYLOAD_FILE_PREFIX}${tmpPath}`);
  } else {
    args.push(`${FLOATING_PAYLOAD_PREFIX}${Buffer.from(serialized, 'utf-8').toString('base64url')}`);
  }
  return args;
}

function sendControlMessage(proc: ChildProcess, msg: Record<string, unknown>): boolean {
  if (proc.killed || proc.exitCode !== null || !proc.connected || typeof proc.send !== 'function') {
    return false;
  }
  try {
    proc.send(msg);
    return true;
  } catch {
    return false;
  }
}

const POOL_IDLE_DESTROY_MS = 20_000;

interface RecyclableChildBinding {
  windowId: string | null;
  recyclable: boolean;
  title: string;
}

function isDefaultShellTitle(rawTitle: unknown): boolean {
  if (typeof rawTitle !== 'string') return true;
  const trimmed = rawTitle.trim();
  return !trimmed || trimmed === 'obox' || trimmed.startsWith('obox —') || trimmed.startsWith('obox -');
}

export function createChildWindowManager(deps: {
  app: ElectronModule['app'];
  BrowserWindow: ElectronModule['BrowserWindow'];
  nativeImage?: ElectronModule['nativeImage'];
  defaultIcon?: import('../types').ElectronNativeImage | string;
  preloadPath: string;
  rendererHtmlPath: string;
  getMainWindow: () => ElectronBrowserWindow | null;
  isMainHardwareAccelerationEnabled?: () => boolean;
  getHardwareAccelerationExtensions?: () => string[];
  onMemoryReclaimHint?: () => void;
}) {
  const childWindows = new Map<string, ElectronBrowserWindow>();
  const floatingProcesses = new Map<string, ChildProcess>();
  const windowBindings = new WeakMap<ElectronBrowserWindow, RecyclableChildBinding>();

  const resolveWindowIcon = (iconDataUrl?: string) => {
    if (
      iconDataUrl &&
      typeof iconDataUrl === 'string' &&
      iconDataUrl.startsWith('data:image/') &&
      deps.nativeImage
    ) {
      try {
        const img = deps.nativeImage.createFromDataURL(iconDataUrl);
        if (img && !img.isEmpty()) return img;
      } catch {
        // Fall through to default icon
      }
    }
    return deps.defaultIcon;
  };

  let pooledWindow: ElectronBrowserWindow | null = null;
  let poolIdleTimer: ReturnType<typeof setTimeout> | null = null;
  let disposingAll = false;

  const cancelPoolIdleTimer = () => {
    if (poolIdleTimer) {
      clearTimeout(poolIdleTimer);
      poolIdleTimer = null;
    }
  };

  const destroyPooledWindow = () => {
    cancelPoolIdleTimer();
    const win = pooledWindow;
    pooledWindow = null;
    if (win && !win.isDestroyed()) {
      const binding = windowBindings.get(win);
      if (binding) {
        binding.windowId = null;
        binding.recyclable = false;
      }
      win.destroy();
      deps.onMemoryReclaimHint?.();
    }
  };

  const recycleToPool = (win: ElectronBrowserWindow): boolean => {
    if (disposingAll || win.isDestroyed() || pooledWindow) {
      return false;
    }
    const binding = windowBindings.get(win);
    if (!binding || !binding.recyclable) {
      return false;
    }
    const oldId = binding.windowId;
    binding.windowId = null;
    if (oldId && childWindows.get(oldId) === win) {
      childWindows.delete(oldId);
      deps.getMainWindow()?.webContents.send('window:child-closed', oldId);
    }

    try {
      if (win.webContents.isDevToolsOpened?.()) {
        win.webContents.closeDevTools?.();
      }
      if (win.isAlwaysOnTop()) {
        win.setAlwaysOnTop(false);
      }
      if (win.isMaximized()) {
        win.unmaximize();
      }
      win.hide();
      // Navigate to about:blank so previous micro-app DOM, iframes, media, and JS heap free immediately
      void win.loadURL('about:blank').catch(() => {});
      win.webContents.clearHistory?.();
      void win.webContents.session?.clearCache?.().catch(() => {});
      void win.webContents.session?.clearCodeCaches?.({}).catch(() => {});
      deps.onMemoryReclaimHint?.();
    } catch {
      return false;
    }

    pooledWindow = win;
    cancelPoolIdleTimer();
    poolIdleTimer = setTimeout(() => {
      poolIdleTimer = null;
      if (pooledWindow === win && !win.isDestroyed()) {
        destroyPooledWindow();
      }
    }, POOL_IDLE_DESTROY_MS);
    return true;
  };

  const takePooledWindow = (
    windowId: string,
    opts: ChildWindowOpenOptions,
  ): ElectronBrowserWindow | null => {
    if (opts.modal || opts.frame || opts.url || opts.html) {
      return null;
    }
    const win = pooledWindow;
    if (!win || win.isDestroyed()) {
      pooledWindow = null;
      cancelPoolIdleTimer();
      return null;
    }
    pooledWindow = null;
    cancelPoolIdleTimer();

    const nextTitle = (opts.title || opts.appId || 'obox').trim();
    const binding = windowBindings.get(win);
    if (binding) {
      binding.windowId = windowId;
      binding.recyclable = true;
      binding.title = nextTitle;
    }

    const width = opts.width ?? 860;
    const height = opts.height ?? 600;
    const minWidth = opts.minWidth ?? 360;
    const minHeight = opts.minHeight ?? 240;

    win.setTitle(nextTitle);
    const resolvedIcon = resolveWindowIcon(opts.iconDataUrl);
    if (resolvedIcon) win.setIcon?.(resolvedIcon);
    win.setResizable?.(opts.resizable ?? true);
    win.setMinimumSize?.(minWidth, minHeight);
    if (typeof opts.x === 'number' && typeof opts.y === 'number') {
      win.setBounds?.({ x: opts.x, y: opts.y, width, height }, false);
    } else {
      win.setSize(width, height, false);
    }
    win.setAlwaysOnTop(Boolean(opts.alwaysOnTop));
    childWindows.set(windowId, win);
    return win;
  };

  return {
    async open(opts: ChildWindowOpenOptions) {
      const windowId =
        opts.id || `obox-win-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      const configuredHwExts = deps.getHardwareAccelerationExtensions?.() ?? [];
      const wantsHwAccel =
        Boolean(opts.hardwareAcceleration) ||
        Boolean(opts.extensionId && configuredHwExts.includes(opts.extensionId));
      const needsGpuSubprocess =
        wantsHwAccel && !Boolean(deps.isMainHardwareAccelerationEnabled?.());

      // App windows share the native host unless isolated URL/HTML or per-extension GPU is requested.
      const launchIndependentProcess =
        !opts.modal &&
        (needsGpuSubprocess || (opts.standaloneProcess ?? Boolean(opts.url || opts.html)));

      if (launchIndependentProcess) {
        const existingProc = floatingProcesses.get(windowId);
        if (existingProc && !existingProc.killed && existingProc.exitCode === null) {
          if (sendControlMessage(existingProc, { type: 'focus' })) {
            return { ok: true, id: windowId, reused: true, pid: existingProc.pid };
          }
          floatingProcesses.delete(windowId);
        }

        const payload: StandaloneFloatingWindowPayload = {
          ...opts,
          windowId,
          standaloneProcess: true,
          hardwareAcceleration: wantsHwAccel,
        };
        const spawnArgs = buildFloatingProcessArgs(deps.app, payload);

        try {
          const childEnv: NodeJS.ProcessEnv = {
            ...process.env,
            ...(wantsHwAccel ? { OBOX_HARDWARE_ACCELERATION: '1' } : {}),
          };
          // Never expose internal host bridge credentials to floating windows loading untrusted external URLs
          if (opts.url) {
            delete childEnv.OBOX_HOST_BRIDGE_TOKEN;
            delete childEnv.OBOX_HOST_BRIDGE_URL;
          }
          const child = spawn(process.execPath, spawnArgs, {
            detached: true,
            stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
            env: childEnv,
          });
          child.unref();

          floatingProcesses.set(windowId, child);
          child.on('message', (rawMsg: unknown) => {
            if (!rawMsg || typeof rawMsg !== 'object') return;
            const msg = rawMsg as {
              type?: string;
              requestId?: string;
              commandId?: string;
              arg?: unknown;
            };
            if (msg.type === 'execute-host-command' && msg.requestId && msg.commandId) {
              deps.getMainWindow()?.webContents.send('window:floating-exec-command', {
                windowId,
                requestId: String(msg.requestId),
                commandId: String(msg.commandId),
                arg: msg.arg,
              });
            }
          });
          child.on('exit', () => {
            if (floatingProcesses.get(windowId) === child) {
              floatingProcesses.delete(windowId);
            }
            deps.getMainWindow()?.webContents.send('window:child-closed', windowId);
          });
          child.on('error', () => {
            if (floatingProcesses.get(windowId) === child) {
              floatingProcesses.delete(windowId);
            }
          });

          return { ok: true, id: windowId, reused: false, pid: child.pid };
        } catch (err) {
          console.error('[obox:floating] Failed to spawn independent window process:', err);
          // Fall through to in-process standalone BrowserWindow if spawn fails
        }
      }

      const existing = childWindows.get(windowId);
      if (existing && !existing.isDestroyed()) {
        if (opts.title && opts.title.trim()) {
          const existingBinding = windowBindings.get(existing);
          if (existingBinding) existingBinding.title = opts.title.trim();
          existing.setTitle(opts.title.trim());
        }
        if (opts.iconDataUrl) {
          const iconImg = resolveWindowIcon(opts.iconDataUrl);
          if (iconImg) existing.setIcon?.(iconImg);
        }
        if (existing.isMinimized?.()) existing.restore?.();
        if (!existing.isVisible()) existing.show();
        existing.focus();
        return { ok: true, id: windowId, reused: true };
      }

      const desiredTitle = (opts.title || opts.appId || 'obox').trim();
      const resolvedIcon = resolveWindowIcon(opts.iconDataUrl);

      const canRecycle =
        !opts.modal &&
        !opts.frame &&
        !opts.transparent &&
        !opts.url &&
        !opts.html &&
        opts.backgroundMaterial === undefined &&
        opts.vibrancy === undefined &&
        opts.titleBarStyle === undefined &&
        opts.titleBarOverlay === undefined;
      let child = canRecycle ? takePooledWindow(windowId, opts) : null;
      const fromPool = Boolean(child);

      if (!child) {
        const mainWindow = deps.getMainWindow();
        const isTransparent = Boolean(opts.transparent);
        const useFrame = isTransparent ? false : (opts.frame ?? false);
        const initWidth = opts.width ?? 860;
        const initHeight = opts.height ?? 600;
        const isFixedTransparent = isTransparent && !(opts.resizable ?? false);
        const initialBgColor =
          isTransparent
            ? '#00000000'
            : typeof opts.backgroundColor === 'string' &&
                /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(opts.backgroundColor.trim())
              ? opts.backgroundColor.trim()
              : '#121417';
        child = new deps.BrowserWindow({
          title: desiredTitle,
          ...(resolvedIcon ? { icon: resolvedIcon } : {}),
          width: initWidth,
          height: initHeight,
          minWidth: opts.minWidth ?? (isTransparent ? initWidth : 360),
          minHeight: opts.minHeight ?? (isTransparent ? initHeight : 240),
          ...(isFixedTransparent
            ? { maxWidth: initWidth, maxHeight: initHeight }
            : {
                ...(typeof opts.maxWidth === 'number' ? { maxWidth: opts.maxWidth } : {}),
                ...(typeof opts.maxHeight === 'number' ? { maxHeight: opts.maxHeight } : {}),
              }),
          ...(typeof opts.x === 'number' ? { x: opts.x } : {}),
          ...(typeof opts.y === 'number' ? { y: opts.y } : {}),
          resizable: isTransparent ? (opts.resizable ?? false) : (opts.resizable ?? true),
          ...(typeof opts.movable === 'boolean' ? { movable: opts.movable } : {}),
          ...(typeof opts.minimizable === 'boolean' ? { minimizable: opts.minimizable } : {}),
          ...(typeof opts.maximizable === 'boolean' ? { maximizable: opts.maximizable } : {}),
          ...(typeof opts.closable === 'boolean' ? { closable: opts.closable } : {}),
          alwaysOnTop: Boolean(opts.alwaysOnTop),
          skipTaskbar: Boolean(opts.skipTaskbar),
          modal: Boolean(opts.modal),
          parent: opts.modal && mainWindow ? mainWindow : undefined,
          frame: useFrame,
          autoHideMenuBar: true,
          show: !isTransparent,
          ...(typeof opts.roundedCorners === 'boolean'
            ? { roundedCorners: opts.roundedCorners }
            : {}),
          ...(opts.backgroundMaterial && !isTransparent
            ? { backgroundMaterial: opts.backgroundMaterial }
            : {}),
          ...(opts.vibrancy && !isTransparent ? { vibrancy: opts.vibrancy } : {}),
          ...(opts.titleBarStyle ? { titleBarStyle: opts.titleBarStyle } : {}),
          ...(opts.titleBarOverlay !== undefined ? { titleBarOverlay: opts.titleBarOverlay } : {}),
          ...(isTransparent
            ? {
                transparent: true,
                thickFrame: false,
                roundedCorners: opts.roundedCorners ?? false,
                backgroundMaterial: 'none',
                minimizable: false,
                maximizable: false,
                fullscreenable: false,
              }
            : {}),
          ...(typeof opts.hasShadow === 'boolean'
            ? { hasShadow: opts.hasShadow }
            : isTransparent
              ? { hasShadow: false }
              : {}),
          ...(process.platform === 'darwin' && !useFrame && !opts.titleBarStyle
            ? { titleBarStyle: 'hidden' }
            : {}),
          backgroundColor: initialBgColor,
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
        applyWindowCustomization(
          child,
          {
            opacity: opts.opacity,
            alwaysOnTop: opts.alwaysOnTop,
            alwaysOnTopLevel: opts.alwaysOnTopLevel,
            contentProtection: opts.contentProtection,
            ignoreMouseEvents: opts.ignoreMouseEvents,
            ignoreMouseForward: opts.ignoreMouseForward,
          },
          resolveWindowIcon,
        );
        if (isTransparent) {
          child.setBackgroundColor?.('#00000000');
          child.setMenuBarVisibility?.(false);
          const transparentWin = child;
          let revealed = false;
          const revealTransparent = () => {
            if (revealed || transparentWin.isDestroyed()) return;
            revealed = true;
            if (typeof transparentWin.showInactive === 'function') {
              transparentWin.showInactive();
            } else {
              transparentWin.show();
            }
          };
          transparentWin.once?.('ready-to-show', revealTransparent);
          const fallbackTimer = setTimeout(revealTransparent, 650);
          transparentWin.on('closed', () => clearTimeout(fallbackTimer));
        }

        const binding: RecyclableChildBinding = {
          windowId,
          recyclable: canRecycle,
          title: desiredTitle,
        };
        windowBindings.set(child, binding);
        childWindows.set(windowId, child);

        const winRef = child;
        winRef.on('page-title-updated', (rawEvent: unknown, rawTitle: unknown) => {
          if (binding.title && !isDefaultShellTitle(binding.title) && isDefaultShellTitle(rawTitle)) {
            (rawEvent as { preventDefault?: () => void })?.preventDefault?.();
            winRef.setTitle(binding.title);
          } else if (typeof rawTitle === 'string' && rawTitle.trim() && !isDefaultShellTitle(rawTitle)) {
            binding.title = rawTitle.trim();
          }
        });
        winRef.on('maximize', () => {
          if (binding.windowId) winRef.webContents.send('window:maximize-changed', true);
        });
        winRef.on('unmaximize', () => {
          if (binding.windowId) winRef.webContents.send('window:maximize-changed', false);
        });
        winRef.on('close', (rawEvent: unknown) => {
          if (binding.recyclable && recycleToPool(winRef)) {
            (rawEvent as { preventDefault?: () => void })?.preventDefault?.();
          }
        });
        winRef.on('closed', () => {
          if (pooledWindow === winRef) {
            pooledWindow = null;
            cancelPoolIdleTimer();
          }
          const closedId = binding.windowId;
          binding.windowId = null;
          if (closedId && childWindows.get(closedId) === winRef) {
            childWindows.delete(closedId);
            deps.getMainWindow()?.webContents.send('window:child-closed', closedId);
          }
          deps.onMemoryReclaimHint?.();
        });
      }

      if (opts.url && isSafeExternalUrl(opts.url)) {
        await child.loadURL(opts.url);
      } else if (opts.html) {
        const tmpHtmlPath = writeTempFloatingHtmlFile(opts.html);
        child.on('closed', () => {
          try {
            fs.unlinkSync(tmpHtmlPath);
          } catch {
            // Ignore cleanup failure
          }
        });
        await child.loadFile(tmpHtmlPath);
      } else {
        const qs = new URLSearchParams({ windowId });
        if (opts.appId) qs.set('appId', opts.appId);
        if (desiredTitle && !isDefaultShellTitle(desiredTitle)) qs.set('title', desiredTitle);
        if (opts.themeId) qs.set('theme', opts.themeId);
        if (opts.glassTint) qs.set('glassTint', opts.glassTint);
        if (opts.locale) qs.set('locale', opts.locale);
        if (opts.fontFamily === 'harmonyos' || opts.fontFamily === 'system') {
          qs.set('fontFamily', opts.fontFamily);
        }
        if (typeof opts.fontSize === 'number') qs.set('fontSize', String(opts.fontSize));
        if (opts.transparent) qs.set('transparent', '1');
        if (opts.transparent || opts.frame === false) qs.set('frameless', '1');
        const hash = `window?${qs.toString()}`;
        if (!deps.app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
          await child.loadURL(`${process.env['ELECTRON_RENDERER_URL']}#${hash}`);
        } else {
          await child.loadFile(path.resolve(deps.rendererHtmlPath), { hash });
        }
      }

      if (!child.isDestroyed() && desiredTitle && !isDefaultShellTitle(desiredTitle)) {
        child.setTitle(desiredTitle);
      }

      if (fromPool && !child.isDestroyed()) {
        child.show();
        child.focus();
      }

      return { ok: true, id: windowId, reused: fromPool };
    },

    close(id: string): boolean {
      const proc = floatingProcesses.get(id);
      if (proc) {
        if (!sendControlMessage(proc, { type: 'close' })) {
          try {
            proc.kill();
          } catch {
            // Ignore already-exited process
          }
        }
        floatingProcesses.delete(id);
        return true;
      }
      const win = childWindows.get(id);
      if (win && !win.isDestroyed()) {
        win.close();
        return true;
      }
      return false;
    },

    focus(id: string): boolean {
      const proc = floatingProcesses.get(id);
      if (proc) {
        return sendControlMessage(proc, { type: 'focus' });
      }
      const win = childWindows.get(id);
      if (win && !win.isDestroyed()) {
        if (win.isMinimized?.()) win.restore?.();
        if (!win.isVisible()) win.show();
        win.focus();
        return true;
      }
      return false;
    },

    update(
      payload: WindowCustomizationPatch & {
        id?: string;
        action?: 'minimize' | 'maximize' | 'unmaximize';
      },
    ): boolean {
      const targetId = payload.id || '';
      const proc = floatingProcesses.get(targetId);
      if (proc) {
        return sendControlMessage(proc, { type: 'update', payload });
      }
      const win = childWindows.get(targetId);
      if (!win || win.isDestroyed()) return false;
      if (typeof payload.title === 'string' && payload.title.trim()) {
        const binding = windowBindings.get(win);
        if (binding) binding.title = payload.title.trim();
      }
      applyWindowCustomization(win, payload, resolveWindowIcon);
      if (payload.action === 'minimize') win.minimize();
      if (payload.action === 'maximize') win.maximize();
      if (payload.action === 'unmaximize') win.unmaximize();
      return true;
    },

    postMessage(id: string, message: unknown): boolean {
      const proc = floatingProcesses.get(id);
      if (proc) {
        return sendControlMessage(proc, { type: 'message', message });
      }
      const win = childWindows.get(id);
      if (!win || win.isDestroyed()) return false;
      win.webContents.send('window:child-message', message);
      return true;
    },

    broadcastToFloatingProcesses(channel: string, payload?: unknown): void {
      for (const proc of floatingProcesses.values()) {
        sendControlMessage(proc, { type: 'broadcast', channel, payload });
      }
    },

    replyFloatingCommand(
      windowId: string,
      payload: { requestId: string; ok: boolean; result?: unknown; error?: string },
    ): boolean {
      const proc = floatingProcesses.get(windowId);
      if (!proc) return false;
      return sendControlMessage(proc, {
        type: 'execute-host-command-reply',
        requestId: payload.requestId,
        ok: payload.ok,
        result: payload.result,
        error: payload.error,
      });
    },

    list(): string[] {
      const ids = new Set<string>([...childWindows.keys(), ...floatingProcesses.keys()]);
      return Array.from(ids);
    },

    getWindows(): ElectronBrowserWindow[] {
      const alive: ElectronBrowserWindow[] = [];
      for (const win of childWindows.values()) {
        if (!win.isDestroyed()) alive.push(win);
      }
      return alive;
    },

    destroyAll(): void {
      disposingAll = true;
      destroyPooledWindow();
      for (const win of Array.from(childWindows.values())) {
        const binding = windowBindings.get(win);
        if (binding) {
          binding.recyclable = false;
          binding.windowId = null;
        }
        if (!win.isDestroyed()) {
          win.destroy();
        }
      }
      childWindows.clear();
    },
  };
}
