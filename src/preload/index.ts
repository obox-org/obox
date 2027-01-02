/**
 * obox — Electron Preload Bridge (electron-vite: src/preload/index.ts)
 * Compiled to CommonJS (`out/preload/index.cjs`) so it runs cleanly under `sandbox: true`.
 * Exposes safe, context-isolated IPC methods on `window.electronAPI`.
 */

declare const require: (id: string) => unknown;

interface ElectronPreloadModule {
  contextBridge: {
    exposeInMainWorld: (apiKey: string, api: Record<string, unknown>) => void;
  };
  ipcRenderer: {
    invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
    on: (channel: string, listener: (_event: unknown, ...args: unknown[]) => void) => void;
    removeListener: (channel: string, listener: (_event: unknown, ...args: unknown[]) => void) => void;
  };
}

const { contextBridge, ipcRenderer } = require('electron') as ElectronPreloadModule;

const api = {
  isElectron: true,
  platform: process.platform,
  // Main window & Tray / Quick Launcher controls
  minimize: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
  close: () => ipcRenderer.invoke('window:close'),
  showMainWindow: () => ipcRenderer.invoke('window:show-main'),
  showLauncher: () => ipcRenderer.invoke('window:show-launcher'),
  hideLauncher: () => ipcRenderer.invoke('window:hide-launcher'),
  resizeLauncher: (height: number) => ipcRenderer.invoke('window:resize-launcher', height),
  updateWindowPreferences: (prefs: {
    closeAction?: 'tray' | 'quit';
    quickLauncherEnabled?: boolean;
    quickLauncherOpenOnClose?: boolean;
    hardwareAccelerationEnabled?: boolean;
    hardwareAccelerationExtensions?: string[];
  }) => ipcRenderer.invoke('window:update-preferences', prefs),
  dispatchLauncherAction: (payload: Record<string, unknown>) =>
    ipcRenderer.invoke('launcher:dispatch-action', payload),
  onLauncherAction: (callback: (payload: unknown) => void) => {
    const handler = (_event: unknown, payload: unknown) => callback(payload);
    ipcRenderer.on('launcher:action', handler);
    return () => ipcRenderer.removeListener('launcher:action', handler);
  },
  onLauncherShown: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('launcher:shown', handler);
    return () => ipcRenderer.removeListener('launcher:shown', handler);
  },
  quitApp: () => ipcRenderer.invoke('app:quit'),
  restartApp: () => ipcRenderer.invoke('app:restart'),
  togglePin: () => ipcRenderer.invoke('window:toggle-pin'),
  getWindowState: () => ipcRenderer.invoke('window:get-state'),
  getWindowBounds: () => ipcRenderer.invoke('window:get-bounds'),
  setWindowBounds: (bounds: { x?: number; y?: number; width?: number; height?: number }) =>
    ipcRenderer.invoke('window:set-bounds', bounds ?? {}),
  customizeCurrentWindow: (patch: Record<string, unknown>, extensionId?: string) =>
    ipcRenderer.invoke('window:customize-current', patch ?? {}, extensionId),
  onWindowAppearanceChange: (
    callback: (payload: { accentColor?: string; borderColor?: string; cornerRadius?: number }) => void,
  ) => {
    const handler = (_event: unknown, payload: unknown) => {
      if (payload && typeof payload === 'object') {
        callback(payload as { accentColor?: string; borderColor?: string; cornerRadius?: number });
      }
    };
    ipcRenderer.on('window:appearance-changed', handler);
    return () => ipcRenderer.removeListener('window:appearance-changed', handler);
  },
  onMaximizeChange: (callback: (isMaximized: boolean) => void) => {
    const handler = (_event: unknown, maximized: unknown) => callback(Boolean(maximized));
    ipcRenderer.on('window:maximize-changed', handler);
    return () => ipcRenderer.removeListener('window:maximize-changed', handler);
  },

  // Child / New Window API (`obox.window.openWindow`)
  openChildWindow: (options: Record<string, unknown>) =>
    ipcRenderer.invoke('window:open-child', options),
  closeChildWindow: (id: string) => ipcRenderer.invoke('window:close-child', id),
  focusChildWindow: (id: string) => ipcRenderer.invoke('window:focus-child', id),
  updateChildWindow: (payload: Record<string, unknown>) =>
    ipcRenderer.invoke('window:update-child', payload),
  postMessageToChildWindow: (id: string, message: unknown) =>
    ipcRenderer.invoke('window:post-message-child', { id, message }),
  listChildWindows: () => ipcRenderer.invoke('window:list-children'),
  executeHostCommand: (commandId: string, arg?: unknown) =>
    ipcRenderer.invoke('window:execute-host-command', { commandId, arg }),
  onFloatingCommandRequest: (
    callback: (payload: {
      windowId: string;
      requestId: string;
      commandId: string;
      arg?: unknown;
    }) => void,
  ) => {
    const handler = (_event: unknown, payload: unknown) => {
      if (payload && typeof payload === 'object') {
        callback(
          payload as { windowId: string; requestId: string; commandId: string; arg?: unknown },
        );
      }
    };
    ipcRenderer.on('window:floating-exec-command', handler);
    return () => ipcRenderer.removeListener('window:floating-exec-command', handler);
  },
  replyFloatingCommandResult: (payload: {
    windowId: string;
    requestId: string;
    ok: boolean;
    result?: unknown;
    error?: string;
  }) => ipcRenderer.invoke('window:floating-exec-command-reply', payload),
  onChildWindowClosed: (callback: (windowId: string) => void) => {
    const handler = (_event: unknown, windowId: unknown) => callback(String(windowId));
    ipcRenderer.on('window:child-closed', handler);
    return () => ipcRenderer.removeListener('window:child-closed', handler);
  },
  onChildWindowMessage: (callback: (message: unknown) => void) => {
    const handler = (_event: unknown, message: unknown) => callback(message);
    ipcRenderer.on('window:child-message', handler);
    return () => ipcRenderer.removeListener('window:child-message', handler);
  },

  // Custom `obox://` OS Protocol Deep-Link API
  consumePendingProtocolUrls: () => ipcRenderer.invoke('protocol:consume-pending'),
  onProtocolUrl: (callback: (url: string) => void) => {
    const handler = (_event: unknown, url: unknown) => {
      if (typeof url === 'string' && url.trim()) {
        callback(url);
      }
    };
    ipcRenderer.on('protocol:open-url', handler);
    return () => ipcRenderer.removeListener('protocol:open-url', handler);
  },

  // OS `.oix` file association double-click auto-install events
  consumePendingOixAutoInstalls: () =>
    ipcRenderer.invoke('extensions:consume-pending-oix-installs'),
  onOixAutoInstalled: (callback: (payload: unknown) => void) => {
    const handler = (_event: unknown, payload: unknown) => {
      if (payload && typeof payload === 'object') {
        callback(payload);
      }
    };
    ipcRenderer.on('extensions:oix-auto-installed', handler);
    return () => ipcRenderer.removeListener('extensions:oix-auto-installed', handler);
  },

  // Bottom-right Desktop Reminder / Notification Window API (`obox.window.showNotification`)
  showNotification: (options: Record<string, unknown>) =>
    ipcRenderer.invoke('notification:show', options ?? {}),
  closeNotification: (id: string) => ipcRenderer.invoke('notification:close', id),
  resizeNotificationWindow: (width: number, height: number) =>
    ipcRenderer.invoke('notification:resize', { width, height }),
  dispatchNotificationAction: (payload: Record<string, unknown>) =>
    ipcRenderer.invoke('notification:dispatch-action', payload),
  onNotificationUpdate: (callback: (items: unknown[]) => void) => {
    const handler = (_event: unknown, items: unknown) =>
      callback(Array.isArray(items) ? items : []);
    ipcRenderer.on('notification:update', handler);
    return () => ipcRenderer.removeListener('notification:update', handler);
  },
  onNotificationAction: (callback: (payload: unknown) => void) => {
    const handler = (_event: unknown, payload: unknown) => callback(payload);
    ipcRenderer.on('notification:action', handler);
    return () => ipcRenderer.removeListener('notification:action', handler);
  },

  // Dialogs, Shell, Clipboard
  showOpenDialog: (options?: Record<string, unknown>) =>
    ipcRenderer.invoke('dialog:show-open', options ?? {}),
  showSaveDialog: (options?: Record<string, unknown>) =>
    ipcRenderer.invoke('dialog:show-save', options ?? {}),
  openExternal: (url: string) => ipcRenderer.invoke('shell:open-external', url),
  openPath: (targetPath: string) => ipcRenderer.invoke('shell:open-path', targetPath),
  showItemInFolder: (targetPath: string) =>
    ipcRenderer.invoke('shell:show-in-folder', targetPath),
  readClipboardText: () => ipcRenderer.invoke('clipboard:read-text'),
  writeClipboardText: (text: string) => ipcRenderer.invoke('clipboard:write-text', text),
  writeClipboardImage: (dataUrl: string) => ipcRenderer.invoke('clipboard:write-image', dataUrl),
  listSystemFonts: (forceRefresh?: boolean) =>
    ipcRenderer.invoke('env:list-system-fonts', Boolean(forceRefresh)),
  listCaptureSources: (options?: Record<string, unknown>) =>
    ipcRenderer.invoke('env:list-capture-sources', options ?? {}),
  captureScreen: (options?: Record<string, unknown>) =>
    ipcRenderer.invoke('env:capture-screen', options ?? {}),
  selectScreenRegion: (options?: Record<string, unknown>) =>
    ipcRenderer.invoke('env:select-screen-region', options ?? {}),
  completeScreenRegionSelection: (payload: Record<string, unknown>) =>
    ipcRenderer.invoke('screen-overlay:complete', payload ?? {}),
  cancelScreenRegionSelection: (sessionId?: string) =>
    ipcRenderer.invoke('screen-overlay:cancel', sessionId),
  setRecordingIndicator: (options: Record<string, unknown>) =>
    ipcRenderer.invoke('env:set-recording-indicator', options ?? {}),
  onRecordingIndicatorUpdate: (callback: (payload: Record<string, unknown>) => void) => {
    const listener = (_event: unknown, payload: unknown) => {
      callback((payload as Record<string, unknown>) ?? {});
    };
    ipcRenderer.on('obox:record-frame-update', listener);
    return () => ipcRenderer.removeListener('obox:record-frame-update', listener);
  },
  onRecordingIndicatorHotkey: (callback: (payload: { action: 'escape' | 'toggle-pause' }) => void) => {
    const listener = (_event: unknown, payload: unknown) => {
      if (payload && typeof payload === 'object') {
        callback(payload as { action: 'escape' | 'toggle-pause' });
      }
    };
    ipcRenderer.on('obox:record-frame-hotkey', listener);
    return () => ipcRenderer.removeListener('obox:record-frame-hotkey', listener);
  },
  launchMstsc: (options: Record<string, unknown>) =>
    ipcRenderer.invoke('system:launch-mstsc', options),

  // Workspace FileSystem (confined per extension with interactive approval for external paths)
  fsReadFile: (filePath: string, extensionId?: string) =>
    ipcRenderer.invoke('fs:read-file', filePath, extensionId),
  fsWriteFile: (filePath: string, content: string, extensionId?: string) =>
    ipcRenderer.invoke('fs:write-file', filePath, content, extensionId),
  fsWriteBase64File: (filePath: string, base64: string, extensionId?: string) =>
    ipcRenderer.invoke('fs:write-base64-file', filePath, base64, extensionId),
  fsStat: (filePath: string, extensionId?: string) =>
    ipcRenderer.invoke('fs:stat', filePath, extensionId),
  fsReadDirectory: (dirPath: string, extensionId?: string) =>
    ipcRenderer.invoke('fs:read-directory', dirPath, extensionId),
  fsCreateDirectory: (dirPath: string, extensionId?: string) =>
    ipcRenderer.invoke('fs:create-directory', dirPath, extensionId),
  fsDelete: (targetPath: string, recursive?: boolean, extensionId?: string) =>
    ipcRenderer.invoke('fs:delete', targetPath, recursive, extensionId),
  fsCopy: (srcPath: string, dstPath: string, extensionId?: string) =>
    ipcRenderer.invoke('fs:copy', srcPath, dstPath, extensionId),
  fsMove: (srcPath: string, dstPath: string, extensionId?: string) =>
    ipcRenderer.invoke('fs:move', srcPath, dstPath, extensionId),

  // Remote SSH/SFTP File & Directory Operations
  sftpConnectTest: (conn: Record<string, unknown>, extensionId?: string) =>
    ipcRenderer.invoke('sftp:connect-test', conn ?? {}, extensionId),
  sftpListDirectory: (
    conn: Record<string, unknown>,
    remotePath?: string,
    options?: { showHidden?: boolean },
    extensionId?: string,
  ) => ipcRenderer.invoke('sftp:list-dir', conn ?? {}, remotePath ?? '.', options ?? {}, extensionId),
  sftpMakeDirectory: (conn: Record<string, unknown>, remotePath: string, extensionId?: string) =>
    ipcRenderer.invoke('sftp:mkdir', conn ?? {}, remotePath, extensionId),
  sftpStatPath: (conn: Record<string, unknown>, remotePath: string, extensionId?: string) =>
    ipcRenderer.invoke('sftp:stat', conn ?? {}, remotePath, extensionId),

  // iOS/Android-Style Extension Permission System
  permissionsListDefinitions: () => ipcRenderer.invoke('permissions:list-definitions'),
  permissionsListAll: (knownExtensionIds?: string[]) =>
    ipcRenderer.invoke('permissions:list-all', knownExtensionIds),
  permissionsGetExtension: (extensionId: string) =>
    ipcRenderer.invoke('permissions:get-extension', extensionId),
  permissionsSet: (payload: { extensionId: string; permission: string; mode: string }) =>
    ipcRenderer.invoke('permissions:set', payload),
  permissionsReset: (extensionId: string) => ipcRenderer.invoke('permissions:reset', extensionId),
  permissionsRegister: (payload: {
    extensionId: string;
    definition: Record<string, unknown>;
  }) => ipcRenderer.invoke('permissions:register', payload),
  permissionsSyncManifest: (payload: Record<string, unknown>) =>
    ipcRenderer.invoke('permissions:sync-manifest', payload),
  permissionsCheck: (payload: { extensionId: string; permission: string }) =>
    ipcRenderer.invoke('permissions:check', payload),
  permissionsRequest: (payload: {
    extensionId: string;
    permission: string;
    rationale?: string;
    target?: string;
  }) => ipcRenderer.invoke('permissions:request', payload),
  permissionsRequestMany: (payload: {
    extensionId: string;
    permissions: string[];
    rationale?: string;
  }) => ipcRenderer.invoke('permissions:request-many', payload),
  permissionsShouldShowRationale: (payload: { extensionId: string; permission: string }) =>
    ipcRenderer.invoke('permissions:should-show-rationale', payload),
  permissionsGetAuditLog: (extensionId?: string) =>
    ipcRenderer.invoke('permissions:get-audit-log', extensionId),
  onPermissionsChanged: (
    callback: (payload: { extensionId: string; permissions: Record<string, unknown> }) => void,
  ) => {
    const handler = (_event: unknown, payload: unknown) => {
      if (payload && typeof payload === 'object') {
        callback(payload as { extensionId: string; permissions: Record<string, unknown> });
      }
    };
    ipcRenderer.on('permissions:changed', handler);
    return () => ipcRenderer.removeListener('permissions:changed', handler);
  },

  // Isolated Node.js Extension Sandbox (Main Process)
  sandboxActivateExtension: (payload: Record<string, unknown>) =>
    ipcRenderer.invoke('sandbox-ext:activate', payload),
  sandboxInvokeExtensionCommand: (payload: {
    extensionId: string;
    commandId: string;
    args?: unknown[];
    settings?: Record<string, unknown>;
  }) => ipcRenderer.invoke('sandbox-ext:invoke-command', payload),
  sandboxDeactivateExtension: (extensionId: string) =>
    ipcRenderer.invoke('sandbox-ext:deactivate', extensionId),
  sandboxListActive: () => ipcRenderer.invoke('sandbox-ext:list'),

  // Extensions management & ~/obox directory migration
  getExtensionsDirectory: () => ipcRenderer.invoke('extensions:get-directory'),
  getUserExtensionsDirectory: () => ipcRenderer.invoke('extensions:get-user-directory'),
  getOboxHomeDirectory: () => ipcRenderer.invoke('obox-home:get-path'),
  pickOboxHomeMigrationTarget: () => ipcRenderer.invoke('obox-home:pick-target'),
  migrateOboxHomeDirectory: (targetDir: string) =>
    ipcRenderer.invoke('obox-home:migrate', targetDir),
  scanExtensionsDirectory: () => ipcRenderer.invoke('extensions:scan'),
  chooseExtensionsDirectory: () => ipcRenderer.invoke('extensions:choose-directory'),
  installUserExtension: (payload: Record<string, unknown>) =>
    ipcRenderer.invoke('extensions:install-user-extension', payload),
  pickAndInstallOix: () => ipcRenderer.invoke('extensions:pick-and-install-oix'),
  installOixBuffer: (fileName: string, bytes: Uint8Array) =>
    ipcRenderer.invoke('extensions:install-oix-buffer', { fileName, bytes }),
  installOixFromPath: (filePath: string) =>
    ipcRenderer.invoke('extensions:install-oix-file', filePath),
  downloadAndInstallOix: (payload: {
    url: string;
    fileName?: string;
    expectedSha256?: string;
    headers?: Record<string, string>;
    extensionId?: string;
    timeoutMs?: number;
  }) => ipcRenderer.invoke('extensions:download-and-install-oix', payload),
  readExtensionReadme: (target: string | { extensionId?: string; folderName?: string }) =>
    ipcRenderer.invoke('extensions:read-readme', target),
  uninstallUserExtension: (payload: string | Record<string, unknown>) =>
    ipcRenderer.invoke('extensions:uninstall-user-extension', payload),
  onExtensionsChanged: (callback: (payload: unknown) => void) => {
    const handler = (_event: unknown, payload: unknown) => callback(payload);
    ipcRenderer.on('extensions:changed', handler);
    return () => ipcRenderer.removeListener('extensions:changed', handler);
  },

  // Python 3.14t + Rust Middleware -> PyO3 (`libs/py` obox_py.pyd) + Matplotlib WebAgg + pip + Nuitka
  pyExec: (payload: Record<string, unknown>) => ipcRenderer.invoke('py:exec', payload),
  pyGetRuntimeInfo: () => ipcRenderer.invoke('py:runtime-info'),
  pyWebAggCommand: (command: Record<string, unknown>) => ipcRenderer.invoke('py:webagg', command),
  pyListPackages: () => ipcRenderer.invoke('py:list-packages'),
  pyInstallPackage: (pkgSpec: string) => ipcRenderer.invoke('py:install-package', pkgSpec),
  pyUninstallPackage: (pkgName: string) => ipcRenderer.invoke('py:uninstall-package', pkgName),
  pyCallFile: (payload: Record<string, unknown>) => ipcRenderer.invoke('py:call-file', payload),
  pyRunFile: (payload: Record<string, unknown>) => ipcRenderer.invoke('py:run-file', payload),
  pyCompileToPyd: (payload: Record<string, unknown>) =>
    ipcRenderer.invoke('py:compile-pyd', payload),
  pyAnalyzeOix: (oixPath: string) => ipcRenderer.invoke('py:analyze-oix', oixPath),
  pyCompileOix: (payload: Record<string, unknown>) => ipcRenderer.invoke('py:compile-oix', payload),

  // Global Proxy & Proxy-Aware Network Fetch (`obox.net`)
  getProxyConfig: () => ipcRenderer.invoke('proxy:get-config'),
  setProxyConfig: (config: Record<string, unknown>) => ipcRenderer.invoke('proxy:set-config', config),
  testProxyConnection: (config?: Record<string, unknown>, targetUrl?: string) =>
    ipcRenderer.invoke('proxy:test', config, targetUrl),
  netFetch: (url: string, options?: Record<string, unknown>) =>
    ipcRenderer.invoke('net:fetch', url, options ?? {}),
  netDownloadFile: (url: string, destPath: string, options?: Record<string, unknown>) =>
    ipcRenderer.invoke('net:download-file', url, destPath, options ?? {}),
  onNetDownloadProgress: (callback: (progress: unknown) => void) => {
    const handler = (_event: unknown, progress: unknown) => callback(progress);
    ipcRenderer.on('net:download-progress', handler);
    return () => ipcRenderer.removeListener('net:download-progress', handler);
  },

  // Application Update Staging & Installation (`obox.updater`)
  updaterGetAppInfo: () => ipcRenderer.invoke('updater:get-app-info'),
  updaterDownloadToStaging: (options: Record<string, unknown>) =>
    ipcRenderer.invoke('updater:download-to-staging', options ?? {}),
  updaterInstallDownloaded: (options: Record<string, unknown>) =>
    ipcRenderer.invoke('updater:install-downloaded', options ?? {}),
  onUpdaterDownloadProgress: (callback: (progress: unknown) => void) => {
    const handler = (_event: unknown, progress: unknown) => callback(progress);
    ipcRenderer.on('updater:download-progress', handler);
    return () => ipcRenderer.removeListener('updater:download-progress', handler);
  },

  // Single-Turn AI Service (`obox.ai`, OpenAI & Anthropic + Vision)
  setAiConfig: (config: Record<string, unknown>) => ipcRenderer.invoke('ai:set-config', config),
  getAiConfig: () => ipcRenderer.invoke('ai:get-config'),
  aiListModels: (override?: Record<string, unknown>) => ipcRenderer.invoke('ai:list-models', override),
  aiChat: (request: Record<string, unknown>, override?: Record<string, unknown>) =>
    ipcRenderer.invoke('ai:chat', request, override),

  // Extension Debugger & DevTools (`obox.debug`)
  openDevTools: (mode?: 'right' | 'bottom' | 'undocked' | 'detach') =>
    ipcRenderer.invoke('debug:open-devtools', mode ?? 'right'),
  closeDevTools: () => ipcRenderer.invoke('debug:close-devtools'),
  toggleDevTools: () => ipcRenderer.invoke('debug:toggle-devtools'),
  getProcessMetrics: () => ipcRenderer.invoke('debug:get-process-metrics'),

  // Rust NAPI Native Status, Background Task Queue (`obox-tasks`) & Offscreen Renderer (`obox-render`)
  getNativeInfo: () => ipcRenderer.invoke('native:info'),
  submitBackgroundTask: (kind: string, payload?: unknown) =>
    ipcRenderer.invoke('tasks:submit', kind, payload),
  getBackgroundTask: (taskId: string) => ipcRenderer.invoke('tasks:get', taskId),
  listBackgroundTasks: () => ipcRenderer.invoke('tasks:list'),
  cancelBackgroundTask: (taskId: string) => ipcRenderer.invoke('tasks:cancel', taskId),
  clearFinishedBackgroundTasks: () => ipcRenderer.invoke('tasks:clear-finished'),
  renderWaveformOffscreen: (options: Record<string, unknown>) =>
    ipcRenderer.invoke('render:waveform', options),
  renderHeatmapOffscreen: (options: Record<string, unknown>) =>
    ipcRenderer.invoke('render:heatmap', options),
  processRgbaOffscreen: (
    rgba: Uint8Array,
    width: number,
    height: number,
    options: Record<string, unknown>,
  ) => ipcRenderer.invoke('render:process-rgba', { rgba, width, height, options }),
  encodeRgbaToPng: (rgba: Uint8Array, width: number, height: number) =>
    ipcRenderer.invoke('render:encode-png', { rgba, width, height }),

  // Native Rust (`index.dll`/`index.so`/`index.dylib`) & Python Nuitka (`index.pyd`/`index.so`) Extension Host
  activateNativeExtension: (payload: {
    extensionId: string;
    runtime: 'rust' | 'python';
    extensionDir: string;
    entryRel?: string;
    contextJson: string;
  }) => ipcRenderer.invoke('native-ext:activate', payload),
  invokeNativeExtensionCommand: (payload: {
    extensionId: string;
    runtime: 'rust' | 'python';
    commandId: string;
    argsJson: string;
    contextJson?: string;
  }) => ipcRenderer.invoke('native-ext:invoke-command', payload),
  deactivateNativeExtension: (payload: { extensionId: string; runtime: 'rust' | 'python' }) =>
    ipcRenderer.invoke('native-ext:deactivate', payload),

  // Local SQLite3 database API (auto-scoped inside extension directory)
  dbOpen: (payload: { extensionId: string; dbName?: string }) =>
    ipcRenderer.invoke('db:open', payload),
  dbExec: (payload: { extensionId: string; sql: string; dbName?: string }) =>
    ipcRenderer.invoke('db:exec', payload),
  dbRun: (payload: { extensionId: string; sql: string; params?: unknown[]; dbName?: string }) =>
    ipcRenderer.invoke('db:run', payload),
  dbQuery: (payload: { extensionId: string; sql: string; params?: unknown[]; dbName?: string }) =>
    ipcRenderer.invoke('db:query', payload),
  dbGet: (payload: { extensionId: string; sql: string; params?: unknown[]; dbName?: string }) =>
    ipcRenderer.invoke('db:get', payload),
  dbClose: (payload: { extensionId: string; dbName?: string }) =>
    ipcRenderer.invoke('db:close', payload),

  // Built-in Web Service System Extension (`web.obox`)
  webServerGetStatus: () => ipcRenderer.invoke('web-server:get-status'),
  webServerStart: (options?: { host?: string; port?: number; commandApiEnabled?: boolean }) =>
    ipcRenderer.invoke('web-server:start', options ?? {}),
  webServerStop: () => ipcRenderer.invoke('web-server:stop'),
  webServerToggle: (options?: { host?: string; port?: number; commandApiEnabled?: boolean }) =>
    ipcRenderer.invoke('web-server:toggle', options ?? {}),
  webServerRotateToken: () => ipcRenderer.invoke('web-server:rotate-token'),
  webServerSyncState: (state: Record<string, unknown>) =>
    ipcRenderer.invoke('web-server:sync-state', state ?? {}),
  onWebServerStatusChange: (callback: (status: unknown) => void) => {
    const handler = (_event: unknown, status: unknown) => callback(status);
    ipcRenderer.on('web-server:status-changed', handler);
    return () => ipcRenderer.removeListener('web-server:status-changed', handler);
  },
  onWebServerSettingUpdated: (
    callback: (payload: {
      action?: 'set' | 'reset' | 'resetAll' | 'replace';
      key?: string;
      value?: unknown;
      settings?: Record<string, unknown>;
    }) => void,
  ) => {
    const handler = (_event: unknown, payload: unknown) => {
      if (payload && typeof payload === 'object') {
        callback(
          payload as {
            action?: 'set' | 'reset' | 'resetAll' | 'replace';
            key?: string;
            value?: unknown;
            settings?: Record<string, unknown>;
          },
        );
      }
    };
    ipcRenderer.on('web-server:setting-updated', handler);
    return () => ipcRenderer.removeListener('web-server:setting-updated', handler);
  },
  onWebServerCommandRequest: (
    callback: (payload: { requestId: string; command: string; args: unknown[] }) => void,
  ) => {
    const handler = (_event: unknown, payload: unknown) => {
      if (payload && typeof payload === 'object') {
        callback(payload as { requestId: string; command: string; args: unknown[] });
      }
    };
    ipcRenderer.on('web-server:exec-command', handler);
    return () => ipcRenderer.removeListener('web-server:exec-command', handler);
  },
  replyWebServerCommandResult: (payload: {
    requestId: string;
    ok: boolean;
    found: boolean;
    result?: unknown;
    error?: string;
  }) => ipcRenderer.invoke('web-server:exec-command-reply', payload),

  // Global Shortcuts & Custom-Drawn System Tray Context Menu
  syncGlobalShortcuts: (registrations: Array<Record<string, unknown>>) =>
    ipcRenderer.invoke('shortcuts:sync-global', registrations),
  onGlobalShortcutTriggered: (callback: (payload: unknown) => void) => {
    const handler = (_event: unknown, payload: unknown) => callback(payload);
    ipcRenderer.on('shortcuts:triggered', handler);
    return () => ipcRenderer.removeListener('shortcuts:triggered', handler);
  },
  syncTrayMenuItems: (items: Array<Record<string, unknown>>) =>
    ipcRenderer.invoke('tray-menu:sync-items', items),
  syncTrayMenuAppearance: (opts: {
    locale?: string;
    themeId?: string;
    resolvedTheme?: Record<string, unknown>;
    fontSize?: number;
    fontFamily?: string;
  }) => ipcRenderer.invoke('tray-menu:sync-appearance', opts),
  getTrayMenuState: () => ipcRenderer.invoke('tray-menu:get-state'),
  resizeTrayMenu: (width: number, height: number) =>
    ipcRenderer.invoke('tray-menu:resize', { width, height }),
  triggerTrayMenuItem: (id: string) => ipcRenderer.invoke('tray-menu:trigger', id),
  hideTrayMenu: () => ipcRenderer.invoke('tray-menu:hide'),
  onTrayMenuUpdate: (callback: (state: unknown) => void) => {
    const handler = (_event: unknown, state: unknown) => callback(state);
    ipcRenderer.on('tray-menu:update', handler);
    return () => ipcRenderer.removeListener('tray-menu:update', handler);
  },
  onTrayMenuCommand: (callback: (payload: unknown) => void) => {
    const handler = (_event: unknown, payload: unknown) => callback(payload);
    ipcRenderer.on('tray-menu:command', handler);
    return () => ipcRenderer.removeListener('tray-menu:command', handler);
  },
};

contextBridge.exposeInMainWorld('electronAPI', api);
