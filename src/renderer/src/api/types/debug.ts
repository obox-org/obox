import type { Event } from './common';

export type DebugLogLevel = 'trace' | 'debug' | 'info' | 'warn' | 'error';

export interface DebugLogEntry {
  id: string;
  timestamp: number;
  extensionId: string;
  level: DebugLogLevel;
  message: string;
  data?: unknown;
  durationMs?: number;
}

export interface DebugSessionConfig {
  breakpoints?: string[];
  openDevTools?: boolean;
  breakOnError?: boolean;
}

export interface ExtensionDebugSession {
  id: string;
  extensionId: string;
  startedAt: number;
  status: 'running' | 'paused' | 'stopped';
  breakpoints: string[];
  breakOnError: boolean;
}

export interface ExtensionDebugSnapshot {
  extensionId: string;
  extensionName: string;
  author: string;
  version: string;
  isSystem: boolean;
  isActive: boolean;
  folderName: string;
  extensionPath: string;
  activationMs?: number;
  lastError?: string;
  subscriptionCount: number;
  globalStateKeys: string[];
  globalState: Record<string, unknown>;
  commands: string[];
  hasMainEntry: boolean;
}

export interface DebugRuntimeMetrics {
  pid: number;
  platform: string;
  arch: string;
  uptimeSec: number;
  nodeVersion: string;
  electronVersion: string | null;
  isPackaged: boolean;
  heapUsedMb: number;
  heapTotalMb: number;
  rssMb: number;
  activeExtensions: number;
  activeDebugSessions: number;
  bufferedLogs: number;
}

export interface DebugCommandEvalResult {
  ok: boolean;
  commandId: string;
  result?: unknown;
  error?: string;
  durationMs: number;
}

export interface OboxDebugAPI {
  startDebugging(
    extensionId: string,
    config?: DebugSessionConfig,
  ): Promise<ExtensionDebugSession>;
  stopDebugging(sessionId?: string): Promise<void>;
  getActiveSessions(): ExtensionDebugSession[];
  log(
    extensionId: string,
    level: DebugLogLevel,
    message: string,
    data?: unknown,
    durationMs?: number,
  ): DebugLogEntry;
  trace<T>(extensionId: string, label: string, fn: () => T | Promise<T>): Promise<T>;
  getLogs(filter?: {
    extensionId?: string;
    level?: DebugLogLevel;
    limit?: number;
  }): DebugLogEntry[];
  clearLogs(extensionId?: string): void;
  readonly onDidReceiveLog: Event<DebugLogEntry>;
  readonly onDidStartDebugSession: Event<ExtensionDebugSession>;
  readonly onDidTerminateDebugSession: Event<ExtensionDebugSession>;
  inspectExtension(extensionId: string): ExtensionDebugSnapshot | undefined;
  listExtensionSnapshots(): ExtensionDebugSnapshot[];
  reloadExtension(extensionId: string): Promise<boolean>;
  evaluateCommand(commandId: string, ...args: unknown[]): Promise<DebugCommandEvalResult>;
  openDevTools(mode?: 'right' | 'bottom' | 'undocked' | 'detach'): Promise<boolean>;
  toggleDevTools(): Promise<boolean>;
  getRuntimeMetrics(): Promise<DebugRuntimeMetrics>;
  openDebugPanel(extensionId?: string): void;
  closeDebugPanel(): void;
}
