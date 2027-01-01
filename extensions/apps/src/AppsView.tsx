import {
  AppWindow,
  ArrowLeft,
  BookOpen,
  Download,
  ExternalLink,
  PackagePlus,
  PanelRight,
  PictureInPicture2,
  Pin,
  PinOff,
  RefreshCw,
  RotateCw,
  Search,
  Store,
} from 'lucide-react';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ExtensionContextProvider,
  MarkdownView,
  SandboxMicroApp,
  useWorkbench,
  VirtualList,
  WorkbenchIcon,
  type MarketplaceExtensionItem,
  type RegisteredAppItem,
} from '@obox/api';

const CATEGORIES = ['all', 'developer', 'utilities', 'productivity', 'custom'] as const;

function compareSemver(a: string, b: string): number {
  const pa = String(a || '0.0.0').replace(/^v/i, '').split(/[.+-]/).slice(0, 3).map((x) => Number(x) || 0);
  const pb = String(b || '0.0.0').replace(/^v/i, '').split(/[.+-]/).slice(0, 3).map((x) => Number(x) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  }
  return 0;
}

function AppCard({
  item,
  pinned,
  onTogglePin,
  onOpen,
  onInspectDetail,
}: {
  item: RegisteredAppItem;
  pinned: boolean;
  onTogglePin: () => void;
  onOpen: (mode?: 'window' | 'modal' | 'embedded') => void;
  onInspectDetail: () => void;
}) {
  const { t, rt } = useWorkbench();
  const { app, extensionName } = item;

  return (
    <div className="group rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] hover:border-[var(--wb-border-strong)] transition-colors p-4 flex flex-col justify-between gap-4">
      <div className="flex items-start justify-between gap-3">
        <button
          type="button"
          onClick={() => onOpen()}
          className="flex items-start gap-3 text-left min-w-0 flex-1 cursor-pointer"
        >
          <div className="w-10 h-10 rounded-lg bg-[var(--wb-surface-elevated)] border border-[var(--wb-border)] flex items-center justify-center text-[var(--wb-accent)] shrink-0">
            <WorkbenchIcon name={app.icon} className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-[var(--wb-text)] group-hover:text-[var(--wb-accent)] transition-colors truncate">
              {rt(app.name)}
            </h3>
            <p className="text-xs text-[var(--wb-text-secondary)] mt-1 line-clamp-2 leading-relaxed">
              {rt(app.shortDescription)}
            </p>
          </div>
        </button>

        <obox-button
          variant={pinned ? 'secondary' : 'text'}
          size="xs"
          onClick={onTogglePin}
          title={t(pinned ? 'apps.unpinApp' : 'apps.pinApp')}
          aria-label={t(pinned ? 'apps.unpinApp' : 'apps.pinApp')}
        >
          {pinned ? (
            <PinOff className="w-3.5 h-3.5 text-[var(--wb-accent)]" />
          ) : (
            <Pin className="w-3.5 h-3.5" />
          )}
        </obox-button>
      </div>

      <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--wb-border)]">
        <span className="text-[11px] text-[var(--wb-text-muted)] truncate">
          {rt(extensionName)} · {t(`apps.category.${app.category}`)}
        </span>

        <div className="flex items-center gap-0.5 shrink-0">
          <obox-button
            variant="text"
            size="xs"
            onClick={onInspectDetail}
            title={t('apps.detail.viewBtn')}
            aria-label={t('apps.detail.viewBtn')}
          >
            <BookOpen className="w-3.5 h-3.5" />
          </obox-button>
          <obox-button
            variant="text"
            size="xs"
            onClick={() => onOpen('window')}
            title={t('apps.openWindow')}
            aria-label={t('apps.openWindow')}
          >
            <AppWindow className="w-3.5 h-3.5" />
          </obox-button>
          <obox-button
            variant="text"
            size="xs"
            onClick={() => onOpen('modal')}
            title={t('apps.openModal')}
            aria-label={t('apps.openModal')}
          >
            <PictureInPicture2 className="w-3.5 h-3.5" />
          </obox-button>
          <obox-button
            variant="text"
            size="xs"
            onClick={() => onOpen('embedded')}
            title={t('apps.openEmbedded')}
            aria-label={t('apps.openEmbedded')}
          >
            <PanelRight className="w-3.5 h-3.5" />
          </obox-button>
        </div>
      </div>
    </div>
  );
}

