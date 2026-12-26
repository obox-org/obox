import type { ExtensionManifest, LocaleCode } from '../../core/types';
import { createScopedL10n } from '../namespaces/l10n';
import { Uri } from '../primitives/Uri';
import { createGlobalMemento } from '../storage/Memento';
import { createSecretStorage } from '../storage/SecretStorage';
import {
  ExtensionMode,
  LogLevel,
  type ExtensionContext,
  type ExtensionInfo,
  type ExtensionLogger,
  type OutputChannel,
} from '../types';

function createExtensionLogger(
  extensionId: string,
  createOutputChannel: (name: string) => OutputChannel,
): ExtensionLogger {
  let channel: OutputChannel | null = null;
  const ensureChannel = () => {
    if (!channel) {
      channel = createOutputChannel(`Extension: ${extensionId}`);
    }
    return channel;
  };
  const write = (level: string, message: string, args: unknown[]) => {
    const suffix = args.length > 0 ? ` ${args.map((a) => JSON.stringify(a)).join(' ')}` : '';
    ensureChannel().appendLine(`[${new Date().toISOString()}] [${level}] ${message}${suffix}`);
  };

  return {
    logLevel: LogLevel.Info,
    trace: (message, ...args) => write('TRACE', message, args),
    debug: (message, ...args) => write('DEBUG', message, args),
    info: (message, ...args) => write('INFO', message, args),
    warn: (message, ...args) => write('WARN', message, args),
    error: (message, ...args) => {
      const text = message instanceof Error ? `${message.message}\n${message.stack ?? ''}` : message;
      write('ERROR', text, args);
    },
  };
}

export function buildExtensionContext(params: {
  manifest: ExtensionManifest;
  i18nBundles?: Partial<Record<LocaleCode, Record<string, string>>>;
  getLocale: () => LocaleCode;
  getExtensionInfo: (extensionId: string) => ExtensionInfo | undefined;
  createOutputChannel: (name: string) => OutputChannel;
  isProduction: boolean;
}): ExtensionContext {
  const { manifest, i18nBundles, getLocale, getExtensionInfo, createOutputChannel, isProduction } =
    params;

  const extensionName = manifest.extensionName ?? manifest.folderName ?? manifest.id;
  const extensionPath =
    (manifest.extensionDir && manifest.extensionDir.trim()) ||
    manifest.installPath ||
    `./extensions/${manifest.folderName ?? extensionName}`;
  const extensionUri = Uri.file(extensionPath);
  const globalStorageUri = Uri.joinPath(extensionUri, 'data');
  const globalStoragePath = globalStorageUri.fsPath;
  const logUri = Uri.joinPath(globalStorageUri, 'logs');
  const logPath = logUri.fsPath;

  const fallbackInfo: ExtensionInfo = {
    id: manifest.id,
    extensionName,
    author: manifest.author,
    isSystem: Boolean(manifest.system),
    extensionPath,
    extensionUri,
    isActive: true,
    packageJSON: manifest,
  };

  return {
    extensionId: manifest.id,
    extensionName,
    author: manifest.author,
    isSystem: Boolean(manifest.system),
    extensionPath,
    extensionUri,
    extensionMode: isProduction ? ExtensionMode.Production : ExtensionMode.Development,
    get extension() {
      return getExtensionInfo(manifest.id) ?? fallbackInfo;
    },
    subscriptions: [],
    globalState: createGlobalMemento(`obox.ext.global.${manifest.id}`),
    secrets: createSecretStorage(manifest.id),
    globalStoragePath,
    globalStorageUri,
    logPath,
    logUri,
    l10n: createScopedL10n(getLocale, i18nBundles),
    logger: createExtensionLogger(manifest.id, createOutputChannel),
    asAbsolutePath(relativePath: string): string {
      return Uri.joinPath(extensionUri, relativePath).fsPath;
    },
  };
}
