import { Bug, Globe, Palette, Wrench } from 'lucide-react';
import { useCallback, useMemo, type ReactNode } from 'react';
import type { LauncherActionPayload } from '../../../../preload/index.d';
import type { OboxAPI } from '../../api/types';
import { useWorkbench } from '../ExtensionHost';
import { WorkbenchIcon } from '../iconRegistry';
import { SUPPORTED_LOCALES } from '../i18n';
import type {
  ActivityBarContribution,
  AppContribution,
  CommandContribution,
  LocaleCode,
  LocalizedText,
  ThemeContribution,
  ViewContribution,
  WorkbenchSettings,
} from '../types';
import { getRenderComputeClient } from '../workers/renderComputeClient';

export interface PaletteAction {
  id: string;
  kind: LauncherActionPayload['kind'];
  targetId: string;
  /** Whether executing this action should restore/focus the main obox window if hidden */
  restoreMain: boolean;
  group: string;
  label: string;
  detail?: string;
  icon: ReactNode;
  run: () => void;
}

interface PaletteBuildInput {
  oboxApi: OboxAPI;
  registeredCommands: CommandContribution[];
  registeredApps: Array<{ app: AppContribution }>;
  registeredViews: ViewContribution[];
  activityBarItems: ActivityBarContribution[];
  registeredThemes: ThemeContribution[];
  openApp: (appId: string) => void;
  setActiveView: (viewId: string) => void;
  updateSetting: <K extends keyof WorkbenchSettings>(key: K, value: WorkbenchSettings[K]) => void;
  t: ReturnType<typeof useWorkbench>['t'];
  rt: (text: LocalizedText) => string;
}

function buildCommandActions(input: PaletteBuildInput): PaletteAction[] {
  return input.registeredCommands.map((cmd) => ({
    id: `cmd:${cmd.command}`,
    kind: 'command',
    targetId: cmd.command,
    restoreMain: true,
    group: cmd.category ? input.rt(cmd.category) : 'Command',
    label: input.rt(cmd.title),
    detail: cmd.command,
    icon: (
      <WorkbenchIcon name={cmd.icon ?? 'Terminal'} className="w-4 h-4 text-[var(--wb-accent)]" />
    ),
    run: () => void input.oboxApi.commands.executeCommand(cmd.command),
  }));
}

function buildAppAndViewActions(input: PaletteBuildInput): PaletteAction[] {
  const appActions: PaletteAction[] = input.registeredApps
    .filter((item) => !item.app.hidden)
    .map((item) => ({
      id: `app:${item.app.id}`,
      kind: 'app',
      targetId: item.app.id,
      restoreMain: true,
      group: input.t('palette.group.apps'),
      label: input.rt(item.app.name),
      detail: input.rt(item.app.shortDescription),
      icon: <WorkbenchIcon name={item.app.icon} className="w-4 h-4 text-[var(--wb-accent)]" />,
      run: () => input.openApp(item.app.id),
    }));

  const viewActions: PaletteAction[] = input.registeredViews.map((view) => {
    const navIcon =
      input.activityBarItems.find((a) => a.actionType === 'view' && a.targetId === view.id)?.icon ??
      'LayoutGrid';
    return {
      id: `view:${view.id}`,
      kind: 'view',
      targetId: view.id,
      restoreMain: true,
      group: input.t('palette.group.views'),
      label: input.rt(view.title),
      icon: (
        <WorkbenchIcon name={navIcon} className="w-4 h-4 text-[var(--wb-text-secondary)]" />
      ),
      run: () => input.setActiveView(view.id),
    };
  });

  return [...appActions, ...viewActions];
}

