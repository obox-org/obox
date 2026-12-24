import type { DisposableLike, OboxAPI, OpenNewWindowOptions } from '../../api/types';
import type { AppLaunchMode } from '../types';

export interface BuiltinCommandTargets {
  setActiveView: (viewId: string) => void;
  openApp: (appId: string, mode?: AppLaunchMode) => void;
  openSettingsSection: (section: string) => void;
  cycleLocale: () => void;
  setTheme: (themeId: string) => void;
  rescanLocalExtensions: () => Promise<void>;
  showCommandPalette: () => void;
  showQuickLauncher: () => void;
  openDebugPanel: (extensionId?: string) => void;
  reloadExtension: (extensionId: string) => Promise<boolean>;
}

export function registerBuiltinCommands(
  oboxApi: OboxAPI,
  getTargets: () => BuiltinCommandTargets,
): DisposableLike[] {
  return [
    oboxApi.commands.registerCommand('obox.openView', (viewId: unknown) => {
      if (typeof viewId === 'string') getTargets().setActiveView(viewId);
    }),
    oboxApi.commands.registerCommand('obox.openApp', (appId: unknown, mode?: unknown) => {
      if (typeof appId === 'string') {
        getTargets().openApp(appId, mode as AppLaunchMode | undefined);
      }
    }),
    oboxApi.commands.registerCommand('obox.openWindow', (opts: unknown) => {
      if (opts && typeof opts === 'object') {
        return oboxApi.window.openWindow(opts as OpenNewWindowOptions);
      }
      return undefined;
    }),
    oboxApi.commands.registerCommand('obox.closeWindow', (windowId: unknown) => {
      if (typeof windowId === 'string') {
        return oboxApi.window.closeWindow(windowId);
      }
      return undefined;
    }),
    oboxApi.commands.registerCommand('obox.openSettings', (section?: unknown) => {
      getTargets().openSettingsSection(typeof section === 'string' ? section : 'common');
    }),
    oboxApi.commands.registerCommand('obox.openKeybindings', () => {
      getTargets().openSettingsSection('keybindings');
    }),
    oboxApi.commands.registerCommand('obox.cycleLocale', () => {
      getTargets().cycleLocale();
    }),
    oboxApi.commands.registerCommand('obox.setTheme', (themeId: unknown) => {
      if (typeof themeId === 'string') getTargets().setTheme(themeId);
    }),
    oboxApi.commands.registerCommand('obox.rescanExtensions', () => {
      return getTargets().rescanLocalExtensions();
    }),
    oboxApi.commands.registerCommand('obox.showCommandPalette', () => {
      getTargets().showCommandPalette();
    }),
    oboxApi.commands.registerCommand('obox.showQuickLauncher', () => {
      getTargets().showQuickLauncher();
    }),
    // Extension Debugging Commands
    oboxApi.commands.registerCommand('obox.debug.openPanel', (extensionId?: unknown) => {
      getTargets().openDebugPanel(typeof extensionId === 'string' ? extensionId : undefined);
    }),
    oboxApi.commands.registerCommand('obox.debug.toggleDevTools', () => {
      return oboxApi.debug.toggleDevTools();
    }),
    oboxApi.commands.registerCommand('obox.debug.reloadExtension', (extensionId: unknown) => {
      if (typeof extensionId === 'string') {
        return getTargets().reloadExtension(extensionId);
      }
      return false;
    }),
    oboxApi.commands.registerCommand('obox.debug.clearLogs', (extensionId?: unknown) => {
      oboxApi.debug.clearLogs(typeof extensionId === 'string' ? extensionId : undefined);
    }),
    // Backward-compatible legacy command aliases
    oboxApi.commands.registerCommand('open-app', (appId: unknown) => {
      if (typeof appId === 'string') getTargets().openApp(appId);
    }),
    oboxApi.commands.registerCommand('open-settings-theme', () => {
      getTargets().openSettingsSection('appearance');
    }),
    oboxApi.commands.registerCommand('cycle-locale', () => {
      getTargets().cycleLocale();
    }),
    oboxApi.commands.registerCommand('open-extensions', () => {
      getTargets().setActiveView('extensions');
    }),
  ];
}
