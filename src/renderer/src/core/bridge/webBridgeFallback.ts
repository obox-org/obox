import type { OboxElectronAPI } from '../../../../preload/index.d';
import { parseOixBuffer } from '../oixParser';
import {
  encodeRgbaToPngWebFallback,
  renderHeatmapWebFallback,
  renderWaveformWebFallback,
} from './webOffscreenFallback';
import { createWebSqliteFallback } from './webSqliteFallback';
import { scanWorkspaceExtensionsDirectory } from './webWorkspaceScanner';

function createWebWindowFallback() {
  let isMaximized = true;
  let isPinned = false;
  const maxListeners = new Set<(maximized: boolean) => void>();
  const childClosedListeners = new Set<(windowId: string) => void>();

  return {
    minimize: async () => {},
    toggleMaximize: async () => {
      isMaximized = !isMaximized;
      maxListeners.forEach((cb) => cb(isMaximized));
      return isMaximized;
    },
    close: async () => {},
    showMainWindow: async () => {},
    showLauncher: async () => {},
    hideLauncher: async () => {},
    resizeLauncher: async () => {},
    updateWindowPreferences: async () => {},
    dispatchLauncherAction: async () => true,
    onLauncherAction: () => () => {},
    onLauncherShown: () => () => {},
    quitApp: async () => {},
    togglePin: async () => {
      isPinned = !isPinned;
      return isPinned;
    },
    getWindowState: async () => ({ isMaximized, isPinned, platform: 'web' }),
    onMaximizeChange: (cb: (maximized: boolean) => void) => {
      maxListeners.add(cb);
      return () => maxListeners.delete(cb);
    },
    openChildWindow: async (options: { id?: string }) => ({
      ok: true,
      id: options.id || `web-win-${Date.now()}`,
      reused: false,
    }),
    closeChildWindow: async (id: string) => {
      childClosedListeners.forEach((cb) => cb(id));
      return true;
    },
    focusChildWindow: async () => true,
    updateChildWindow: async () => true,
    postMessageToChildWindow: async () => true,
    listChildWindows: async () => [],
    onChildWindowClosed: (cb: (windowId: string) => void) => {
      childClosedListeners.add(cb);
      return () => childClosedListeners.delete(cb);
    },
  };
}

function createWebSystemAndFsFallback() {
  const virtualFs = new Map<string, string>();
  return {
    showOpenDialog: async () => ({ canceled: true, filePaths: [] as string[] }),
    showSaveDialog: async () => ({ canceled: true }),
    openExternal: async (url: string) => {
      try {
        const parsed = new URL(url);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
        const a = document.createElement('a');
        a.href = parsed.toString();
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.click();
        return true;
      } catch {
        return false;
      }
    },
    openPath: async () => ({ ok: true }),
    showItemInFolder: async () => true,
    readClipboardText: async () => navigator.clipboard?.readText().catch(() => '') ?? '',
    writeClipboardText: async (text: string) => {
      await navigator.clipboard?.writeText(text).catch(() => {});
    },
    launchMstsc: async (options: { host?: string; port?: number }) => {
      const host = String(options?.host || '').trim();
      const port = Number(options?.port) || 3389;
      return {
        ok: false,
        address: host ? (port === 3389 ? host : `${host}:${port}`) : undefined,
        error: '调用 Windows 原生远程桌面 (mstsc.exe) 需要在 Windows 桌面版 obox 中运行。',
      };
    },
    fsReadFile: async (filePath: string) => {
      const val = virtualFs.get(filePath);
      if (val === undefined) throw new Error(`File not found in preview storage: ${filePath}`);
      return val;
    },
    fsWriteFile: async (filePath: string, content: string) => {
      virtualFs.set(filePath, content);
      return true;
    },
    fsStat: async (filePath: string) => {
      const val = virtualFs.get(filePath);
      if (val === undefined) throw new Error(`File not found: ${filePath}`);
      const now = Date.now();
      return { isFile: true, isDirectory: false, size: val.length, ctime: now, mtime: now };
    },
    fsReadDirectory: async (dirPath: string) => {
      const prefix = dirPath.endsWith('/') ? dirPath : `${dirPath}/`;
      return Array.from(virtualFs.keys())
        .filter((k) => k.startsWith(prefix))
        .map((k) => ({ name: k.slice(prefix.length), type: 'file' as const }));
    },
    fsCreateDirectory: async () => true,
    fsDelete: async (targetPath: string) => {
      virtualFs.delete(targetPath);
      return true;
    },
  };
}

function createWebExtensionsFallback() {
  const scanBundle = () => ({
    directory: './extensions',
    userDirectory: '~/obox/extensions',
    entries: scanWorkspaceExtensionsDirectory(),
  });
  return {
    getExtensionsDirectory: async () => './extensions',
    getUserExtensionsDirectory: async () => '~/obox/extensions',
    scanExtensionsDirectory: async () => scanBundle(),
    chooseExtensionsDirectory: async () => ({ canceled: true, ...scanBundle() }),
    installUserExtension: async (payload: { author: string; extensionName: string }) => {
      if (payload.author.trim().toLowerCase() === 'obox') {
        return { ok: false, error: '禁止安装系统扩展：仅允许安装用户扩展。' };
      }
      return {
        ok: true,
        folderName: `${payload.extensionName}.${payload.author}`,
        installedDir: `~/obox/extensions/${payload.extensionName}.${payload.author}`,
      };
    },
    pickAndInstallOix: async () => ({ ok: false, canceled: true }),
    installOixBuffer: async (fileName: string, bytes: Uint8Array) => {
      const parsed = parseOixBuffer(fileName, bytes);
      if (!parsed.ok) return { ok: false, error: parsed.error };
      const { pkg } = parsed;
      return {
        ok: true,
        folderName: pkg.installedFolderName,
        installedDir: `~/obox/extensions/${pkg.installedFolderName}`,
        extensionId: pkg.extensionId,
        extensionName: pkg.extensionName,
        author: pkg.author,
        manifestRaw: pkg.manifestRaw,
        entryFiles: pkg.entryFiles,
        i18nFiles: pkg.i18nFiles,
      };
    },
    uninstallUserExtension: async (folderName: string) =>
      folderName.toLowerCase().endsWith('.obox')
        ? { ok: false, error: '禁止卸载系统扩展。' }
        : { ok: true },
    onExtensionsChanged: () => () => {},
  };
}

