import type {
  AiChatRequest,
  CaptureScreenOptions,
  CustomPermissionRegistration,
  DesktopNotificationOptions,
  InputBoxOptions,
  MplRenderPngOptions,
  MplSubplotParams,
  MstscLaunchOptions,
  NetDownloadOptions,
  NetFetchOptions,
  OboxAPI,
  OpenDialogOptions,
  OpenNewWindowOptions,
  PermissionRequestOptions,
  PyCallFileOptions,
  PyCompileOixOptions,
  PyCompilePydOptions,
  PyExecOptions,
  PyRunFileOptions,
  QuickPickItem,
  QuickPickOptions,
  RecordingIndicatorOptions,
  RemoteDirectoryDialogOptions,
  RemoteOpenDialogOptions,
  SaveDialogOptions,
  ScreenRegionSelectionOptions,
  UpdaterDownloadToStagingOptions,
  UpdaterInstallDownloadedOptions,
  WindowCustomizationOptions,
} from '../api/types';
import type { OboxElectronAPI } from '../core/electronBridge';
import type {
  AppContribution,
  AppUpdateAsset,
  KeybindingContribution,
  LocaleCode,
  MarketplaceExtensionItem,
  MarketplaceExtensionUpdateInfo,
  MarketplaceProviderContribution,
  ThemeContribution,
  TrayMenuContribution,
  UpdateProviderContribution,
} from '../core/types';
export { injectOboxShim } from '../../../shared/sandboxShim';

export function postSandboxHostContext(
  targetWindow: Window | null | undefined,
  app: AppContribution,
  theme: ThemeContribution,
  locale: LocaleCode,
  transparent = false,
  fontOptions?: { fontFamilyCss?: string; fontSize?: number },
): void {
  if (!targetWindow) return;

  targetWindow.postMessage(
    {
      type: 'obox:theme',
      themeId: theme.id,
      themeType: theme.type,
      glass: Boolean(theme.glass),
      transparent: Boolean(transparent),
      tokens: theme.tokens,
      locale,
      fontFamilyCss: fontOptions?.fontFamilyCss,
      fontSize: fontOptions?.fontSize,
    },
    '*',
  );

  const fallbackMessages = app.i18nBundles?.['en-US'] ?? {};
  const activeMessages = app.i18nBundles?.[locale] ?? {};
  targetWindow.postMessage(
    {
      type: 'obox:i18n',
      locale,
      fallbackLocale: 'en-US',
      messages: { ...fallbackMessages, ...activeMessages },
    },
    '*',
  );
}

