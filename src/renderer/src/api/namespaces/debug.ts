import { EventEmitter } from '../primitives/EventEmitter';
import type { OboxHostBridge } from '../runtime/hostBridge';
import type {
  DebugCommandEvalResult,
  DebugLogEntry,
  DebugLogLevel,
  DebugRuntimeMetrics,
  DebugSessionConfig,
  ExtensionDebugSession,
  ExtensionDebugSnapshot,
  OboxCommandsAPI,
  OboxDebugAPI,
} from '../types';

const MAX_LOG_BUFFER = 200;
const MAX_LOG_DATA_CHARS = 2048;

function compactDebugData(data: unknown): unknown {
  if (data === undefined || data === null) return data;
  if (typeof data === 'string') {
    return data.length > MAX_LOG_DATA_CHARS
      ? `${data.slice(0, MAX_LOG_DATA_CHARS)}… [truncated ${data.length - MAX_LOG_DATA_CHARS} chars]`
      : data;
  }
  if (typeof data === 'number' || typeof data === 'boolean') return data;
  try {
    const serialized = JSON.stringify(data);
    if (!serialized) return undefined;
    if (serialized.length <= MAX_LOG_DATA_CHARS) {
      return JSON.parse(serialized);
    }
    return `${serialized.slice(0, MAX_LOG_DATA_CHARS)}… [truncated ${serialized.length - MAX_LOG_DATA_CHARS} chars]`;
  } catch {
    return String(data).slice(0, MAX_LOG_DATA_CHARS);
  }
}

function elapsedMs(started: number): number {
  return Number((performance.now() - started).toFixed(2));
}

function buildExtensionSnapshot(
  host: OboxHostBridge,
  extensionId: string,
): ExtensionDebugSnapshot | undefined {
  const info = host.getExtensionsInfo().find((e) => e.id === extensionId);
  if (!info) return undefined;

  const ctx = host.getExtensionContext(extensionId);
  const metrics = host.getExtensionLifecycleMetrics(extensionId);
  const keys = ctx ? [...ctx.globalState.keys()] : [];
  const globalState: Record<string, unknown> = {};
  if (ctx) {
    for (const key of keys) globalState[key] = ctx.globalState.get(key);
  }

  return {
    extensionId: info.id,
    extensionName: info.extensionName,
    author: info.author,
    version: info.packageJSON.version,
    isSystem: info.isSystem,
    isActive: info.isActive,
    folderName: info.packageJSON.folderName ?? info.extensionName,
    extensionPath: info.extensionPath,
    activationMs: metrics?.activationMs,
    lastError: metrics?.lastError,
    subscriptionCount: ctx ? ctx.subscriptions.length : 0,
    globalStateKeys: keys,
    globalState,
    commands: (info.packageJSON.contributes?.commands ?? []).map((c) => c.command),
    hasMainEntry: Boolean(info.packageJSON.main),
  };
}

function filterDebugLogs(
  logs: readonly DebugLogEntry[],
  filter?: { extensionId?: string; level?: DebugLogLevel; limit?: number },
): DebugLogEntry[] {
  let out = logs;
  if (filter?.extensionId) out = out.filter((l) => l.extensionId === filter.extensionId);
  if (filter?.level) out = out.filter((l) => l.level === filter.level);
  if (filter?.limit && filter.limit > 0) return out.slice(-filter.limit);
  return [...out];
}

