import type { ExtensionManifest, LocaleCode } from '../../core/types';
import type { DisposableLike, Event, ExtensionMode, LogLevel, UriLike } from './common';
import type { OboxAPI } from './api';

export interface Memento {
  keys(): readonly string[];
  get<T>(key: string): T | undefined;
  get<T>(key: string, defaultValue: T): T;
  update(key: string, value: unknown): Promise<void>;
}

export interface GlobalMemento extends Memento {
  /** VS Code-compatible declaration of keys eligible for profile/settings sync */
  setKeysForSync(keys: readonly string[]): void;
}

export interface SecretStorage {
  get(key: string): Promise<string | undefined>;
  store(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  readonly onDidChange: Event<{ key: string }>;
}

export interface ExtensionLogger {
  readonly logLevel: LogLevel;
  trace(message: string, ...args: unknown[]): void;
  debug(message: string, ...args: unknown[]): void;
  info(message: string, ...args: unknown[]): void;
  warn(message: string, ...args: unknown[]): void;
  error(message: string | Error, ...args: unknown[]): void;
}

export interface ExtensionInfo<T = unknown> {
  readonly id: string;
  readonly extensionName: string;
  readonly author: string;
  readonly isSystem: boolean;
  readonly extensionPath: string;
  readonly extensionUri: UriLike;
  readonly isActive: boolean;
  readonly packageJSON: ExtensionManifest;
  readonly exports?: T;
}

export interface OboxL10nAPI {
  readonly locale: LocaleCode;
  readonly bundle: Record<string, string> | undefined;
  t(message: string, ...args: Array<string | number | boolean>): string;
  t(options: { message: string; args?: Record<string, string | number | boolean> }): string;
}

/**
 * VS Code-aligned ExtensionContext passed to `activate(context)` and exposed via
 * `useExtensionContext()` / `MicroAppProps.context` for React micro-app extensions.
 */
export interface ExtensionContext {
  readonly extensionId: string;
  readonly extensionName: string;
  readonly author: string;
  readonly isSystem: boolean;
  readonly extensionPath: string;
  readonly extensionUri: UriLike;
  readonly extensionMode: ExtensionMode;
  readonly extension: ExtensionInfo;
  readonly subscriptions: DisposableLike[];
  readonly globalState: GlobalMemento;
  readonly secrets: SecretStorage;
  readonly globalStoragePath: string;
  readonly globalStorageUri: UriLike;
  readonly logPath: string;
  readonly logUri: UriLike;
  readonly l10n: OboxL10nAPI;
  readonly logger: ExtensionLogger;
  asAbsolutePath(relativePath: string): string;
}

export interface ExtensionActivationModule {
  /**
   * VS Code-style activation entrypoint:
   *   export function activate(context: ExtensionContext) { ... }
   * Also passes `api` as optional second argument for convenience.
   */
  activate?: (context: ExtensionContext, api: OboxAPI) => unknown | Promise<unknown>;
  deactivate?: () => void | Promise<void>;
}
