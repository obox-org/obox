import type {
  OboxAPI,
  OboxAiAPI,
  OboxAppsAPI,
  OboxCommandsAPI,
  OboxDbAPI,
  OboxDebugAPI,
  OboxEnvAPI,
  OboxExtensionsAPI,
  OboxKeybindingsAPI,
  OboxL10nAPI,
  OboxMarketplaceAPI,
  OboxNativeAPI,
  OboxNetAPI,
  OboxPermissionsAPI,
  OboxPythonAPI,
  OboxSearchAPI,
  OboxThemesAPI,
  OboxTrayAPI,
  OboxUpdaterAPI,
  OboxWindowAPI,
  OboxWorkspaceAPI,
} from '../types';

let activeOboxAPI: OboxAPI | null = null;

export function bindGlobalOboxAPI(api: OboxAPI): void {
  activeOboxAPI = api;
  if (typeof window !== 'undefined') {
    (window as unknown as { obox?: OboxAPI }).obox = api;
  }
}

export function getActiveOboxAPI(): OboxAPI {
  if (!activeOboxAPI) {
    throw new Error('obox API is not initialized yet. Ensure code runs inside WorkbenchProvider.');
  }
  return activeOboxAPI;
}

function createNamespaceProxy<K extends keyof OboxAPI>(namespaceKey: K): OboxAPI[K] {
  return new Proxy({} as object, {
    get(_target, prop) {
      const ns = getActiveOboxAPI()[namespaceKey] as unknown as Record<PropertyKey, unknown>;
      const value = Reflect.get(ns, prop);
      return typeof value === 'function' ? value.bind(ns) : value;
    },
  }) as OboxAPI[K];
}

/**
 * Singleton API object (`import { obox } from '@obox/api'`)
 */
export const obox: OboxAPI = new Proxy({} as OboxAPI, {
  get(_target, prop) {
    const api = getActiveOboxAPI();
    return Reflect.get(api as unknown as Record<PropertyKey, unknown>, prop);
  },
});

/**
 * VS Code-style top-level namespace exports so extensions can do:
 *   import * as obox from '@obox/api';
 *   obox.window.showInformationMessage('Hello');
 * OR:
 *   import { window, commands, workspace, debug, Uri, type ExtensionContext } from '@obox/api';
 */
export const commands: OboxCommandsAPI = createNamespaceProxy('commands');
export const windowApi: OboxWindowAPI = createNamespaceProxy('window');
export const workspace: OboxWorkspaceAPI = createNamespaceProxy('workspace');
export const extensions: OboxExtensionsAPI = createNamespaceProxy('extensions');
export const env: OboxEnvAPI = createNamespaceProxy('env');
export const l10n: OboxL10nAPI = createNamespaceProxy('l10n');
export const apps: OboxAppsAPI = createNamespaceProxy('apps');
export const themes: OboxThemesAPI = createNamespaceProxy('themes');
export const search: OboxSearchAPI = createNamespaceProxy('search');
export const keybindings: OboxKeybindingsAPI = createNamespaceProxy('keybindings');
export const tray: OboxTrayAPI = createNamespaceProxy('tray');
export const python: OboxPythonAPI = createNamespaceProxy('python');
export const net: OboxNetAPI = createNamespaceProxy('net');
export const ai: OboxAiAPI = createNamespaceProxy('ai');
export const debug: OboxDebugAPI = createNamespaceProxy('debug');
export const native: OboxNativeAPI = createNamespaceProxy('native');
export const db: OboxDbAPI = createNamespaceProxy('db');
export const permissions: OboxPermissionsAPI = createNamespaceProxy('permissions');
export const marketplace: OboxMarketplaceAPI = createNamespaceProxy('marketplace');
export const updater: OboxUpdaterAPI = createNamespaceProxy('updater');