function MarketplaceCard({
  item,
  installedVersion,
  installing,
  onInspectDetail,
  onInstall,
}: {
  item: MarketplaceExtensionItem;
  installedVersion?: string;
  installing: boolean;
  onInspectDetail: () => void;
  onInstall: () => void;
}) {
  const { t, rt } = useWorkbench();
  const hasUpdate = Boolean(installedVersion && compareSemver(item.version, installedVersion) > 0);
  const isInstalled = Boolean(installedVersion);

  return (
    <div className="group rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] hover:border-[var(--wb-border-strong)] transition-colors p-4 flex flex-col justify-between gap-4">
      <button
        type="button"
        onClick={onInspectDetail}
        className="flex items-start gap-3 text-left min-w-0 cursor-pointer"
      >
        <div className="w-10 h-10 rounded-lg bg-[var(--wb-surface-elevated)] border border-[var(--wb-border)] flex items-center justify-center text-[var(--wb-accent)] shrink-0">
          <WorkbenchIcon name={item.icon || 'Package'} className="w-5 h-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--wb-text)] group-hover:text-[var(--wb-accent)] transition-colors truncate">
              {rt(item.name)}
            </h3>
            <span className="font-mono text-[11px] text-[var(--wb-text-muted)] shrink-0">
              v{item.version}
            </span>
          </div>
          <p className="text-xs text-[var(--wb-text-secondary)] mt-1 line-clamp-2 leading-relaxed">
            {rt(item.description)}
          </p>
        </div>
      </button>

      <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--wb-border)]">
        <div className="min-w-0 flex items-center gap-1.5 text-[11px] text-[var(--wb-text-muted)] truncate">
          <span className="truncate">{item.author}</span>
          {item.category && (
            <>
              <span>·</span>
              <span className="truncate">{t(`apps.category.${item.category}`)}</span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <obox-button
            variant="text"
            size="xs"
            onClick={onInspectDetail}
            title={t('apps.detail.viewBtn')}
          >
            <BookOpen className="w-3.5 h-3.5" />
          </obox-button>
          <obox-button
            variant={hasUpdate || !isInstalled ? 'primary' : 'secondary'}
            size="xs"
            loading={installing}
            disabled={installing}
            onClick={onInstall}
          >
            {!installing && <Download className="w-3 h-3" />}
            {installing
              ? t('apps.market.installing')
              : hasUpdate
                ? t('apps.market.update')
                : isInstalled
                  ? t('apps.market.reinstall')
                  : t('apps.market.install')}
          </obox-button>
        </div>
      </div>
    </div>
  );
}

type DetailTarget =
  | { kind: 'installed'; item: RegisteredAppItem }
  | { kind: 'marketplace'; item: MarketplaceExtensionItem };

