import type { ThemeContribution } from '../../core/types';
import { CancellationTokenSource } from '../primitives/CancellationToken';
import { Disposable } from '../primitives/Disposable';
import { EventEmitter } from '../primitives/EventEmitter';
import type { OboxHostBridge } from '../runtime/hostBridge';
import {
  ColorThemeKind,
  StatusBarAlignment,
  type CancellationToken,
  type ColorTheme,
  type DesktopNotificationActionEvent,
  type DesktopNotificationOptions,
  type DisposableLike,
  type OboxWindowAPI,
  type OboxWindowHandle,
  type OpenDialogOptions,
  type OpenNewWindowOptions,
  type OpenWindowTarget,
  type OutputChannel,
  type Progress,
  type ProgressOptions,
  type SaveDialogOptions,
  type WindowState,
} from '../types';
import {
  createManagedOutputChannel,
  createManagedStatusBarItem,
  createManagedWebviewPanel,
  openNativeChildWindowHandle,
  openWorkbenchWindowHandle,
  type TrackedWindowEntry,
} from './windowHandles';

export function toColorTheme(theme: ThemeContribution): ColorTheme {
  return {
    id: theme.id,
    kind: theme.type === 'light' ? ColorThemeKind.Light : ColorThemeKind.Dark,
    tokens: theme.tokens,
  };
}

async function runWithProgress<R>(
  host: OboxHostBridge,
  options: ProgressOptions,
  task: (
    progress: Progress<{ message?: string; increment?: number }>,
    token: CancellationToken,
  ) => Promise<R>,
): Promise<R> {
  const cts = new CancellationTokenSource();
  const handle = host.beginProgress(options, () => cts.cancel());
  try {
    return await task({ report: handle.report }, cts.token);
  } finally {
    handle.end();
    cts.dispose();
  }
}

async function openFileDialog(
  host: OboxHostBridge,
  options?: OpenDialogOptions,
): Promise<string[] | undefined> {
  const properties: string[] = [];
  if (options?.canSelectFiles !== false) properties.push('openFile');
  if (options?.canSelectFolders) properties.push('openDirectory');
  if (options?.canSelectMany) properties.push('multiSelections');
  const res = await host.electronBridge.showOpenDialog({
    title: options?.title,
    defaultPath: options?.defaultPath,
    filters: options?.filters,
    properties,
  });
  return res.canceled ? undefined : res.filePaths;
}

