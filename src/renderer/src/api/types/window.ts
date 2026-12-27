import type { ThemeContribution } from '../../core/types';
import type {
  CancellationToken,
  ColorThemeKind,
  DisposableLike,
  Event,
  ProgressLocation,
  StatusBarAlignment,
} from './common';

export interface ColorTheme {
  readonly id: string;
  readonly kind: ColorThemeKind;
  readonly tokens: ThemeContribution['tokens'];
}

export interface WindowState {
  readonly focused: boolean;
  readonly maximized: boolean;
  readonly pinned: boolean;
}

export interface QuickPickItem {
  label: string;
  description?: string;
  detail?: string;
  icon?: string;
  picked?: boolean;
  value?: unknown;
}

export interface QuickPickOptions {
  title?: string;
  placeHolder?: string;
  ignoreFocusOut?: boolean;
}

export interface InputBoxOptions {
  title?: string;
  prompt?: string;
  placeHolder?: string;
  value?: string;
  password?: boolean;
  validateInput?: (value: string) => string | undefined | null;
}

export interface ProgressOptions {
  location?: ProgressLocation;
  title?: string;
  cancellable?: boolean;
}

export interface Progress<T> {
  report(value: T): void;
}

export interface OpenDialogOptions {
  title?: string;
  defaultPath?: string;
  canSelectFiles?: boolean;
  canSelectFolders?: boolean;
  canSelectMany?: boolean;
  filters?: Array<{ name: string; extensions: string[] }>;
}

export interface SaveDialogOptions {
  title?: string;
  defaultPath?: string;
  filters?: Array<{ name: string; extensions: string[] }>;
}

export interface StatusBarItem extends DisposableLike {
  readonly id: string;
  readonly alignment: StatusBarAlignment;
  readonly priority?: number;
  text: string;
  tooltip?: string;
  icon?: string;
  command?: string;
  commandArgs?: unknown[];
  show(): void;
  hide(): void;
}

export interface OutputChannel extends DisposableLike {
  readonly name: string;
  readonly lines: readonly string[];
  append(value: string): void;
  appendLine(value: string): void;
  clear(): void;
  show(preserveFocus?: boolean): void;
  hide(): void;
}

export interface WebviewPanelOptions {
  width?: number;
  height?: number;
  mode?: 'floating' | 'modal' | 'embedded' | 'native';
  icon?: string;
}

export interface WebviewPanel extends DisposableLike {
  readonly id: string;
  readonly viewType: string;
  title: string;
  html: string;
  postMessage(message: unknown): Promise<boolean>;
  onDidDispose: Event<void>;
  reveal(): void;
}

/**
 * Extra obox capability: Open a brand new window (native Electron BrowserWindow or in-workbench window)
 */
export type OpenWindowTarget = 'native' | 'floating' | 'modal' | 'embedded';

export interface OpenNewWindowOptions {
  id?: string;
  title: string;
  icon?: string;
  target?: OpenWindowTarget;
  width?: number;
  height?: number;
  minWidth?: number;
  minHeight?: number;
  x?: number;
  y?: number;
  resizable?: boolean;
  alwaysOnTop?: boolean;
  modal?: boolean;
  frame?: boolean;
  transparent?: boolean;
  hasShadow?: boolean;
  skipTaskbar?: boolean;
  extensionId?: string;
  appId?: string;
  url?: string;
  html?: string;
}

export interface OboxWindowHandle {
  readonly id: string;
  readonly title: string;
  readonly target: OpenWindowTarget;
  close(): Promise<void>;
  focus(): Promise<void>;
  minimize(): Promise<void>;
  maximize(): Promise<void>;
  setTitle(title: string): Promise<void>;
  setAlwaysOnTop(flag: boolean): Promise<void>;
  postMessage(message: unknown): Promise<boolean>;
  readonly onDidClose: Event<void>;
}

export type NotificationTone = 'info' | 'success' | 'warning' | 'error';

export interface NotificationActionItem {
  id: string;
  label: string;
  primary?: boolean;
}

