import { useCallback, useEffect, useRef, useState } from 'react';
import { createScopedPermissionsApi } from '../../api/namespaces/permissions';
import { createScopedWorkspaceFs } from '../../api/namespaces/workspace';
import type { OboxRuntimeController } from '../../api/runtime/hostBridge';
import type { ExtensionActivationModule, ExtensionContext, OboxAPI } from '../../api/types';
import type { NativeHostCall, OboxElectronAPI } from '../electronBridge';
import { resolveExtensionActivationModule } from '../extensionModuleRegistry';
import { loadExtensionLifecycleScript } from '../lifecycleScriptLoader';
import type {
  AppLaunchMode,
  ExtensionRecord,
  KeybindingContribution,
  MarketplaceProviderContribution,
  SearchProviderContribution,
  TrayMenuContribution,
  UpdateProviderContribution,
  WorkbenchSettings,
  WorkbenchToast,
} from '../types';

interface ActivatedExtensionRecord {
  context: ExtensionContext;
  attempted?: boolean;
  activated?: boolean;
  deactivate?: () => void | Promise<void>;
  exports?: unknown;
  activationMs?: number;
  lastError?: string;
  registeredCommands?: Set<string>;
}

interface NativeReplayHandles {
  statusBarItems: Map<string, ReturnType<OboxAPI['window']['createStatusBarItem']>>;
  outputChannels: Map<string, ReturnType<OboxAPI['window']['createOutputChannel']>>;
  webviewPanels: Map<string, ReturnType<OboxAPI['window']['createWebviewPanel']>>;
  openedWindowIds: Set<string>;
  searchDisposables: Map<string, { dispose: () => void }>;
  marketplaceDisposables: Map<string, { dispose: () => void }>;
  updaterDisposables: Map<string, { dispose: () => void }>;
  keybindingDisposables: Map<string, { dispose: () => void }>;
  trayDisposables: Map<string, { dispose: () => void }>;
}

function createNativeReplayHandles(): NativeReplayHandles {
  return {
    statusBarItems: new Map(),
    outputChannels: new Map(),
    webviewPanels: new Map(),
    openedWindowIds: new Set(),
    searchDisposables: new Map(),
    marketplaceDisposables: new Map(),
    updaterDisposables: new Map(),
    keybindingDisposables: new Map(),
    trayDisposables: new Map(),
  };
}

function disposeNativeReplayHandles(handles: NativeReplayHandles, oboxApi: OboxAPI): void {
  for (const winId of handles.openedWindowIds) {
    try {
      void oboxApi.window.closeWindow(winId);
    } catch {
      // ignore
    }
  }
  handles.openedWindowIds.clear();
  for (const item of handles.statusBarItems.values()) {
    try {
      item.dispose();
    } catch {
      // ignore
    }
  }
  handles.statusBarItems.clear();
  for (const ch of handles.outputChannels.values()) {
    try {
      ch.dispose();
    } catch {
      // ignore
    }
  }
  handles.outputChannels.clear();
  for (const panel of handles.webviewPanels.values()) {
    try {
      panel.dispose();
    } catch {
      // ignore
    }
  }
  handles.webviewPanels.clear();
  for (const disp of handles.searchDisposables.values()) {
    try {
      disp.dispose();
    } catch {
      // ignore
    }
  }
  handles.searchDisposables.clear();
  for (const disp of handles.marketplaceDisposables.values()) {
    try {
      disp.dispose();
    } catch {
      // ignore
    }
  }
  handles.marketplaceDisposables.clear();
  for (const disp of handles.updaterDisposables.values()) {
    try {
      disp.dispose();
    } catch {
      // ignore
    }
  }
  handles.updaterDisposables.clear();
  for (const disp of handles.keybindingDisposables.values()) {
    try {
      disp.dispose();
    } catch {
      // ignore
    }
  }
  handles.keybindingDisposables.clear();
  for (const disp of handles.trayDisposables.values()) {
    try {
      disp.dispose();
    } catch {
      // ignore
    }
  }
  handles.trayDisposables.clear();
}

function buildNativeContextSnapshot(
  rec: ExtensionRecord,
  ctx: ExtensionContext,
  oboxApi: OboxAPI,
  settings: WorkbenchSettings,
): string {
  const globalStateObj: Record<string, unknown> = {};
  for (const key of ctx.globalState.keys()) {
    globalStateObj[key] = ctx.globalState.get(key);
  }
  const locale = oboxApi.env.language;
  const l10nBundle =
    rec.manifest.i18nBundles?.[locale] ?? rec.manifest.i18nBundles?.['en-US'] ?? {};

  const activeTheme = oboxApi.themes.getActiveTheme();
  const themes = oboxApi.themes.getAll().map((t) => ({
    id: t.id,
    label: t.label,
    type: t.type,
    tokens: t.tokens,
  }));
  const apps = oboxApi.apps.getAll().map((entry) => ({
    id: entry.app.id,
    name: entry.app.name,
    shortDescription: entry.app.shortDescription,
    icon: entry.app.icon,
    extensionId: entry.extensionId,
    extensionName: entry.extensionName,
  }));
  const extensions = oboxApi.extensions.all.map((ext) => ({
    id: ext.id,
    extensionName: ext.extensionName,
    author: ext.author,
    isSystem: ext.isSystem,
    extensionPath: ext.extensionPath,
    isActive: ext.isActive,
  }));
  const openWindows = oboxApi.window.getOpenWindows().map((w) => ({
    id: w.id,
    title: w.title,
    target: w.target,
  }));

  const safeSettings: Record<string, unknown> = { ...settings };
  delete safeSettings['ai.apiKey'];

  const resolvedExtPath = (rec.manifest.extensionDir ?? rec.manifest.installPath ?? '')
    .replace(/\\/g, '/')
    .replace(/\/+$/, '');
  const hasRealExtDir = Boolean(
    rec.manifest.extensionDir &&
      rec.manifest.extensionDir.trim() &&
      !rec.manifest.extensionDir.trim().startsWith('~') &&
      !rec.manifest.extensionDir.trim().startsWith('<obox>'),
  );
  const resolvedGlobalStoragePath = hasRealExtDir
    ? `${resolvedExtPath}/storage`
    : ctx.globalStoragePath;
  const resolvedLogPath = hasRealExtDir ? `${resolvedExtPath}/storage/logs` : ctx.logPath;

  return JSON.stringify({
    extensionId: rec.manifest.id,
    extensionName: rec.manifest.extensionName ?? rec.manifest.folderName ?? rec.manifest.id,
    author: rec.manifest.author,
    isSystem: Boolean(rec.manifest.system),
    extensionPath: resolvedExtPath,
    globalStoragePath: resolvedGlobalStoragePath,
    logPath: resolvedLogPath,
    locale,
    platform: oboxApi.env.platform,
    arch: '',
    globalState: globalStateObj,
    secrets: {},
    settings: safeSettings,
    l10nBundle,
    extensionsPath: oboxApi.workspace.extensionsPath,
    userExtensionsPath: oboxApi.workspace.userExtensionsPath,
    machineId: oboxApi.env.machineId,
    sessionId: oboxApi.env.sessionId,
    extensionMode: ctx.extensionMode,
    activeTheme: {
      id: activeTheme.id,
      label: activeTheme.label,
      type: activeTheme.type,
      tokens: activeTheme.tokens,
    },
    themes,
    apps,
    extensions,
    commands: [],
    searchProviders: oboxApi.search.getProviders(),
    keybindings: oboxApi.keybindings.list(),
    trayMenuItems: oboxApi.tray.listMenuItems(),
    windowState: oboxApi.window.state,
    defaultSettings: {},
    openWindows,
    packageJson: {
      id: rec.manifest.id,
      name: rec.manifest.name,
      version: rec.manifest.version,
      author: rec.manifest.author,
      runtime: rec.manifest.runtime,
    },
  });
}