async function handleWindowRpc(
  obox: OboxAPI,
  method: string,
  args: unknown[],
  extensionId?: string,
): Promise<unknown> {
  switch (method) {
    case 'window.openWindow': {
      const handle = await obox.window.openWindow(args[0] as OpenNewWindowOptions);
      return { id: handle.id, title: handle.title, target: handle.target };
    }
    case 'window.closeWindow':
      await obox.window.closeWindow(String(args[0] ?? ''));
      return true;
    case 'window.getBounds':
      return obox.window.getBounds ? obox.window.getBounds() : null;
    case 'window.setBounds':
      return obox.window.setBounds
        ? obox.window.setBounds(
            (args[0] && typeof args[0] === 'object' ? args[0] : {}) as {
              x?: number;
              y?: number;
              width?: number;
              height?: number;
            },
          )
        : false;
    case 'window.showInformationMessage':
      return obox.window.showInformationMessage(String(args[0] ?? ''), ...args.slice(1).map(String));
    case 'window.showWarningMessage':
      return obox.window.showWarningMessage(String(args[0] ?? ''), ...args.slice(1).map(String));
    case 'window.showErrorMessage':
      return obox.window.showErrorMessage(String(args[0] ?? ''), ...args.slice(1).map(String));
    case 'window.showInputBox':
      return obox.window.showInputBox(args[0] as InputBoxOptions | undefined);
    case 'window.showQuickPick':
      return obox.window.showQuickPick(
        (Array.isArray(args[0]) ? args[0] : []) as Array<QuickPickItem | string>,
        args[1] as QuickPickOptions | undefined,
      );
    case 'window.showNotification': {
      const opts = (args[0] && typeof args[0] === 'object'
        ? args[0]
        : { body: String(args[0] ?? '') }) as DesktopNotificationOptions;
      return obox.window.showNotification({
        ...opts,
        source: opts.source || extensionId,
      });
    }
    case 'window.closeNotification':
      return obox.window.closeNotification(String(args[0] ?? ''));
    case 'window.showOpenDialog':
      return obox.window.showOpenDialog(args[0] as OpenDialogOptions | undefined);
    case 'window.showSaveDialog':
      return obox.window.showSaveDialog(args[0] as SaveDialogOptions | undefined);
    case 'window.showRemoteOpenDialog': {
      const opts = (args[0] && typeof args[0] === 'object' ? args[0] : {}) as RemoteOpenDialogOptions;
      return obox.window.showRemoteOpenDialog({ ...opts, extensionId });
    }
    case 'window.showRemoteDirectoryDialog': {
      const opts = (args[0] && typeof args[0] === 'object' ? args[0] : {}) as RemoteDirectoryDialogOptions;
      return obox.window.showRemoteDirectoryDialog({ ...opts, extensionId });
    }
    case 'window.customizeCurrentWindow': {
      const patch = (args[0] && typeof args[0] === 'object' ? args[0] : {}) as WindowCustomizationOptions;
      return obox.window.customizeCurrentWindow(patch, extensionId);
    }
    default:
      throw new Error(`Unknown obox RPC method: ${method}`);
  }
}

async function handlePythonRpc(obox: OboxAPI, method: string, args: unknown[]): Promise<unknown> {
  switch (method) {
    case 'python.getRuntimeInfo':
      return obox.python.getRuntimeInfo();
    case 'python.exec':
      return obox.python.exec(String(args[0] ?? ''), args[1] as PyExecOptions | undefined);
    case 'python.callFile':
      return obox.python.callFile((args[0] ?? {}) as PyCallFileOptions);
    case 'python.runFile':
      return obox.python.runFile(String(args[0] ?? ''), args[1] as PyRunFileOptions | undefined);
    case 'python.compileToPyd':
      return obox.python.compileToPyd((args[0] ?? {}) as PyCompilePydOptions);
    case 'python.analyzeOix':
      return obox.python.analyzeOix(String(args[0] ?? ''));
    case 'python.compileOix':
      return obox.python.compileOix((args[0] ?? {}) as PyCompileOixOptions);
    case 'python.listPackages':
      return obox.python.listPackages();
    case 'python.installPackage':
      return obox.python.installPackage(String(args[0] ?? ''));
    case 'python.uninstallPackage':
      return obox.python.uninstallPackage(String(args[0] ?? ''));
    case 'python.matplotlib.webaggCommand':
      return obox.python.matplotlib.webaggCommand((args[0] ?? {}) as Record<string, unknown>);
    case 'python.matplotlib.renderPng':
      return obox.python.matplotlib.renderPng((args[0] ?? {}) as MplRenderPngOptions);
    case 'python.matplotlib.toolbarAction':
      return obox.python.matplotlib.toolbarAction(
        String(args[0] ?? 'home') as 'home' | 'back' | 'forward' | 'pan' | 'zoom',
      );
    case 'python.matplotlib.getToolbarState':
      return obox.python.matplotlib.getToolbarState();
    case 'python.matplotlib.adjustSubplots':
      return obox.python.matplotlib.adjustSubplots((args[0] ?? {}) as MplSubplotParams);
    case 'python.matplotlib.toggleGrid':
      await obox.python.matplotlib.toggleGrid(Boolean(args[0]));
      return true;
    case 'python.matplotlib.exportPngBase64':
      return obox.python.matplotlib.exportPngBase64(
        typeof args[0] === 'number' ? args[0] : undefined,
      );
    case 'python.matplotlib.dispose':
      await obox.python.matplotlib.dispose();
      return true;
    default:
      throw new Error(`Unknown obox Python RPC method: ${method}`);
  }
}