export interface DesktopNotificationOptions {
  id?: string;
  title?: string;
  subtitle?: string;
  body?: string;
  tone?: NotificationTone;
  icon?: string;
  actions?: NotificationActionItem[];
  customHtml?: string;
  width?: number;
  height?: number;
  durationMs?: number;
  sticky?: boolean;
  source?: string;
}

export interface DesktopNotificationActionEvent {
  id: string;
  actionId: string;
  payload?: unknown;
  source?: string;
}

export interface OboxWindowAPI {
  showInformationMessage<T extends string>(message: string, ...items: T[]): Promise<T | undefined>;
  showWarningMessage<T extends string>(message: string, ...items: T[]): Promise<T | undefined>;
  showErrorMessage<T extends string>(message: string, ...items: T[]): Promise<T | undefined>;
  showNotification(options: DesktopNotificationOptions): Promise<{ ok: boolean; id: string }>;
  closeNotification(id: string): Promise<boolean>;
  readonly onDidNotificationAction: Event<DesktopNotificationActionEvent>;
  setStatusBarMessage(text: string, hideAfterTimeout?: number): DisposableLike;

  showQuickPick<T extends QuickPickItem | string>(
    items: readonly T[],
    options?: QuickPickOptions,
  ): Promise<T | undefined>;
  showInputBox(options?: InputBoxOptions): Promise<string | undefined>;
  withProgress<R>(
    options: ProgressOptions,
    task: (
      progress: Progress<{ message?: string; increment?: number }>,
      token: CancellationToken,
    ) => Promise<R>,
  ): Promise<R>;

  showOpenDialog(options?: OpenDialogOptions): Promise<string[] | undefined>;
  showSaveDialog(options?: SaveDialogOptions): Promise<string | undefined>;

  createStatusBarItem(alignment?: StatusBarAlignment, priority?: number): StatusBarItem;
  createOutputChannel(name: string): OutputChannel;
  createWebviewPanel(
    viewType: string,
    title: string,
    options?: WebviewPanelOptions,
  ): WebviewPanel;

  openWindow(options: OpenNewWindowOptions): Promise<OboxWindowHandle>;
  createWindow(options: OpenNewWindowOptions): Promise<OboxWindowHandle>;
  getOpenWindows(): readonly OboxWindowHandle[];
  closeWindow(windowId: string): Promise<void>;
  getBounds?: () => Promise<{
    x: number;
    y: number;
    width: number;
    height: number;
    workArea: { x: number; y: number; width: number; height: number };
  } | null>;
  setBounds?: (bounds: {
    x?: number;
    y?: number;
    width?: number;
    height?: number;
  }) => Promise<boolean>;
  readonly onDidOpenWindow: Event<OboxWindowHandle>;
  readonly onDidCloseWindow: Event<string>;

  readonly activeColorTheme: ColorTheme;
  readonly onDidChangeActiveColorTheme: Event<ColorTheme>;
  readonly state: WindowState;
  readonly onDidChangeWindowState: Event<WindowState>;
}

export interface InteractiveMessageRequest {
  id: string;
  message: string;
  tone: 'info' | 'warning' | 'error';
  actions: string[];
  resolve: (picked: string | undefined) => void;
}

export interface QuickPickRequest {
  items: Array<QuickPickItem | string>;
  options?: QuickPickOptions;
  resolve: (picked: QuickPickItem | string | undefined) => void;
}

export interface InputBoxRequest {
  options?: InputBoxOptions;
  resolve: (value: string | undefined) => void;
}

export interface ProgressNotificationItem {
  id: string;
  title: string;
  message?: string;
  percent?: number;
  cancellable?: boolean;
  cancel: () => void;
}

export interface DynamicStatusBarRecord {
  id: string;
  alignment: 'left' | 'right';
  priority: number;
  text: string;
  tooltip?: string;
  icon?: string;
  command?: string;
  commandArgs?: unknown[];
  visible: boolean;
}

export interface CustomWindowRecord {
  id: string;
  title: string;
  icon?: string;
  target: OpenWindowTarget;
  appId?: string;
  url?: string;
  html?: string;
  width: number;
  height: number;
  x: number;
  y: number;
  zIndex: number;
  minimized: boolean;
  maximized: boolean;
  alwaysOnTop: boolean;
}
