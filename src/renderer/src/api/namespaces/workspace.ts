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

export function createWorkspaceNamespace(host: OboxHostBridge) {
  const configEmitter = new EventEmitter<ConfigurationChangeEvent>();

  const workspace: OboxWorkspaceAPI = {
    getConfiguration(section?: string): WorkspaceConfiguration {
      const prefix = section ? `${section}.` : '';
      const resolveKey = (k: string) => (prefix ? `${prefix}${k}` : k);

      return {
        get<T>(key: string, defaultValue?: T): T {
          const settings = host.getSettings();
          const fullKey = resolveKey(key);
          return (fullKey in settings ? settings[fullKey] : defaultValue) as T;
        },
        has(key: string): boolean {
          return resolveKey(key) in host.getSettings();
        },
        inspect<T>(key: string) {
          const fullKey = resolveKey(key);
          return {
            key: fullKey,
            defaultValue: host.getDefaultSettings()[fullKey] as T | undefined,
            globalValue: host.getSettings()[fullKey] as T | undefined,
          };
        },
        async update(key: string, value: unknown): Promise<void> {
          host.updateSetting(resolveKey(key), value);
        },
      };
    },
    onDidChangeConfiguration: configEmitter.event,
    fs: {
      readFile: (filePath) => host.electronBridge.fsReadFile(resolvePathInput(filePath)),
      writeFile: async (filePath, content) => {
        await host.electronBridge.fsWriteFile(resolvePathInput(filePath), content);
      },
      stat: (filePath) => host.electronBridge.fsStat(resolvePathInput(filePath)),
      readDirectory: (dirPath) => host.electronBridge.fsReadDirectory(resolvePathInput(dirPath)),
      createDirectory: async (dirPath) => {
        await host.electronBridge.fsCreateDirectory(resolvePathInput(dirPath));
      },
      delete: async (targetPath, options) => {
        await host.electronBridge.fsDelete(resolvePathInput(targetPath), options?.recursive);
      },
    },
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