export interface SandboxRpcContext {
  extensionId: string;
  electronBridge?: OboxElectronAPI;
}

async function handleDbRpc(
  obox: OboxAPI,
  method: string,
  args: unknown[],
  extensionId: string,
): Promise<unknown> {
  switch (method) {
    case 'db.open': {
      const dbName = typeof args[0] === 'string' && args[0].trim() ? args[0].trim() : 'data.db';
      const handle = await obox.db.open(extensionId, dbName);
      return {
        ok: true,
        extensionId: handle.extensionId,
        dbName: handle.dbName,
        dbPath: handle.dbPath,
        engine: handle.engine,
      };
    }
    case 'db.exec':
      return obox.db.exec(
        extensionId,
        String(args[0] ?? ''),
        typeof args[1] === 'string' ? args[1] : undefined,
      );
    case 'db.run':
      return obox.db.run(
        extensionId,
        String(args[0] ?? ''),
        Array.isArray(args[1]) ? args[1] : [],
        typeof args[2] === 'string' ? args[2] : undefined,
      );
    case 'db.query':
      return obox.db.query(
        extensionId,
        String(args[0] ?? ''),
        Array.isArray(args[1]) ? args[1] : [],
        typeof args[2] === 'string' ? args[2] : undefined,
      );
    case 'db.get':
      return obox.db.get(
        extensionId,
        String(args[0] ?? ''),
        Array.isArray(args[1]) ? args[1] : [],
        typeof args[2] === 'string' ? args[2] : undefined,
      );
    case 'db.close':
      return obox.db.close(extensionId, typeof args[0] === 'string' ? args[0] : undefined);
    default:
      throw new Error(`Unknown obox DB RPC method: ${method}`);
  }
}