export function createWindowNamespace(host: OboxHostBridge) {
  const openWindowHandles = new Map<string, TrackedWindowEntry>();
  const outputChannels = new Map<string, OutputChannel>();
  const themeEmitter = new EventEmitter<ColorTheme>();
  const winStateEmitter = new EventEmitter<WindowState>();
  const winOpenEmitter = new EventEmitter<OboxWindowHandle>();
  const winCloseEmitter = new EventEmitter<string>();
  const notifActionEmitter = new EventEmitter<DesktopNotificationActionEvent>();
  let statusCounter = 0;

  const openWindow = async (options: OpenNewWindowOptions): Promise<OboxWindowHandle> => {
    const requested: OpenWindowTarget =
      options.target ?? (host.electronBridge.isElectron ? 'native' : 'floating');
    if (
      host.electronBridge.isElectron &&
      (requested === 'native' || requested === 'floating')
    ) {
      return openNativeChildWindowHandle({
        host,
        options,
        handles: openWindowHandles,
        onOpened: (h) => winOpenEmitter.fire(h),
      });
    }
    return openWorkbenchWindowHandle({
      host,
      options,
      target: requested === 'native' ? 'floating' : requested,
      handles: openWindowHandles,
      onOpened: (h) => winOpenEmitter.fire(h),
      onClosed: (id) => winCloseEmitter.fire(id),
    });
  };

  const createOutputChannel = (name: string) =>
    createManagedOutputChannel(name, host, outputChannels);

  const windowApi: OboxWindowAPI = {
    showInformationMessage: (msg, ...items) =>
      host.showMessage('info', msg, items) as Promise<(typeof items)[number] | undefined>,
    showWarningMessage: (msg, ...items) =>
      host.showMessage('warning', msg, items) as Promise<(typeof items)[number] | undefined>,
    showErrorMessage: (msg, ...items) =>
      host.showMessage('error', msg, items) as Promise<(typeof items)[number] | undefined>,
    showNotification: (options: DesktopNotificationOptions) =>
      host.electronBridge.showNotification(options),
    closeNotification: (id: string) => host.electronBridge.closeNotification(id),
    onDidNotificationAction: notifActionEmitter.event,
    setStatusBarMessage(text: string, hideAfterTimeout?: number): DisposableLike {
      const id = `obox.status.msg.${++statusCounter}`;
      host.upsertStatusBarItem({ id, alignment: 'left', priority: -100, text, visible: true });
      const timer =
        typeof hideAfterTimeout === 'number' && hideAfterTimeout > 0
          ? setTimeout(() => host.removeStatusBarItem(id), hideAfterTimeout)
          : null;
      return new Disposable(() => {
        if (timer) clearTimeout(timer);
        host.removeStatusBarItem(id);
      });
    },
    showQuickPick: (items, options) => host.showQuickPick(items, options),
    showInputBox: (options) => host.showInputBox(options),
    withProgress: (options, task) => runWithProgress(host, options, task),
    showOpenDialog: (options) => openFileDialog(host, options),
    async showSaveDialog(options?: SaveDialogOptions) {
      const res = await host.electronBridge.showSaveDialog({
        title: options?.title,
        defaultPath: options?.defaultPath,
        filters: options?.filters,
      });
      return res.canceled ? undefined : res.filePath;
    },
    showRemoteOpenDialog: (options) =>
      host.showRemoteOpenDialog({
        ...options,
        mode: options?.mode ?? 'file',
      }),
    showRemoteDirectoryDialog: (options) =>
      host.showRemoteOpenDialog({
        ...options,
        mode: 'directory',
      }),
    customizeCurrentWindow: (patch, extensionId) =>
      host.electronBridge.customizeCurrentWindow(patch, extensionId),
    createStatusBarItem: (alignment = StatusBarAlignment.Left, priority = 0) =>
      createManagedStatusBarItem(host, `obox.status.ext.${++statusCounter}`, alignment, priority),
    createOutputChannel,
    createWebviewPanel: (viewType, title, options) =>
      createManagedWebviewPanel(host, viewType, title, options),
    openWindow,
    createWindow: openWindow,
    getOpenWindows: () => Array.from(openWindowHandles.values()).map((v) => v.handle),
    closeWindow: async (windowId: string) => {
      const tracked = openWindowHandles.get(windowId);
      if (tracked) {
        await tracked.handle.close();
      } else if (host.electronBridge.isElectron && windowId) {
        await host.electronBridge.closeChildWindow(windowId);
      }
    },
    getBounds: () => host.electronBridge.getWindowBounds(),
    setBounds: (bounds) => host.electronBridge.setWindowBounds(bounds),
    onDidOpenWindow: winOpenEmitter.event,
    onDidCloseWindow: winCloseEmitter.event,
    get activeColorTheme() { return toColorTheme(host.getActiveTheme()); },
    onDidChangeActiveColorTheme: themeEmitter.event,
    get state() { return host.getWindowState(); },
    onDidChangeWindowState: winStateEmitter.event,
  };

  return {
    window: windowApi,
    createOutputChannel,
    getOutputChannels: () => Array.from(outputChannels.values()),
    fireThemeChanged: (theme: ThemeContribution) => themeEmitter.fire(toColorTheme(theme)),
    fireWindowStateChanged: (state: WindowState) => winStateEmitter.fire(state),
    notifyNativeChildClosed(windowId: string) {
      const entry = openWindowHandles.get(windowId);
      if (entry) {
        openWindowHandles.delete(windowId);
        entry.closeEmitter.fire();
        entry.closeEmitter.dispose();
      }
      winCloseEmitter.fire(windowId);
    },
    notifyNotificationAction(event: DesktopNotificationActionEvent) {
      notifActionEmitter.fire(event);
    },
  };
}