export default function AppsView() {
  const {
    registeredApps,
    registeredMarketplaceProviders,
    extensions,
    embeddedAppId,
    setEmbeddedAppId,
    pinnedAppIds,
    togglePinApp,
    openApp,
    openWindows,
    setActiveView,
    installOixFile,
    pickAndInstallOixFile,
    restartRequiredExtIds,
    restartApp,
    electronBridge,
    oboxApi,
    notify,
    locale,
    activeTheme,
    getExtensionContext,
    t,
    rt,
  } = useWorkbench();

  const [viewMode, setViewMode] = useState<'installed' | 'marketplace'>('installed');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('all');
  const [detailTarget, setDetailTarget] = useState<DetailTarget | null>(null);
  const [readmeLoading, setReadmeLoading] = useState(false);
  const [readmeContent, setReadmeContent] = useState('');
  const [readmeError, setReadmeError] = useState('');

  // Marketplace state
  const [selectedProviderId, setSelectedProviderId] = useState<string>('');
  const [marketQuery, setMarketQuery] = useState('');
  const [marketCategory, setMarketCategory] = useState<(typeof CATEGORIES)[number]>('all');
  const [marketItems, setMarketItems] = useState<MarketplaceExtensionItem[]>([]);
  const [marketLoading, setMarketLoading] = useState(false);
  const [marketError, setMarketError] = useState('');
  const [installingId, setInstallingId] = useState<string | null>(null);

  const oixInputRef = useRef<HTMLInputElement | null>(null);

  const activeProviderId = useMemo(() => {
    if (
      selectedProviderId &&
      registeredMarketplaceProviders.some((p) => p.id === selectedProviderId)
    ) {
      return selectedProviderId;
    }
    return registeredMarketplaceProviders[0]?.id ?? '';
  }, [registeredMarketplaceProviders, selectedProviderId]);

  const installedVersionMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const rec of extensions) {
      if (rec.installed) {
        map.set(rec.manifest.id, rec.manifest.version);
      }
    }
    return map;
  }, [extensions]);

  const loadMarketplaceItems = useCallback(
    async (providerId: string, searchText: string, cat: string) => {
      if (!providerId) {
        setMarketItems([]);
        setMarketError('');
        return;
      }
      setMarketLoading(true);
      setMarketError('');
      try {
        const res = await oboxApi.marketplace.listExtensions(providerId, {
          search: searchText,
          category: cat,
        });
        if (!res.ok) {
          setMarketItems([]);
          setMarketError(res.error || t('apps.market.loadFailed'));
        } else {
          setMarketItems(res.items);
        }
      } catch (err) {
        setMarketItems([]);
        setMarketError(err instanceof Error ? err.message : String(err));
      } finally {
        setMarketLoading(false);
      }
    },
    [oboxApi, t],
  );

  useEffect(() => {
    if (viewMode !== 'marketplace' || !activeProviderId) return;
    const timer = setTimeout(() => {
      void loadMarketplaceItems(activeProviderId, marketQuery, marketCategory);
    }, 150);
    return () => clearTimeout(timer);
  }, [activeProviderId, loadMarketplaceItems, marketCategory, marketQuery, viewMode]);

  useEffect(() => {
    if (!detailTarget) {
      setReadmeContent('');
      setReadmeError('');
      setReadmeLoading(false);
      return;
    }
    let cancelled = false;
    setReadmeLoading(true);
    setReadmeContent('');
    setReadmeError('');

    const load = async () => {
      try {
        if (detailTarget.kind === 'installed') {
          const extRec = extensions.find((e) => e.manifest.id === detailTarget.item.extensionId);
          const res = await oboxApi.extensions.readReadme({
            extensionId: detailTarget.item.extensionId,
            folderName: extRec?.manifest.folderName,
          });
          if (!cancelled) {
            if (res.ok && res.found) {
              setReadmeContent(res.content);
            } else if (!res.ok && res.error) {
              setReadmeError(res.error);
            }
          }
        } else {
          const res = await oboxApi.marketplace.getReadme(
            detailTarget.item,
            detailTarget.item.providerId || activeProviderId,
          );
          if (!cancelled) {
            if (res.ok) {
              setReadmeContent(res.content);
            } else if (res.error) {
              setReadmeError(res.error);
            }
          }
        }
      } catch (err) {
        if (!cancelled) {
          setReadmeError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (!cancelled) setReadmeLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [activeProviderId, detailTarget, extensions, oboxApi]);

  const handleInstallMarketplaceItem = async (item: MarketplaceExtensionItem) => {
    if (installingId) return;
    setInstallingId(item.id);
    try {
      const res = await oboxApi.marketplace.installExtension(
        item,
        item.providerId || activeProviderId,
      );
      if (!res.ok) {
        notify(res.error || t('apps.market.installFailed'), 'error');
      } else if (res.requiresRestart) {
        notify(
          t('ext.oix.installedRestartRequired', { name: res.extensionId || rt(item.name) }),
          'warning',
        );
      } else {
        notify(
          t('ext.oix.installedSuccess', { name: res.extensionId || rt(item.name) }),
          'success',
        );
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setInstallingId(null);
    }
  };

  const handleInstallFromOixClick = async () => {
    if (electronBridge.isElectron) {
      await pickAndInstallOixFile();
    } else {
      oixInputRef.current?.click();
    }
  };

  const embeddedEntry = useMemo(
    () => (embeddedAppId ? registeredApps.find((item) => item.app.id === embeddedAppId) : null),
    [embeddedAppId, registeredApps],
  );

  const visibleApps = useMemo(
    () => registeredApps.filter((item) => !item.app.hidden),
    [registeredApps],
  );

  const filteredApps = useMemo(() => {
    const q = query.trim().toLowerCase();
    return visibleApps.filter((item) => {
      if (category !== 'all') {
        if (category === 'custom') {
          if (
            item.app.category === 'developer' ||
            item.app.category === 'utilities' ||
            item.app.category === 'productivity'
          ) {
            return false;
          }
        } else if (item.app.category !== category) {
          return false;
        }
      }
      if (!q) return true;
      return (
        rt(item.app.name).toLowerCase().includes(q) ||
        rt(item.app.shortDescription).toLowerCase().includes(q) ||
        rt(item.extensionName).toLowerCase().includes(q)
      );
    });
  }, [category, query, rt, visibleApps]);

  const filteredMarketItems = useMemo(() => {
    const q = marketQuery.trim().toLowerCase();
    return marketItems.filter((item) => {
      if (marketCategory !== 'all' && item.category) {
        if (marketCategory === 'custom') {
          if (
            item.category === 'developer' ||
            item.category === 'utilities' ||
            item.category === 'productivity'
          ) {
            return false;
          }
        } else if (item.category !== marketCategory) {
          return false;
        }
      }
      if (!q) return true;
      return (
        rt(item.name).toLowerCase().includes(q) ||
        rt(item.description).toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q) ||
        item.author.toLowerCase().includes(q) ||
        (item.tags ?? []).some((tag) => tag.toLowerCase().includes(q))
      );
    });
  }, [marketCategory, marketItems, marketQuery, rt]);

  const pinnedItems = useMemo(
    () => filteredApps.filter((item) => pinnedAppIds.includes(item.app.id)),
    [filteredApps, pinnedAppIds],
  );

  const gridHostRef = useRef<HTMLDivElement | null>(null);
  const [gridColumns, setGridColumns] = useState(3);

  useEffect(() => {
    const el = gridHostRef.current;
    if (!el) return;
    const updateCols = () => {
      const w = el.clientWidth;
      setGridColumns(w >= 1024 ? 3 : w >= 640 ? 2 : 1);
    };
    updateCols();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateCols);
    observer.observe(el);
    return () => observer.disconnect();
  }, [embeddedEntry, detailTarget, viewMode]);

  const virtualRows = useMemo(() => {
    const rows: RegisteredAppItem[][] = [];
    for (let i = 0; i < filteredApps.length; i += gridColumns) {
      rows.push(filteredApps.slice(i, i + gridColumns));
    }
    return rows;
  }, [filteredApps, gridColumns]);

  if (embeddedEntry) {
    const { app, extensionId } = embeddedEntry;
    const EmbeddedComp = app.component;
    const extContext = getExtensionContext(extensionId);
    return (
      <div className="flex flex-col h-full bg-[var(--wb-bg)]">
        <div className="h-11 shrink-0 px-4 flex items-center justify-between gap-3 border-b border-[var(--wb-border)] bg-[var(--wb-surface)]">
          <div className="flex items-center gap-3 min-w-0">
            <obox-button
              variant="ghost"
              size="sm"
              onClick={() => setEmbeddedAppId(null)}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {t('apps.backToHub')}
            </obox-button>
            <obox-divider orientation="vertical" />
            <WorkbenchIcon name={app.icon} className="w-4 h-4 text-[var(--wb-accent)] shrink-0" />
            <span className="text-sm font-semibold text-[var(--wb-text)] truncate">{rt(app.name)}</span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <obox-button
              variant="secondary"
              size="sm"
              onClick={() => {
                setEmbeddedAppId(null);
                openApp(app.id, 'window');
              }}
            >
              <AppWindow className="w-3.5 h-3.5" />
              {t('apps.popoutWindow')}
            </obox-button>
            <obox-button
              variant="secondary"
              size="sm"
              onClick={() => {
                setEmbeddedAppId(null);
                openApp(app.id, 'modal');
              }}
            >
              <PictureInPicture2 className="w-3.5 h-3.5" />
              {t('apps.switchModal')}
            </obox-button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-hidden">
          {EmbeddedComp ? (
            <ExtensionContextProvider value={extContext}>
              <Suspense
                fallback={
                  <div className="h-full flex items-center justify-center">
                    <obox-spin tip="Loading..." />
                  </div>
                }
              >
                <EmbeddedComp
                  appId={app.id}
                  instanceId={`embedded-${app.id}`}
                  mode="embedded"
                  locale={locale}
                  themeType={activeTheme.type}
                  context={extContext ?? undefined}
                  close={() => setEmbeddedAppId(null)}
                  switchMode={(next) => {
                    if (next !== 'embedded') {
                      setEmbeddedAppId(null);
                      openApp(app.id, next);
                    }
                  }}
                />
              </Suspense>
            </ExtensionContextProvider>
          ) : (
            <SandboxMicroApp app={app} theme={activeTheme} locale={locale} />
          )}
        </div>
      </div>
    );
  }

  // App Detail Page (renders README.md for both Installed Apps and Marketplace Extensions)
  if (detailTarget) {
    const isInstalledDetail = detailTarget.kind === 'installed';
    const extRecord = isInstalledDetail
      ? extensions.find((e) => e.manifest.id === detailTarget.item.extensionId)
      : extensions.find((e) => e.manifest.id === detailTarget.item.id);
    const title = isInstalledDetail
      ? rt(detailTarget.item.app.name)
      : rt(detailTarget.item.name);
    const subtitle = isInstalledDetail
      ? rt(detailTarget.item.app.shortDescription)
      : rt(detailTarget.item.description);
    const iconName = isInstalledDetail
      ? detailTarget.item.app.icon
      : detailTarget.item.icon || 'Package';
    const version = isInstalledDetail
      ? extRecord?.manifest.version ?? '1.0.0'
      : detailTarget.item.version;
    const author = isInstalledDetail
      ? extRecord?.manifest.author ?? ''
      : detailTarget.item.author;
    const extId = isInstalledDetail ? detailTarget.item.extensionId : detailTarget.item.id;
    const runtime = isInstalledDetail
      ? extRecord?.manifest.runtime ?? 'js'
      : detailTarget.item.runtime ?? 'js';
    const categoryKey = isInstalledDetail
      ? detailTarget.item.app.category
      : detailTarget.item.category ?? 'custom';
    const homepageUrl = !isInstalledDetail
      ? detailTarget.item.homepage || detailTarget.item.repository
      : undefined;
    const installedVer = installedVersionMap.get(extId);
    const hasUpdate = Boolean(
      !isInstalledDetail && installedVer && compareSemver(detailTarget.item.version, installedVer) > 0,
    );
    const matchingRegisteredApp = !isInstalledDetail
      ? registeredApps.find((entry) => entry.extensionId === detailTarget.item.id && !entry.app.hidden)
      : detailTarget.item;

    return (
      <div className="h-full overflow-auto bg-[var(--wb-bg)]">
        <div className="max-w-4xl mx-auto px-6 py-6 flex flex-col gap-5">
          <div className="flex items-center justify-between gap-3">
            <obox-button
              variant="ghost"
              size="sm"
              onClick={() => setDetailTarget(null)}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {t('apps.backToHub')}
            </obox-button>

            {homepageUrl && /^https?:\/\//i.test(homepageUrl) && (
              <obox-button
                variant="secondary"
                size="xs"
                onClick={() => void oboxApi.env.openExternal(homepageUrl)}
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {t('apps.detail.openHomepage')}
              </obox-button>
            )}
          </div>

          {restartRequiredExtIds.length > 0 && (
            <obox-alert tone="warning">
              <span>{t('ext.restartBanner', { count: restartRequiredExtIds.length })}</span>
              <obox-button
                slot="actions"
                variant="primary"
                size="sm"
                onClick={() => void restartApp()}
              >
                <RotateCw className="w-3.5 h-3.5" />
                {t('ext.restartApp')}
              </obox-button>
            </obox-alert>
          )}

          <obox-card padding="lg">
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
              <div className="flex items-start gap-4 min-w-0">
                <div className="w-14 h-14 rounded-xl bg-[var(--wb-surface-elevated)] border border-[var(--wb-border)] flex items-center justify-center text-[var(--wb-accent)] shrink-0">
                  <WorkbenchIcon name={iconName} className="w-7 h-7" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h1 className="text-lg font-semibold text-[var(--wb-text)] m-0">{title}</h1>
                    <obox-tag tone="neutral">v{version}</obox-tag>
                    <obox-tag tone="accent">{t(`apps.category.${categoryKey}`)}</obox-tag>
                    {installedVer && !isInstalledDetail && (
                      <obox-tag tone={hasUpdate ? 'warning' : 'success'}>
                        {hasUpdate
                          ? t('apps.market.updateAvailable', { version: installedVer })
                          : t('apps.market.installedBadge')}
                      </obox-tag>
                    )}
                  </div>
                  <div className="text-xs font-mono text-[var(--wb-text-muted)] mt-1 flex items-center gap-2 flex-wrap">
                    <span>{extId}</span>
                    {author && (
                      <>
                        <span>·</span>
                        <span>author: {author}</span>
                      </>
                    )}
                    <span>·</span>
                    <span>
                      {runtime === 'rust'
                        ? t('ext.runtime.rust')
                        : runtime === 'python'
                          ? t('ext.runtime.python')
                          : t('ext.runtime.js')}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--wb-text-secondary)] mt-2.5 leading-relaxed m-0">
                    {subtitle}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap shrink-0">
                {!isInstalledDetail && (
                  <obox-button
                    variant={hasUpdate || !installedVer ? 'primary' : 'secondary'}
                    size="sm"
                    loading={installingId === detailTarget.item.id}
                    disabled={installingId !== null}
                    onClick={() => void handleInstallMarketplaceItem(detailTarget.item)}
                  >
                    {installingId !== detailTarget.item.id && <Download className="w-3.5 h-3.5" />}
                    {installingId === detailTarget.item.id
                      ? t('apps.market.installing')
                      : hasUpdate
                        ? t('apps.market.update')
                        : installedVer
                          ? t('apps.market.reinstall')
                          : t('apps.market.install')}
                  </obox-button>
                )}

                {matchingRegisteredApp && (
                  <>
                    <obox-button
                      variant={isInstalledDetail ? 'primary' : 'secondary'}
                      size="sm"
                      onClick={() => openApp(matchingRegisteredApp.app.id)}
                    >
                      {t('apps.launchDefault')}
                    </obox-button>
                    <obox-button
                      variant="secondary"
                      size="sm"
                      onClick={() => openApp(matchingRegisteredApp.app.id, 'window')}
                      title={t('apps.openWindow')}
                    >
                      <AppWindow className="w-3.5 h-3.5" />
                    </obox-button>
                    <obox-button
                      variant="secondary"
                      size="sm"
                      onClick={() => openApp(matchingRegisteredApp.app.id, 'modal')}
                      title={t('apps.openModal')}
                    >
                      <PictureInPicture2 className="w-3.5 h-3.5" />
                    </obox-button>
                    <obox-button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setDetailTarget(null);
                        openApp(matchingRegisteredApp.app.id, 'embedded');
                      }}
                      title={t('apps.openEmbedded')}
                    >
                      <PanelRight className="w-3.5 h-3.5" />
                    </obox-button>
                    <obox-button
                      variant="secondary"
                      size="sm"
                      onClick={() => togglePinApp(matchingRegisteredApp.app.id)}
                      title={t(
                        pinnedAppIds.includes(matchingRegisteredApp.app.id)
                          ? 'apps.unpinApp'
                          : 'apps.pinApp',
                      )}
                    >
                      {pinnedAppIds.includes(matchingRegisteredApp.app.id) ? (
                        <PinOff className="w-3.5 h-3.5 text-[var(--wb-accent)]" />
                      ) : (
                        <Pin className="w-3.5 h-3.5" />
                      )}
                    </obox-button>
                  </>
                )}
              </div>
            </div>
          </obox-card>

          <obox-card title={t('apps.detail.readmeTitle')} padding="lg">
            {readmeLoading ? (
              <div className="py-10 flex items-center justify-center">
                <obox-spin tip={t('apps.detail.loadingReadme')} />
              </div>
            ) : readmeError ? (
              <obox-alert tone="warning">{readmeError}</obox-alert>
            ) : readmeContent.trim() ? (
              <MarkdownView
                content={readmeContent}
                onOpenLink={(url) => void oboxApi.env.openExternal(url)}
              />
            ) : (
              <obox-empty
                title={t('apps.detail.noReadme')}
                description={subtitle || t('apps.detail.noReadmeHint')}
              />
            )}
          </obox-card>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-auto bg-[var(--wb-bg)]">
      <div className="max-w-6xl mx-auto px-6 py-6 flex flex-col gap-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-[var(--wb-border)]">
          <div>
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-xl font-semibold tracking-tight text-[var(--wb-text)]">
                {t('apps.title')}
              </h1>
              <obox-segmented
                size="sm"
                value={viewMode}
                options={[
                  { value: 'installed', label: t('apps.tab.installed') },
                  {
                    value: 'marketplace',
                    label:
                      registeredMarketplaceProviders.length > 0
                        ? `${t('apps.tab.marketplace')} (${registeredMarketplaceProviders.length})`
                        : t('apps.tab.marketplace'),
                  },
                ]}
                onobox-change={(e) => {
                  const next = String(e.detail?.value ?? 'installed');
                  if (next === 'installed' || next === 'marketplace') setViewMode(next);
                }}
              />
            </div>
            <p className="text-xs text-[var(--wb-text-secondary)] mt-1.5">{t('apps.subtitle')}</p>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <div className="w-64">
              <obox-input
                allow-clear
                size="sm"
                value={viewMode === 'installed' ? query : marketQuery}
                placeholder={
                  viewMode === 'installed'
                    ? t('apps.searchPlaceholder')
                    : t('apps.market.searchPlaceholder')
                }
                onobox-input={(e) => {
                  const val = String(e.detail?.value ?? '');
                  if (viewMode === 'installed') setQuery(val);
                  else setMarketQuery(val);
                }}
                onobox-clear={() => {
                  if (viewMode === 'installed') setQuery('');
                  else setMarketQuery('');
                }}
              >
                <Search slot="prefix" className="w-3.5 h-3.5" />
              </obox-input>
            </div>
            <obox-button
              variant="secondary"
              size="sm"
              onClick={() => void handleInstallFromOixClick()}
            >
              <PackagePlus className="w-3.5 h-3.5 text-[var(--wb-accent)]" />
              {t('apps.installOix')}
            </obox-button>
            <input
              ref={oixInputRef}
              type="file"
              accept=".oix"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void installOixFile(file);
                e.target.value = '';
              }}
            />
            {openWindows.length > 0 && (
              <obox-badge tone="accent">
                {t('apps.runningCount')}: {openWindows.length}
              </obox-badge>
            )}
          </div>
        </div>

        {restartRequiredExtIds.length > 0 && (
          <obox-alert tone="warning">
            <span>{t('ext.restartBanner', { count: restartRequiredExtIds.length })}</span>
            <obox-button
              slot="actions"
              variant="primary"
              size="sm"
              onClick={() => void restartApp()}
            >
              <RotateCw className="w-3.5 h-3.5" />
              {t('ext.restartApp')}
            </obox-button>
          </obox-alert>
        )}

        {viewMode === 'marketplace' ? (
          registeredMarketplaceProviders.length === 0 ? (
            <obox-card padding="lg">
              <obox-empty
                title={t('apps.market.noProvidersTitle')}
                description={t('apps.market.noProvidersDesc')}
              >
                <div className="flex items-center gap-2 flex-wrap justify-center">
                  <obox-button
                    variant="primary"
                    size="sm"
                    onClick={() => void handleInstallFromOixClick()}
                  >
                    <PackagePlus className="w-3.5 h-3.5" />
                    {t('apps.installOix')}
                  </obox-button>
                  <obox-button
                    variant="secondary"
                    size="sm"
                    onClick={() => setActiveView('extensions')}
                  >
                    {t('apps.goExtensions')}
                  </obox-button>
                </div>
              </obox-empty>
            </obox-card>
          ) : (
            <div className="flex flex-col gap-5">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-3 flex-wrap">
                  <div className="flex items-center gap-2 text-xs text-[var(--wb-text-secondary)]">
                    <Store className="w-4 h-4 text-[var(--wb-accent)]" />
                    <span>{t('apps.market.providerLabel')}</span>
                  </div>
                  <div className="w-64">
                    <obox-select
                      size="sm"
                      value={activeProviderId}
                      options={registeredMarketplaceProviders.map((p) => ({
                        value: p.id,
                        label: rt(p.name),
                      }))}
                      onobox-change={(e) => setSelectedProviderId(String(e.detail?.value ?? ''))}
                    />
                  </div>
                  <obox-button
                    variant="secondary"
                    size="sm"
                    loading={marketLoading}
                    disabled={marketLoading}
                    onClick={() =>
                      void loadMarketplaceItems(activeProviderId, marketQuery, marketCategory)
                    }
                  >
                    {!marketLoading && <RefreshCw className="w-3.5 h-3.5" />}
                    {t('apps.market.refresh')}
                  </obox-button>
                </div>

                <span className="text-xs text-[var(--wb-text-muted)] font-mono tabular-nums">
                  {filteredMarketItems.length} / {marketItems.length}
                </span>
              </div>

              <obox-tabs
                value={marketCategory}
                onobox-change={(e) => {
                  const next = String(e.detail?.value ?? 'all') as (typeof CATEGORIES)[number];
                  if ((CATEGORIES as readonly string[]).includes(next)) {
                    setMarketCategory(next);
                  }
                }}
              >
                {CATEGORIES.map((cat) => (
                  <obox-tab key={cat} value={cat}>
                    {t(`apps.category.${cat}`)}
                  </obox-tab>
                ))}
              </obox-tabs>

              {marketError && <obox-alert tone="error">{marketError}</obox-alert>}

              {marketLoading ? (
                <obox-card padding="lg">
                  <div className="py-10 flex items-center justify-center">
                    <obox-spin tip={t('apps.market.loading')} />
                  </div>
                </obox-card>
              ) : filteredMarketItems.length === 0 ? (
                <obox-card padding="lg">
                  <obox-empty
                    title={t('apps.market.empty')}
                    description={t('apps.market.emptyHint')}
                  />
                </obox-card>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredMarketItems.map((item) => (
                    <MarketplaceCard
                      key={`${item.providerId || activeProviderId}:${item.id}`}
                      item={item}
                      installedVersion={installedVersionMap.get(item.id)}
                      installing={installingId === item.id}
                      onInspectDetail={() => setDetailTarget({ kind: 'marketplace', item })}
                      onInstall={() => void handleInstallMarketplaceItem(item)}
                    />
                  ))}
                </div>
              )}
            </div>
          )
        ) : (
          <>
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <obox-tabs
                value={category}
                onobox-change={(e) => {
                  const next = String(e.detail?.value ?? 'all') as (typeof CATEGORIES)[number];
                  if ((CATEGORIES as readonly string[]).includes(next)) {
                    setCategory(next);
                  }
                }}
              >
                {CATEGORIES.map((cat) => (
                  <obox-tab key={cat} value={cat}>
                    {t(`apps.category.${cat}`)}
                  </obox-tab>
                ))}
              </obox-tabs>
              <span className="text-xs text-[var(--wb-text-muted)] font-mono tabular-nums">
                {filteredApps.length} / {visibleApps.length}
              </span>
            </div>

            {pinnedItems.length > 0 && !query && category === 'all' && (
              <section className="flex flex-col gap-3">
                <h2 className="text-xs font-semibold text-[var(--wb-text-secondary)]">
                  {t('apps.pinnedSection')}
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {pinnedItems.map((item) => (
                    <AppCard
                      key={`pinned-${item.app.id}`}
                      item={item}
                      pinned
                      onTogglePin={() => togglePinApp(item.app.id)}
                      onOpen={(mode) => openApp(item.app.id, mode)}
                      onInspectDetail={() => setDetailTarget({ kind: 'installed', item })}
                    />
                  ))}
                </div>
              </section>
            )}

            <section ref={gridHostRef} className="flex flex-col gap-3">
              <h2 className="text-xs font-semibold text-[var(--wb-text-secondary)]">
                {t('apps.allSection')}
              </h2>

              {filteredApps.length === 0 ? (
                <obox-card padding="lg">
                  <obox-empty title={t('apps.empty')} description={t('apps.emptyHint')}>
                    <obox-button
                      variant="primary"
                      size="sm"
                      onClick={() => setActiveView('extensions')}
                    >
                      {t('apps.goExtensions')}
                    </obox-button>
                  </obox-empty>
                </obox-card>
              ) : filteredApps.length > 24 ? (
                <VirtualList
                  items={virtualRows}
                  itemHeight={172}
                  maxHeight={620}
                  overscan={2}
                  getKey={(row, idx) => row[0]?.app.id ?? `row-${idx}`}
                  renderItem={(row) => (
                    <div
                      className="grid gap-4 pb-4 h-full"
                      style={{ gridTemplateColumns: `repeat(${gridColumns}, minmax(0, 1fr))` }}
                    >
                      {row.map((item) => (
                        <AppCard
                          key={item.app.id}
                          item={item}
                          pinned={pinnedAppIds.includes(item.app.id)}
                          onTogglePin={() => togglePinApp(item.app.id)}
                          onOpen={(mode) => openApp(item.app.id, mode)}
                          onInspectDetail={() => setDetailTarget({ kind: 'installed', item })}
                        />
                      ))}
                    </div>
                  )}
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredApps.map((item) => (
                    <AppCard
                      key={item.app.id}
                      item={item}
                      pinned={pinnedAppIds.includes(item.app.id)}
                      onTogglePin={() => togglePinApp(item.app.id)}
                      onOpen={(mode) => openApp(item.app.id, mode)}
                      onInspectDetail={() => setDetailTarget({ kind: 'installed', item })}
                    />
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
