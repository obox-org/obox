import { getOboxNativeAddon, getOboxNativeAddonPath } from '../native/oboxNative';
import {
  analyzeOixPythonPackage,
  compileOixPythonPackage,
  type OixPyCompileOptions,
} from '../python/oixPyCompiler';
import {
  callPythonFileFunction,
  compilePythonToPyd,
  execPythonNative,
  getPythonRuntimeInfo,
  installPythonPackage,
  invokeMatplotlibWebAgg,
  listPythonPackages,
  runPythonFile,
  uninstallPythonPackage,
  type MainPyCallFileOptions,
  type MainPyCompilePydOptions,
  type MainPyRunFileOptions,
} from '../python/pyRuntime';
import { OBOX_PERMISSIONS } from '../system/permissionManager';
import { asRecord, type RegisterIpcDeps } from './types';

function requireNativeAddon() {
  const native = getOboxNativeAddon();
  if (!native) {
    throw new Error('Rust NAPI native addon is not loaded. Run "npm run build:native".');
  }
  return native;
}

function toNodeBuffer(bytes?: Uint8Array): Buffer {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array();
  return Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
}

function mapFrameResponse(frame: {
  width: number;
  height: number;
  rgba: Buffer | Uint8Array;
  durationMs: number;
  renderer: string;
}) {
  return {
    width: frame.width,
    height: frame.height,
    rgba: new Uint8Array(frame.rgba),
    durationMs: frame.durationMs,
    renderer: frame.renderer,
  };
}

