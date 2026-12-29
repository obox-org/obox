import { renderIconToPngDataUrl } from '../../core/iconToDataUrl';
import { EventEmitter } from '../primitives/EventEmitter';
import type { OboxHostBridge } from '../runtime/hostBridge';
import {
  StatusBarAlignment,
  type OboxWindowHandle,
  type OpenNewWindowOptions,
  type OpenWindowTarget,
  type OutputChannel,
  type StatusBarItem,
  type WebviewPanel,
  type WebviewPanelOptions,
} from '../types';

export interface TrackedWindowEntry {
  handle: OboxWindowHandle;
  closeEmitter: EventEmitter<void>;
}

export async function openNativeChildWindowHandle(params: {
  host: OboxHostBridge;
  options: OpenNewWindowOptions;
  handles: Map<string, TrackedWindowEntry>;
  onOpened: (handle: OboxWindowHandle) => void;
}): Promise<OboxWindowHandle> {
  const { host, options, handles, onOpened } = params;
  const iconDataUrl = options.icon ? await renderIconToPngDataUrl(options.icon) : undefined;
  const res = await host.electronBridge.openChildWindow({
    id: options.id,
    title: options.title,
    width: options.width,
    height: options.height,
    minWidth: options.minWidth,
    minHeight: options.minHeight,
    maxWidth: options.maxWidth,
    maxHeight: options.maxHeight,
    x: options.x,
    y: options.y,
    resizable: options.resizable,
    movable: options.movable,
    minimizable: options.minimizable,
    maximizable: options.maximizable,
    closable: options.closable,
    alwaysOnTop: options.alwaysOnTop,
    alwaysOnTopLevel: options.alwaysOnTopLevel,
    modal: options.modal,
    frame: options.frame,
    transparent: options.transparent,
    hasShadow: options.hasShadow,
    roundedCorners: options.roundedCorners,
    opacity: options.opacity,
    backgroundColor: options.backgroundColor,
    backgroundMaterial: options.backgroundMaterial,
    vibrancy: options.vibrancy,
    titleBarStyle: options.titleBarStyle,
    titleBarOverlay: options.titleBarOverlay,
    accentColor: options.accentColor,
    borderColor: options.borderColor,
    cornerRadius: options.cornerRadius,
    contentProtection: options.contentProtection,
    ignoreMouseEvents: options.ignoreMouseEvents,
    ignoreMouseForward: options.ignoreMouseForward,
    skipTaskbar: options.skipTaskbar,
    extensionId: options.extensionId,
    appId: options.appId,
    url: options.url,
    html: options.html,
    standaloneProcess: !options.modal && Boolean(options.url || options.html),
    themeId: host.getActiveTheme().id,
    locale: host.getLocale(),
    fontSize: host.getSettings()['workbench.fontSize'],
    iconDataUrl,
  });

  const existing = handles.get(res.id);
  if (existing) return existing.handle;

  const winId = res.id;
  const closeEmitter = new EventEmitter<void>();
  let currentTitle = options.title;
  const handle: OboxWindowHandle = {
    id: winId,
    get title() {
      return currentTitle;
    },
    target: 'native',
    close: async () => {
      await host.electronBridge.closeChildWindow(winId);
    },
    focus: async () => {
      await host.electronBridge.focusChildWindow(winId);
    },
    minimize: async () => {
      await host.electronBridge.updateChildWindow({ id: winId, action: 'minimize' });
    },
    maximize: async () => {
      await host.electronBridge.updateChildWindow({ id: winId, action: 'maximize' });
    },
    setTitle: async (title: string) => {
      currentTitle = title;
      await host.electronBridge.updateChildWindow({ id: winId, title });
    },
    setAlwaysOnTop: async (flag: boolean) => {
      await host.electronBridge.updateChildWindow({ id: winId, alwaysOnTop: flag });
    },
    customize: async (patch) => {
      if (typeof patch.title === 'string') currentTitle = patch.title;
      return host.electronBridge.updateChildWindow({ id: winId, ...patch });
    },
    setOpacity: async (opacity: number) =>
      host.electronBridge.updateChildWindow({ id: winId, opacity }),
    setBackgroundColor: async (color: string) =>
      host.electronBridge.updateChildWindow({ id: winId, backgroundColor: color }),
    setContentProtection: async (enable: boolean) =>
      host.electronBridge.updateChildWindow({ id: winId, contentProtection: enable }),
    setIgnoreMouseEvents: async (ignore: boolean, forward = true) =>
      host.electronBridge.updateChildWindow({
        id: winId,
        ignoreMouseEvents: ignore,
        ignoreMouseForward: forward,
      }),
    center: async () => host.electronBridge.updateChildWindow({ id: winId, center: true }),
    flashFrame: async (flag: boolean) =>
      host.electronBridge.updateChildWindow({ id: winId, flashFrame: flag }),
    postMessage: async (message: unknown) =>
      host.electronBridge.postMessageToChildWindow(winId, message),
    onDidClose: closeEmitter.event,
  };

  handles.set(winId, { handle, closeEmitter });
  onOpened(handle);
  return handle;
}

