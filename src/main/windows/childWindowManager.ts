import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import type { ChildWindowOpenOptions, ElectronBrowserWindow, ElectronModule } from '../types';

export const FLOATING_WINDOW_FLAG = '--obox-floating-window';
export const FLOATING_PAYLOAD_PREFIX = '--obox-window-payload=';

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

export function parseFloatingWindowArgv(argv: string[]): StandaloneFloatingWindowPayload | null {
  if (!argv.includes(FLOATING_WINDOW_FLAG)) return null;
  const payloadArg = argv.find((arg) => arg.startsWith(FLOATING_PAYLOAD_PREFIX));
  if (!payloadArg) return null;
  try {
    const raw = Buffer.from(
      payloadArg.slice(FLOATING_PAYLOAD_PREFIX.length),
      'base64url',
    ).toString('utf-8');
    const parsed = JSON.parse(raw) as Partial<StandaloneFloatingWindowPayload>;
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
  args.push(`${FLOATING_PAYLOAD_PREFIX}${encodeFloatingWindowPayload(payload)}`);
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

export function createChildWindowManager(deps: {
  app: ElectronModule['app'];
  BrowserWindow: ElectronModule['BrowserWindow'];
  preloadPath: string;
  rendererHtmlPath: string;
  getMainWindow: () => ElectronBrowserWindow | null;
}) {
  const childWindows = new Map<string, ElectronBrowserWindow>();
  const floatingProcesses = new Map<string, ChildProcess>();

  return {
    async open(opts: ChildWindowOpenOptions) {
      const windowId =
        opts.id || `obox-win-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      // App windows share the native host. Keep URL/HTML windows isolated by default.
      const launchIndependentProcess =
        !opts.modal && (opts.standaloneProcess ?? Boolean(opts.url || opts.html));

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
        };
        const spawnArgs = buildFloatingProcessArgs(deps.app, payload);

        try {
          const child = spawn(process.execPath, spawnArgs, {
            detached: true,
            stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
            env: { ...process.env },
          });
          child.unref();

          floatingProcesses.set(windowId, child);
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
        if (existing.isMinimized?.()) existing.restore?.();
        if (!existing.isVisible()) existing.show();
        existing.focus();
        return { ok: true, id: windowId, reused: true };
      }

      const mainWindow = deps.getMainWindow();
      const child = new deps.BrowserWindow({
        title: opts.title || 'obox',
        width: opts.width ?? 860,
        height: opts.height ?? 600,
        minWidth: opts.minWidth ?? 360,
        minHeight: opts.minHeight ?? 240,
        ...(typeof opts.x === 'number' ? { x: opts.x } : {}),
        ...(typeof opts.y === 'number' ? { y: opts.y } : {}),
        resizable: opts.resizable ?? true,
        alwaysOnTop: Boolean(opts.alwaysOnTop),
        modal: Boolean(opts.modal),
        parent: opts.modal && mainWindow ? mainWindow : undefined,
        frame: opts.frame ?? false,
        ...(process.platform === 'darwin' && !(opts.frame ?? false)
          ? { titleBarStyle: 'hidden' }
          : {}),
        backgroundColor: '#121417',
        webPreferences: {
          preload: deps.preloadPath,
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      });

      childWindows.set(windowId, child);
      child.on('maximize', () => child.webContents.send('window:maximize-changed', true));
      child.on('unmaximize', () => child.webContents.send('window:maximize-changed', false));
      child.on('closed', () => {
        childWindows.delete(windowId);
        deps.getMainWindow()?.webContents.send('window:child-closed', windowId);
      });

      if (opts.url && isSafeExternalUrl(opts.url)) {
        await child.loadURL(opts.url);
      } else if (opts.html) {
        const encoded = Buffer.from(opts.html, 'utf-8').toString('base64');
        await child.loadURL(`data:text/html;charset=utf-8;base64,${encoded}`);
      } else {
        const qs = new URLSearchParams({ windowId });
        if (opts.appId) qs.set('appId', opts.appId);
        if (opts.themeId) qs.set('theme', opts.themeId);
        if (opts.locale) qs.set('locale', opts.locale);
        if (typeof opts.fontSize === 'number') qs.set('fontSize', String(opts.fontSize));
        const hash = `window?${qs.toString()}`;
        if (!deps.app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
          await child.loadURL(`${process.env['ELECTRON_RENDERER_URL']}#${hash}`);
        } else {
          await child.loadFile(path.resolve(deps.rendererHtmlPath), { hash });
        }
      }

      return { ok: true, id: windowId, reused: false };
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
        win.focus();
        return true;
      }
      return false;
    },

    update(payload: {
      id?: string;
      title?: string;
      alwaysOnTop?: boolean;
      action?: 'minimize' | 'maximize' | 'unmaximize';
    }): boolean {
      const targetId = payload.id || '';
      const proc = floatingProcesses.get(targetId);
      if (proc) {
        return sendControlMessage(proc, { type: 'update', payload });
      }
      const win = childWindows.get(targetId);
      if (!win || win.isDestroyed()) return false;
      if (typeof payload.title === 'string') win.setTitle(payload.title);
      if (typeof payload.alwaysOnTop === 'boolean') win.setAlwaysOnTop(payload.alwaysOnTop);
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
  };
}