function registerPythonAndDebugHandlers(deps: RegisterIpcDeps): void {
  const { ipcMain } = deps;

  ipcMain.handle('py:exec', async (_event, rawPayload) => {
    const payload = asRecord<{
      code?: string;
      globals?: Record<string, unknown>;
      timeoutMs?: number;
      forceNative?: boolean;
      extensionId?: string;
    }>(rawPayload);
    if (payload.extensionId && deps.permissionManager) {
      await deps.permissionManager.enforcePermission(
        payload.extensionId,
        OBOX_PERMISSIONS.PYTHON_EXEC,
      );
    }
    return execPythonNative(
      String(payload.code ?? ''),
      {
        globals: payload.globals,
        timeoutMs: payload.timeoutMs,
        forceNative: payload.forceNative,
      },
      deps.app,
    );
  });

  ipcMain.handle('py:runtime-info', async () => getPythonRuntimeInfo(deps.app));

  ipcMain.handle('py:webagg', async (_event, rawCommand) => {
    const command = asRecord<Record<string, unknown>>(rawCommand);
    const extId = typeof command.extensionId === 'string' ? command.extensionId : undefined;
    if (extId && deps.permissionManager) {
      await deps.permissionManager.enforcePermission(extId, OBOX_PERMISSIONS.PYTHON_EXEC);
    }
    return invokeMatplotlibWebAgg(command, deps.app);
  });

  ipcMain.handle('py:list-packages', async () => listPythonPackages(deps.app));

  ipcMain.handle('py:install-package', async (_event, rawSpec, rawExtId) => {
    if (typeof rawExtId === 'string' && rawExtId.trim() && deps.permissionManager) {
      await deps.permissionManager.enforcePermission(
        rawExtId.trim(),
        OBOX_PERMISSIONS.PYTHON_PIP,
        { target: String(rawSpec ?? '') },
      );
    }
    return installPythonPackage(String(rawSpec ?? ''), deps.app);
  });

  ipcMain.handle('py:uninstall-package', async (_event, rawName, rawExtId) => {
    if (typeof rawExtId === 'string' && rawExtId.trim() && deps.permissionManager) {
      await deps.permissionManager.enforcePermission(
        rawExtId.trim(),
        OBOX_PERMISSIONS.PYTHON_PIP,
        { target: String(rawName ?? '') },
      );
    }
    return uninstallPythonPackage(String(rawName ?? ''), deps.app);
  });

  ipcMain.handle('py:call-file', async (_event, rawPayload) => {
    const payload = asRecord<MainPyCallFileOptions & { extensionId?: string }>(rawPayload);
    let filePath = String(payload.filePath ?? '');
    if (payload.extensionId) {
      if (deps.permissionManager) {
        await deps.permissionManager.enforcePermission(
          payload.extensionId,
          OBOX_PERMISSIONS.PYTHON_EXEC,
          { target: filePath },
        );
      }
      filePath = await deps.fsGuard.assertAuthorized({
        extensionId: payload.extensionId,
        operation: 'readFile',
        targetPath: filePath,
      });
    }
    return callPythonFileFunction(
      {
        ...payload,
        filePath,
        functionName: String(payload.functionName ?? ''),
      },
      deps.app,
    );
  });

  ipcMain.handle('py:run-file', async (_event, rawPayload) => {
    const payload = asRecord<{ filePath?: string; extensionId?: string } & MainPyRunFileOptions>(
      rawPayload,
    );
    let filePath = String(payload.filePath ?? '');
    if (payload.extensionId) {
      if (deps.permissionManager) {
        await deps.permissionManager.enforcePermission(
          payload.extensionId,
          OBOX_PERMISSIONS.PYTHON_EXEC,
          { target: filePath },
        );
      }
      filePath = await deps.fsGuard.assertAuthorized({
        extensionId: payload.extensionId,
        operation: 'readFile',
        targetPath: filePath,
      });
    }
    return runPythonFile(filePath, payload, deps.app);
  });

  ipcMain.handle('py:compile-pyd', async (_event, rawPayload) => {
    const payload = asRecord<MainPyCompilePydOptions & { extensionId?: string }>(rawPayload);
    let sourcePath = String(payload.sourcePath ?? '');
    if (payload.extensionId) {
      if (deps.permissionManager) {
        await deps.permissionManager.enforcePermission(
          payload.extensionId,
          OBOX_PERMISSIONS.PYTHON_EXEC,
          { target: sourcePath },
        );
      }
      sourcePath = await deps.fsGuard.assertAuthorized({
        extensionId: payload.extensionId,
        operation: 'readFile',
        targetPath: sourcePath,
      });
    }
    return compilePythonToPyd(
      {
        ...payload,
        sourcePath,
      },
      deps.app,
    );
  });

  ipcMain.handle('py:analyze-oix', async (_event, rawOixPath) =>
    analyzeOixPythonPackage(String(rawOixPath ?? ''), deps.app),
  );

  ipcMain.handle('py:compile-oix', async (_event, rawPayload) => {
    const payload = asRecord<OixPyCompileOptions>(rawPayload);
    return compileOixPythonPackage(
      {
        ...payload,
        sourceOixPath: String(payload.sourceOixPath ?? ''),
      },
      deps.app,
    );
  });

  const resolveDebugTargetWindow = (event: unknown) => {
    const sender = (event as { sender?: unknown } | null)?.sender;
    if (sender) {
      const child = deps.childManager.getWindows().find((w) => w.webContents === sender);
      if (child && !child.isDestroyed()) return child;
    }
    const main = deps.getMainWindow();
    return main && !main.isDestroyed() ? main : null;
  };

  ipcMain.handle('debug:open-devtools', (event, rawMode) => {
    const win = resolveDebugTargetWindow(event);
    if (!win) return false;
    const mode =
      rawMode === 'bottom' || rawMode === 'undocked' || rawMode === 'detach' ? rawMode : 'right';
    win.webContents.openDevTools?.({ mode });
    return true;
  });

  ipcMain.handle('debug:close-devtools', (event) => {
    const win = resolveDebugTargetWindow(event);
    if (!win) return false;
    win.webContents.closeDevTools?.();
    return true;
  });

  ipcMain.handle('debug:toggle-devtools', (event) => {
    const win = resolveDebugTargetWindow(event);
    if (!win) return false;
    if (win.webContents.isDevToolsOpened?.()) {
      win.webContents.closeDevTools?.();
      return false;
    }
    const bounds = win.getBounds?.();
    const mode = bounds && bounds.width < 920 ? 'detach' : 'right';
    win.webContents.openDevTools?.({ mode });
    return true;
  });

  ipcMain.handle('debug:get-process-metrics', () => {
    const mem = process.memoryUsage();
    return {
      pid: process.pid,
      platform: process.platform,
      arch: process.arch,
      uptimeSec: Math.round(process.uptime()),
      nodeVersion: process.versions.node,
      electronVersion: process.versions.electron ?? null,
      isPackaged: Boolean(deps.app?.isPackaged),
      heapUsedMb: Number((mem.heapUsed / 1048576).toFixed(2)),
      heapTotalMb: Number((mem.heapTotal / 1048576).toFixed(2)),
      rssMb: Number((mem.rss / 1048576).toFixed(2)),
    };
  });
}