export function openWorkbenchWindowHandle(params: {
  host: OboxHostBridge;
  options: OpenNewWindowOptions;
  target: OpenWindowTarget;
  handles: Map<string, TrackedWindowEntry>;
  onOpened: (handle: OboxWindowHandle) => void;
  onClosed: (windowId: string) => void;
}): OboxWindowHandle {
  const { host, options, target, handles, onOpened, onClosed } = params;
  const wbWin = host.openWorkbenchWindow({ ...options, target });
  const closeEmitter = new EventEmitter<void>();
  let currentTitle = options.title;

  const handle: OboxWindowHandle = {
    id: wbWin.id,
    get title() {
      return currentTitle;
    },
    target: wbWin.target,
    close: async () => wbWin.close(),
    focus: async () => wbWin.focus(),
    minimize: async () => wbWin.minimize(),
    maximize: async () => wbWin.maximize(),
    setTitle: async (title: string) => {
      currentTitle = title;
      wbWin.setTitle(title);
    },
    setAlwaysOnTop: async (flag: boolean) => wbWin.setAlwaysOnTop(flag),
    customize: async (patch) => {
      if (typeof patch.title === 'string') {
        currentTitle = patch.title;
        wbWin.setTitle(patch.title);
      }
      if (typeof patch.alwaysOnTop === 'boolean') {
        wbWin.setAlwaysOnTop(patch.alwaysOnTop);
      }
      return true;
    },
    setOpacity: async () => true,
    setBackgroundColor: async () => true,
    setContentProtection: async () => false,
    setIgnoreMouseEvents: async () => false,
    center: async () => true,
    flashFrame: async () => false,
    postMessage: async () => true,
    onDidClose: closeEmitter.event,
  };

  wbWin.onClose(() => {
    handles.delete(wbWin.id);
    closeEmitter.fire();
    closeEmitter.dispose();
    onClosed(wbWin.id);
  });

  handles.set(wbWin.id, { handle, closeEmitter });
  onOpened(handle);
  return handle;
}

const MAX_OUTPUT_CHANNEL_LINES = 500;
const MAX_OUTPUT_LINE_CHARS = 4096;

export function createManagedOutputChannel(
  name: string,
  host: OboxHostBridge,
  channels: Map<string, OutputChannel>,
): OutputChannel {
  const existing = channels.get(name);
  if (existing) return existing;

  const lines: string[] = [];
  const trimLines = () => {
    if (lines.length > MAX_OUTPUT_CHANNEL_LINES) {
      lines.splice(0, lines.length - MAX_OUTPUT_CHANNEL_LINES);
    }
  };
  const channel: OutputChannel = {
    name,
    get lines() {
      return lines;
    },
    append(value: string) {
      if (lines.length === 0) {
        lines.push(value.slice(0, MAX_OUTPUT_LINE_CHARS));
      } else {
        const next = lines[lines.length - 1] + value;
        lines[lines.length - 1] =
          next.length > MAX_OUTPUT_LINE_CHARS ? next.slice(-MAX_OUTPUT_LINE_CHARS) : next;
      }
    },
    appendLine(value: string) {
      lines.push(
        value.length > MAX_OUTPUT_LINE_CHARS ? `${value.slice(0, MAX_OUTPUT_LINE_CHARS)}…` : value,
      );
      trimLines();
    },
    clear() {
      lines.length = 0;
    },
    show() {
      void host.showMessage('info', `[${name}] ${lines.slice(-1)[0] || '(empty)'}`, []);
    },
    hide() {},
    dispose() {
      lines.length = 0;
      channels.delete(name);
    },
  };
  channels.set(name, channel);
  return channel;
}

export function createManagedStatusBarItem(
  host: OboxHostBridge,
  id: string,
  alignment: StatusBarAlignment,
  priority: number,
): StatusBarItem {
  const state = {
    visible: false,
    text: '',
    tooltip: undefined as string | undefined,
    icon: undefined as string | undefined,
    command: undefined as string | undefined,
    commandArgs: undefined as unknown[] | undefined,
  };

  const sync = () => {
    if (!state.visible) {
      host.removeStatusBarItem(id);
      return;
    }
    host.upsertStatusBarItem({
      id,
      alignment: alignment === StatusBarAlignment.Right ? 'right' : 'left',
      priority,
      text: state.text,
      tooltip: state.tooltip,
      icon: state.icon,
      command: state.command,
      commandArgs: state.commandArgs,
      visible: true,
    });
  };

  return {
    id,
    alignment,
    priority,
    get text() { return state.text; },
    set text(v: string) { state.text = v; sync(); },
    get tooltip() { return state.tooltip; },
    set tooltip(v: string | undefined) { state.tooltip = v; sync(); },
    get icon() { return state.icon; },
    set icon(v: string | undefined) { state.icon = v; sync(); },
    get command() { return state.command; },
    set command(v: string | undefined) { state.command = v; sync(); },
    get commandArgs() { return state.commandArgs; },
    set commandArgs(v: unknown[] | undefined) { state.commandArgs = v; sync(); },
    show() { state.visible = true; sync(); },
    hide() { state.visible = false; sync(); },
    dispose() { state.visible = false; host.removeStatusBarItem(id); },
  };
}

export function createManagedWebviewPanel(
  host: OboxHostBridge,
  viewType: string,
  title: string,
  options?: WebviewPanelOptions,
): WebviewPanel {
  const wbWin = host.openWorkbenchWindow({
    title,
    icon: options?.icon ?? 'AppWindow',
    target: options?.mode === 'modal' ? 'modal' : 'floating',
    width: options?.width ?? 760,
    height: options?.height ?? 520,
    html: '<!doctype html><html><body></body></html>',
  });
  const disposeEmitter = new EventEmitter<void>();
  let currentTitle = title;
  let currentHtml = '';

  wbWin.onClose(() => {
    disposeEmitter.fire();
    disposeEmitter.dispose();
  });

  return {
    id: wbWin.id,
    viewType,
    get title() { return currentTitle; },
    set title(v: string) { currentTitle = v; wbWin.setTitle(v); },
    get html() { return currentHtml; },
    set html(v: string) { currentHtml = v; wbWin.setHtml(v); },
    async postMessage() { return true; },
    onDidDispose: disposeEmitter.event,
    reveal() { wbWin.focus(); },
    dispose() { wbWin.close(); },
  };
}