function buildAppearanceAndDebugActions(input: PaletteBuildInput): PaletteAction[] {
  const themeActions: PaletteAction[] = input.registeredThemes.map((theme) => ({
    id: `theme:${theme.id}`,
    kind: 'theme',
    targetId: theme.id,
    restoreMain: false,
    group: input.t('palette.group.themes'),
    label: input.rt(theme.label),
    detail: theme.type === 'dark' ? input.t('common.dark') : input.t('common.light'),
    icon: <Palette className="w-4 h-4 text-[var(--wb-text-secondary)]" />,
    run: () => input.updateSetting('workbench.colorTheme', theme.id),
  }));

  const localeActions: PaletteAction[] = SUPPORTED_LOCALES.map((loc) => ({
    id: `locale:${loc.code}`,
    kind: 'locale',
    targetId: loc.code,
    restoreMain: false,
    group: input.t('palette.group.locales'),
    label: loc.nativeName,
    detail: loc.code,
    icon: <Globe className="w-4 h-4 text-[var(--wb-text-secondary)]" />,
    run: () => input.updateSetting('workbench.locale', loc.code),
  }));

  const debugActions: PaletteAction[] = [
    {
      id: 'cmd:obox.debug.openPanel',
      kind: 'command',
      targetId: 'obox.debug.openPanel',
      restoreMain: true,
      group: 'Debug',
      label: 'Extension Debugger / 扩展调试器',
      detail: 'obox.debug.openPanel (Ctrl+Shift+D)',
      icon: <Bug className="w-4 h-4 text-[var(--wb-accent)]" />,
      run: () => void input.oboxApi.commands.executeCommand('obox.debug.openPanel'),
    },
    {
      id: 'cmd:obox.debug.toggleDevTools',
      kind: 'command',
      targetId: 'obox.debug.toggleDevTools',
      restoreMain: true,
      group: 'Debug',
      label: 'Toggle Developer Tools / 切换开发者工具',
      detail: 'obox.debug.toggleDevTools',
      icon: <Wrench className="w-4 h-4 text-[var(--wb-text-secondary)]" />,
      run: () => void input.oboxApi.commands.executeCommand('obox.debug.toggleDevTools'),
    },
  ];

  return [...themeActions, ...localeActions, ...debugActions];
}

/**
 * Shared command action registry powering BOTH:
 * - In-app `Ctrl+K` CommandPalette
 * - Post-close input-only QuickLauncherBar (Electron `#launcher` window & Web preview)
 */
export function usePaletteActions() {
  const wb = useWorkbench();
  const { oboxApi, openApp, setActiveView, updateSetting } = wb;

  const executePayload = useCallback(
    (payload: LauncherActionPayload) => {
      switch (payload.kind) {
        case 'command':
          void oboxApi.commands.executeCommand(payload.targetId);
          break;
        case 'app':
          openApp(payload.targetId);
          break;
        case 'view':
          setActiveView(payload.targetId);
          break;
        case 'theme':
          updateSetting('workbench.colorTheme', payload.targetId);
          break;
        case 'locale':
          updateSetting('workbench.locale', payload.targetId as LocaleCode);
          break;
      }
    },
    [oboxApi, openApp, setActiveView, updateSetting],
  );

  const actions = useMemo<PaletteAction[]>(() => {
    const input: PaletteBuildInput = {
      oboxApi: wb.oboxApi,
      registeredCommands: wb.registeredCommands,
      registeredApps: wb.registeredApps,
      registeredViews: wb.registeredViews,
      activityBarItems: wb.activityBarItems,
      registeredThemes: wb.registeredThemes,
      openApp: wb.openApp,
      setActiveView: wb.setActiveView,
      updateSetting: wb.updateSetting,
      t: wb.t,
      rt: wb.rt,
    };
    return [
      ...buildCommandActions(input),
      ...buildAppAndViewActions(input),
      ...buildAppearanceAndDebugActions(input),
    ];
  }, [
    wb.activityBarItems,
    wb.oboxApi,
    wb.openApp,
    wb.registeredApps,
    wb.registeredCommands,
    wb.registeredThemes,
    wb.registeredViews,
    wb.rt,
    wb.setActiveView,
    wb.t,
    wb.updateSetting,
  ]);

  const filterActions = useCallback(
    (query: string) => {
      const q = query.trim().toLowerCase();
      if (!q) return actions;
      return actions.filter(
        (a) =>
          a.label.toLowerCase().includes(q) ||
          a.group.toLowerCase().includes(q) ||
          (a.detail && a.detail.toLowerCase().includes(q)),
      );
    },
    [actions],
  );

  const searchActionsAsync = useCallback(
    async (query: string, limit = 80): Promise<PaletteAction[]> => {
      const q = query.trim();
      if (!q) return actions.slice(0, limit);
      try {
        const candidates = actions.map((a) => ({
          id: a.id,
          label: a.label,
          group: a.group,
          detail: a.detail,
        }));
        const res = await getRenderComputeClient().fuzzySearch(q, candidates, limit);
        const byId = new Map(actions.map((a) => [a.id, a]));
        return res.matches
          .map((m) => byId.get(m.id))
          .filter((item): item is PaletteAction => item !== undefined);
      } catch {
        return filterActions(q).slice(0, limit);
      }
    },
    [actions, filterActions],
  );

  return { actions, filterActions, searchActionsAsync, executePayload };
}
