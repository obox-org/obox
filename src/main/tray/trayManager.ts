import type { ElectronModule, ElectronNativeImage, ElectronTray } from '../types';

export function createTrayManager(deps: {
  Tray: ElectronModule['Tray'];
  Menu: ElectronModule['Menu'];
  trayIcon: ElectronNativeImage | string | null;
  quickLauncherEnabled?: boolean;
  onOpenMainWindow: () => void;
  onShowLauncher: () => void;
  onQuitApp: () => void;
}) {
  let tray: ElectronTray | null = null;
  let quickLauncherEnabled = deps.quickLauncherEnabled ?? true;

  const updateMenu = () => {
    if (!tray) return;
    const template: Array<Record<string, unknown>> = [
      {
        label: '打开 obox 主窗口',
        click: () => deps.onOpenMainWindow(),
      },
    ];
    if (quickLauncherEnabled) {
      template.push({
        label: '独立快捷搜索框',
        click: () => deps.onShowLauncher(),
      });
    }
    template.push(
      { type: 'separator' },
      {
        label: '退出 obox',
        click: () => deps.onQuitApp(),
      },
    );
    tray.setContextMenu(deps.Menu.buildFromTemplate(template));
  };

  const init = () => {
    if (tray || !deps.trayIcon) return;

    tray = new deps.Tray(deps.trayIcon);
    tray.setToolTip('obox — Modular Desktop Toolbox');
    updateMenu();

    tray.on('click', () => {
      deps.onOpenMainWindow();
    });
    tray.on('double-click', () => {
      deps.onOpenMainWindow();
    });
  };

  const setQuickLauncherEnabled = (enabled: boolean) => {
    quickLauncherEnabled = enabled;
    updateMenu();
  };

  const destroy = () => {
    if (tray) {
      tray.destroy();
      tray = null;
    }
  };

  return { init, setQuickLauncherEnabled, destroy };
}