function createDebugLogStore(emitter: EventEmitter<DebugLogEntry>) {
  const logs: DebugLogEntry[] = [];

  const append = (
    extensionId: string,
    level: DebugLogLevel,
    message: string,
    data?: unknown,
    durationMs?: number,
  ): DebugLogEntry => {
    const entry: DebugLogEntry = {
      id: `dbg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
      extensionId,
      level,
      message: message.length > 512 ? `${message.slice(0, 512)}…` : message,
      data: compactDebugData(data),
      durationMs,
    };
    logs.push(entry);
    if (logs.length > MAX_LOG_BUFFER) logs.splice(0, logs.length - MAX_LOG_BUFFER);
    emitter.fire(entry);
    return entry;
  };

  const clear = (extensionId?: string): void => {
    if (!extensionId) {
      logs.length = 0;
      return;
    }
    for (let i = logs.length - 1; i >= 0; i--) {
      if (logs[i].extensionId === extensionId) logs.splice(i, 1);
    }
  };

  return { logs, append, clear };
}

export function createDebugNamespace(
  host: OboxHostBridge,
  commandsApi: OboxCommandsAPI,
): { debug: OboxDebugAPI } {
  const sessions = new Map<string, ExtensionDebugSession>();
  const logEmitter = new EventEmitter<DebugLogEntry>();
  const startEmitter = new EventEmitter<ExtensionDebugSession>();
  const stopEmitter = new EventEmitter<ExtensionDebugSession>();
  const logStore = createDebugLogStore(logEmitter);

  const terminateSession = (session: ExtensionDebugSession) => {
    session.status = 'stopped';
    sessions.delete(session.id);
    logStore.append(session.extensionId, 'info', `Debug session stopped (${session.id})`);
    stopEmitter.fire(session);
  };

  const debug: OboxDebugAPI = {
    async startDebugging(extensionId: string, config?: DebugSessionConfig) {
      const session: ExtensionDebugSession = {
        id: `session-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        extensionId,
        startedAt: Date.now(),
        status: 'running',
        breakpoints: config?.breakpoints ? [...config.breakpoints] : [],
        breakOnError: Boolean(config?.breakOnError),
      };
      sessions.set(session.id, session);
      logStore.append(extensionId, 'info', `Debug session started (${session.id})`, {
        breakpoints: session.breakpoints,
      });
      startEmitter.fire(session);
      if (config?.openDevTools) await host.electronBridge.openDevTools('right');
      return session;
    },

    async stopDebugging(sessionId?: string) {
      if (sessionId) {
        const existing = sessions.get(sessionId);
        if (existing) terminateSession(existing);
        return;
      }
      for (const session of Array.from(sessions.values())) terminateSession(session);
    },

    getActiveSessions: () => Array.from(sessions.values()),
    log: logStore.append,

    async trace<T>(extensionId: string, label: string, fn: () => T | Promise<T>): Promise<T> {
      const started = performance.now();
      logStore.append(extensionId, 'trace', `▶ ${label}`);
      try {
        const result = await fn();
        logStore.append(extensionId, 'debug', `✓ ${label}`, undefined, elapsedMs(started));
        return result;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logStore.append(
          extensionId,
          'error',
          `✕ ${label}: ${msg}`,
          err instanceof Error ? err.stack : err,
          elapsedMs(started),
        );
        throw err;
      }
    },

    getLogs: (filter) => filterDebugLogs(logStore.logs, filter),
    clearLogs: logStore.clear,
    onDidReceiveLog: logEmitter.event,
    onDidStartDebugSession: startEmitter.event,
    onDidTerminateDebugSession: stopEmitter.event,
    inspectExtension: (extensionId) => buildExtensionSnapshot(host, extensionId),
    listExtensionSnapshots: () =>
      host
        .getExtensionsInfo()
        .map((info) => buildExtensionSnapshot(host, info.id))
        .filter((s): s is ExtensionDebugSnapshot => Boolean(s)),

    async reloadExtension(extensionId: string): Promise<boolean> {
      const started = performance.now();
      logStore.append(extensionId, 'info', `Reloading extension "${extensionId}"...`);
      const ok = await host.reloadExtension(extensionId);
      const statusMsg = ok
        ? `Extension "${extensionId}" reloaded cleanly`
        : `Extension "${extensionId}" reload skipped or failed`;
      logStore.append(extensionId, ok ? 'info' : 'warn', statusMsg, undefined, elapsedMs(started));
      return ok;
    },

    async evaluateCommand(commandId: string, ...args: unknown[]): Promise<DebugCommandEvalResult> {
      const started = performance.now();
      try {
        const result = await commandsApi.executeCommand(commandId, ...args);
        const durationMs = elapsedMs(started);
        logStore.append('obox.debugger', 'debug', `Executed command "${commandId}"`, { args, result }, durationMs);
        return { ok: true, commandId, result, durationMs };
      } catch (err) {
        const durationMs = elapsedMs(started);
        const error = err instanceof Error ? err.message : String(err);
        logStore.append('obox.debugger', 'error', `Command "${commandId}" failed: ${error}`, { args }, durationMs);
        return { ok: false, commandId, error, durationMs };
      }
    },

    openDevTools: (mode) => host.electronBridge.openDevTools(mode),
    toggleDevTools: () => host.electronBridge.toggleDevTools(),
    async getRuntimeMetrics(): Promise<DebugRuntimeMetrics> {
      const proc = await host.electronBridge.getProcessMetrics();
      return {
        ...proc,
        activeExtensions: host.getExtensionsInfo().filter((e) => e.isActive).length,
        activeDebugSessions: sessions.size,
        bufferedLogs: logStore.logs.length,
      };
    },
    openDebugPanel: (extensionId) => host.setDebugPanelState(true, extensionId),
    closeDebugPanel: () => host.setDebugPanelState(false),
  };

  return { debug };
}