export async function dispatchSandboxRpc(
  obox: OboxAPI,
  method: string,
  args: unknown[],
  context?: SandboxRpcContext,
): Promise<unknown> {
  if (method.startsWith('window.')) {
    return handleWindowRpc(obox, method, args, context?.extensionId);
  }
  if (method.startsWith('python.')) {
    return handlePythonRpc(obox, method, args);
  }
  if (method.startsWith('db.')) {
    const extId = context?.extensionId?.trim();
    if (!extId) {
      throw new Error('Extension identity is required to access local SQLite3 database.');
    }
    return handleDbRpc(obox, method, args, extId);
  }
  if (method.startsWith('permissions.')) {
    const extId = context?.extensionId?.trim();
    if (!extId) {
      throw new Error('Extension identity is required to access obox.permissions.');
    }
    switch (method) {
      case 'permissions.registerPermission':
        return obox.permissions.registerPermission(
          (args[0] ?? {}) as CustomPermissionRegistration,
          extId,
        );
      case 'permissions.checkPermission':
        return obox.permissions.checkPermission(String(args[0] ?? ''), extId);
      case 'permissions.requestPermission':
        return obox.permissions.requestPermission(
          String(args[0] ?? ''),
          args[1] as PermissionRequestOptions | undefined,
          extId,
        );
      case 'permissions.requestPermissions':
        return obox.permissions.requestPermissions(
          Array.isArray(args[0]) ? args[0].map(String) : [],
          args[1] as { rationale?: string } | undefined,
          extId,
        );
      case 'permissions.shouldShowRequestPermissionRationale':
        return obox.permissions.shouldShowRequestPermissionRationale(String(args[0] ?? ''), extId);
      case 'permissions.getGrantedPermissions':
        return obox.permissions.getGrantedPermissions(extId);
      case 'permissions.getExtensionPermissions':
        return obox.permissions.getExtensionPermissions(extId);
      case 'permissions.listDefinitions':
        return obox.permissions.listDefinitions();
      default:
        throw new Error(`Unknown obox permissions RPC method: ${method}`);
    }
  }
  if (method.startsWith('workspace.fs.')) {
    const extId = context?.extensionId?.trim();
    if (!extId) {
      throw new Error('Extension identity is required to access workspace.fs.');
    }
    const bridge = context?.electronBridge;
    const coercePath = (raw: unknown): string => {
      if (typeof raw === 'string') return raw;
      if (raw && typeof raw === 'object' && 'fsPath' in raw) {
        return String((raw as { fsPath?: unknown }).fsPath ?? '');
      }
      return String(raw ?? '');
    };
    switch (method) {
      case 'workspace.fs.readFile':
        return bridge
          ? bridge.fsReadFile(coercePath(args[0]), extId)
          : obox.workspace.fs.readFile(coercePath(args[0]));
      case 'workspace.fs.writeFile':
        if (bridge) {
          await bridge.fsWriteFile(coercePath(args[0]), String(args[1] ?? ''), extId);
        } else {
          await obox.workspace.fs.writeFile(coercePath(args[0]), String(args[1] ?? ''));
        }
        return true;
      case 'workspace.fs.stat':
        return bridge
          ? bridge.fsStat(coercePath(args[0]), extId)
          : obox.workspace.fs.stat(coercePath(args[0]));
      case 'workspace.fs.readDirectory':
        return bridge
          ? bridge.fsReadDirectory(coercePath(args[0]), extId)
          : obox.workspace.fs.readDirectory(coercePath(args[0]));
      case 'workspace.fs.createDirectory':
        if (bridge) {
          await bridge.fsCreateDirectory(coercePath(args[0]), extId);
        } else {
          await obox.workspace.fs.createDirectory(coercePath(args[0]));
        }
        return true;
      case 'workspace.fs.delete': {
        const opts = (args[1] && typeof args[1] === 'object' ? args[1] : undefined) as
          | { recursive?: boolean }
          | undefined;
        if (bridge) {
          await bridge.fsDelete(coercePath(args[0]), Boolean(opts?.recursive), extId);
        } else {
          await obox.workspace.fs.delete(coercePath(args[0]), opts);
        }
        return true;
      }
      case 'workspace.fs.copy':
        if (bridge) {
          await bridge.fsCopy(coercePath(args[0]), coercePath(args[1]), extId);
        } else {
          await obox.workspace.fs.copy(coercePath(args[0]), coercePath(args[1]));
        }
        return true;
      case 'workspace.fs.move':
        if (bridge) {
          await bridge.fsMove(coercePath(args[0]), coercePath(args[1]), extId);
        } else {
          await obox.workspace.fs.move(coercePath(args[0]), coercePath(args[1]));
        }
        return true;
      default:
        throw new Error(`Unknown obox workspace.fs RPC method: ${method}`);
    }
  }
  switch (method) {
    case 'commands.executeCommand':
      return obox.commands.executeCommand(String(args[0] ?? ''), ...args.slice(1));
    case 'env.clipboard.writeText':
      await obox.env.clipboard.writeText(String(args[0] ?? ''));
      return true;
    case 'env.clipboard.readText':
      return obox.env.clipboard.readText();
    case 'env.clipboard.writeImage':
      return obox.env.clipboard.writeImage(String(args[0] ?? ''));
    case 'env.listCaptureSources':
      return obox.env.listCaptureSources(
        args[0] as
          | { includeWindows?: boolean; thumbnailWidth?: number; thumbnailHeight?: number }
          | undefined,
      );
    case 'env.captureScreen':
      return obox.env.captureScreen(args[0] as CaptureScreenOptions | undefined);
    case 'env.selectScreenRegion':
      return obox.env.selectScreenRegion(args[0] as ScreenRegionSelectionOptions | undefined);
    case 'env.setRecordingIndicator':
      return obox.env.setRecordingIndicator((args[0] ?? { active: false }) as RecordingIndicatorOptions);
    case 'env.saveBase64File': {
      const extId = context?.extensionId?.trim();
      if (context?.electronBridge) {
        return {
          ok: await context.electronBridge.fsWriteBase64File(
            String(args[0] ?? ''),
            String(args[1] ?? ''),
            extId,
          ),
        };
      }
      return obox.env.saveBase64File(String(args[0] ?? ''), String(args[1] ?? ''));
    }
    case 'env.openExternal':
      return obox.env.openExternal(String(args[0] ?? ''));
    case 'env.openPath':
      return obox.env.openPath(String(args[0] ?? ''));
    case 'env.showItemInFolder':
      return obox.env.showItemInFolder(String(args[0] ?? ''));
    case 'env.launchMstsc':
      return obox.env.launchMstsc((args[0] ?? {}) as MstscLaunchOptions);
    case 'env.getRuntimeInfo':
      return {
        platform: obox.env.platform,
        isElectron: obox.env.isElectron,
        language: obox.env.language,
      };
    case 'keybindings.list':
      return obox.keybindings.list();
    case 'keybindings.getConflicts':
      return obox.keybindings.getConflicts();
    case 'keybindings.register': {
      const payload = (args[0] ?? {}) as KeybindingContribution;
      obox.keybindings.register({
        ...payload,
        extensionId: payload.extensionId || context?.extensionId,
      });
      return true;
    }
    case 'keybindings.unregister':
      return obox.keybindings.unregister(String(args[0] ?? ''));
    case 'tray.listMenuItems':
      return obox.tray.listMenuItems();
    case 'tray.registerMenuItem': {
      const payload = (args[0] ?? {}) as TrayMenuContribution;
      obox.tray.registerMenuItem({
        ...payload,
        extensionId: payload.extensionId || context?.extensionId,
      });
      return true;
    }
    case 'tray.unregisterMenuItem':
      return obox.tray.unregisterMenuItem(String(args[0] ?? ''));
    case 'net.fetch': {
      const opts = (args[1] && typeof args[1] === 'object' ? args[1] : {}) as NetFetchOptions & {
        extensionId?: string;
      };
      return obox.net.fetch(String(args[0] ?? ''), {
        ...opts,
        ...(context?.extensionId ? { extensionId: context.extensionId } : {}),
      } as NetFetchOptions);
    }
    case 'net.downloadFile': {
      const opts = (args[2] && typeof args[2] === 'object' ? args[2] : {}) as NetDownloadOptions & {
        extensionId?: string;
      };
      return obox.net.downloadFile(String(args[0] ?? ''), String(args[1] ?? ''), {
        ...opts,
        ...(context?.extensionId ? { extensionId: context.extensionId } : {}),
      });
    }
    case 'net.getProxyConfig':
      return obox.net.getProxyConfig();
    case 'extensions.readReadme': {
      const rawTarget = args[0];
      const target =
        typeof rawTarget === 'string'
          ? rawTarget
          : rawTarget && typeof rawTarget === 'object'
            ? (rawTarget as { extensionId?: string; folderName?: string })
            : context?.extensionId || '';
      return obox.extensions.readReadme(target);
    }
    case 'marketplace.getProviders':
      return obox.marketplace.getProviders();
    case 'marketplace.registerProvider': {
      const payload = (args[0] ?? {}) as MarketplaceProviderContribution;
      obox.marketplace.registerProvider({
        ...payload,
        extensionId: payload.extensionId || context?.extensionId,
      });
      return true;
    }
    case 'marketplace.listExtensions':
      return obox.marketplace.listExtensions(
        typeof args[0] === 'string' ? args[0] : undefined,
        args[1] as { search?: string; category?: string; forceRefresh?: boolean } | undefined,
      );
    case 'marketplace.getDetail':
      return obox.marketplace.getDetail(
        (args[0] ?? {}) as MarketplaceExtensionItem,
        typeof args[1] === 'string' ? args[1] : undefined,
      );
    case 'marketplace.getReadme':
      return obox.marketplace.getReadme(
        (args[0] ?? {}) as MarketplaceExtensionItem,
        typeof args[1] === 'string' ? args[1] : undefined,
      );
    case 'marketplace.installExtension':
      return obox.marketplace.installExtension(
        (args[0] ?? {}) as MarketplaceExtensionItem,
        typeof args[1] === 'string' ? args[1] : undefined,
      );
    case 'marketplace.checkUpdates':
      return obox.marketplace.checkUpdates(
        typeof args[0] === 'string' ? args[0] : undefined,
        args[1] as { forceRefresh?: boolean; extensionIds?: string[] } | undefined,
      );
    case 'marketplace.updateExtension':
      return obox.marketplace.updateExtension(
        (args[0] ?? '') as string | MarketplaceExtensionItem | MarketplaceExtensionUpdateInfo,
        typeof args[1] === 'string' ? args[1] : undefined,
      );
    case 'marketplace.updateAllExtensions':
      return obox.marketplace.updateAllExtensions(
        typeof args[0] === 'string' ? args[0] : undefined,
        args[1] as { forceRefresh?: boolean; extensionIds?: string[] } | undefined,
      );
    case 'updater.getProviders':
      return obox.updater.getProviders();
    case 'updater.registerProvider': {
      const payload = (args[0] ?? {}) as UpdateProviderContribution;
      obox.updater.registerProvider({
        ...payload,
        extensionId: payload.extensionId || context?.extensionId,
      });
      return true;
    }
    case 'updater.getAppInfo':
      return obox.updater.getAppInfo();
    case 'updater.getConfiguredProviderId':
      return obox.updater.getConfiguredProviderId();
    case 'updater.setConfiguredProviderId':
      obox.updater.setConfiguredProviderId(String(args[0] ?? ''));
      return true;
    case 'updater.checkForUpdates':
      return obox.updater.checkForUpdates(typeof args[0] === 'string' ? args[0] : undefined);
    case 'updater.downloadToStaging': {
      const opts = (args[0] && typeof args[0] === 'object' ? args[0] : {}) as UpdaterDownloadToStagingOptions;
      return obox.updater.downloadToStaging({
        ...opts,
        ...(context?.extensionId ? { extensionId: context.extensionId } : {}),
      });
    }
    case 'updater.downloadUpdate':
      return obox.updater.downloadUpdate(
        (args[0] && typeof args[0] === 'object' ? args[0] : {}) as {
          providerId?: string;
          asset?: AppUpdateAsset;
          version?: string;
        },
      );
    case 'updater.installDownloadedUpdate':
      return obox.updater.installDownloadedUpdate(
        (args[0] && typeof args[0] === 'object' ? args[0] : { filePath: '' }) as UpdaterInstallDownloadedOptions,
      );
    case 'ai.chat': {
      const req = (args[0] && typeof args[0] === 'object' ? args[0] : {}) as AiChatRequest & {
        extensionId?: string;
      };
      return obox.ai.chat({
        ...req,
        ...(context?.extensionId ? { extensionId: context.extensionId } : {}),
      } as AiChatRequest);
    }
    case 'ai.getConfig':
      return obox.ai.getConfig();
    case 'ai.listModels':
      return obox.ai.listModels();
    case 'workspace.getConfig': {
      const cfg = obox.workspace.getConfiguration(typeof args[0] === 'string' ? args[0] : undefined);
      return cfg.get(String(args[1] ?? ''));
    }
    case 'workspace.updateConfig': {
      const cfg = obox.workspace.getConfiguration(typeof args[0] === 'string' ? args[0] : undefined);
      await cfg.update(String(args[1] ?? ''), args[2]);
      return true;
    }
    default:
      throw new Error(`Unknown obox RPC method: ${method}`);
  }
}