function replayNativeHostCalls(
  extId: string,
  calls: NativeHostCall[],
  ctx: ExtensionContext,
  oboxApi: OboxAPI,
  handles: NativeReplayHandles,
  isActivationReplay = false,
): void {
  const isMainWorkbenchWindow =
    typeof window === 'undefined' ||
    (!window.location.hash.startsWith('#window?') &&
      window.location.hash !== '#launcher' &&
      window.location.hash !== '#notification' &&
      window.location.hash !== '#tray-menu');
  for (const call of calls) {
    let params: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(call.paramsJson || '{}');
      if (parsed && typeof parsed === 'object') params = parsed as Record<string, unknown>;
    } catch {
      params = {};
    }

    switch (call.method) {
      // ---------------- Window ----------------
      case 'window.showInformationMessage': {
        const items = Array.isArray(params.items)
          ? params.items.map((x) => String(x))
          : [];
        void oboxApi.window.showInformationMessage(String(params.message ?? ''), ...items);
        break;
      }
      case 'window.showWarningMessage': {
        const items = Array.isArray(params.items)
          ? params.items.map((x) => String(x))
          : [];
        void oboxApi.window.showWarningMessage(String(params.message ?? ''), ...items);
        break;
      }
      case 'window.showErrorMessage': {
        const items = Array.isArray(params.items)
          ? params.items.map((x) => String(x))
          : [];
        void oboxApi.window.showErrorMessage(String(params.message ?? ''), ...items);
        break;
      }
      case 'window.showNotification': {
        void oboxApi.window.showNotification(
          params as unknown as Parameters<OboxAPI['window']['showNotification']>[0],
        );
        break;
      }
      case 'window.closeNotification': {
        const id = String(params.id ?? '');
        if (id) void oboxApi.window.closeNotification(id);
        break;
      }
      case 'window.setStatusBarMessage': {
        const text = String(params.text ?? '');
        const timeout =
          typeof params.hideAfterTimeout === 'number' ? params.hideAfterTimeout : undefined;
        const disp = oboxApi.window.setStatusBarMessage(text, timeout);
        ctx.subscriptions.push(disp);
        break;
      }
      case 'window.upsertStatusBarItem': {
        const id = String(params.id ?? `${extId}-sb`);
        let item = handles.statusBarItems.get(id);
        if (!item) {
          const alignment =
            params.alignment === 'right'
              ? oboxApi.StatusBarAlignment.Right
              : oboxApi.StatusBarAlignment.Left;
          const priority = typeof params.priority === 'number' ? params.priority : 0;
          item = oboxApi.window.createStatusBarItem(alignment, priority);
          handles.statusBarItems.set(id, item);
          ctx.subscriptions.push(item);
        }
        item.text = String(params.text ?? '');
        if (typeof params.tooltip === 'string') item.tooltip = params.tooltip;
        if (typeof params.icon === 'string') item.icon = params.icon;
        if (typeof params.command === 'string') item.command = params.command;
        if (Array.isArray(params.commandArgs)) item.commandArgs = params.commandArgs;
        if (params.visible === false) item.hide();
        else item.show();
        break;
      }
      case 'window.hideStatusBarItem': {
        const item = handles.statusBarItems.get(String(params.id ?? ''));
        item?.hide();
        break;
      }
      case 'window.disposeStatusBarItem': {
        const id = String(params.id ?? '');
        const item = handles.statusBarItems.get(id);
        if (item) {
          item.dispose();
          handles.statusBarItems.delete(id);
        }
        break;
      }
      case 'window.showQuickPick': {
        const items = Array.isArray(params.items) ? params.items : [];
        const options =
          params.options && typeof params.options === 'object'
            ? (params.options as Parameters<OboxAPI['window']['showQuickPick']>[1])
            : undefined;
        void oboxApi.window.showQuickPick(items as never[], options);
        break;
      }
      case 'window.showInputBox': {
        const options =
          params.options && typeof params.options === 'object'
            ? (params.options as Parameters<OboxAPI['window']['showInputBox']>[0])
            : undefined;
        void oboxApi.window.showInputBox(options);
        break;
      }
      case 'window.showOpenDialog': {
        const options =
          params.options && typeof params.options === 'object'
            ? (params.options as Parameters<OboxAPI['window']['showOpenDialog']>[0])
            : undefined;
        void oboxApi.window.showOpenDialog(options);
        break;
      }
      case 'window.showSaveDialog': {
        const options =
          params.options && typeof params.options === 'object'
            ? (params.options as Parameters<OboxAPI['window']['showSaveDialog']>[0])
            : undefined;
        void oboxApi.window.showSaveDialog(options);
        break;
      }
      case 'window.createOutputChannel': {
        const name = String(params.name ?? extId);
        if (!handles.outputChannels.has(name)) {
          const ch = oboxApi.window.createOutputChannel(name);
          handles.outputChannels.set(name, ch);
          ctx.subscriptions.push(ch);
        }
        break;
      }
      case 'window.outputChannel.append': {
        const name = String(params.name ?? extId);
        let ch = handles.outputChannels.get(name);
        if (!ch) {
          ch = oboxApi.window.createOutputChannel(name);
          handles.outputChannels.set(name, ch);
          ctx.subscriptions.push(ch);
        }
        ch.append(String(params.value ?? ''));
        break;
      }
      case 'window.outputChannel.appendLine': {
        const name = String(params.name ?? extId);
        let ch = handles.outputChannels.get(name);
        if (!ch) {
          ch = oboxApi.window.createOutputChannel(name);
          handles.outputChannels.set(name, ch);
          ctx.subscriptions.push(ch);
        }
        ch.appendLine(String(params.value ?? ''));
        break;
      }
      case 'window.outputChannel.clear':
        handles.outputChannels.get(String(params.name ?? extId))?.clear();
        break;
      case 'window.outputChannel.show':
        handles.outputChannels
          .get(String(params.name ?? extId))
          ?.show(Boolean(params.preserveFocus));
        break;
      case 'window.outputChannel.hide':
        handles.outputChannels.get(String(params.name ?? extId))?.hide();
        break;
      case 'window.outputChannel.dispose': {
        const name = String(params.name ?? extId);
        handles.outputChannels.get(name)?.dispose();
        handles.outputChannels.delete(name);
        break;
      }
      case 'window.createWebviewPanel': {
        const id = String(params.id ?? `${extId}-webview`);
        const panel = oboxApi.window.createWebviewPanel(
          String(params.viewType ?? 'webview'),
          String(params.title ?? 'Webview'),
          params.options as Parameters<OboxAPI['window']['createWebviewPanel']>[2],
        );
        handles.webviewPanels.set(id, panel);
        ctx.subscriptions.push(panel);
        break;
      }
      case 'window.webview.setHtml': {
        const panel = handles.webviewPanels.get(String(params.id ?? ''));
        if (panel) panel.html = String(params.html ?? '');
        break;
      }
      case 'window.openWindow': {
        if (isActivationReplay && !isMainWorkbenchWindow) {
          break;
        }
        const explicitId = typeof params.id === 'string' ? params.id : undefined;
        if (explicitId) {
          handles.openedWindowIds.add(explicitId);
        }
        void oboxApi.window
          .openWindow({
            id: explicitId,
            title: String(params.title ?? 'obox'),
            icon: typeof params.icon === 'string' ? params.icon : undefined,
            target:
              params.target === 'native' ||
              params.target === 'floating' ||
              params.target === 'modal' ||
              params.target === 'embedded'
                ? params.target
                : 'floating',
            width: typeof params.width === 'number' ? params.width : undefined,
            height: typeof params.height === 'number' ? params.height : undefined,
            minWidth: typeof params.minWidth === 'number' ? params.minWidth : undefined,
            minHeight: typeof params.minHeight === 'number' ? params.minHeight : undefined,
            x: typeof params.x === 'number' ? params.x : undefined,
            y: typeof params.y === 'number' ? params.y : undefined,
            resizable: typeof params.resizable === 'boolean' ? params.resizable : undefined,
            alwaysOnTop: typeof params.alwaysOnTop === 'boolean' ? params.alwaysOnTop : undefined,
            modal: typeof params.modal === 'boolean' ? params.modal : undefined,
            frame: typeof params.frame === 'boolean' ? params.frame : undefined,
            transparent: typeof params.transparent === 'boolean' ? params.transparent : undefined,
            hasShadow: typeof params.hasShadow === 'boolean' ? params.hasShadow : undefined,
            skipTaskbar: typeof params.skipTaskbar === 'boolean' ? params.skipTaskbar : undefined,
            extensionId: extId,
            appId: typeof params.appId === 'string' ? params.appId : undefined,
            url: typeof params.url === 'string' ? params.url : undefined,
            html: typeof params.html === 'string' ? params.html : undefined,
          })
          .then((opened) => {
            if (opened?.id) handles.openedWindowIds.add(opened.id);
          })
          .catch(() => {});
        break;
      }
      case 'window.closeWindow': {
        const winId = String(params.windowId ?? params.id ?? '');
        if (winId) {
          void oboxApi.window.closeWindow(winId);
          handles.openedWindowIds.delete(winId);
          handles.webviewPanels.delete(winId);
        }
        break;
      }
      case 'window.focusWindow': {
        const winId = String(params.id ?? '');
        const found = oboxApi.window.getOpenWindows().find((w) => w.id === winId);
        if (found) void found.focus();
        break;
      }
      case 'window.updateWindow': {
        const winId = String(params.id ?? '');
        const found = oboxApi.window.getOpenWindows().find((w) => w.id === winId);
        if (found) {
          if (typeof params.title === 'string') void found.setTitle(params.title);
          if (typeof params.alwaysOnTop === 'boolean') void found.setAlwaysOnTop(params.alwaysOnTop);
          if (params.action === 'minimize') void found.minimize();
          if (params.action === 'maximize') void found.maximize();
        }
        break;
      }
      case 'window.postMessage': {
        const winId = String(params.id ?? '');
        const found = oboxApi.window.getOpenWindows().find((w) => w.id === winId);
        if (found) void found.postMessage(params.message);
        else {
          const panel = handles.webviewPanels.get(winId);
          if (panel) void panel.postMessage(params.message);
        }
        break;
      }

      // ---------------- Context: GlobalState / Secrets / Logger ----------------
      case 'context.globalState.update':
        void ctx.globalState.update(String(params.key ?? ''), params.value);
        break;
      case 'context.globalState.setKeysForSync':
        if (Array.isArray(params.keys)) {
          ctx.globalState.setKeysForSync(params.keys.map((k) => String(k)));
        }
        break;
      case 'context.secrets.store':
        void ctx.secrets.store(String(params.key ?? ''), String(params.value ?? ''));
        break;
      case 'context.secrets.delete':
        void ctx.secrets.delete(String(params.key ?? ''));
        break;
      case 'context.logger.log': {
        const level = String(params.level ?? 'info');
        const msg = String(params.message ?? '');
        if (level === 'error') ctx.logger.error(msg);
        else if (level === 'warn') ctx.logger.warn(msg);
        else if (level === 'debug') ctx.logger.debug(msg);
        else if (level === 'trace') ctx.logger.trace(msg);
        else ctx.logger.info(msg);
        break;
      }

      // ---------------- Workspace & Extensions ----------------
      case 'workspace.updateConfiguration':
        void oboxApi.workspace
          .getConfiguration()
          .update(String(params.key ?? ''), params.value);
        break;
      case 'extensions.rescan':
        void oboxApi.extensions.rescan();
        break;

      // ---------------- Env ----------------
      case 'env.clipboard.writeText':
        void oboxApi.env.clipboard.writeText(String(params.value ?? ''));
        break;
      case 'env.clipboard.writeImage':
        void oboxApi.env.clipboard.writeImage(String(params.dataUrl ?? params.value ?? ''));
        break;
      case 'env.openExternal':
        void oboxApi.env.openExternal(String(params.url ?? ''));
        break;
      case 'env.openPath':
        void oboxApi.env.openPath(String(params.path ?? ''));
        break;
      case 'env.showItemInFolder':
        void oboxApi.env.showItemInFolder(String(params.path ?? ''));
        break;
      case 'env.launchMstsc':
        void oboxApi.env.launchMstsc(params as never);
        break;
      case 'env.setRecordingIndicator':
        void oboxApi.env.setRecordingIndicator(params as never);
        break;

      // ---------------- Apps & Themes ----------------
      case 'apps.open': {
        const mode =
          params.mode === 'window' || params.mode === 'modal' || params.mode === 'embedded'
            ? (params.mode as AppLaunchMode)
            : undefined;
        void oboxApi.apps.open(String(params.appId ?? ''), mode);
        break;
      }
      case 'apps.pin':
        oboxApi.apps.pin(String(params.appId ?? ''));
        break;
      case 'apps.unpin':
        oboxApi.apps.unpin(String(params.appId ?? ''));
        break;
      case 'themes.setTheme':
        oboxApi.themes.setTheme(String(params.themeId ?? ''));
        break;

      // ---------------- Commands & Search ----------------
      case 'commands.executeCommand': {
        const cmd = String(params.command ?? '');
        const cmdArgs = Array.isArray(params.args) ? params.args : [];
        if (cmd) void oboxApi.commands.executeCommand(cmd, ...cmdArgs);
        break;
      }
      case 'search.registerSearchProvider': {
        const id = String(params.id ?? '');
        const searchCommand = String(params.searchCommand ?? '');
        if (id && searchCommand) {
          handles.searchDisposables.get(id)?.dispose();
          const provider: SearchProviderContribution = {
            id,
            title: String(params.title ?? id),
            placeholder: typeof params.placeholder === 'string' ? params.placeholder : undefined,
            searchCommand,
            openCommand: typeof params.openCommand === 'string' ? params.openCommand : undefined,
            revealCommand:
              typeof params.revealCommand === 'string' ? params.revealCommand : undefined,
            statusCommand:
              typeof params.statusCommand === 'string' ? params.statusCommand : undefined,
            incrementalCommand:
              typeof params.incrementalCommand === 'string'
                ? params.incrementalCommand
                : undefined,
            rebuildCommand:
              typeof params.rebuildCommand === 'string' ? params.rebuildCommand : undefined,
            priority: typeof params.priority === 'number' ? params.priority : 10,
            extensionId: extId,
          };
          const disp = oboxApi.search.registerSearchProvider(provider);
          handles.searchDisposables.set(id, disp);
          ctx.subscriptions.push(disp);
        }
        break;
      }
      case 'search.unregisterSearchProvider': {
        const id = String(params.id ?? '');
        handles.searchDisposables.get(id)?.dispose();
        handles.searchDisposables.delete(id);
        break;
      }

      // ---------------- Marketplace & Updater Providers ----------------
      case 'marketplace.registerProvider': {
        const raw =
          params.provider && typeof params.provider === 'object'
            ? (params.provider as Record<string, unknown>)
            : params;
        const id = String(raw.id ?? '');
        const listCommand = String(raw.listCommand ?? '');
        const downloadCommand = String(raw.downloadCommand ?? raw.installCommand ?? '');
        const installCommand = String(raw.installCommand ?? raw.downloadCommand ?? '');
        if (id && listCommand && (downloadCommand || installCommand)) {
          handles.marketplaceDisposables.get(id)?.dispose();
          const provider: MarketplaceProviderContribution = {
            id,
            name:
              typeof raw.name === 'string' || (raw.name && typeof raw.name === 'object')
                ? (raw.name as MarketplaceProviderContribution['name'])
                : id,
            description:
              typeof raw.description === 'string' ||
              (raw.description && typeof raw.description === 'object')
                ? (raw.description as MarketplaceProviderContribution['description'])
                : undefined,
            icon: typeof raw.icon === 'string' ? raw.icon : undefined,
            listCommand,
            detailCommand: typeof raw.detailCommand === 'string' ? raw.detailCommand : undefined,
            readmeCommand: typeof raw.readmeCommand === 'string' ? raw.readmeCommand : undefined,
            downloadCommand,
            installCommand,
            checkUpdatesCommand:
              typeof raw.checkUpdatesCommand === 'string' ? raw.checkUpdatesCommand : undefined,
            updateCommand: typeof raw.updateCommand === 'string' ? raw.updateCommand : undefined,
            priority: typeof raw.priority === 'number' ? raw.priority : 10,
            extensionId: extId,
          };
          const disp = oboxApi.marketplace.registerProvider(provider);
          handles.marketplaceDisposables.set(id, disp);
          ctx.subscriptions.push(disp);
        }
        break;
      }
      case 'marketplace.unregisterProvider': {
        const id = String(params.id ?? '');
        handles.marketplaceDisposables.get(id)?.dispose();
        handles.marketplaceDisposables.delete(id);
        break;
      }
      case 'updater.registerProvider': {
        const raw =
          params.provider && typeof params.provider === 'object'
            ? (params.provider as Record<string, unknown>)
            : params;
        const id = String(raw.id ?? '');
        const checkCommand = String(raw.checkCommand ?? '');
        const downloadCommand = String(raw.downloadCommand ?? '');
        if (id && checkCommand && downloadCommand) {
          handles.updaterDisposables.get(id)?.dispose();
          const provider: UpdateProviderContribution = {
            id,
            name:
              typeof raw.name === 'string' || (raw.name && typeof raw.name === 'object')
                ? (raw.name as UpdateProviderContribution['name'])
                : id,
            description:
              typeof raw.description === 'string' ||
              (raw.description && typeof raw.description === 'object')
                ? (raw.description as UpdateProviderContribution['description'])
                : undefined,
            icon: typeof raw.icon === 'string' ? raw.icon : undefined,
            checkCommand,
            downloadCommand,
            priority: typeof raw.priority === 'number' ? raw.priority : 10,
            extensionId: extId,
          };
          const disp = oboxApi.updater.registerProvider(provider);
          handles.updaterDisposables.set(id, disp);
          ctx.subscriptions.push(disp);
        }
        break;
      }
      case 'updater.unregisterProvider': {
        const id = String(params.id ?? '');
        handles.updaterDisposables.get(id)?.dispose();
        handles.updaterDisposables.delete(id);
        break;
      }

      // ---------------- Keybindings ----------------
      case 'keybindings.register': {
        const command = String(params.command ?? '');
        const key = String(params.key ?? '');
        const id = String(params.id ?? `${extId}:${command}`);
        if (command) {
          handles.keybindingDisposables.get(id)?.dispose();
          const binding: KeybindingContribution = {
            id,
            command,
            title:
              typeof params.title === 'string' || (params.title && typeof params.title === 'object')
                ? (params.title as KeybindingContribution['title'])
                : undefined,
            key,
            mac: typeof params.mac === 'string' ? params.mac : undefined,
            scope: params.scope === 'global' ? 'global' : 'internal',
            args: Array.isArray(params.args) ? params.args : undefined,
            extensionId: extId,
          };
          const disp = oboxApi.keybindings.register(binding);
          handles.keybindingDisposables.set(id, disp);
          ctx.subscriptions.push(disp);
        }
        break;
      }
      case 'keybindings.unregister': {
        const id = String(params.id ?? '');
        handles.keybindingDisposables.get(id)?.dispose();
        handles.keybindingDisposables.delete(id);
        oboxApi.keybindings.unregister(id);
        break;
      }

      // ---------------- Tray Menu ----------------
      case 'tray.registerMenuItem': {
        const command = typeof params.command === 'string' ? params.command : '';
        const rawActions = Array.isArray(params.actions) ? params.actions : [];
        const actions = rawActions
          .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
          .map((a, idx) => ({
            id: String(a.id ?? `${extId}:tray-act:${idx}`),
            label:
              typeof a.label === 'string' || (a.label && typeof a.label === 'object')
                ? (a.label as TrayMenuContribution['label'])
                : String(a.command ?? ''),
            icon: String(a.icon ?? 'Circle'),
            shortcut: typeof a.shortcut === 'string' ? a.shortcut : undefined,
            command: String(a.command ?? ''),
            args: Array.isArray(a.args) ? a.args : undefined,
            danger: Boolean(a.danger),
          }))
          .filter((a) => Boolean(a.command));
        const id = String(params.id ?? `${extId}:tray:${command || 'bar'}`);
        if (command || actions.length > 0) {
          handles.trayDisposables.get(id)?.dispose();
          const item: TrayMenuContribution = {
            id,
            label:
              typeof params.label === 'string' || (params.label && typeof params.label === 'object')
                ? (params.label as TrayMenuContribution['label'])
                : command || id,
            icon: typeof params.icon === 'string' ? params.icon : undefined,
            shortcut: typeof params.shortcut === 'string' ? params.shortcut : undefined,
            command: command || undefined,
            args: Array.isArray(params.args) ? params.args : undefined,
            order: typeof params.order === 'number' ? params.order : 50,
            separatorBefore: Boolean(params.separatorBefore),
            separatorAfter: Boolean(params.separatorAfter),
            danger: Boolean(params.danger),
            customHtml: typeof params.customHtml === 'string' ? params.customHtml : undefined,
            height: typeof params.height === 'number' ? params.height : undefined,
            actions: actions.length > 0 ? actions : undefined,
            extensionId: extId,
          };
          const disp = oboxApi.tray.registerMenuItem(item);
          handles.trayDisposables.set(id, disp);
          ctx.subscriptions.push(disp);
        }
        break;
      }
      case 'tray.unregisterMenuItem': {
        const id = String(params.id ?? '');
        handles.trayDisposables.get(id)?.dispose();
        handles.trayDisposables.delete(id);
        oboxApi.tray.unregisterMenuItem(id);
        break;
      }

      // ---------------- Debug ----------------
      case 'debug.startDebugging':
        void oboxApi.debug.startDebugging(
          String(params.extensionId ?? extId),
          params.config as Parameters<OboxAPI['debug']['startDebugging']>[1],
        );
        break;
      case 'debug.stopDebugging':
        void oboxApi.debug.stopDebugging(
          typeof params.sessionId === 'string' ? params.sessionId : undefined,
        );
        break;
      case 'debug.log': {
        const level = String(params.level ?? 'info');
        const safeLevel =
          level === 'trace' ||
          level === 'debug' ||
          level === 'info' ||
          level === 'warn' ||
          level === 'error'
            ? level
            : 'info';
        oboxApi.debug.log(
          String(params.extensionId ?? extId),
          safeLevel,
          String(params.message ?? ''),
          params.data,
          typeof params.durationMs === 'number' ? params.durationMs : undefined,
        );
        break;
      }
      case 'debug.clearLogs':
        oboxApi.debug.clearLogs(
          typeof params.extensionId === 'string' ? params.extensionId : undefined,
        );
        break;
      case 'debug.reloadExtension':
        void oboxApi.debug.reloadExtension(String(params.extensionId ?? extId));
        break;
      case 'debug.evaluateCommand': {
        const cmd = String(params.commandId ?? '');
        const cmdArgs = Array.isArray(params.args) ? params.args : [];
        if (cmd) void oboxApi.debug.evaluateCommand(cmd, ...cmdArgs);
        break;
      }
      case 'debug.openDevTools':
        void oboxApi.debug.openDevTools(
          params.mode === 'right' ||
            params.mode === 'bottom' ||
            params.mode === 'undocked' ||
            params.mode === 'detach'
            ? params.mode
            : undefined,
        );
        break;
      case 'debug.toggleDevTools':
        void oboxApi.debug.toggleDevTools();
        break;
      case 'debug.openDebugPanel':
        oboxApi.debug.openDebugPanel(
          typeof params.extensionId === 'string' ? params.extensionId : undefined,
        );
        break;
      case 'debug.closeDebugPanel':
        oboxApi.debug.closeDebugPanel();
        break;

      // ---------------- Native Tasks (from Python extensions) ----------------
      case 'native.tasks.submit':
        void oboxApi.native.tasks.submit(String(params.kind ?? ''), params.payload);
        break;
      case 'native.tasks.cancel':
        void oboxApi.native.tasks.cancel(String(params.taskId ?? ''));
        break;
      case 'native.tasks.clearFinished':
        void oboxApi.native.tasks.clearFinished();
        break;

      // ---------------- Python Matplotlib ----------------
      case 'python.matplotlib.toolbarAction':
        if (
          params.action === 'home' ||
          params.action === 'back' ||
          params.action === 'forward' ||
          params.action === 'pan' ||
          params.action === 'zoom'
        ) {
          void oboxApi.python.matplotlib.toolbarAction(params.action);
        }
        break;
      case 'python.matplotlib.toggleGrid':
        void oboxApi.python.matplotlib.toggleGrid(Boolean(params.enabled));
        break;

      default:
        break;
    }
  }
}

