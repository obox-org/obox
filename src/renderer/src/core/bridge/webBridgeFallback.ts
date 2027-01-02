import type {
  AiChatRequest,
  AiConfig,
  CustomPermissionRegisterPayload,
  DesktopNotificationActionEvent,
  DesktopNotificationItem,
  DesktopNotificationOptions,
  ExtensionPermissionSnapshot,
  NetFetchOptions,
  OboxElectronAPI,
  PermissionAuditLogItem,
  PermissionDefinitionItem,
  PermissionModeValue,
  ProxyConfig,
  TrayMenuResolvedThemeIpcPayload,
  TrayMenuStateIpcPayload,
  WebServerStartOptions,
  WebServerStatus,
} from '../../../../preload/index.d';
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
  const notificationItems: DesktopNotificationItem[] = [];
  const notificationTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const notificationUpdateListeners = new Set<(items: DesktopNotificationItem[]) => void>();
  const notificationActionListeners = new Set<(event: DesktopNotificationActionEvent) => void>();

  const emitNotifications = () => {
    const snapshot = [...notificationItems];
    notificationUpdateListeners.forEach((cb) => cb(snapshot));
  };

  const closeNotificationById = (id: string): boolean => {
    const timer = notificationTimers.get(id);
    if (timer) {
      clearTimeout(timer);
      notificationTimers.delete(id);
    }
    const idx = notificationItems.findIndex((item) => item.id === id);
    if (idx === -1) return false;
    notificationItems.splice(idx, 1);
    emitNotifications();
    return true;
  };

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
    restartApp: async () => {
      if (typeof window !== 'undefined') window.location.reload();
    },
    togglePin: async () => {
      isPinned = !isPinned;
      return isPinned;
    },
    getWindowState: async () => ({
      isMaximized,
      isPinned,
      platform: 'web',
      hardwareAccelerationActive: false,
    }),
    getWindowBounds: async () => ({
      x: 0,
      y: 0,
      width: typeof window !== 'undefined' ? window.innerWidth : 1280,
      height: typeof window !== 'undefined' ? window.innerHeight : 800,
      workArea: {
        x: 0,
        y: 0,
        width: typeof window !== 'undefined' ? window.screen.availWidth : 1920,
        height: typeof window !== 'undefined' ? window.screen.availHeight : 1080,
      },
    }),
    setWindowBounds: async () => true,
    customizeCurrentWindow: async () => true,
    onWindowAppearanceChange: () => () => {},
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
    executeHostCommand: async () => null,
    onFloatingCommandRequest: () => () => {},
    replyFloatingCommandResult: async () => false,
    onChildWindowClosed: (cb: (windowId: string) => void) => {
      childClosedListeners.add(cb);
      return () => childClosedListeners.delete(cb);
    },
    onChildWindowMessage: () => () => {},
    consumePendingProtocolUrls: async () => [],
    onProtocolUrl: () => () => {},
    consumePendingOixAutoInstalls: async () => [],
    onOixAutoInstalled: () => () => {},
    showNotification: async (options: DesktopNotificationOptions) => {
      const id =
        options.id && options.id.trim()
          ? options.id.trim()
          : `notif-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const existingIdx = notificationItems.findIndex((item) => item.id === id);
      const item: DesktopNotificationItem = {
        ...options,
        id,
        createdAt: Date.now(),
      };
      if (existingIdx >= 0) {
        notificationItems[existingIdx] = item;
      } else {
        notificationItems.push(item);
        if (notificationItems.length > 5) {
          const evicted = notificationItems.shift();
          if (evicted) {
            const oldTimer = notificationTimers.get(evicted.id);
            if (oldTimer) {
              clearTimeout(oldTimer);
              notificationTimers.delete(evicted.id);
            }
          }
        }
      }
      const prevTimer = notificationTimers.get(id);
      if (prevTimer) clearTimeout(prevTimer);
      const durationMs = options.sticky ? 0 : (options.durationMs ?? 6000);
      if (durationMs > 0) {
        notificationTimers.set(
          id,
          setTimeout(() => closeNotificationById(id), durationMs),
        );
      }
      emitNotifications();
      return { ok: true, id };
    },
    closeNotification: async (id: string) => closeNotificationById(id),
    resizeNotificationWindow: async () => {},
    dispatchNotificationAction: async (payload: DesktopNotificationActionEvent) => {
      notificationActionListeners.forEach((cb) => cb(payload));
      return true;
    },
    onNotificationUpdate: (cb: (items: DesktopNotificationItem[]) => void) => {
      notificationUpdateListeners.add(cb);
      cb([...notificationItems]);
      return () => notificationUpdateListeners.delete(cb);
    },
    onNotificationAction: (cb: (payload: DesktopNotificationActionEvent) => void) => {
      notificationActionListeners.add(cb);
      return () => notificationActionListeners.delete(cb);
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
    writeClipboardImage: async (dataUrl: string) => {
      try {
        if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) return false;
        const res = await fetch(dataUrl);
        const blob = await res.blob();
        await navigator.clipboard.write([new ClipboardItem({ [blob.type || 'image/png']: blob })]);
        return true;
      } catch {
        return false;
      }
    },
    listSystemFonts: async () => {
      const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
      const isWin = /Windows/i.test(ua);
      const isMac = /Macintosh|Mac OS X/i.test(ua);
      const platform = isWin ? 'win32' : isMac ? 'darwin' : 'linux';
      const candidates = isWin
        ? [
            'Microsoft YaHei UI',
            'Microsoft YaHei',
            'Segoe UI',
            'Segoe UI Variable',
            'DengXian',
            'SimSun',
            'SimHei',
            'KaiTi',
            'FangSong',
            'Calibri',
            'Consolas',
            'Cascadia Mono',
            'Arial',
          ]
        : isMac
          ? [
              'PingFang SC',
              'Hiragino Sans GB',
              'SF Pro Text',
              'Helvetica Neue',
              'Songti SC',
              'Kaiti SC',
              'STHeiti',
              'Menlo',
              'Monaco',
              'Avenir Next',
            ]
          : [
              'Noto Sans CJK SC',
              'Noto Sans',
              'Source Han Sans SC',
              'WenQuanYi Micro Hei',
              'Ubuntu',
              'Cantarell',
              'DejaVu Sans',
              'Liberation Sans',
              'Fira Sans',
            ];
      const detected = candidates.filter((fontName) => {
        try {
          if (typeof document !== 'undefined' && document.fonts?.check) {
            return document.fonts.check(`12px "${fontName}"`);
          }
        } catch {
          // Ignore check errors
        }
        return true;
      });
      return {
        ok: true,
        platform,
        fonts: detected.length > 0 ? detected : candidates,
      };
    },
    listCaptureSources: async () => ({
      ok: false,
      sources: [],
      error: 'Desktop screen capture requires the Electron desktop obox runtime.',
    }),
    captureScreen: async () => ({
      ok: false,
      error: 'Desktop screen capture requires the Electron desktop obox runtime.',
    }),
    selectScreenRegion: async () => ({
      ok: false,
      canceled: true,
      error: 'Multi-screen region overlay requires the Electron desktop obox runtime.',
    }),
    completeScreenRegionSelection: async () => false,
    cancelScreenRegionSelection: async () => false,
    setRecordingIndicator: async () => false,
    onRecordingIndicatorUpdate: () => () => {},
    launchMstsc: async (options: { host?: string; port?: number }) => {
      const host = String(options?.host || '').trim();
      const port = Number(options?.port) || 3389;
      return {
        ok: false,
        address: host ? (port === 3389 ? host : `${host}:${port}`) : undefined,
        error: '调用 Windows 原生远程桌面 (mstsc.exe) 需要在 Windows 桌面版 obox 中运行。',
      };
    },
    fsReadFile: async (filePath: string, extensionId?: string) => {
      const normalized = assertWebPreviewFsScope(filePath, extensionId, 'readFile');
      const val = virtualFs.get(normalized);
      if (val === undefined) throw new Error(`File not found in preview storage: ${normalized}`);
      return val;
    },
    fsWriteFile: async (filePath: string, content: string, extensionId?: string) => {
      const normalized = assertWebPreviewFsScope(filePath, extensionId, 'writeFile');
      virtualFs.set(normalized, content);
      return true;
    },
    fsWriteBase64File: async (filePath: string, base64: string, extensionId?: string) => {
      const normalized = assertWebPreviewFsScope(filePath, extensionId, 'writeBase64File');
      virtualFs.set(normalized, base64);
      return true;
    },
    fsStat: async (filePath: string, extensionId?: string) => {
      const normalized = assertWebPreviewFsScope(filePath, extensionId, 'stat');
      const val = virtualFs.get(normalized);
      if (val === undefined) throw new Error(`File not found: ${normalized}`);
      const now = Date.now();
      return { isFile: true, isDirectory: false, size: val.length, ctime: now, mtime: now };
    },
    fsReadDirectory: async (dirPath: string, extensionId?: string) => {
      const normalized = assertWebPreviewFsScope(dirPath, extensionId, 'readDirectory');
      const prefix = normalized.endsWith('/') ? normalized : `${normalized}/`;
      return Array.from(virtualFs.keys())
        .filter((k) => k.startsWith(prefix))
        .map((k) => ({ name: k.slice(prefix.length), type: 'file' as const }));
    },
    fsCreateDirectory: async (dirPath: string, extensionId?: string) => {
      assertWebPreviewFsScope(dirPath, extensionId, 'createDirectory');
      return true;
    },
    fsDelete: async (targetPath: string, _recursive?: boolean, extensionId?: string) => {
      const normalized = assertWebPreviewFsScope(targetPath, extensionId, 'delete');
      virtualFs.delete(normalized);
      return true;
    },
    fsCopy: async (srcPath: string, dstPath: string, extensionId?: string) => {
      const src = assertWebPreviewFsScope(srcPath, extensionId, 'readFile');
      const dst = assertWebPreviewFsScope(dstPath, extensionId, 'writeFile');
      const val = virtualFs.get(src);
      if (val === undefined) throw new Error(`File not found in preview storage: ${src}`);
      virtualFs.set(dst, val);
      return true;
    },
    fsMove: async (srcPath: string, dstPath: string, extensionId?: string) => {
      const src = assertWebPreviewFsScope(srcPath, extensionId, 'delete');
      const dst = assertWebPreviewFsScope(dstPath, extensionId, 'writeFile');
      const val = virtualFs.get(src);
      if (val === undefined) throw new Error(`File not found in preview storage: ${src}`);
      virtualFs.set(dst, val);
      virtualFs.delete(src);
      return true;
    },
    sftpConnectTest: async () => ({
      ok: false,
      error: 'SSH/SFTP 远程文件连接需要在 Electron 桌面端 obox 运行（使用内置 Python 3.14t paramiko）。',
    }),
    sftpListDirectory: async (_conn: unknown, remotePath?: string) => ({
      ok: false,
      cwd: remotePath || '/',
      parent: null,
      entries: [],
      error: 'SSH/SFTP 远程目录浏览需要在 Electron 桌面端 obox 运行。',
    }),
    sftpMakeDirectory: async () => ({
      ok: false,
      error: 'SSH/SFTP 远程创建目录需要在 Electron 桌面端 obox 运行。',
    }),
    sftpStatPath: async () => ({
      ok: false,
      error: 'SSH/SFTP 远程文件状态查询需要在 Electron 桌面端 obox 运行。',
    }),
  };
}

function assertWebPreviewFsScope(rawPath: string, extensionId: string | undefined, op: string): string {
  const cleaned = String(rawPath ?? '').trim().replace(/\\/g, '/');
  if (!cleaned || cleaned.includes('\0')) {
    throw new Error(`Invalid filesystem path for workspace.fs.${op}`);
  }
  const safeId = (extensionId || '').trim();
  const hasTraversal = cleaned.split('/').includes('..');
  if (safeId && !hasTraversal) {
    const allowedPrefixes = [
      `~/obox/extensions/${safeId}`,
      `./extensions/${safeId}`,
      `~/obox/storage/${safeId}`,
    ];
    const inAllowed = allowedPrefixes.some(
      (root) =>
        (op !== 'delete' && cleaned === root) || cleaned.startsWith(`${root}/`),
    );
    if (inAllowed) return cleaned;
  }
  throw new Error(
    `Access denied in web preview: workspace.fs.${op} outside extension directory requires desktop interactive authorization (${cleaned})`,
  );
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
    getOboxHomeDirectory: async () => ({
      homeDir: '~/obox',
      userExtensionsDir: '~/obox/extensions',
      defaultHomeDir: '~/obox',
      isValidOboxDir: true,
    }),
    pickOboxHomeMigrationTarget: async () => ({ canceled: true }),
    migrateOboxHomeDirectory: async () => ({
      ok: false,
      error: '迁移 obox 数据目录需要在桌面端 obox 应用中执行。',
    }),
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
    installOixFromPath: async () => ({
      ok: false,
      error: 'Installing .oix from a disk path requires the Electron desktop obox runtime.',
    }),
    downloadAndInstallOix: async () => ({
      ok: false,
      error: 'Downloading and installing .oix requires the Electron desktop obox runtime.',
    }),
    readExtensionReadme: async (
      target: string | { extensionId?: string; folderName?: string },
    ) => {
      const q = typeof target === 'string' ? { extensionId: target, folderName: target } : target;
      const folder = (q.folderName || q.extensionId || '').replace(/\.obox$/i, '').replace(/[^a-zA-Z0-9._-]/g, '');
      if (!folder) return { ok: true, found: false, content: '' };
      try {
        const res = await fetch(`/extensions/${encodeURIComponent(folder)}/README.md`);
        if (res.ok) {
          const text = await res.text();
          if (text && !text.trim().startsWith('<!doctype') && !text.trim().startsWith('<html')) {
            return { ok: true, found: true, content: text };
          }
        }
      } catch {
        // ignore in web preview
      }
      return { ok: true, found: false, content: '' };
    },
    uninstallUserExtension: async (
      payload: string | { folderName: string; extensionId?: string; appIds?: string[] },
    ) => {
      const folderName = typeof payload === 'string' ? payload : payload?.folderName ?? '';
      return folderName.toLowerCase().endsWith('.obox')
        ? { ok: false, error: '禁止卸载系统扩展。' }
        : { ok: true };
    },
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
      packages: {
        numpy: null,
        pandas: null,
        matplotlib: null,
        pip: null,
        paramiko: null,
        nuitka: null,
      },
      error: 'Embedded Python 3.14t + Rust PyO3 (.pyd) requires the Electron desktop obox runtime.',
    }),
    pyWebAggCommand: async () => ({
      ok: false,
      error: 'Matplotlib WebAgg (Rust PyO3 .pyd) requires the Electron desktop obox runtime.',
      messages: [],
      backend: 'matplotlib-webagg',
    }),
    pyListPackages: async () => ({
      ok: false,
      pythonPath: null,
      pythonVersion: '3.14t',
      pipVersion: null,
      packages: [],
      error: 'Embedded Python pip package management requires the Electron desktop obox runtime.',
    }),
    pyInstallPackage: async (pkgSpec: string) => ({
      ok: false,
      package: pkgSpec,
      stdout: '',
      stderr: 'Embedded Python pip install requires the Electron desktop obox runtime.',
      durationMs: 0,
      error: 'Embedded Python pip install requires the Electron desktop obox runtime.',
    }),
    pyUninstallPackage: async (pkgName: string) => ({
      ok: false,
      package: pkgName,
      stdout: '',
      stderr: 'Embedded Python pip uninstall requires the Electron desktop obox runtime.',
      durationMs: 0,
      error: 'Embedded Python pip uninstall requires the Electron desktop obox runtime.',
    }),
    pyCallFile: async (payload: { filePath: string; functionName: string; moduleName?: string }) => ({
      ok: false,
      result: null,
      resultRepr: null,
      stdout: '',
      stderr: 'Calling Python .py/.pyd files requires the Electron desktop obox runtime.',
      filePath: String(payload?.filePath ?? ''),
      fileType: String(payload?.filePath ?? '').toLowerCase().endsWith('.py') ? ('py' as const) : ('pyd' as const),
      moduleName: String(payload?.moduleName ?? ''),
      functionName: String(payload?.functionName ?? ''),
      durationMs: 0,
      runtime: 'python3.14t-pyo3',
      error: 'Calling Python .py/.pyd files requires the Electron desktop obox runtime.',
    }),
    pyRunFile: async () => ({
      ok: false,
      stdout: '',
      stderr: 'Running Python files requires the Electron desktop obox runtime.',
      usesMatplotlib: false,
      recommendedBackend: 'python3.14t-pyo3' as const,
      durationMs: 0,
      runtime: 'python3.14t-pyo3',
      error: 'Running Python files requires the Electron desktop obox runtime.',
    }),
    pyCompileToPyd: async (payload: { sourcePath: string; outputDir?: string; outputName?: string }) => ({
      ok: false,
      sourcePath: String(payload?.sourcePath ?? ''),
      outputDir: String(payload?.outputDir ?? ''),
      outputPath: null,
      moduleName: String(payload?.outputName ?? ''),
      stdout: '',
      stderr: 'Compiling Python files to .pyd via Nuitka requires the Electron desktop obox runtime.',
      durationMs: 0,
      error: 'Compiling Python files to .pyd via Nuitka requires the Electron desktop obox runtime.',
    }),
    pyAnalyzeOix: async (oixPath: string) => ({
      ok: false,
      oixPath: String(oixPath ?? ''),
      fileName: String(oixPath ?? '').split(/[\\/]/).pop() ?? '',
      archiveSizeBytes: 0,
      rootPrefix: '',
      manifest: null,
      pythonFiles: [],
      existingBinaries: [],
      totalEntries: 0,
      otherFilesCount: 0,
      pythonReady: false,
      nuitkaVersion: null,
      pythonVersion: null,
      targetPlatform: 'web',
      binaryExt: '.pyd' as const,
      error: 'Analyzing .oix Python packages requires the Electron desktop obox runtime.',
    }),
    pyCompileOix: async (payload: { sourceOixPath: string }) => ({
      ok: false,
      sourceOixPath: String(payload?.sourceOixPath ?? ''),
      outputOixPath: null,
      outputSizeBytes: 0,
      compiledModules: [],
      removedPyCount: 0,
      remainingPyCount: 0,
      manifestUpdated: false,
      updatedMain: null,
      totalDurationMs: 0,
      logs: '',
      error: 'Compiling .oix Python packages with Nuitka requires the Electron desktop obox runtime.',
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

function createWebNetAndAiFallback() {
  let proxyConfig: ProxyConfig = {
    enabled: false,
    url: '',
    strictSSL: true,
    bypassList: 'localhost,127.0.0.1,::1',
  };
  let aiConfig: AiConfig = {
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: 'gpt-4o-mini',
    contextLength: 128000,
    maxTokens: 4096,
    temperature: 0.7,
    systemPrompt: '',
  };

  const toPublicAi = () => ({
    provider: aiConfig.provider,
    baseUrl: aiConfig.baseUrl,
    model: aiConfig.model,
    contextLength: aiConfig.contextLength,
    maxTokens: aiConfig.maxTokens,
    temperature: aiConfig.temperature,
    systemPrompt: aiConfig.systemPrompt,
    configured: Boolean(aiConfig.apiKey),
  });

  return {
    getProxyConfig: async () => ({ ...proxyConfig }),
    setProxyConfig: async (patch: Partial<ProxyConfig>) => {
      proxyConfig = { ...proxyConfig, ...patch };
      return { ...proxyConfig };
    },
    testProxyConnection: async () => ({
      ok: false,
      proxied: false,
      latencyMs: 0,
      message: 'Proxy testing requires the Electron desktop obox runtime.',
      error: 'Proxy testing requires the Electron desktop obox runtime.',
    }),
    netFetch: async (url: string, options?: NetFetchOptions) => {
      try {
        const res = await fetch(url, {
          method: options?.method ?? 'GET',
          headers: options?.headers,
          body: typeof options?.body === 'string' ? options.body : undefined,
        });
        const headers: Record<string, string> = {};
        res.headers.forEach((v, k) => {
          headers[k] = v;
        });
        const body = await res.text();
        return {
          ok: res.ok,
          status: res.status,
          statusText: res.statusText,
          url: res.url || url,
          headers,
          body,
          proxied: false,
        };
      } catch (err) {
        return {
          ok: false,
          status: 0,
          statusText: 'Network Error',
          url,
          headers: {},
          body: '',
          proxied: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
    netDownloadFile: async (url: string, destPath: string) => ({
      ok: false,
      status: 0,
      url,
      filePath: destPath,
      fileName: destPath.split(/[\\/]/).pop() || '',
      size: 0,
      proxied: false,
      error: 'Streaming file download requires the Electron desktop obox runtime.',
    }),
    onNetDownloadProgress: () => () => {},
    updaterGetAppInfo: async () => ({
      appVersion: '1.0.0',
      platform: 'web',
      arch: 'x64',
      isPackaged: false,
      updatesDir: '~/obox/updates',
    }),
    updaterDownloadToStaging: async (opts: { url: string; fileName: string }) => ({
      ok: false,
      filePath: '',
      fileName: opts?.fileName || '',
      size: 0,
      error: 'Downloading desktop updates requires the Electron desktop obox runtime.',
    }),
    updaterInstallDownloaded: async (opts: { filePath: string }) => ({
      ok: false,
      launched: false,
      filePath: opts?.filePath || '',
      error: 'Installing desktop updates requires the Electron desktop obox runtime.',
    }),
    onUpdaterDownloadProgress: () => () => {},
    setAiConfig: async (patch: Partial<AiConfig>) => {
      aiConfig = { ...aiConfig, ...patch };
      return toPublicAi();
    },
    getAiConfig: async () => toPublicAi(),
    aiListModels: async (override?: Partial<AiConfig>) => {
      const cfg = override ? { ...aiConfig, ...override } : aiConfig;
      return {
        ok: false,
        unsupported: true,
        provider: cfg.provider,
        models: [],
        error: 'Model auto-fetch in browser preview may be blocked by CORS; run in desktop obox or enter model manually.',
      };
    },
    aiChat: async (request: AiChatRequest, override?: Partial<AiConfig>) => {
      const cfg = override ? { ...aiConfig, ...override } : aiConfig;
      return {
        ok: false,
        content: '',
        provider: cfg.provider,
        model: request.model || cfg.model,
        durationMs: 0,
        error: 'Single-turn AI requests require the Electron desktop obox runtime (main-process proxy & key isolation).',
      };
    },
  };
}

function createWebServerFallback() {
  let status: WebServerStatus = {
    state: 'stopped',
    running: false,
    host: '127.0.0.1',
    port: 18080,
    url: null,
    startedAt: null,
    commandApiEnabled: true,
    apiToken: null,
    commandEndpoint: null,
  };
  const listeners = new Set<(next: WebServerStatus) => void>();
  const emit = (next: WebServerStatus) => {
    status = next;
    listeners.forEach((cb) => cb({ ...status }));
  };

  return {
    webServerGetStatus: async () => ({ ...status }),
    webServerStart: async (options?: WebServerStartOptions) => {
      const host = String(options?.host || status.host || '127.0.0.1').trim() || '127.0.0.1';
      const port = Number(options?.port || status.port || 18080);
      const commandApiEnabled =
        typeof options?.commandApiEnabled === 'boolean'
          ? options.commandApiEnabled
          : status.commandApiEnabled;
      const next: WebServerStatus = {
        state: 'error',
        running: false,
        host,
        port,
        url: null,
        startedAt: null,
        commandApiEnabled,
        apiToken: null,
        commandEndpoint: null,
        error: 'Web 服务需要在 Electron 桌面版 obox 后台进程中启动。',
      };
      emit(next);
      return next;
    },
    webServerStop: async () => {
      const next: WebServerStatus = {
        state: 'stopped',
        running: false,
        host: status.host,
        port: status.port,
        url: null,
        startedAt: null,
        commandApiEnabled: status.commandApiEnabled,
        apiToken: null,
        commandEndpoint: null,
      };
      emit(next);
      return next;
    },
    webServerToggle: async (options?: WebServerStartOptions) => {
      if (status.running) {
        const next: WebServerStatus = {
          state: 'stopped',
          running: false,
          host: status.host,
          port: status.port,
          url: null,
          startedAt: null,
          commandApiEnabled: status.commandApiEnabled,
          apiToken: null,
          commandEndpoint: null,
        };
        emit(next);
        return next;
      }
      const host = String(options?.host || status.host || '127.0.0.1').trim() || '127.0.0.1';
      const port = Number(options?.port || status.port || 18080);
      const commandApiEnabled =
        typeof options?.commandApiEnabled === 'boolean'
          ? options.commandApiEnabled
          : status.commandApiEnabled;
      const next: WebServerStatus = {
        state: 'error',
        running: false,
        host,
        port,
        url: null,
        startedAt: null,
        commandApiEnabled,
        apiToken: null,
        commandEndpoint: null,
        error: 'Web 服务需要在 Electron 桌面版 obox 后台进程中启动。',
      };
      emit(next);
      return next;
    },
    webServerRotateToken: async () => ({ ...status }),
    webServerSyncState: async () => true,
    onWebServerStatusChange: (cb: (next: WebServerStatus) => void) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    onWebServerSettingUpdated: () => () => {},
    onWebServerCommandRequest: () => () => {},
    replyWebServerCommandResult: async () => false,
  };
}

function createWebShortcutsAndTrayFallback() {
  let trayState: TrayMenuStateIpcPayload = {
    items: [],
    locale: 'zh-CN',
    themeId: 'obsidian-slate',
  };
  return {
    syncGlobalShortcuts: async (regs: Array<{ id: string }>) => ({
      registered: regs.map((r) => r.id),
      failed: {} as Record<string, string>,
    }),
    onGlobalShortcutTriggered: () => () => {},
    syncTrayMenuItems: async (items: typeof trayState.items) => {
      trayState = { ...trayState, items };
      return true;
    },
    syncTrayMenuAppearance: async (opts: {
      locale?: string;
      themeId?: string;
      resolvedTheme?: TrayMenuResolvedThemeIpcPayload;
      fontSize?: number;
      fontFamily?: string;
    }) => {
      trayState = {
        ...trayState,
        locale: opts.locale ?? trayState.locale,
        themeId: opts.themeId ?? trayState.themeId,
        resolvedTheme: opts.resolvedTheme ?? trayState.resolvedTheme,
        fontSize: opts.fontSize ?? trayState.fontSize,
        fontFamily: opts.fontFamily ?? trayState.fontFamily,
      };
      return true;
    },
    getTrayMenuState: async () => ({ ...trayState }),
    resizeTrayMenu: async () => true,
    triggerTrayMenuItem: async () => true,
    hideTrayMenu: async () => true,
    onTrayMenuUpdate: () => () => {},
    onTrayMenuCommand: () => () => {},
  };
}

function createWebSecurityAndSandboxFallback() {
  const STORAGE_KEY = 'obox.web.permissions.v2';
  const builtInDefs: PermissionDefinitionItem[] = [
    { id: 'obox.permission.FS_READ', name: 'Read External Files', nameZh: '读取扩展外部文件', description: 'Read files and folders outside the extension directory and its storage folder.', descriptionZh: '读取扩展自身安装目录和存储目录以外的本地文件或文件夹。', group: 'filesystem', risk: 'high', defaultMode: 'ask', builtIn: true },
    { id: 'obox.permission.FS_WRITE', name: 'Modify External Files', nameZh: '修改扩展外部文件', description: 'Create, edit, or delete files and folders outside the extension directory and its storage folder.', descriptionZh: '在扩展自身目录和存储目录以外创建、写入或删除本地文件与目录。', group: 'filesystem', risk: 'critical', defaultMode: 'ask', builtIn: true },
    { id: 'obox.permission.NET_ACCESS', name: 'Outbound Network Access', nameZh: '访问外部网络', description: 'Send HTTP/HTTPS requests to external servers via the obox network proxy.', descriptionZh: '通过 obox 代理层向外部服务器发起 HTTP/HTTPS 网络请求。', group: 'network', risk: 'medium', defaultMode: 'ask', builtIn: true },
    { id: 'obox.permission.NET_LOCAL', name: 'Local & LAN Network Access', nameZh: '访问本机及局域网地址', description: 'Connect to localhost or private LAN addresses (excluding obox internal bridge ports).', descriptionZh: '访问本机回环或内网/局域网服务（obox 内部通信端口始终强制隔离禁止）。', group: 'network', risk: 'high', defaultMode: 'ask', builtIn: true },
    { id: 'obox.permission.SSH_SFTP', name: 'SSH / SFTP Remote Access', nameZh: 'SSH / SFTP 远程文件访问', description: 'Connect to remote servers over SSH/SFTP and browse or select remote files.', descriptionZh: '通过 SSH/SFTP 连接远程主机并浏览、选择远程文件或目录。', group: 'network', risk: 'high', defaultMode: 'ask', builtIn: true },
    { id: 'obox.permission.AI_CHAT', name: 'AI Model Invocation', nameZh: '调用全局 AI 模型', description: 'Send single-turn prompts to the configured AI provider via the host proxy.', descriptionZh: '通过宿主代理调用全局配置的 AI 模型（扩展不会获取真实 API Key）。', group: 'compute', risk: 'medium', defaultMode: 'ask', builtIn: true },
    { id: 'obox.permission.PYTHON_EXEC', name: 'Python 3.14t Runtime', nameZh: '执行内置 Python 代码', description: 'Execute Python scripts or compiled .pyd/.so modules inside the sandboxed runtime.', descriptionZh: '在受审计钩子约束的内置 Python 3.14t 运行时中执行脚本或模块。', group: 'compute', risk: 'high', defaultMode: 'ask', builtIn: true },
    { id: 'obox.permission.PYTHON_PIP', name: 'Python Package Management', nameZh: '管理 Python 依赖包 (pip)', description: 'Install or uninstall Python packages in the embedded Python 3.14t environment.', descriptionZh: '向内置 Python 3.14t 环境安装或卸载第三方 pip 依赖包。', group: 'compute', risk: 'critical', defaultMode: 'ask', builtIn: true },
    { id: 'obox.permission.NATIVE_EXEC', name: 'Native Rust N-API Compute & Render', nameZh: '调用 Rust N-API 原生能力', description: 'Invoke Rust background tasks, offscreen rendering, and native compute bridges.', descriptionZh: '调用宿主 Rust N-API 后台任务队列与离屏渲染加速能力。', group: 'compute', risk: 'medium', defaultMode: 'ask', builtIn: true },
    { id: 'obox.permission.CLIPBOARD_READ', name: 'Read Clipboard', nameZh: '读取系统剪贴板', description: 'Read text currently stored in the system clipboard.', descriptionZh: '读取当前系统剪贴板中的文本内容。', group: 'system', risk: 'medium', defaultMode: 'ask', builtIn: true },
    { id: 'obox.permission.CLIPBOARD_WRITE', name: 'Write Clipboard', nameZh: '写入系统剪贴板', description: 'Copy text or images into the system clipboard.', descriptionZh: '将文本或图片写入系统剪贴板。', group: 'system', risk: 'low', defaultMode: 'allow_while_using', builtIn: true },
    { id: 'obox.permission.SCREEN_CAPTURE', name: 'Screen Capture & Overlay', nameZh: '屏幕捕获与区域录制', description: 'Capture screen images or select screen regions.', descriptionZh: '捕获桌面屏幕图像或启动区域截图/录制遮罩。', group: 'system', risk: 'high', defaultMode: 'ask', builtIn: true },
    { id: 'obox.permission.SHELL_OPEN', name: 'Open External Apps & Links', nameZh: '打开外部程序与链接', description: 'Open external URLs or launch external applications.', descriptionZh: '使用操作系统默认应用打开外部链接、本地文件或远程桌面。', group: 'system', risk: 'high', defaultMode: 'ask', builtIn: true },
    { id: 'obox.permission.WINDOW_CUSTOMIZE', name: 'Customize Window Appearance', nameZh: '个性化窗口定制', description: 'Modify window opacity, material, always-on-top, and frame.', descriptionZh: '修改窗口透明度、背景材质、置顶和样式。', group: 'window', risk: 'low', defaultMode: 'allow_while_using', builtIn: true },
    { id: 'obox.permission.NOTIFICATIONS', name: 'Desktop Notifications', nameZh: '桌面通知提醒', description: 'Show bottom-right desktop notifications.', descriptionZh: '在右下角显示桌面通知弹窗。', group: 'system', risk: 'low', defaultMode: 'allow_always', builtIn: true },
  ];

  const defs = new Map<string, PermissionDefinitionItem>(builtInDefs.map((d) => [d.id, d]));
  const persistedModes = new Map<string, Record<string, PermissionModeValue>>();
  const sessionModes = new Map<string, Record<string, PermissionModeValue>>();
  const declaredByExt = new Map<string, Set<string>>();
  const metaByExt = new Map<string, { extensionName?: string; runtime?: 'js' | 'rust' | 'python' | 'theme' }>();
  const statsByKey = new Map<string, { lastRequestedAt?: number; lastTarget?: string; deniedCount: number }>();
  const auditLog: PermissionAuditLogItem[] = [];
  const listeners = new Set<(payload: { extensionId?: string; permission?: string }) => void>();

  const loadStore = () => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, Record<string, PermissionModeValue>>;
      for (const [extId, modes] of Object.entries(parsed)) {
        if (modes && typeof modes === 'object') {
          persistedModes.set(extId, { ...modes });
        }
      }
    } catch {
      // Ignore storage errors
    }
  };
  const saveStore = () => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(persistedModes.entries())));
      }
    } catch {
      // Ignore storage errors
    }
  };
  loadStore();

  const getEffectiveMode = (extId: string, permId: string): PermissionModeValue => {
    const isSys = extId.endsWith('.obox');
    const persisted = persistedModes.get(extId)?.[permId];
    if (persisted) return persisted;
    const sess = sessionModes.get(extId)?.[permId];
    if (sess) return sess;
    if (isSys) return 'allow_always';
    return defs.get(permId)?.defaultMode ?? 'ask';
  };

  const modeToStatus = (mode: PermissionModeValue): 'granted' | 'denied' | 'prompt' => {
    if (mode === 'allow_always' || mode === 'allow_while_using') return 'granted';
    if (mode === 'deny') return 'denied';
    return 'prompt';
  };

  const buildSnapshot = (extId: string): ExtensionPermissionSnapshot => {
    const isSystem = extId.endsWith('.obox');
    const meta = metaByExt.get(extId);
    const declared = declaredByExt.get(extId) ?? new Set<string>();
    const pModes = persistedModes.get(extId) ?? {};
    const sModes = sessionModes.get(extId) ?? {};
    const allIds = new Set<string>([
      ...defs.keys(),
      ...declared,
      ...Object.keys(pModes),
      ...Object.keys(sModes),
    ]);
    const effective: ExtensionPermissionSnapshot['effective'] = {};
    for (const permId of allIds) {
      const mode = getEffectiveMode(extId, permId);
      const st = statsByKey.get(`${extId}::${permId}`);
      effective[permId] = {
        mode,
        status: modeToStatus(mode),
        declared: declared.has(permId),
        lastRequestedAt: st?.lastRequestedAt,
        lastTarget: st?.lastTarget,
        deniedCount: st?.deniedCount ?? 0,
      };
    }
    return {
      extensionId: extId,
      extensionName: meta?.extensionName,
      runtime: meta?.runtime,
      isSystem,
      declaredPermissions: Array.from(declared),
      persistedModes: { ...pModes },
      sessionModes: { ...sModes },
      effective,
    };
  };

  const pushAudit = (entry: Omit<PermissionAuditLogItem, 'id' | 'timestamp'>) => {
    auditLog.unshift({
      id: `audit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      ...entry,
    });
    if (auditLog.length > 200) auditLog.length = 200;
  };

  const emitChange = (extensionId?: string, permission?: string) => {
    listeners.forEach((cb) => cb({ extensionId, permission }));
  };

  return {
    permissionsListDefinitions: async () => Array.from(defs.values()),
    permissionsListAll: async (knownExtensionIds?: string[]) => {
      const ids = new Set<string>([
        ...(knownExtensionIds ?? []),
        ...persistedModes.keys(),
        ...sessionModes.keys(),
        ...declaredByExt.keys(),
        ...metaByExt.keys(),
      ]);
      return Array.from(ids)
        .sort((a, b) => a.localeCompare(b))
        .map((id) => buildSnapshot(id));
    },
    permissionsGetExtension: async (extensionId: string) => buildSnapshot(extensionId),
    permissionsSet: async (payload: {
      extensionId: string;
      permission: string;
      mode: PermissionModeValue;
    }) => {
      const pMap = { ...(persistedModes.get(payload.extensionId) ?? {}) };
      const sMap = { ...(sessionModes.get(payload.extensionId) ?? {}) };
      if (payload.mode === 'allow_while_using') {
        delete pMap[payload.permission];
        sMap[payload.permission] = 'allow_while_using';
      } else if (payload.mode === 'allow_once') {
        pMap[payload.permission] = 'ask';
        delete sMap[payload.permission];
      } else {
        delete sMap[payload.permission];
        pMap[payload.permission] = payload.mode;
      }
      persistedModes.set(payload.extensionId, pMap);
      sessionModes.set(payload.extensionId, sMap);
      saveStore();
      pushAudit({
        extensionId: payload.extensionId,
        permission: payload.permission,
        action: 'set',
        allowed: payload.mode === 'allow_always' || payload.mode === 'allow_while_using',
        mode: payload.mode,
      });
      emitChange(payload.extensionId, payload.permission);
      return buildSnapshot(payload.extensionId);
    },
    permissionsReset: async (extensionId: string) => {
      persistedModes.delete(extensionId);
      sessionModes.delete(extensionId);
      saveStore();
      pushAudit({
        extensionId,
        permission: '*',
        action: 'reset',
        allowed: true,
        mode: 'ask',
      });
      emitChange(extensionId);
      return buildSnapshot(extensionId);
    },
    permissionsRegister: async (payload: {
      extensionId: string;
      definition: CustomPermissionRegisterPayload;
    }) => {
      const id = String(payload.definition?.id || '').trim();
      if (!id) return { ok: false, error: 'Permission id is required.' };
      const item: PermissionDefinitionItem = {
        id,
        name: payload.definition.name || id,
        nameZh: payload.definition.nameZh || payload.definition.name || id,
        description: payload.definition.description || '',
        descriptionZh: payload.definition.descriptionZh || payload.definition.description || '',
        group: payload.definition.group || 'custom',
        risk: payload.definition.risk || 'medium',
        defaultMode: payload.definition.defaultMode || 'ask',
        builtIn: false,
        ownerExtensionId: payload.extensionId,
      };
      defs.set(id, item);
      const decl = declaredByExt.get(payload.extensionId) ?? new Set<string>();
      decl.add(id);
      declaredByExt.set(payload.extensionId, decl);
      emitChange(payload.extensionId, id);
      return { ok: true, definition: item };
    },
    permissionsSyncManifest: async (payload: {
      extensionId: string;
      extensionName?: string;
      runtime?: 'js' | 'rust' | 'python' | 'theme';
      permissions?: string[];
      customPermissions?: CustomPermissionRegisterPayload[];
    }) => {
      metaByExt.set(payload.extensionId, {
        extensionName: payload.extensionName,
        runtime: payload.runtime,
      });
      const decl = declaredByExt.get(payload.extensionId) ?? new Set<string>();
      if (Array.isArray(payload.permissions)) {
        for (const p of payload.permissions) decl.add(p);
      }
      if (Array.isArray(payload.customPermissions)) {
        for (const cp of payload.customPermissions) {
          if (!cp.id) continue;
          defs.set(cp.id, {
            id: cp.id,
            name: cp.name || cp.id,
            nameZh: cp.nameZh || cp.name || cp.id,
            description: cp.description || '',
            descriptionZh: cp.descriptionZh || cp.description || '',
            group: cp.group || 'custom',
            risk: cp.risk || 'medium',
            defaultMode: cp.defaultMode || 'ask',
            builtIn: false,
            ownerExtensionId: payload.extensionId,
          });
          decl.add(cp.id);
        }
      }
      declaredByExt.set(payload.extensionId, decl);
      return true;
    },
    permissionsCheck: async (payload: { extensionId: string; permission: string }) => {
      const mode = getEffectiveMode(payload.extensionId, payload.permission);
      const status = modeToStatus(mode);
      return {
        permission: payload.permission,
        status,
        mode,
        granted: status === 'granted',
        implicit: payload.extensionId.endsWith('.obox') && status === 'granted',
      };
    },
    permissionsRequest: async (payload: {
      extensionId: string;
      permission: string;
      rationale?: string;
      target?: string;
    }) => {
      const mode = getEffectiveMode(payload.extensionId, payload.permission);
      const key = `${payload.extensionId}::${payload.permission}`;
      const st = statsByKey.get(key) ?? { deniedCount: 0 };
      st.lastRequestedAt = Date.now();
      if (payload.target) st.lastTarget = payload.target;
      statsByKey.set(key, st);

      if (mode === 'deny') {
        st.deniedCount += 1;
        pushAudit({
          extensionId: payload.extensionId,
          permission: payload.permission,
          action: 'request',
          allowed: false,
          mode: 'deny',
          prompted: false,
          target: payload.target,
          reason: payload.rationale,
        });
        return {
          permission: payload.permission,
          status: 'denied' as const,
          mode: 'deny' as const,
          granted: false,
          prompted: false,
          decision: 'deny' as const,
        };
      }
      const sMap = { ...(sessionModes.get(payload.extensionId) ?? {}) };
      sMap[payload.permission] = 'allow_while_using';
      sessionModes.set(payload.extensionId, sMap);
      pushAudit({
        extensionId: payload.extensionId,
        permission: payload.permission,
        action: 'request',
        allowed: true,
        mode: 'allow_while_using',
        prompted: true,
        target: payload.target,
        reason: payload.rationale,
      });
      emitChange(payload.extensionId, payload.permission);
      return {
        permission: payload.permission,
        status: 'granted' as const,
        mode: 'allow_while_using' as const,
        granted: true,
        prompted: true,
        decision: 'allow_while_using' as const,
      };
    },
    permissionsRequestMany: async (payload: {
      extensionId: string;
      permissions: string[];
      rationale?: string;
    }) => {
      const out: Record<
        string,
        {
          permission: string;
          status: 'granted' | 'denied' | 'prompt';
          mode: PermissionModeValue;
          granted: boolean;
          prompted: boolean;
          decision: 'allow_always' | 'allow_while_using' | 'allow_once' | 'deny';
        }
      > = {};
      for (const perm of payload.permissions) {
        const mode = getEffectiveMode(payload.extensionId, perm);
        if (mode === 'deny') {
          out[perm] = {
            permission: perm,
            status: 'denied',
            mode: 'deny',
            granted: false,
            prompted: false,
            decision: 'deny',
          };
        } else {
          const sMap = { ...(sessionModes.get(payload.extensionId) ?? {}) };
          sMap[perm] = 'allow_while_using';
          sessionModes.set(payload.extensionId, sMap);
          out[perm] = {
            permission: perm,
            status: 'granted',
            mode: 'allow_while_using',
            granted: true,
            prompted: true,
            decision: 'allow_while_using',
          };
        }
      }
      emitChange(payload.extensionId);
      return out;
    },
    permissionsShouldShowRationale: async (payload: { extensionId: string; permission: string }) => {
      const st = statsByKey.get(`${payload.extensionId}::${payload.permission}`);
      const mode = getEffectiveMode(payload.extensionId, payload.permission);
      return (st?.deniedCount ?? 0) > 0 && mode !== 'deny';
    },
    permissionsGetAuditLog: async (extensionId?: string) =>
      extensionId ? auditLog.filter((item) => item.extensionId === extensionId) : [...auditLog],
    onPermissionsChanged: (cb: (payload: { extensionId?: string; permission?: string }) => void) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    sandboxActivateExtension: async (payload: { extensionId: string }) => ({
      ok: false,
      extensionId: payload.extensionId,
      registeredCommands: [],
      error: 'Main-process Node.js extension sandbox requires Electron desktop runtime.',
    }),
    sandboxInvokeExtensionCommand: async () => ({
      ok: false,
      error: 'Main-process Node.js extension sandbox requires Electron desktop runtime.',
    }),
    sandboxDeactivateExtension: async () => true,
    sandboxListActive: async () => [],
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
    ...createWebNetAndAiFallback(),
    ...createWebServerFallback(),
    ...createWebShortcutsAndTrayFallback(),
    ...createWebSecurityAndSandboxFallback(),
  };
}