function createWebRuntimeAndNativeFallback() {
  return {
    pyExec: async (payload: { code: string }) => {
      const lower = payload.code.toLowerCase();
      const usesMatplotlib = lower.includes('matplotlib') || lower.includes('plt.');
      return {
        ok: false,
        stdout: '',
        stderr: 'Python 3.14t (Rust PyO3 .pyd) execution requires the Electron desktop obox runtime.',
        usesMatplotlib,
        recommendedBackend: (usesMatplotlib ? 'matplotlib-webagg' : 'python3.14t-pyo3') as
          | 'matplotlib-webagg'
          | 'python3.14t-pyo3',
        durationMs: 0,
        runtime: 'python3.14t-pyo3',
        error: 'Python 3.14t (Rust PyO3 .pyd) execution requires the Electron desktop obox runtime.',
      };
    },
    pyGetRuntimeInfo: async () => ({
      pythonDir: './python/3.14t',
      pythonExecutable: null,
      pydPath: './libs/py/dist/obox_py.pyd',
      ready: false,
      pythonVersion: '3.14t (Rust PyO3 .pyd)',
      freeThreaded: true,
      packages: { numpy: null, pandas: null, matplotlib: null },
      error: 'Embedded Python 3.14t + Rust PyO3 (.pyd) requires the Electron desktop obox runtime.',
    }),
    pyWebAggCommand: async () => ({
      ok: false,
      error: 'Matplotlib WebAgg (Rust PyO3 .pyd) requires the Electron desktop obox runtime.',
      messages: [],
      backend: 'matplotlib-webagg',
    }),
    openDevTools: async () => false,
    closeDevTools: async () => false,
    toggleDevTools: async () => false,
    getProcessMetrics: async () => {
      const perfMem = (
        performance as Performance & { memory?: { usedJSHeapSize: number; totalJSHeapSize: number } }
      ).memory;
      return {
        pid: 0,
        platform: typeof navigator !== 'undefined' ? navigator.platform || 'web' : 'web',
        arch: 'wasm/js',
        uptimeSec: Math.round(performance.now() / 1000),
        nodeVersion: 'browser',
        electronVersion: null,
        isPackaged: Boolean(import.meta.env.PROD),
        heapUsedMb: perfMem ? Number((perfMem.usedJSHeapSize / 1048576).toFixed(2)) : 0,
        heapTotalMb: perfMem ? Number((perfMem.totalJSHeapSize / 1048576).toFixed(2)) : 0,
        rssMb: 0,
      };
    },
    getNativeInfo: async () => ({ loaded: false, addonPath: null, os: 'web', arch: 'wasm', crates: [] }),
    submitBackgroundTask: async (kind: string) => ({
      id: `web-task-${Date.now()}`,
      kind,
      status: 'failed' as const,
      progress: 0,
      createdAtMs: Date.now(),
      finishedAtMs: Date.now(),
      error: 'Rust background task queue requires Electron desktop runtime.',
    }),
    getBackgroundTask: async () => null,
    listBackgroundTasks: async () => [],
    cancelBackgroundTask: async () => false,
    clearFinishedBackgroundTasks: async () => 0,
    renderWaveformOffscreen: renderWaveformWebFallback,
    renderHeatmapOffscreen: renderHeatmapWebFallback,
    processRgbaOffscreen: async (rgba: Uint8Array, width: number, height: number) => ({
      width,
      height,
      rgba: new Uint8Array(rgba),
      durationMs: 0,
      renderer: 'web-js-fallback',
    }),
    encodeRgbaToPng: encodeRgbaToPngWebFallback,
    activateNativeExtension: async (payload: { extensionId: string; runtime: 'rust' | 'python' }) => ({
      ok: false,
      registeredCommands: [],
      hostCalls: [],
      error: `Native ${payload.runtime} extension "${payload.extensionId}" requires the Electron desktop runtime.`,
    }),
    invokeNativeExtensionCommand: async (payload: {
      extensionId: string;
      runtime: 'rust' | 'python';
      commandId: string;
    }) => ({
      ok: false,
      registeredCommands: [],
      hostCalls: [],
      error: `Command "${payload.commandId}" on native ${payload.runtime} extension "${payload.extensionId}" requires the Electron desktop runtime.`,
    }),
    deactivateNativeExtension: async () => ({
      ok: true,
      registeredCommands: [],
      hostCalls: [],
    }),
  };
}

export function createWebElectronBridge(): OboxElectronAPI {
  return {
    isElectron: false,
    platform: typeof navigator !== 'undefined' ? navigator.platform || 'web' : 'web',
    ...createWebWindowFallback(),
    ...createWebSystemAndFsFallback(),
    ...createWebExtensionsFallback(),
    ...createWebRuntimeAndNativeFallback(),
    ...createWebSqliteFallback(),
  };
}
