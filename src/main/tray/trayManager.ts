import type { ElectronModule, ElectronNativeImage, ElectronTray } from '../types';
import {
  createTrayMenuWindowManager,
  type TrayMenuItemPayload,
  type TrayMenuResolvedThemePayload,
  type TrayMenuStatePayload,
} from './trayMenuWindow';

export type { TrayMenuItemPayload, TrayMenuResolvedThemePayload, TrayMenuStatePayload };

function getBuiltInLabels(locale: string) {
  if (locale === 'en-US') {
    return {
      openMain: 'Open obox Workbench',
      quickLauncher: 'Quick Search Bar',
      quit: 'Quit obox',
    };
  }
  if (locale === 'ja-JP') {
    return {
      openMain: 'obox メインウィンドウを開く',
      quickLauncher: 'クイック検索バー',
      quit: 'obox を終了',
    };
  }
  return {
    openMain: '打开 obox 主窗口',
    quickLauncher: '独立快捷搜索框',
    quit: '退出 obox',
  };
}

export function createTrayManager(deps: {
  app: ElectronModule['app'];
  BrowserWindow: ElectronModule['BrowserWindow'];
  screen: ElectronModule['screen'];
  Tray: ElectronModule['Tray'];
  Menu: ElectronModule['Menu'];
  preloadPath: string;
  rendererHtmlPath: string;
  trayIcon: ElectronNativeImage | string | null;
  appIcon?: ElectronNativeImage | string | null;
  quickLauncherEnabled?: boolean;
  onOpenMainWindow: () => void;
  onShowLauncher: () => void;
  onQuitApp: () => void;
  onInvokeCommand: (payload: {
    id: string;
    command: string;
    args?: unknown[];
    extensionId?: string;
  }) => void;
  onMemoryReclaimHint?: () => void;
}) {
  let tray: ElectronTray | null = null;
  let quickLauncherEnabled = deps.quickLauncherEnabled ?? true;
  let locale = 'zh-CN';
  let themeId = 'obsidian-slate';
  let resolvedTheme: TrayMenuResolvedThemePayload | undefined;
  let fontSize: number | undefined;
  let fontFamily: string | undefined;
  let extensionItems: TrayMenuItemPayload[] = [];

  const menuWindow = createTrayMenuWindowManager({
    app: deps.app,
    BrowserWindow: deps.BrowserWindow,
    screen: deps.screen,
    preloadPath: deps.preloadPath,
    rendererHtmlPath: deps.rendererHtmlPath,
    appIcon: deps.appIcon,
    onMemoryReclaimHint: deps.onMemoryReclaimHint,
  });

  const buildMenuPayload = (): TrayMenuStatePayload => {
    const labels = getBuiltInLabels(locale);
    const items: TrayMenuItemPayload[] = [
      {
        id: 'obox.tray.openMain',
        label: labels.openMain,
        icon: 'app-window',
        builtInAction: 'open-main',
      },
    ];

    if (quickLauncherEnabled) {
      items.push({
        id: 'obox.tray.quickLauncher',
        label: labels.quickLauncher,
        icon: 'terminal',
        shortcut: 'Alt+Space',
        builtInAction: 'show-launcher',
      });
    }

    const sortedExtItems = [...extensionItems].sort(
      (a, b) => (a.order ?? 50) - (b.order ?? 50),
    );
    sortedExtItems.forEach((item, idx) => {
      items.push({
        ...item,
        separatorBefore: idx === 0 ? true : Boolean(item.separatorBefore),
      });
    });

    items.push({
      id: 'obox.tray.quit',
      label: labels.quit,
      icon: 'power',
      danger: true,
      separatorBefore: true,
      builtInAction: 'quit',
    });

    return { items, locale, themeId, resolvedTheme, fontSize, fontFamily };
  };

  const syncMenuState = () => {
    menuWindow.updateState(buildMenuPayload());
  };

  const resolvePopupAnchor = (): { x: number; y: number } => {
    const cursor = deps.screen.getCursorScreenPoint?.();
    if (cursor && Number.isFinite(cursor.x) && Number.isFinite(cursor.y)) {
      return cursor;
    }
    const bounds = tray?.getBounds?.();
    if (bounds && (bounds.width > 0 || bounds.height > 0)) {
      return {
        x: Math.round(bounds.x + bounds.width / 2),
        y: Math.round(bounds.y + bounds.height / 2),
      };
    }
    const work = deps.screen.getPrimaryDisplay().workArea;
    return {
      x: work.x + work.width - 24,
      y: work.y + work.height - 24,
    };
  };

  const init = () => {
    if (tray || !deps.trayIcon) return;

    tray = new deps.Tray(deps.trayIcon);
    tray.setToolTip('obox — Modular Desktop Toolbox');
    // Note: Do NOT bind a native OS contextMenu via setContextMenu(),
    // so right-click opens our custom-drawn `#tray-menu` popup window cleanly.
    tray.on('right-click', () => {
      const anchor = resolvePopupAnchor();
      void menuWindow.toggleAt(anchor, buildMenuPayload());
    });
    tray.on('click', () => {
      menuWindow.hide();
      deps.onOpenMainWindow();
    });
    tray.on('double-click', () => {
      menuWindow.hide();
      deps.onOpenMainWindow();
    });
  };

  const setQuickLauncherEnabled = (enabled: boolean) => {
    quickLauncherEnabled = enabled;
    syncMenuState();
  };

  const setExtensionItems = (items: TrayMenuItemPayload[]) => {
    extensionItems = Array.isArray(items) ? items.filter((item) => Boolean(item && item.id)) : [];
    syncMenuState();
  };

  const setAppearance = (opts: {
    locale?: string;
    themeId?: string;
    resolvedTheme?: TrayMenuResolvedThemePayload;
    fontSize?: number;
    fontFamily?: string;
  }) => {
    if (opts.locale) locale = opts.locale;
    if (opts.themeId) themeId = opts.themeId;
    if (opts.resolvedTheme && typeof opts.resolvedTheme === 'object') {
      resolvedTheme = opts.resolvedTheme;
    }
    if (typeof opts.fontSize === 'number' && Number.isFinite(opts.fontSize)) {
      fontSize = opts.fontSize;
    }
    if (typeof opts.fontFamily === 'string' && opts.fontFamily) {
      fontFamily = opts.fontFamily;
    }
    syncMenuState();
  };

  const triggerItem = (itemId: string): boolean => {
    menuWindow.hide();
    const payload = buildMenuPayload();
    const found = payload.items.find((item) => item.id === itemId);
    if (!found) {
      for (const item of payload.items) {
        if (Array.isArray(item.actions)) {
          const sub = item.actions.find((a) => a.id === itemId);
          if (sub && sub.command) {
            deps.onInvokeCommand({
              id: sub.id,
              command: sub.command,
              args: sub.args,
              extensionId: item.extensionId,
            });
            return true;
          }
        }
      }
      return false;
    }
    if (found.builtInAction === 'open-main') {
      deps.onOpenMainWindow();
      return true;
    }
    if (found.builtInAction === 'show-launcher') {
      deps.onShowLauncher();
      return true;
    }
    if (found.builtInAction === 'quit') {
      deps.onQuitApp();
      return true;
    }
    if (found.command) {
      deps.onInvokeCommand({
        id: found.id,
        command: found.command,
        args: found.args,
        extensionId: found.extensionId,
      });
      return true;
    }
    return false;
  };

  const destroy = () => {
    menuWindow.destroy();
    if (tray) {
      tray.destroy();
      tray = null;
    }
  };

  return {
    init,
    setQuickLauncherEnabled,
    setExtensionItems,
    setAppearance,
    triggerItem,
    getMenuState: () => buildMenuPayload(),
    resizeMenu: (w: number, h: number) => menuWindow.resize(w, h),
    hideMenu: () => menuWindow.hide(),
    getMenuWindow: () => menuWindow.getWindow(),
    destroy,
  };
}