/**
 * Manages ExtensionContext lifecycle for ALL enabled extensions:
 * - JS/TS extensions: strictly loads and executes `activate(context, obox)` / `deactivate()` from `extensions.js` (or `manifest.main`).
 * - Rust native extensions (`runtime: "rust"`): strictly invokes exported `activate` / `deactivate` in `index.dll`/`index.so`/`index.dylib`/`index.rlib`.
 * - Python native extensions (`runtime: "python"`): strictly invokes exported `activate` / `deactivate` in `index.pyd`/`index.so`.
 * - Exposes reactive `activatedIds` so obox only loads contributions from extensions whose `activate()` succeeded,
 *   and unloads them when `deactivate()` + subscription disposal completes.
 */
export function useExtensionLifecycle(deps: {
  enabledExtensions: ExtensionRecord[];
  electronBridge: OboxElectronAPI;
  settings: WorkbenchSettings;
  oboxRuntime: OboxRuntimeController;
  oboxApi: OboxAPI;
  notify: (message: string, tone?: WorkbenchToast['tone']) => void;
}) {
  const { enabledExtensions, electronBridge, settings, oboxRuntime, oboxApi, notify } = deps;
  const activatedRef = useRef(new Map<string, ActivatedExtensionRecord>());
  const syncedPermissionsRef = useRef(new Map<string, string>());
  const [activatedIds, setActivatedIds] = useState<ReadonlySet<string>>(() => new Set());
  const enabledRef = useRef(enabledExtensions);
  enabledRef.current = enabledExtensions;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const markActivated = useCallback((extId: string) => {
    setActivatedIds((prev) => {
      if (prev.has(extId)) return prev;
      const next = new Set(prev);
      next.add(extId);
      return next;
    });
  }, []);

  const markActivatedBatch = useCallback((extIds: string[]) => {
    if (extIds.length === 0) return;
    setActivatedIds((prev) => {
      let changed = false;
      for (const id of extIds) {
        if (!prev.has(id)) {
          changed = true;
          break;
        }
      }
      if (!changed) return prev;
      const next = new Set(prev);
      for (const id of extIds) {
        next.add(id);
      }
      return next;
    });
  }, []);

  const markDeactivated = useCallback((extId: string) => {
    setActivatedIds((prev) => {
      if (!prev.has(extId)) return prev;
      const next = new Set(prev);
      next.delete(extId);
      return next;
    });
  }, []);

  const deactivateOne = useCallback(
    async (extId: string) => {
      const entry = activatedRef.current.get(extId);
      if (!entry) {
        markDeactivated(extId);
        return;
      }
      for (const sub of entry.context.subscriptions) {
        try {
          sub.dispose();
        } catch {
          // Isolate disposal error
        }
      }
      entry.context.subscriptions.length = 0;
      try {
        await entry.deactivate?.();
      } catch (err) {
        oboxApi.debug.log(
          extId,
          'error',
          `Deactivation error: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      activatedRef.current.delete(extId);
      markDeactivated(extId);
      oboxApi.debug.log(extId, 'debug', 'Extension deactivated');
      oboxRuntime.fireExtensionsChanged();
    },
    [markDeactivated, oboxApi, oboxRuntime],
  );

  const activateOne = useCallback(
    async (
      rec: ExtensionRecord,
      options?: { deferCommit?: boolean },
    ): Promise<boolean> => {
      const deferCommit = Boolean(options?.deferCommit);
      const extId = rec.manifest.id;
      const startedAt = performance.now();
      const existing = activatedRef.current.get(extId);
      const ctx = existing?.context ?? oboxRuntime.createExtensionContext(rec.manifest, rec.manifest.i18nBundles);
      const ownedCommands = new Set<string>();
      const record: ActivatedExtensionRecord = {
        context: ctx,
        attempted: true,
        activated: false,
        registeredCommands: ownedCommands,
      };
      activatedRef.current.set(extId, record);

      const failActivation = (msg: string, shouldNotify = true): false => {
        record.activated = false;
        record.activationMs = Number((performance.now() - startedAt).toFixed(2));
        record.lastError = msg;
        markDeactivated(extId);
        oboxApi.debug.log(extId, 'error', msg, undefined, record.activationMs);
        if (shouldNotify) {
          notify(`Extension "${extId}" activation failed: ${msg}`, 'error');
        }
        return false;
      };

      // Sync declared manifest permissions & custom permissions into PermissionManager
      const manifestRuntime: 'js' | 'rust' | 'python' | 'theme' =
        rec.manifest.runtime === 'rust'
          ? 'rust'
          : rec.manifest.runtime === 'python'
            ? 'python'
            : rec.manifest.category === 'themes'
              ? 'theme'
              : 'js';
      const displayExtName =
        typeof rec.manifest.name === 'string'
          ? rec.manifest.name
          : (rec.manifest.name?.['zh-CN'] ?? rec.manifest.name?.['en-US'] ?? extId);
      const manifestPerms = Array.isArray(rec.manifest.permissions) ? rec.manifest.permissions : [];
      const manifestCustomPerms = Array.isArray(rec.manifest.customPermissions)
        ? rec.manifest.customPermissions
        : [];
      const permFingerprint = `${rec.manifest.version}:${manifestRuntime}:${manifestPerms.join(',')}:${manifestCustomPerms.map((p) => p.id).join(',')}`;
      if (syncedPermissionsRef.current.get(extId) !== permFingerprint) {
        try {
          await electronBridge.permissionsSyncManifest({
            extensionId: extId,
            extensionName: displayExtName,
            runtime: manifestRuntime,
            permissions: manifestPerms,
            customPermissions: manifestCustomPerms,
          });
          syncedPermissionsRef.current.set(extId, permFingerprint);
        } catch {
          // Non-fatal in preview mode
        }
      }

      const runtime = rec.manifest.runtime;
      if (runtime === 'rust' || runtime === 'python') {
        const contextJson = buildNativeContextSnapshot(rec, ctx, oboxApi, settingsRef.current);
        const nativeEntryRel =
          rec.manifest.main && !/\.(js|cjs|mjs|ts)$/i.test(rec.manifest.main)
            ? rec.manifest.main
            : undefined;
        try {
          const outcome = await electronBridge.activateNativeExtension({
            extensionId: extId,
            runtime,
            extensionDir: rec.manifest.extensionDir ?? '',
            entryRel: nativeEntryRel,
            contextJson,
          });
          if (!outcome.ok) {
            return failActivation(
              outcome.error || `Failed to activate ${runtime} extension "${extId}"`,
              false,
            );
          }

          const replayHandles = createNativeReplayHandles();
          replayNativeHostCalls(extId, outcome.hostCalls ?? [], ctx, oboxApi, replayHandles, true);

          let lastSentContextJson = contextJson;
          let lastSettingsRef = settingsRef.current;
          let lastContextSyncAt = performance.now();
          for (const cmdId of outcome.registeredCommands ?? []) {
            ownedCommands.add(cmdId);
            const disp = oboxApi.commands.registerCommand(cmdId, async (...args: unknown[]) => {
              let changedCtx: string | undefined;
              const now = performance.now();
              const currentSettings = settingsRef.current;
              if (currentSettings !== lastSettingsRef || now - lastContextSyncAt >= 1500) {
                lastSettingsRef = currentSettings;
                lastContextSyncAt = now;
                const freshCtxJson = buildNativeContextSnapshot(rec, ctx, oboxApi, currentSettings);
                if (freshCtxJson !== lastSentContextJson) {
                  lastSentContextJson = freshCtxJson;
                  changedCtx = freshCtxJson;
                }
              }
              const cmdRes = await electronBridge.invokeNativeExtensionCommand({
                extensionId: extId,
                runtime,
                commandId: cmdId,
                argsJson: JSON.stringify(args),
                contextJson: changedCtx,
              });
              if (cmdRes.hostCalls && cmdRes.hostCalls.length > 0) {
                replayNativeHostCalls(extId, cmdRes.hostCalls, ctx, oboxApi, replayHandles);
              }
              if (!cmdRes.ok) {
                throw new Error(cmdRes.error || `Native command "${cmdId}" failed`);
              }
              if (typeof cmdRes.resultJson === 'string' && cmdRes.resultJson.length > 0) {
                try {
                  return JSON.parse(cmdRes.resultJson);
                } catch {
                  return cmdRes.resultJson;
                }
              }
              return undefined;
            });
            ctx.subscriptions.push(disp);
          }

          if (outcome.resultJson) {
            try {
              record.exports = JSON.parse(outcome.resultJson);
            } catch {
              record.exports = outcome.resultJson;
            }
          }

          record.deactivate = async () => {
            const res = await electronBridge.deactivateNativeExtension({
              extensionId: extId,
              runtime,
            });
            if (res.hostCalls && res.hostCalls.length > 0) {
              replayNativeHostCalls(extId, res.hostCalls, ctx, oboxApi, replayHandles);
            }
            disposeNativeReplayHandles(replayHandles, oboxApi);
          };

          record.activated = true;
          record.activationMs = Number((performance.now() - startedAt).toFixed(2));
          record.lastError = undefined;
          if (!deferCommit) {
            markActivated(extId);
          }
          oboxApi.debug.log(
            extId,
            'info',
            `Activated ${runtime} native extension (${record.activationMs} ms)`,
            {
              entryPath: outcome.entryPath,
              commands: outcome.registeredCommands?.length ?? 0,
            },
            record.activationMs,
          );
          if (!deferCommit) {
            oboxRuntime.fireExtensionsChanged();
          }
          return true;
        } catch (err) {
          return failActivation(
            `Native ${runtime} activation failed: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }

      // Route third-party JS/TS extensions through Electron Main's isolated Node.js vm sandbox
      if (
        electronBridge.isElectron &&
        rec.manifest.lifecycleScript &&
        !rec.manifest.system &&
        !extId.endsWith('.obox')
      ) {
        try {
          const buildSafeSettings = () => {
            const safe: Record<string, unknown> = { ...settingsRef.current };
            delete safe['ai.apiKey'];
            return safe;
          };
          const outcome = await electronBridge.sandboxActivateExtension({
            extensionId: extId,
            extensionName: displayExtName,
            extensionDir: rec.manifest.extensionDir,
            sourceCode: rec.manifest.lifecycleScript,
            locale: oboxApi.env.language,
            version: rec.manifest.version,
            isSystem: false,
            permissions: rec.manifest.permissions,
            settings: buildSafeSettings(),
          });
          if (!outcome.ok) {
            return failActivation(
              outcome.error || `Node.js sandbox activation failed for "${extId}"`,
            );
          }

          for (const cmdId of outcome.registeredCommands ?? []) {
            ownedCommands.add(cmdId);
            const disp = oboxApi.commands.registerCommand(cmdId, async (...args: unknown[]) => {
              const cmdRes = await electronBridge.sandboxInvokeExtensionCommand({
                extensionId: extId,
                commandId: cmdId,
                args,
                settings: buildSafeSettings(),
              });
              if (!cmdRes.ok) {
                throw new Error(cmdRes.error || `Sandboxed command "${cmdId}" failed`);
              }
              return cmdRes.result;
            });
            ctx.subscriptions.push(disp);
          }

          record.deactivate = async () => {
            await electronBridge.sandboxDeactivateExtension(extId);
          };
          record.activated = true;
          record.activationMs = Number((performance.now() - startedAt).toFixed(2));
          record.lastError = undefined;
          if (!deferCommit) {
            markActivated(extId);
          }
          oboxApi.debug.log(
            extId,
            'info',
            `Activated in Node.js sandbox (${record.activationMs} ms)`,
            { commands: outcome.registeredCommands?.length ?? 0 },
            record.activationMs,
          );
          if (!deferCommit) {
            oboxRuntime.fireExtensionsChanged();
          }
          return true;
        } catch (err) {
          return failActivation(
            `Node.js sandbox activation failed: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }

      // Scoped facade: records extension-owned commands and confines workspace.fs / permissions / window to extId
      const scopedOboxApi: OboxAPI = {
        ...oboxApi,
        commands: {
          ...oboxApi.commands,
          registerCommand: (commandId, callback) => {
            ownedCommands.add(commandId);
            const disp = oboxApi.commands.registerCommand(commandId, callback);
            return {
              dispose: () => {
                ownedCommands.delete(commandId);
                disp.dispose();
              },
            };
          },
        },
        window: {
          ...oboxApi.window,
          showRemoteOpenDialog: (opts) =>
            oboxApi.window.showRemoteOpenDialog({ ...opts, extensionId: extId }),
          showRemoteDirectoryDialog: (opts) =>
            oboxApi.window.showRemoteDirectoryDialog({ ...opts, extensionId: extId }),
          customizeCurrentWindow: (patch) =>
            oboxApi.window.customizeCurrentWindow(patch, extId),
        },
        workspace: {
          ...oboxApi.workspace,
          fs: createScopedWorkspaceFs(electronBridge, extId),
        },
        permissions: createScopedPermissionsApi(electronBridge, extId),
        env: {
          ...oboxApi.env,
          saveBase64File: async (filePath: string, base64Data: string) => ({
            ok: await electronBridge.fsWriteBase64File(filePath, base64Data, extId),
          }),
        },
      };

      // JS/TS extension: strictly load lifecycle module from extensions.js (or manifest.main)
      let lifecycleModule: ExtensionActivationModule | undefined;
      let entryLabel = rec.manifest.lifecycleScriptPath ?? rec.manifest.main ?? 'extensions.js';
      try {
        if (rec.manifest.lifecycleScript) {
          lifecycleModule = loadExtensionLifecycleScript(
            extId,
            entryLabel,
            rec.manifest.lifecycleScript,
            scopedOboxApi,
            ctx,
          );
        } else if (rec.manifest.main) {
          const folder = rec.manifest.folderName ?? rec.manifest.extensionName ?? extId;
          lifecycleModule = resolveExtensionActivationModule(folder, rec.manifest.main);
        }
      } catch (err) {
        return failActivation(
          `Failed to load ${entryLabel}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }

      if (!lifecycleModule) {
        return failActivation(
          `Missing lifecycle entrypoint "${entryLabel}": JS/TS extensions must provide extensions.js exporting both activate(context, obox) and deactivate().`,
        );
      }

      const missingHooks: string[] = [];
      if (typeof lifecycleModule.activate !== 'function') missingHooks.push('activate');
      if (typeof lifecycleModule.deactivate !== 'function') missingHooks.push('deactivate');
      if (missingHooks.length > 0) {
        return failActivation(
          `Lifecycle module "${entryLabel}" must export both activate(context, obox) and deactivate() (missing: ${missingHooks.join(', ')}).`,
        );
      }

      record.deactivate = lifecycleModule.deactivate;
      try {
        const result = lifecycleModule.activate!(ctx, scopedOboxApi);
        if (result && typeof (result as Promise<unknown>).then === 'function') {
          record.exports = await (result as Promise<unknown>);
        } else {
          record.exports = result;
        }
        record.activated = true;
        record.activationMs = Number((performance.now() - startedAt).toFixed(2));
        record.lastError = undefined;
        if (!deferCommit) {
          markActivated(extId);
        }
        oboxApi.debug.log(
          extId,
          'info',
          `Activated via ${entryLabel} (${record.activationMs} ms)`,
          { subscriptions: ctx.subscriptions.length },
          record.activationMs,
        );
        if (!deferCommit) {
          oboxRuntime.fireExtensionsChanged();
        }
        return true;
      } catch (err) {
        return failActivation(
          `Activation (${entryLabel}) failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    },
    [electronBridge, markActivated, markDeactivated, notify, oboxApi, oboxRuntime],
  );

  useEffect(() => {
    const enabledIds = new Set(enabledExtensions.map((rec) => rec.manifest.id));

    for (const extId of Array.from(activatedRef.current.keys())) {
      if (!enabledIds.has(extId)) {
        syncedPermissionsRef.current.delete(extId);
        void deactivateOne(extId);
      }
    }

    const pending = enabledExtensions.filter(
      (rec) => !activatedRef.current.get(rec.manifest.id)?.attempted,
    );
    if (pending.length === 0) return;

    const systemPending = pending.filter((rec) => Boolean(rec.manifest.locked || rec.manifest.system));
    const userPending = pending.filter((rec) => !rec.manifest.locked && !rec.manifest.system);
    let cancelled = false;

    const activateBatch = async (batch: ExtensionRecord[]) => {
      if (batch.length === 0) return;
      const results = await Promise.all(
        batch.map(async (rec) => {
          const ok = await activateOne(rec, { deferCommit: true });
          return ok ? rec.manifest.id : null;
        }),
      );
      const succeeded = results.filter((id): id is string => id !== null);
      if (succeeded.length > 0) {
        markActivatedBatch(succeeded);
        oboxRuntime.fireExtensionsChanged();
      }
    };

    void (async () => {
      // Phase 1: Prioritize locked/system extensions so the workbench shell & built-in views paint first.
      if (systemPending.length > 0) {
        await activateBatch(systemPending);
      }
      if (cancelled || userPending.length === 0) return;

      // Yield one macrotask so Phase 1 UI commits cleanly before user extensions start activating.
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
      if (cancelled) return;

      // Phase 2: Activate user extensions in bounded batches (concurrency = 3) to avoid CPU/IPC spikes.
      const USER_ACTIVATION_BATCH_SIZE = 3;
      for (let i = 0; i < userPending.length; i += USER_ACTIVATION_BATCH_SIZE) {
        if (cancelled) return;
        const chunk = userPending.slice(i, i + USER_ACTIVATION_BATCH_SIZE);
        await activateBatch(chunk);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activateOne, deactivateOne, enabledExtensions, markActivatedBatch, oboxRuntime]);

  useEffect(() => {
    return () => {
      for (const extId of Array.from(activatedRef.current.keys())) {
        void deactivateOne(extId);
      }
    };
  }, [deactivateOne]);

  const getExtensionContext = useCallback(
    (extensionId: string): ExtensionContext | null => {
      const existing = activatedRef.current.get(extensionId);
      if (existing) return existing.context;
      const found = enabledRef.current.find((r) => r.manifest.id === extensionId);
      if (!found) return null;
      const ctx = oboxRuntime.createExtensionContext(found.manifest, found.manifest.i18nBundles);
      activatedRef.current.set(extensionId, { context: ctx });
      return ctx;
    },
    [oboxRuntime],
  );

  const getExtensionExports = useCallback((extensionId: string): unknown => {
    return activatedRef.current.get(extensionId)?.exports;
  }, []);

  const getExtensionLifecycleMetrics = useCallback(
    (extensionId: string): { activationMs?: number; lastError?: string } | undefined => {
      const entry = activatedRef.current.get(extensionId);
      if (!entry) return undefined;
      return {
        activationMs: entry.activationMs,
        lastError: entry.lastError,
      };
    },
    [],
  );

  const reloadExtension = useCallback(
    async (extensionId: string): Promise<boolean> => {
      const found = enabledRef.current.find((r) => r.manifest.id === extensionId);
      if (!found) {
        oboxApi.debug.log(extensionId, 'warn', 'Cannot reload: extension is not enabled');
        return false;
      }
      await deactivateOne(extensionId);
      const ok = await activateOne(found);
      oboxRuntime.fireExtensionsChanged();
      return ok;
    },
    [activateOne, deactivateOne, oboxApi, oboxRuntime],
  );

  const deactivateAllExtensions = useCallback(async (): Promise<void> => {
    const activeIds = Array.from(activatedRef.current.keys());
    for (const extId of activeIds) {
      await deactivateOne(extId);
    }
    oboxRuntime.fireExtensionsChanged();
  }, [deactivateOne, oboxRuntime]);

  const getExtensionRegisteredCommands = useCallback((extensionId: string): ReadonlySet<string> => {
    return activatedRef.current.get(extensionId)?.registeredCommands ?? new Set<string>();
  }, []);

  const ensureExtensionActivated = useCallback(
    async (extensionId: string): Promise<boolean> => {
      const existing = activatedRef.current.get(extensionId);
      if (existing?.activated) return true;
      const found = enabledRef.current.find((r) => r.manifest.id === extensionId);
      if (!found) return false;
      return activateOne(found);
    },
    [activateOne],
  );

  return {
    activatedIds,
    getExtensionContext,
    getExtensionExports,
    getExtensionLifecycleMetrics,
    getExtensionRegisteredCommands,
    ensureExtensionActivated,
    reloadExtension,
    deactivateAllExtensions,
  };
}
