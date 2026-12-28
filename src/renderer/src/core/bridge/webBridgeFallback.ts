import type {
  AiChatRequest,
  AiConfig,
  DesktopNotificationActionEvent,
  DesktopNotificationItem,
  DesktopNotificationOptions,
  NetFetchOptions,
  OboxElectronAPI,
  ProxyConfig,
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
      const next: WebServerStatus = {
        state: 'error',
        running: false,
        host,
        port,
        url: null,
        startedAt: null,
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
        };
        emit(next);
        return next;
      }
      const host = String(options?.host || status.host || '127.0.0.1').trim() || '127.0.0.1';
      const port = Number(options?.port || status.port || 18080);
      const next: WebServerStatus = {
        state: 'error',
        running: false,
        host,
        port,
        url: null,
        startedAt: null,
        error: 'Web 服务需要在 Electron 桌面版 obox 后台进程中启动。',
      };
      emit(next);
      return next;
    },
    webServerSyncState: async () => true,
    onWebServerStatusChange: (cb: (next: WebServerStatus) => void) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    onWebServerSettingUpdated: () => () => {},
  };
}

function createWebShortcutsAndTrayFallback() {
  let trayState = {
    items: [] as Array<{
      id: string;
      extensionId?: string;
      label: string;
      icon?: string;
      shortcut?: string;
      command?: string;
      args?: unknown[];
      order?: number;
      separatorBefore?: boolean;
      separatorAfter?: boolean;
      danger?: boolean;
      customHtml?: string;
      height?: number;
      builtInAction?: 'open-main' | 'show-launcher' | 'quit';
    }>,
    locale: 'zh-CN',
    themeId: 'obox-dark',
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
    syncTrayMenuAppearance: async (opts: { locale?: string; themeId?: string }) => {
      trayState = {
        ...trayState,
        locale: opts.locale ?? trayState.locale,
        themeId: opts.themeId ?? trayState.themeId,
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
  };
}
