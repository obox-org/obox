import { EventEmitter } from '../primitives/EventEmitter';
import type { OboxHostBridge } from '../runtime/hostBridge';
import type {
  ConfigurationChangeEvent,
  OboxWorkspaceAPI,
  PathInput,
  WorkspaceConfiguration,
} from '../types';

function resolvePathInput(input: PathInput): string {
  return typeof input === 'string' ? input : input.fsPath;
}

export function createScopedWorkspaceFs(
  electronBridge: OboxHostBridge['electronBridge'],
  extensionId?: string,
): OboxWorkspaceAPI['fs'] {
  return {
    readFile: (filePath) => electronBridge.fsReadFile(resolvePathInput(filePath), extensionId),
    writeFile: async (filePath, content) => {
      await electronBridge.fsWriteFile(resolvePathInput(filePath), content, extensionId);
    },
    stat: (filePath) => electronBridge.fsStat(resolvePathInput(filePath), extensionId),
    readDirectory: (dirPath) => electronBridge.fsReadDirectory(resolvePathInput(dirPath), extensionId),
    createDirectory: async (dirPath) => {
      await electronBridge.fsCreateDirectory(resolvePathInput(dirPath), extensionId);
    },
    delete: async (targetPath, options) => {
      await electronBridge.fsDelete(resolvePathInput(targetPath), options?.recursive, extensionId);
    },
    copy: async (sourcePath, destinationPath) => {
      await electronBridge.fsCopy(
        resolvePathInput(sourcePath),
        resolvePathInput(destinationPath),
        extensionId,
      );
    },
    move: async (sourcePath, destinationPath) => {
      await electronBridge.fsMove(
        resolvePathInput(sourcePath),
        resolvePathInput(destinationPath),
        extensionId,
      );
    },
  };
}

export function createWorkspaceNamespace(host: OboxHostBridge) {
  const configEmitter = new EventEmitter<ConfigurationChangeEvent>();

  const workspace: OboxWorkspaceAPI = {
    getConfiguration(section?: string): WorkspaceConfiguration {
      const prefix = section ? `${section}.` : '';
      const resolveKey = (k: string) => (prefix ? `${prefix}${k}` : k);

      const isRestrictedSecretKey = (fullKey: string) => fullKey === 'ai.apiKey';

      return {
        get<T>(key: string, defaultValue?: T): T {
          const fullKey = resolveKey(key);
          if (isRestrictedSecretKey(fullKey)) return defaultValue as T;
          const settings = host.getSettings();
          return (fullKey in settings ? settings[fullKey] : defaultValue) as T;
        },
        has(key: string): boolean {
          const fullKey = resolveKey(key);
          if (isRestrictedSecretKey(fullKey)) return false;
          return fullKey in host.getSettings();
        },
        inspect<T>(key: string) {
          const fullKey = resolveKey(key);
          if (isRestrictedSecretKey(fullKey)) {
            return { key: fullKey, defaultValue: undefined, globalValue: undefined };
          }
          return {
            key: fullKey,
            defaultValue: host.getDefaultSettings()[fullKey] as T | undefined,
            globalValue: host.getSettings()[fullKey] as T | undefined,
          };
        },
        async update(key: string, value: unknown): Promise<void> {
          const fullKey = resolveKey(key);
          if (isRestrictedSecretKey(fullKey)) return;
          host.updateSetting(fullKey, value);
        },
      };
    },
    onDidChangeConfiguration: configEmitter.event,
    fs: createScopedWorkspaceFs(host.electronBridge),
    get extensionsPath() {
      return host.getExtensionsDirectory();
    },
    get userExtensionsPath() {
      return host.getUserExtensionsDirectory();
    },
  };

  return {
    workspace,
    fireConfigChanged(changedKeys: string[]) {
      configEmitter.fire({
        affectsConfiguration(section: string) {
          return changedKeys.some((k) => k === section || k.startsWith(`${section}.`));
        },
      });
    },
  };
}
