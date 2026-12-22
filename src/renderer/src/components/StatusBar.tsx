import { AppWindow, Blocks, Globe, Loader2, Palette } from 'lucide-react';
import { Suspense, useEffect, useState } from 'react';
import { useWorkbench } from '../core/ExtensionHost';
import { WorkbenchIcon } from '../core/iconRegistry';
import { SUPPORTED_LOCALES } from '../core/i18n';
import type { SearchIndexStatus, StatusBarContribution } from '../core/types';

export function StatusBar() {
  const {
    oboxApi,
    settings,
    statusBarItems,
    dynamicStatusBarItems,
    extensions,
    registeredSearchProviders,
    activeTheme,
    locale,
    openWindows,
    customWindows,
    registeredApps,
    focusWindow,
    focusCustomWindow,
    runtimeActions,
    electronBridge,
    t,
    rt,
  } = useWorkbench();

  const [bgIndexState, setBgIndexState] = useState<{
    extensionId?: string;
    status: SearchIndexStatus;
  } | null>(null);

  useEffect(() => {
    const provider = registeredSearchProviders.find((p) => Boolean(p.statusCommand));
    if (!provider?.statusCommand) {
      setBgIndexState(null);
      return;
    }
    const statusCmd = provider.statusCommand;
    const extId = provider.extensionId;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const schedule = (delayMs: number) => {
      if (cancelled || document.hidden) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void poll();
      }, delayMs);
    };

    const poll = async () => {
      if (cancelled || document.hidden) return;
      let nextDelay = 8000;
      try {
        const raw = await oboxApi.commands.executeCommand<SearchIndexStatus>(statusCmd);
        if (!cancelled && raw && typeof raw === 'object') {
          const indexing = Boolean(raw.indexing);
          setBgIndexState({
            extensionId: extId,
            status: {
              ready: Boolean(raw.ready),
              indexing,
              buildMode: raw.buildMode,
              indexedCount: Number(raw.indexedCount ?? 0),
              scannedCount: typeof raw.scannedCount === 'number' ? raw.scannedCount : undefined,
              roots: Array.isArray(raw.roots) ? raw.roots.map(String) : [],
              lastDurationMs: Number(raw.lastDurationMs ?? 0),
            },
          });
          nextDelay = indexing ? 1200 : 15000;
        }
      } catch {
        nextDelay = 6000;
      }
      schedule(nextDelay);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
      } else {
        schedule(400);
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    schedule(1200);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (timer) clearTimeout(timer);
    };
  }, [oboxApi, registeredSearchProviders]);

  if (!settings['workbench.statusBar.visible']) {
    return null;
  }

  const enabledCount = extensions.filter((e) => e.installed && e.enabled).length;
  const mergedContributions: StatusBarContribution[] = [
    ...statusBarItems,
    ...dynamicStatusBarItems
      .filter((d) => d.visible)
      .map(
        (d): StatusBarContribution => ({
          id: d.id,
          alignment: d.alignment,
          priority: d.priority,
          icon: d.icon,
          text: d.text,
          tooltip: d.tooltip,
          command: d.command,
          commandArgs: d.commandArgs,
        }),
      ),
  ].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));

  const leftContributions = mergedContributions.filter((item) => item.alignment === 'left');
  const rightContributions = mergedContributions.filter((item) => item.alignment === 'right');
  const currentLocaleInfo = SUPPORTED_LOCALES.find((l) => l.code === locale) ?? SUPPORTED_LOCALES[0];

  const handleContributionClick = (item: StatusBarContribution) => {
    if (item.onClick) {
      item.onClick(runtimeActions);
      return;
    }
    if (item.command) {
      const args = item.commandArgs ?? (item.commandArg !== undefined ? [item.commandArg] : []);
      void oboxApi.commands.executeCommand(item.command, ...args);
    }
  };

  const renderContribution = (item: StatusBarContribution) => {
    if (item.render) {
      const CustomWidget = item.render;
      return (
        <div key={item.id} title={item.tooltip ? rt(item.tooltip) : undefined} className="h-full flex items-center">
          <Suspense fallback={null}>
            <CustomWidget onAction={() => handleContributionClick(item)} />
          </Suspense>
        </div>
      );
    }
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => handleContributionClick(item)}
        title={item.tooltip ? rt(item.tooltip) : undefined}
        className="inline-flex items-center gap-1.5 px-2 h-full hover:bg-[var(--wb-surface-hover)] hover:text-[var(--wb-text)] transition-colors text-[11px] whitespace-nowrap shrink-0 cursor-pointer"
      >
        {item.icon && <WorkbenchIcon name={item.icon} className="w-3 h-3" />}
        <span>{rt(item.text)}</span>
      </button>
    );
  };

  return (
    <footer className="h-7 shrink-0 flex items-center justify-between px-2 bg-[var(--wb-statusbar)] border-t border-[var(--wb-border)] text-[var(--wb-statusbar-text)] select-none text-[11px] z-20">
      <div className="flex items-center h-full gap-0.5 min-w-0 overflow-hidden">
        <button
          type="button"
          onClick={() => runtimeActions.setActiveView('extensions')}
          title={t('status.extensionsTooltip')}
          className="inline-flex items-center gap-1.5 px-2 h-full hover:bg-[var(--wb-surface-hover)] hover:text-[var(--wb-text)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Blocks className="w-3 h-3" />
          <span className="tabular-nums">{t('status.extensionsCount', { count: enabledCount })}</span>
        </button>

        {bgIndexState?.status.indexing && (
          <button
            type="button"
            onClick={() =>
              runtimeActions.openSettingsSection(
                bgIndexState.extensionId ? `ext:${bgIndexState.extensionId}` : 'extensions',
              )
            }
            title={t('settings.index.title')}
            className="inline-flex items-center gap-1.5 px-2 h-full text-amber-400 hover:bg-[var(--wb-surface-hover)] transition-colors whitespace-nowrap shrink-0 cursor-pointer font-mono tabular-nums"
          >
            <Loader2 className="w-3 h-3 animate-spin" />
            <span>
              {t(
                bgIndexState.status.buildMode === 'incremental'
                  ? 'search.indexingIncremental'
                  : bgIndexState.status.buildMode === 'full'
                    ? 'search.indexingFull'
                    : 'search.indexing',
                {
                  count: (
                    bgIndexState.status.scannedCount || bgIndexState.status.indexedCount
                  ).toLocaleString(),
                },
              )}
            </span>
          </button>
        )}

        {leftContributions.map(renderContribution)}

        {(openWindows.length > 0 || customWindows.length > 0) && (
          <div className="flex items-center h-full ml-1 pl-1 border-l border-[var(--wb-border)] gap-0.5 overflow-hidden">
            {openWindows.map((win) => {
              const appMeta = registeredApps.find((a) => a.app.id === win.appId)?.app;
              const name = appMeta ? rt(appMeta.name) : win.appId;
              return (
                <button
                  key={win.instanceId}
                  type="button"
                  onClick={() => focusWindow(win.instanceId)}
                  title={t('status.restoreWindow', { name })}
                  className={`inline-flex items-center gap-1.5 px-2 h-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    win.minimized
                      ? 'text-[var(--wb-text-muted)] hover:bg-[var(--wb-surface-hover)] hover:text-[var(--wb-text)]'
                      : 'text-[var(--wb-text)] bg-[var(--wb-surface)] hover:bg-[var(--wb-surface-hover)]'
                  }`}
                >
                  <AppWindow className="w-3 h-3 text-[var(--wb-accent)]" />
                  <span className="max-w-[110px] truncate">{name}</span>
                </button>
              );
            })}
            {customWindows.map((win) => (
              <button
                key={win.id}
                type="button"
                onClick={() => focusCustomWindow(win.id)}
                title={t('status.restoreWindow', { name: win.title })}
                className={`inline-flex items-center gap-1.5 px-2 h-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  win.minimized
                    ? 'text-[var(--wb-text-muted)] hover:bg-[var(--wb-surface-hover)] hover:text-[var(--wb-text)]'
                    : 'text-[var(--wb-text)] bg-[var(--wb-surface)] hover:bg-[var(--wb-surface-hover)]'
                }`}
              >
                <AppWindow className="w-3 h-3 text-[var(--wb-accent)]" />
                <span className="max-w-[110px] truncate">{win.title}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center h-full gap-0.5 shrink-0">
        {rightContributions.map(renderContribution)}

        <button
          type="button"
          onClick={() => runtimeActions.openSettingsSection('appearance')}
          title={t('status.themeTooltip')}
          className="inline-flex items-center gap-1.5 px-2 h-full hover:bg-[var(--wb-surface-hover)] hover:text-[var(--wb-text)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Palette className="w-3 h-3" />
          <span className="max-w-[130px] truncate">{rt(activeTheme.label)}</span>
        </button>

        <button
          type="button"
          onClick={runtimeActions.cycleLocale}
          title={t('status.localeTooltip')}
          className="inline-flex items-center gap-1.5 px-2 h-full hover:bg-[var(--wb-surface-hover)] hover:text-[var(--wb-text)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Globe className="w-3 h-3" />
          <span>{currentLocaleInfo.shortLabel}</span>
        </button>

        <span className="px-2 text-[var(--wb-text-muted)] whitespace-nowrap hidden md:inline">
          {electronBridge.isElectron ? t('status.electronMode') : t('status.webMode')}
        </span>
      </div>
    </footer>
  );
}
