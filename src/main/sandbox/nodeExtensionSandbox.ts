/**
 * obox — Isolated Node.js Extension Sandbox Runner
 *
 * Replaces unsafe renderer-realm `new Function(...)` execution with an isolated
 * Node.js `vm.Context` inside the Electron main process:
 *   - No access to `process`, `require`, `fs`, `child_process`, `net`, `Buffer`,
 *     `window`, `document`, `localStorage`, or raw `window.electronAPI`.
 *   - `codeGeneration: { strings: false, wasm: false }` blocks `eval(...)`,
 *     `new Function(...)`, and dynamic WebAssembly compilation escapes.
 *   - Prototype-free global object with strictly bounded timers (auto-cleaned on deactivate).
 *   - Every host capability exposed via `obox.*` is permanently bound to the
 *     authoritative `extensionId` and gated by `PermissionManager` + `fsGuard`.
 *   - Native N-API addons and Python runtime are NEVER directly importable; they are
 *     strictly brokered through capability-checked host proxies.
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import type { ExtensionSqliteManager } from '../db/sqliteManager';
import type { ExtensionFsGuard } from '../system/fsGuard';
import { proxiedDownloadFile, proxiedFetch } from '../system/netProxy';
import { downloadUpdateArtifact, getAppUpdateRuntimeInfo } from '../system/appUpdater';
import { runSingleTurnAiChat } from '../system/aiService';
import type { ElectronModule } from '../types';
import {
  OBOX_PERMISSIONS,
  type PermissionManager,
  type PermissionRiskLevel,
  type PermissionGroup,
  type PermissionMode,
} from '../system/permissionManager';
import {
  callPythonFileFunction,
  execPythonNative,
  runPythonFile,
} from '../python/pyRuntime';

export interface NodeSandboxDeps {
  app?: ElectronModule['app'];
  permissionManager: PermissionManager;
  fsGuard: ExtensionFsGuard;
  sqliteManager: ExtensionSqliteManager;
  systemExtensionsDir: string;
  getUserExtensionsDir: () => string;
  getOboxHomeDir: () => string;
  onBroadcast?: (channel: string, payload?: unknown) => void;
  onDispatchHostCall?: (payload: {
    extensionId: string;
    method: string;
    params: Record<string, unknown>;
  }) => Promise<unknown> | unknown;
  onShowNotification?: (opts: Record<string, unknown>) => Promise<{ ok: boolean; id: string }>;
  onCloseNotification?: (id: string) => boolean;
}

export interface NodeSandboxActivatePayload {
  extensionId: string;
  extensionName?: string;
  extensionPath?: string;
  extensionDir?: string;
  code?: string;
  sourceCode?: string;
  locale?: string;
  settings?: Record<string, unknown>;
  permissions?: string[];
}

export interface NodeSandboxActivateOutcome {
  ok: boolean;
  extensionId: string;
  registeredCommands: string[];
  activationMs: number;
  error?: string;
}

export interface NodeSandboxCommandOutcome {
  ok: boolean;
  result?: unknown;
  error?: string;
}

interface ActiveSandboxedExtension {
  extensionId: string;
  extensionPath: string;
  commands: Map<string, (...args: unknown[]) => unknown>;
  timers: Set<ReturnType<typeof setTimeout>>;
  intervals: Set<ReturnType<typeof setInterval>>;
  subscriptions: Array<{ dispose?: () => void }>;
  deactivateFn?: () => unknown;
  activatedAt: number;
  settings: Record<string, unknown>;
}

const MAX_TIMERS_PER_EXTENSION = 64;
const MAX_ACTIVATION_TIMEOUT_MS = 5000;
const MAX_COMMAND_TIMEOUT_MS = 240_000;

function cloneSafeData<T>(value: T): T {
  if (value === null || value === undefined) return value;
  const t = typeof value;
  if (t === 'string' || t === 'number' || t === 'boolean') return value;
  try {
    return JSON.parse(JSON.stringify(value)) as T;
  } catch {
    return undefined as T;
  }
}

export function createNodeExtensionSandbox(deps: NodeSandboxDeps) {
  const activeExtensions = new Map<string, ActiveSandboxedExtension>();

  const cleanupExtensionRuntime = async (extensionId: string): Promise<void> => {
    const entry = activeExtensions.get(extensionId);
    if (!entry) return;
    activeExtensions.delete(extensionId);

    for (const t of entry.timers) clearTimeout(t);
    entry.timers.clear();
    for (const iv of entry.intervals) clearInterval(iv);
    entry.intervals.clear();

    for (const sub of entry.subscriptions) {
      try {
        sub?.dispose?.();
      } catch {
        // Ignore disposal error inside sandboxed extension
      }
    }
    entry.subscriptions.length = 0;

    if (typeof entry.deactivateFn === 'function') {
      try {
        await Promise.resolve(entry.deactivateFn());
      } catch {
        // Ignore deactivate error
      }
    }
    entry.commands.clear();
  };

  const buildScopedOboxApi = (entry: ActiveSandboxedExtension, initialSettings: Record<string, unknown>, locale: string) => {
    const extId = entry.extensionId;

    const assertFsPath = async (
      operation:
        | 'readFile'
        | 'writeFile'
        | 'writeBase64File'
        | 'stat'
        | 'readDirectory'
        | 'createDirectory'
        | 'delete',
      rawPath: string,
      recursive?: boolean,
    ): Promise<string> => {
      return deps.fsGuard.assertAuthorized({
        extensionId: extId,
        operation,
        targetPath: String(rawPath ?? ''),
        recursive,
      });
    };

    const dispatchHost = async (method: string, params: Record<string, unknown> = {}) => {
      if (!deps.onDispatchHostCall) {
        return undefined;
      }
      return deps.onDispatchHostCall({ extensionId: extId, method, params });
    };

    const permissionsApi = Object.freeze({
      registerPermission: (def: {
        id: string;
        name: string;
        nameZh?: string;
        description?: string;
        descriptionZh?: string;
        group?: PermissionGroup;
        risk?: PermissionRiskLevel;
        defaultMode?: PermissionMode;
      }) => cloneSafeData(deps.permissionManager.registerPermission(extId, def)),
      checkPermission: (permission: string) =>
        cloneSafeData(deps.permissionManager.checkPermission(extId, permission)),
      requestPermission: async (permission: string, rationale?: string) =>
        cloneSafeData(await deps.permissionManager.requestPermission(extId, permission, { rationale })),
      requestPermissions: async (permissions: string[], rationale?: string) =>
        cloneSafeData(
          await deps.permissionManager.requestPermissions(extId, permissions, { rationale }),
        ),
      shouldShowRequestPermissionRationale: (permission: string) =>
        deps.permissionManager.shouldShowRequestPermissionRationale(extId, permission),
      getGrantedPermissions: () => {
        const rec = deps.permissionManager.getExtensionPermissions(extId);
        return Object.entries(rec.effective)
          .filter(([, state]) => state.status === 'granted')
          .map(([perm]) => perm);
      },
    });

    const fsApi = Object.freeze({
      readFile: async (target: string | { fsPath?: string }) => {
        const p = typeof target === 'string' ? target : String(target?.fsPath ?? '');
        const resolved = await assertFsPath('readFile', p);
        return fs.promises.readFile(resolved, 'utf-8');
      },
      writeFile: async (target: string | { fsPath?: string }, content: string) => {
        const p = typeof target === 'string' ? target : String(target?.fsPath ?? '');
        const resolved = await assertFsPath('writeFile', p);
        await fs.promises.mkdir(path.dirname(resolved), { recursive: true });
        await fs.promises.writeFile(resolved, String(content ?? ''), 'utf-8');
        return true;
      },
      stat: async (target: string | { fsPath?: string }) => {
        const p = typeof target === 'string' ? target : String(target?.fsPath ?? '');
        const resolved = await assertFsPath('stat', p);
        const st = await fs.promises.stat(resolved);
        return {
          isFile: st.isFile(),
          isDirectory: st.isDirectory(),
          size: st.size,
          ctime: st.ctimeMs,
          mtime: st.mtimeMs,
        };
      },
      readDirectory: async (target: string | { fsPath?: string }) => {
        const p = typeof target === 'string' ? target : String(target?.fsPath ?? '');
        const resolved = await assertFsPath('readDirectory', p);
        const entries = await fs.promises.readdir(resolved, { withFileTypes: true });
        return entries.map((e) => ({
          name: e.name,
          type: e.isDirectory() ? 'directory' : e.isSymbolicLink() ? 'symlink' : 'file',
        }));
      },
      createDirectory: async (target: string | { fsPath?: string }) => {
        const p = typeof target === 'string' ? target : String(target?.fsPath ?? '');
        const resolved = await assertFsPath('createDirectory', p);
        await fs.promises.mkdir(resolved, { recursive: true });
        return true;
      },
      delete: async (target: string | { fsPath?: string }, opts?: { recursive?: boolean }) => {
        const p = typeof target === 'string' ? target : String(target?.fsPath ?? '');
        const resolved = await assertFsPath('delete', p, Boolean(opts?.recursive));
        await fs.promises.rm(resolved, {
          recursive: Boolean(opts?.recursive),
          force: true,
        });
        return true;
      },
    });

    const commandsApi = Object.freeze({
      registerCommand: (commandId: string, handler: (...args: unknown[]) => unknown) => {
        const cleanId = String(commandId ?? '').trim();
        if (!cleanId || typeof handler !== 'function') {
          throw new Error('registerCommand requires a commandId string and callback function');
        }
        entry.commands.set(cleanId, handler);
        const disposable = Object.freeze({
          dispose: () => {
            entry.commands.delete(cleanId);
          },
        });
        entry.subscriptions.push(disposable);
        return disposable;
      },
      executeCommand: async (commandId: string, ...args: unknown[]) => {
        const local = entry.commands.get(commandId);
        if (local) {
          return cloneSafeData(await Promise.resolve(local(...args)));
        }
        return dispatchHost('commands.executeCommand', { commandId, args: cloneSafeData(args) });
      },
    });

    const windowApi = Object.freeze({
      showInformationMessage: (message: string, ...items: string[]) =>
        dispatchHost('window.showInformationMessage', { message: String(message ?? ''), items }),
      showWarningMessage: (message: string, ...items: string[]) =>
        dispatchHost('window.showWarningMessage', { message: String(message ?? ''), items }),
      showErrorMessage: (message: string, ...items: string[]) =>
        dispatchHost('window.showErrorMessage', { message: String(message ?? ''), items }),
      showNotification: async (options: Record<string, unknown>) => {
        await deps.permissionManager.enforcePermission(extId, OBOX_PERMISSIONS.NOTIFICATIONS);
        if (deps.onShowNotification) {
          return cloneSafeData(
            await deps.onShowNotification({ ...(options ?? {}), source: extId }),
          );
        }
        return dispatchHost('window.showNotification', { ...(options ?? {}), source: extId });
      },
      closeNotification: async (id: string) => {
        if (deps.onCloseNotification) return deps.onCloseNotification(String(id ?? ''));
        return dispatchHost('window.closeNotification', { id: String(id ?? '') });
      },
      openWindow: async (options: Record<string, unknown>) => {
        await deps.permissionManager.enforcePermission(extId, OBOX_PERMISSIONS.WINDOW_CUSTOMIZE, {
          target: String(options?.title ?? options?.id ?? 'child-window'),
        });
        return dispatchHost('window.openWindow', { ...(options ?? {}), extensionId: extId });
      },
      showRemoteOpenDialog: async (options?: Record<string, unknown>) => {
        await deps.permissionManager.enforcePermission(extId, OBOX_PERMISSIONS.SSH_SFTP);
        return dispatchHost('window.showRemoteOpenDialog', { ...(options ?? {}), extensionId: extId });
      },
      showRemoteDirectoryDialog: async (options?: Record<string, unknown>) => {
        await deps.permissionManager.enforcePermission(extId, OBOX_PERMISSIONS.SSH_SFTP);
        return dispatchHost('window.showRemoteDirectoryDialog', {
          ...(options ?? {}),
          extensionId: extId,
        });
      },
    });

    const netApi = Object.freeze({
      fetch: async (url: string, options?: Record<string, unknown>) => {
        const cleanUrl = String(url ?? '').trim();
        await deps.permissionManager.enforcePermission(extId, OBOX_PERMISSIONS.NET_ACCESS, {
          target: cleanUrl,
        });
        return cloneSafeData(
          await proxiedFetch(cleanUrl, {
            ...(options ?? {}),
            extensionId: extId,
            permissionManager: deps.permissionManager,
          }),
        );
      },
      downloadFile: async (url: string, destPath: string, options?: Record<string, unknown>) => {
        const cleanUrl = String(url ?? '').trim();
        await deps.permissionManager.enforcePermission(extId, OBOX_PERMISSIONS.NET_ACCESS, {
          target: cleanUrl,
        });
        const resolvedDest = await assertFsPath('writeFile', String(destPath ?? ''));
        return cloneSafeData(
          await proxiedDownloadFile(cleanUrl, resolvedDest, {
            ...(options ?? {}),
            extensionId: extId,
            permissionManager: deps.permissionManager,
            onProgress: (progress) => {
              deps.onBroadcast?.('net:download-progress', progress);
            },
          }),
        );
      },
    });

    const aiApi = Object.freeze({
      chat: async (request: Record<string, unknown>) => {
        await deps.permissionManager.enforcePermission(extId, OBOX_PERMISSIONS.AI_CHAT);
        return cloneSafeData(
          await runSingleTurnAiChat(request as unknown as Parameters<typeof runSingleTurnAiChat>[0]),
        );
      },
    });

    const pythonApi = Object.freeze({
      exec: async (code: string, options?: Record<string, unknown>) => {
        await deps.permissionManager.enforcePermission(extId, OBOX_PERMISSIONS.PYTHON_EXEC);
        return cloneSafeData(
          await execPythonNative(String(code ?? ''), {
            globals: options?.globals as Record<string, unknown> | undefined,
            timeoutMs: typeof options?.timeoutMs === 'number' ? options.timeoutMs : undefined,
          }),
        );
      },
      callFile: async (options: Record<string, unknown>) => {
        await deps.permissionManager.enforcePermission(extId, OBOX_PERMISSIONS.PYTHON_EXEC, {
          target: String(options?.filePath ?? ''),
        });
        const resolved = await assertFsPath('readFile', String(options?.filePath ?? ''));
        return cloneSafeData(
          await callPythonFileFunction({
            ...(options as unknown as Parameters<typeof callPythonFileFunction>[0]),
            filePath: resolved,
          }),
        );
      },
      runFile: async (filePath: string, options?: Record<string, unknown>) => {
        await deps.permissionManager.enforcePermission(extId, OBOX_PERMISSIONS.PYTHON_EXEC, {
          target: String(filePath ?? ''),
        });
        const resolved = await assertFsPath('readFile', String(filePath ?? ''));
        return cloneSafeData(
          await runPythonFile(
            resolved,
            options as unknown as Parameters<typeof runPythonFile>[1],
          ),
        );
      },
    });

    const dbApi = Object.freeze({
      open: (dbName?: string) => cloneSafeData(deps.sqliteManager.open(extId, dbName)),
      exec: (sql: string, dbName?: string) =>
        cloneSafeData(deps.sqliteManager.exec(extId, String(sql ?? ''), dbName)),
      run: (sql: string, params?: unknown[], dbName?: string) =>
        cloneSafeData(deps.sqliteManager.run(extId, String(sql ?? ''), params, dbName)),
      query: (sql: string, params?: unknown[], dbName?: string) =>
        cloneSafeData(deps.sqliteManager.query(extId, String(sql ?? ''), params, dbName)),
      get: (sql: string, params?: unknown[], dbName?: string) =>
        cloneSafeData(deps.sqliteManager.get(extId, String(sql ?? ''), params, dbName)),
      close: (dbName?: string) => cloneSafeData(deps.sqliteManager.close(extId, dbName)),
    });

    const workspaceApi = Object.freeze({
      fs: fsApi,
      getConfiguration: (section?: string) =>
        Object.freeze({
          get: <T,>(key: string, defaultValue?: T): T => {
            const fullKey = section ? `${section}.${key}` : key;
            const currentSettings = entry.settings;
            return (fullKey in currentSettings ? currentSettings[fullKey] : defaultValue) as T;
          },
        }),
    });

    const appsApi = Object.freeze({
      open: (appId: string, mode?: string) =>
        dispatchHost('apps.open', { appId: String(appId ?? ''), mode }),
    });

    const appInfo = getAppUpdateRuntimeInfo(deps.app, deps.getOboxHomeDir());
    const envApi = Object.freeze({
      language: locale,
      appName: 'obox',
      appVersion: appInfo.appVersion,
      platform: appInfo.platform,
      arch: appInfo.arch,
    });

    const updaterApi = Object.freeze({
      getAppInfo: async () => cloneSafeData(getAppUpdateRuntimeInfo(deps.app, deps.getOboxHomeDir())),
      downloadToStaging: async (
        url: string,
        fileName: string,
        options?: { expectedSha256?: string; downloadId?: string; headers?: Record<string, string>; timeoutMs?: number },
      ) =>
        cloneSafeData(
          await downloadUpdateArtifact(deps.getOboxHomeDir(), {
            url: String(url ?? ''),
            fileName: String(fileName ?? ''),
            expectedSha256: options?.expectedSha256,
            downloadId: options?.downloadId,
            headers: options?.headers,
            timeoutMs: options?.timeoutMs,
            extensionId: extId,
            permissionManager: deps.permissionManager,
            onProgress: (progress) => {
              deps.onBroadcast?.('updater:download-progress', progress);
            },
          }),
        ),
      registerProvider: (provider: Record<string, unknown>) => {
        void dispatchHost('updater.registerProvider', { provider: cloneSafeData(provider) });
        return Object.freeze({ dispose: () => {} });
      },
    });

    const marketplaceApi = Object.freeze({
      registerProvider: (provider: Record<string, unknown>) => {
        void dispatchHost('marketplace.registerProvider', { provider: cloneSafeData(provider) });
        return Object.freeze({ dispose: () => {} });
      },
    });

    return Object.freeze({
      version: appInfo.appVersion,
      sandboxed: true,
      commands: commandsApi,
      window: windowApi,
      workspace: workspaceApi,
      permissions: permissionsApi,
      net: netApi,
      ai: aiApi,
      python: pythonApi,
      db: dbApi,
      apps: appsApi,
      env: envApi,
      updater: updaterApi,
      marketplace: marketplaceApi,
    });
  };

  const activate = async (
    payload: NodeSandboxActivatePayload,
  ): Promise<NodeSandboxActivateOutcome> => {
    const startedAt = Date.now();
    const extId = String(payload.extensionId ?? '').trim();
    if (!extId) {
      return {
        ok: false,
        extensionId: '',
        registeredCommands: [],
        activationMs: 0,
        error: 'extensionId is required',
      };
    }

    await cleanupExtensionRuntime(extId);

    if (payload.permissions || payload.extensionName) {
      deps.permissionManager.syncExtensionManifestPermissions({
        extensionId: extId,
        extensionName: payload.extensionName,
        runtime: 'js',
        permissions: payload.permissions,
      });
    }

    const resolvedExtPath = String(payload.extensionPath ?? payload.extensionDir ?? '').trim();
    const entry: ActiveSandboxedExtension = {
      extensionId: extId,
      extensionPath: resolvedExtPath,
      commands: new Map(),
      timers: new Set(),
      intervals: new Set(),
      subscriptions: [],
      activatedAt: Date.now(),
      settings: payload.settings ? { ...payload.settings } : {},
    };

    const scopedObox = buildScopedOboxApi(
      entry,
      payload.settings ?? {},
      payload.locale || 'zh-CN',
    );

    const storageDir = path.join(deps.getOboxHomeDir(), 'storage', extId);
    const extStorageDir = resolvedExtPath ? path.join(resolvedExtPath, 'storage') : storageDir;
    const hostContextSpec = {
      extensionId: extId,
      extensionPath: resolvedExtPath,
      storagePath: extStorageDir,
      globalStoragePath: storageDir,
      log: {
        info: (...args: unknown[]) => console.info(`[sandbox:${extId}]`, ...args),
        warn: (...args: unknown[]) => console.warn(`[sandbox:${extId}]`, ...args),
        error: (...args: unknown[]) => console.error(`[sandbox:${extId}]`, ...args),
      },
    };

    const timerHandles = new Map<number, ReturnType<typeof setTimeout>>();
    const intervalHandles = new Map<number, ReturnType<typeof setInterval>>();
    let nextTimerId = 1;

    const safeSetTimeout = (fn: (...a: unknown[]) => void, ms = 0, ...args: unknown[]) => {
      if (typeof fn !== 'function') throw new Error('setTimeout requires a function callback');
      if (entry.timers.size >= MAX_TIMERS_PER_EXTENSION) {
        throw new Error(`Timer limit exceeded (${MAX_TIMERS_PER_EXTENSION})`);
      }
      const clamped = Math.max(0, Math.min(Number(ms) || 0, 86_400_000));
      const id = nextTimerId++;
      const handle = setTimeout(() => {
        entry.timers.delete(handle);
        timerHandles.delete(id);
        try {
          fn(...args);
        } catch (err) {
          console.error(`[sandbox:${extId}] timer error:`, err);
        }
      }, clamped);
      entry.timers.add(handle);
      timerHandles.set(id, handle);
      return id;
    };

    const safeClearTimeout = (id: number) => {
      const handle = timerHandles.get(Number(id));
      if (!handle) return;
      timerHandles.delete(Number(id));
      entry.timers.delete(handle);
      clearTimeout(handle);
    };

    const safeSetInterval = (fn: (...a: unknown[]) => void, ms = 1000, ...args: unknown[]) => {
      if (typeof fn !== 'function') throw new Error('setInterval requires a function callback');
      if (entry.intervals.size >= MAX_TIMERS_PER_EXTENSION) {
        throw new Error(`Interval limit exceeded (${MAX_TIMERS_PER_EXTENSION})`);
      }
      const clamped = Math.max(50, Math.min(Number(ms) || 1000, 86_400_000));
      const id = nextTimerId++;
      const handle = setInterval(() => {
        try {
          fn(...args);
        } catch (err) {
          console.error(`[sandbox:${extId}] interval error:`, err);
        }
      }, clamped);
      entry.intervals.add(handle);
      intervalHandles.set(id, handle);
      return id;
    };

    const safeClearInterval = (id: number) => {
      const handle = intervalHandles.get(Number(id));
      if (!handle) return;
      intervalHandles.delete(Number(id));
      entry.intervals.delete(handle);
      clearInterval(handle);
    };

    const hostConsole = {
      log: (...args: unknown[]) => console.log(`[sandbox:${extId}]`, ...args),
      info: (...args: unknown[]) => console.info(`[sandbox:${extId}]`, ...args),
      warn: (...args: unknown[]) => console.warn(`[sandbox:${extId}]`, ...args),
      error: (...args: unknown[]) => console.error(`[sandbox:${extId}]`, ...args),
    };

    // Host-side dispatch table referenced ONLY by opaque numeric handles inside the VM membrane.
    // Untrusted extension code never receives any direct reference to a host-realm function,
    // object, Promise, Error, or constructor, closing cross-realm `constructor.constructor` escapes.
    const hostFnTable = new Map<number, (...args: unknown[]) => unknown>();
    let nextFnHandle = 1;
    const registerHostFn = (fn: (...args: unknown[]) => unknown): number => {
      const id = nextFnHandle++;
      hostFnTable.set(id, fn);
      return id;
    };

    const serializeHostTree = (value: unknown, depth = 0): string => {
      if (depth > 8) return JSON.stringify({ __t: 'prim', v: null });
      if (
        value === null ||
        value === undefined ||
        typeof value === 'string' ||
        typeof value === 'number' ||
        typeof value === 'boolean'
      ) {
        return JSON.stringify({ __t: 'prim', v: value === undefined ? null : value, u: value === undefined });
      }
      if (typeof value === 'function') {
        return JSON.stringify({ __t: 'fn', id: registerHostFn(value as (...a: unknown[]) => unknown) });
      }
      if (Array.isArray(value)) {
        const items = value.map((item) => JSON.parse(serializeHostTree(item, depth + 1)));
        return JSON.stringify({ __t: 'arr', items });
      }
      if (typeof value === 'object') {
        const props: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
          props[k] = JSON.parse(serializeHostTree(v, depth + 1));
        }
        return JSON.stringify({ __t: 'obj', props });
      }
      return JSON.stringify({ __t: 'prim', v: String(value) });
    };

    const hostMembraneInvoke = (
      fnId: number,
      argsArray: unknown[],
      onResolve: (serialized: string) => void,
      onReject: (message: string) => void,
    ): { isPromise: boolean; serialized?: string; error?: string } => {
      const fn = hostFnTable.get(fnId);
      if (!fn) {
        return { isPromise: false, error: 'Invalid host capability handle' };
      }
      try {
        // Clone plain arguments across boundary while preserving VM callback functions
        const safeArgs = Array.from(argsArray ?? []).map((arg) =>
          typeof arg === 'function' ? arg : cloneSafeData(arg),
        );
        const result = fn(...safeArgs);
        if (result && (typeof result === 'object' || typeof result === 'function') && typeof (result as PromiseLike<unknown>).then === 'function') {
          Promise.resolve(result).then(
            (resolved) => onResolve(serializeHostTree(resolved)),
            (err) => onReject(err instanceof Error ? err.message : String(err)),
          );
          return { isPromise: true };
        }
        return { isPromise: false, serialized: serializeHostTree(result) };
      } catch (err) {
        return { isPromise: false, error: err instanceof Error ? err.message : String(err) };
      }
    };

    const hostHelpers = {
      console: hostConsole,
      setTimeout: safeSetTimeout,
      clearTimeout: safeClearTimeout,
      setInterval: safeSetInterval,
      clearInterval: safeClearInterval,
      parseUrl: (raw: string, base?: string) => {
        const u = base ? new URL(String(raw), String(base)) : new URL(String(raw));
        return {
          href: u.href,
          protocol: u.protocol,
          hostname: u.hostname,
          host: u.host,
          port: u.port,
          pathname: u.pathname,
          search: u.search,
          hash: u.hash,
          origin: u.origin,
        };
      },
      utf8Encode: (text: string) => Array.from(new TextEncoder().encode(String(text))),
      utf8Decode: (bytes: number[]) => new TextDecoder().decode(new Uint8Array(bytes)),
    };

    // Keep sandboxGlobals strictly free of host-realm constructors/functions
    const sandboxGlobals: Record<string, unknown> = Object.create(null);
    sandboxGlobals.process = undefined;
    sandboxGlobals.Buffer = undefined;
    sandboxGlobals.global = undefined;
    sandboxGlobals.fetch = undefined;
    sandboxGlobals.WebAssembly = undefined;

    try {
      const vmContext = vm.createContext(sandboxGlobals, {
        name: `obox-sandbox:${extId}`,
        codeGeneration: {
          strings: false,
          wasm: false,
        },
      });

      // Bootstrap VM-realm membrane before running any untrusted extension code.
      // Every exposed object, function, Error, Promise, and utility class lives strictly
      // inside the VM realm so no host prototype chain can ever be reached.
      const membraneBootstrap = new vm.Script(
        `(function(invokeHost, oboxSpecJson, contextSpecJson, helpersSpecJson) {
          "use strict";
          function materializeNode(node) {
            if (!node || typeof node !== "object") return undefined;
            if (node.__t === "prim") return node.u ? undefined : node.v;
            if (node.__t === "fn") {
              const fnId = node.id;
              return function(...args) {
                let pendingResolve, pendingReject;
                const outcome = invokeHost(
                  fnId,
                  args,
                  (serialized) => {
                    try { pendingResolve(materializeNode(JSON.parse(serialized))); }
                    catch (e) { pendingReject(new Error(String(e && e.message || e))); }
                  },
                  (errMsg) => pendingReject(new Error(String(errMsg)))
                );
                if (outcome.isPromise) {
                  return new Promise((resolve, reject) => {
                    pendingResolve = resolve;
                    pendingReject = reject;
                  });
                }
                if (outcome.error !== undefined) {
                  throw new Error(String(outcome.error));
                }
                return materializeNode(JSON.parse(outcome.serialized));
              };
            }
            if (node.__t === "arr") {
              return node.items.map(materializeNode);
            }
            if (node.__t === "obj") {
              const out = {};
              const keys = Object.keys(node.props);
              for (let i = 0; i < keys.length; i++) {
                const k = keys[i];
                out[k] = materializeNode(node.props[k]);
              }
              return Object.freeze(out);
            }
            return undefined;
          }

          const vmObox = materializeNode(JSON.parse(oboxSpecJson));
          const vmContextBase = materializeNode(JSON.parse(contextSpecJson));
          const vmHelpers = materializeNode(JSON.parse(helpersSpecJson));

          const vmContextObj = Object.freeze({
            extensionId: vmContextBase.extensionId,
            extensionPath: vmContextBase.extensionPath,
            storagePath: vmContextBase.storagePath,
            globalStoragePath: vmContextBase.globalStoragePath,
            subscriptions: [],
            log: vmContextBase.log,
          });

          const vmRequire = function require(specifier) {
            if (specifier === "@obox/api" || specifier === "obox") {
              return vmObox;
            }
            throw new Error(
              'Sandbox policy blocked require("' + String(specifier) + '"): Node built-ins and native modules are not accessible inside the extension sandbox. Use the scoped obox API instead.'
            );
          };

          class VmURL {
            constructor(input, base) {
              const parsed = vmHelpers.parseUrl(String(input), base === undefined ? undefined : String(base));
              this.href = parsed.href;
              this.protocol = parsed.protocol;
              this.hostname = parsed.hostname;
              this.host = parsed.host;
              this.port = parsed.port;
              this.pathname = parsed.pathname;
              this.search = parsed.search;
              this.hash = parsed.hash;
              this.origin = parsed.origin;
            }
            toString() { return this.href; }
          }

          class VmTextEncoder {
            encode(text = "") {
              return new Uint8Array(vmHelpers.utf8Encode(String(text)));
            }
          }

          class VmTextDecoder {
            decode(input) {
              if (!input) return "";
              const arr = input instanceof Uint8Array ? Array.from(input) : Array.from(new Uint8Array(input));
              return vmHelpers.utf8Decode(arr);
            }
          }

          globalThis.obox = vmObox;
          globalThis.require = vmRequire;
          globalThis.console = vmHelpers.console;
          globalThis.setTimeout = vmHelpers.setTimeout;
          globalThis.clearTimeout = vmHelpers.clearTimeout;
          globalThis.setInterval = vmHelpers.setInterval;
          globalThis.clearInterval = vmHelpers.clearInterval;
          globalThis.URL = VmURL;
          globalThis.TextEncoder = VmTextEncoder;
          globalThis.TextDecoder = VmTextDecoder;
          globalThis.structuredClone = function structuredClone(val) {
            return val === undefined ? undefined : JSON.parse(JSON.stringify(val));
          };

          const vmModule = { exports: {} };
          globalThis.module = vmModule;
          globalThis.exports = vmModule.exports;

          return { vmObox, vmContextObj, vmModule, vmRequire };
        })`,
        { filename: 'obox-sandbox-membrane.js' },
      );

      const bootFn = membraneBootstrap.runInContext(vmContext, {
        timeout: MAX_ACTIVATION_TIMEOUT_MS,
      }) as (
        invokeHost: typeof hostMembraneInvoke,
        oboxSpecJson: string,
        contextSpecJson: string,
        helpersSpecJson: string,
      ) => {
        vmObox: unknown;
        vmContextObj: { subscriptions: Array<{ dispose?: () => void }> };
        vmModule: { exports: unknown };
        vmRequire: unknown;
      };

      const { vmObox, vmContextObj, vmModule, vmRequire } = bootFn(
        hostMembraneInvoke,
        serializeHostTree(scopedObox),
        serializeHostTree(hostContextSpec),
        serializeHostTree(hostHelpers),
      );

      // Normalize simple ESM export syntax into CommonJS exports inside the isolated VM
      const normalizedCode = String(payload.code ?? payload.sourceCode ?? '')
        .replace(/export\s+default\s+/g, 'module.exports.default = ')
        .replace(/export\s+(async\s+)?function\s+activate\b/g, 'module.exports.activate = $1function activate')
        .replace(/export\s+(async\s+)?function\s+deactivate\b/g, 'module.exports.deactivate = $1function deactivate')
        .replace(/export\s+const\s+(activate|deactivate)\s*=/g, 'module.exports.$1 =');

      const wrapped = `(function(obox, module, exports, require) {\n"use strict";\n${normalizedCode}\n})`;
      const script = new vm.Script(wrapped, {
        filename: `${extId}/extensions.js`,
      });
      const loaderFn = script.runInContext(vmContext, { timeout: MAX_ACTIVATION_TIMEOUT_MS }) as (
        oboxArg: unknown,
        moduleArg: unknown,
        exportsArg: unknown,
        requireArg: unknown,
      ) => void;
      loaderFn(vmObox, vmModule, vmModule.exports, vmRequire);

      const exported = (vmModule.exports ?? {}) as {
        activate?: (ctx: unknown, api: unknown) => unknown;
        deactivate?: () => unknown;
        default?: {
          activate?: (ctx: unknown, api: unknown) => unknown;
          deactivate?: () => unknown;
        };
      };

      const activateFn = exported.activate ?? exported.default?.activate;
      const deactivateFn = exported.deactivate ?? exported.default?.deactivate;
      entry.deactivateFn = typeof deactivateFn === 'function' ? deactivateFn : undefined;
      activeExtensions.set(extId, entry);

      if (typeof activateFn === 'function') {
        let activateTimer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            Promise.resolve(activateFn(vmContextObj, vmObox)),
            new Promise((_, reject) => {
              activateTimer = setTimeout(
                () => reject(new Error(`Extension "${extId}" activate() timed out`)),
                MAX_ACTIVATION_TIMEOUT_MS,
              );
            }),
          ]);
        } finally {
          if (activateTimer) clearTimeout(activateTimer);
        }
        if (Array.isArray(vmContextObj.subscriptions)) {
          for (const sub of vmContextObj.subscriptions) {
            if (sub && typeof sub.dispose === 'function') {
              entry.subscriptions.push(sub);
            }
          }
        }
      }

      return {
        ok: true,
        extensionId: extId,
        registeredCommands: Array.from(entry.commands.keys()),
        activationMs: Date.now() - startedAt,
      };
    } catch (err) {
      await cleanupExtensionRuntime(extId);
      return {
        ok: false,
        extensionId: extId,
        registeredCommands: [],
        activationMs: Date.now() - startedAt,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  };

  const invokeCommand = async (
    extensionId: string,
    commandId: string,
    args: unknown[] = [],
    settings?: Record<string, unknown>,
  ): Promise<NodeSandboxCommandOutcome> => {
    const entry = activeExtensions.get(extensionId);
    if (!entry) {
      return { ok: false, error: `Sandboxed extension "${extensionId}" is not active` };
    }
    if (settings && typeof settings === 'object') {
      entry.settings = { ...settings };
    }
    const handler = entry.commands.get(commandId);
    if (!handler) {
      return {
        ok: false,
        error: `Command "${commandId}" is not registered in sandboxed extension "${extensionId}"`,
      };
    }
    let cmdTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        Promise.resolve(handler(...args)),
        new Promise((_, reject) => {
          cmdTimer = setTimeout(
            () => reject(new Error(`Command "${commandId}" timed out after ${MAX_COMMAND_TIMEOUT_MS}ms`)),
            MAX_COMMAND_TIMEOUT_MS,
          );
        }),
      ]);
      return { ok: true, result: cloneSafeData(result) };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    } finally {
      if (cmdTimer) clearTimeout(cmdTimer);
    }
  };

  return {
    activate,
    invokeCommand,
    deactivate: cleanupExtensionRuntime,
    listActive: () =>
      Array.from(activeExtensions.values()).map((e) => ({
        extensionId: e.extensionId,
        registeredCommands: Array.from(e.commands.keys()),
        activatedAt: e.activatedAt,
      })),
    disposeAll: async () => {
      const ids = Array.from(activeExtensions.keys());
      for (const id of ids) {
        await cleanupExtensionRuntime(id);
      }
    },
  };
}

export type NodeExtensionSandbox = ReturnType<typeof createNodeExtensionSandbox>;