function registerTaskQueueHandlers(deps: RegisterIpcDeps): void {
  const { ipcMain } = deps;

  ipcMain.handle('native:info', () => {
    const native = getOboxNativeAddon();
    if (!native) {
      return {
        loaded: false,
        addonPath: null,
        os: process.platform,
        arch: process.arch,
        crates: [],
      };
    }
    return { loaded: true, addonPath: getOboxNativeAddonPath(), ...native.nativeInfo() };
  });

  ipcMain.handle('tasks:submit', async (_event, rawKind, rawPayload, rawExtId) => {
    if (typeof rawExtId === 'string' && rawExtId.trim() && deps.permissionManager) {
      await deps.permissionManager.enforcePermission(
        rawExtId.trim(),
        OBOX_PERMISSIONS.NATIVE_EXEC,
        { target: String(rawKind ?? '') },
      );
    }
    const native = requireNativeAddon();
    if (typeof native.submitBackgroundTask !== 'function') {
      throw new Error('Rust NAPI task queue unavailable.');
    }
    const payloadJson =
      rawPayload === undefined
        ? undefined
        : typeof rawPayload === 'string'
          ? rawPayload
          : JSON.stringify(rawPayload);
    return native.submitBackgroundTask(String(rawKind || ''), payloadJson);
  });

  ipcMain.handle('tasks:get', (_event, rawTaskId) =>
    getOboxNativeAddon()?.getBackgroundTask?.(String(rawTaskId || '')) ?? null,
  );
  ipcMain.handle('tasks:list', () => getOboxNativeAddon()?.listBackgroundTasks?.() ?? []);
  ipcMain.handle('tasks:cancel', (_event, rawTaskId) =>
    getOboxNativeAddon()?.cancelBackgroundTask?.(String(rawTaskId || '')) ?? false,
  );
  ipcMain.handle('tasks:clear-finished', () =>
    getOboxNativeAddon()?.clearFinishedBackgroundTasks?.() ?? 0,
  );
}

function registerOffscreenRenderHandlers(deps: RegisterIpcDeps): void {
  const { ipcMain } = deps;

  ipcMain.handle('render:waveform', async (_event, rawOpts) => {
    const native = requireNativeAddon();
    const opts = asRecord<Parameters<typeof native.renderWaveformOffscreenAsync>[0]>(rawOpts);
    return mapFrameResponse(
      await native.renderWaveformOffscreenAsync(
        opts as Parameters<typeof native.renderWaveformOffscreenAsync>[0],
      ),
    );
  });

  ipcMain.handle('render:heatmap', async (_event, rawOpts) => {
    const native = requireNativeAddon();
    const opts = asRecord<Parameters<typeof native.renderHeatmapOffscreenAsync>[0]>(rawOpts);
    return mapFrameResponse(
      await native.renderHeatmapOffscreenAsync(
        opts as Parameters<typeof native.renderHeatmapOffscreenAsync>[0],
      ),
    );
  });

  ipcMain.handle('render:process-rgba', async (_event, rawPayload) => {
    const native = requireNativeAddon();
    const payload = asRecord<{
      rgba?: Uint8Array;
      width?: number;
      height?: number;
      options?: Parameters<typeof native.processRgbaOffscreenAsync>[3];
    }>(rawPayload);
    return mapFrameResponse(
      await native.processRgbaOffscreenAsync(
        toNodeBuffer(payload.rgba),
        Number(payload.width ?? 0),
        Number(payload.height ?? 0),
        payload.options ?? {},
      ),
    );
  });

  ipcMain.handle('render:encode-png', async (_event, rawPayload) => {
    const native = requireNativeAddon();
    const payload = asRecord<{ rgba?: Uint8Array; width?: number; height?: number }>(rawPayload);
    const pngBuf = await native.encodeRgbaToPngAsync(
      toNodeBuffer(payload.rgba),
      Number(payload.width ?? 0),
      Number(payload.height ?? 0),
    );
    return new Uint8Array(pngBuf);
  });
}

export function registerNativeIpcHandlers(deps: RegisterIpcDeps): void {
  registerPythonAndDebugHandlers(deps);
  registerTaskQueueHandlers(deps);
  registerOffscreenRenderHandlers(deps);
}
