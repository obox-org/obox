import { buildExtensionContext } from '../context/createExtensionContext';
import { createAiNamespace } from '../namespaces/ai';
import { createAppsNamespace } from '../namespaces/apps';
import { createCommandsNamespace } from '../namespaces/commands';
import { createDbNamespace } from '../namespaces/db';
import { createDebugNamespace } from '../namespaces/debug';
import { createEnvNamespace } from '../namespaces/env';
import { createExtensionsNamespace } from '../namespaces/extensions';
import { createKeybindingsNamespace } from '../namespaces/keybindings';
import { createScopedL10n } from '../namespaces/l10n';
import { createMarketplaceNamespace } from '../namespaces/marketplace';
import { createNativeNamespace } from '../namespaces/native';
import { createNetNamespace } from '../namespaces/net';
import { createPermissionsNamespace } from '../namespaces/permissions';
import { createPythonNamespace } from '../namespaces/python';
import { createSearchNamespace } from '../namespaces/search';
import { createThemesNamespace } from '../namespaces/themes';
import { createTrayNamespace } from '../namespaces/tray';
import { createUpdaterNamespace } from '../namespaces/updater';
import { createWindowNamespace } from '../namespaces/window';
import { createWorkspaceNamespace } from '../namespaces/workspace';
import {
  ColorThemeKind,
  ConfigurationTarget,
  ExtensionMode,
  LogLevel,
  ProgressLocation,
  StatusBarAlignment,
  ViewColumn,
  type OboxAPI,
} from '../types';
import type { OboxHostBridge, OboxRuntimeController } from './hostBridge';

export function createOboxRuntime(host: OboxHostBridge): OboxRuntimeController {
  const commands = createCommandsNamespace();
  const windowNs = createWindowNamespace(host);
  const workspaceNs = createWorkspaceNamespace(host);
  const extensionsNs = createExtensionsNamespace(host);
  const envNs = createEnvNamespace(host);
  const l10n = createScopedL10n(host.getLocale);
  const appsNs = createAppsNamespace(host);
  const themesNs = createThemesNamespace(host);
  const searchNs = createSearchNamespace();
  const keybindingsNs = createKeybindingsNamespace(host);
  const trayNs = createTrayNamespace();
  const pythonNs = createPythonNamespace(host);
  const netNs = createNetNamespace(host);
  const aiNs = createAiNamespace(host);
  const debugNs = createDebugNamespace(host, commands);
  const nativeNs = createNativeNamespace();
  const dbNs = createDbNamespace(host);
  const permissionsNs = createPermissionsNamespace(host);
  const marketplaceNs = createMarketplaceNamespace(host, commands);
  const updaterNs = createUpdaterNamespace(host, commands);

  const api: OboxAPI = {
    version: '1.0.0',
    StatusBarAlignment,
    ColorThemeKind,
    ProgressLocation,
    ExtensionMode,
    ViewColumn,
    ConfigurationTarget,
    LogLevel,
    commands,
    window: windowNs.window,
    workspace: workspaceNs.workspace,
    extensions: extensionsNs.extensions,
    env: envNs.env,
    l10n,
    apps: appsNs.apps,
    themes: themesNs.themes,
    search: searchNs.search,
    keybindings: keybindingsNs.keybindings,
    tray: trayNs.tray,
    python: pythonNs.python,
    net: netNs.net,
    ai: aiNs.ai,
    debug: debugNs.debug,
    native: nativeNs.native,
    db: dbNs.db,
    permissions: permissionsNs.permissions,
    marketplace: marketplaceNs.marketplace,
    updater: updaterNs.updater,
  };

  return {
    api,
    createExtensionContext(manifest, i18nBundles) {
      return buildExtensionContext({
        manifest,
        i18nBundles,
        getLocale: host.getLocale,
        getExtensionInfo: (id) => extensionsNs.extensions.getExtension(id),
        createOutputChannel: windowNs.createOutputChannel,
        isProduction: Boolean(import.meta.env.PROD),
      });
    },
    fireConfigChanged: workspaceNs.fireConfigChanged,
    fireThemeChanged(theme) {
      windowNs.fireThemeChanged(theme);
      themesNs.fireThemeChanged(theme);
    },
    fireLanguageChanged: envNs.fireLanguageChanged,
    fireExtensionsChanged: extensionsNs.fireExtensionsChanged,
    fireAppsChanged: appsNs.fireAppsChanged,
    fireWindowStateChanged: windowNs.fireWindowStateChanged,
    notifyNativeChildClosed: windowNs.notifyNativeChildClosed,
    notifyNotificationAction: windowNs.notifyNotificationAction,
    getOutputChannels: windowNs.getOutputChannels,
  };
}
