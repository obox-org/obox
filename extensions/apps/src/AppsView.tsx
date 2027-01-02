import {
  AppWindow,
  ArrowLeft,
  ArrowUpCircle,
  BookOpen,
  ChevronDown,
  Download,
  ExternalLink,
  MoreHorizontal,
  PackagePlus,
  Palette,
  PanelRight,
  PictureInPicture2,
  Pin,
  PinOff,
  RotateCw,
  Search,
  Store,
  Trash2,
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
  type MarketplaceExtensionUpdateInfo,
  type RegisteredAppItem,
} from '@obox/api';

const CATEGORIES = ['all', 'developer', 'utilities', 'productivity', 'custom'] as const;
const MARKET_CATEGORIES = [
  'all',
  'themes',
  'developer',
  'utilities',
  'productivity',
  'custom',
] as const;

type MarketCategory = (typeof MARKET_CATEGORIES)[number];

function isThemeMarketplaceItem(item: MarketplaceExtensionItem): boolean {
  return Boolean(item.isTheme || item.category === 'themes');
}

function matchesMarketCategory(item: MarketplaceExtensionItem, cat: MarketCategory): boolean {
  if (cat === 'all') return true;
  const isTheme = isThemeMarketplaceItem(item);
  if (cat === 'themes') return isTheme;
  if (isTheme) return false;
  if (cat === 'custom') {
    return (
      item.category !== 'developer' &&
      item.category !== 'utilities' &&
      item.category !== 'productivity'
    );
  }
  return item.category === cat;
}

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
  canUninstall,
  installing,
  disabled,
  onInspectDetail,
  onInstall,
  onUninstall,
}: {
  item: MarketplaceExtensionItem;
  installedVersion?: string;
  canUninstall?: boolean;
  installing: boolean;
  disabled?: boolean;
  onInspectDetail: () => void;
  onInstall: () => void;
  onUninstall?: () => void;
}) {
  const { t, rt } = useWorkbench();
  const hasUpdate = Boolean(installedVersion && compareSemver(item.version, installedVersion) > 0);
  const isInstalled = Boolean(installedVersion);
  const isTheme = isThemeMarketplaceItem(item);
  const categoryKey = isTheme ? 'themes' : item.category || 'custom';

  return (
    <div className="group rounded-xl border border-[var(--wb-border)] bg-[var(--wb-surface)] hover:border-[var(--wb-accent)]/40 transition-all p-4 flex flex-col justify-between gap-4">
      <button
        type="button"
        onClick={onInspectDetail}
        className="flex items-start gap-3 text-left min-w-0 cursor-pointer"
      >
        <div
          className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
            isTheme
              ? 'bg-[var(--wb-accent-soft)] border-[var(--wb-accent)]/25 text-[var(--wb-accent)]'
              : 'bg-[var(--wb-surface-elevated)] border-[var(--wb-border)] text-[var(--wb-accent)]'
          }`}
        >
          <WorkbenchIcon name={item.icon || (isTheme ? 'Palette' : 'Package')} className="w-5 h-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--wb-text)] group-hover:text-[var(--wb-accent)] transition-colors truncate m-0">
              {rt(item.name)}
            </h3>
            <span className="font-mono text-[11px] text-[var(--wb-text-muted)] shrink-0">
              v{item.version}
            </span>
          </div>
          <p className="text-xs text-[var(--wb-text-secondary)] mt-1 line-clamp-2 leading-relaxed m-0">
            {rt(item.description)}
          </p>
        </div>
      </button>

      <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--wb-border)]">
        <div className="min-w-0 flex items-center gap-1.5 text-[11px] text-[var(--wb-text-muted)] truncate">
          {isTheme && (
            <obox-tag tone="accent">
              <Palette className="w-3 h-3 inline mr-0.5" />
              {t('apps.market.themeBadge')}
            </obox-tag>
          )}
          <span className="truncate font-mono">{item.author}</span>
          {!isTheme && (
            <>
              <span>·</span>
              <span className="truncate">{t(`apps.category.${categoryKey}`)}</span>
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
          {isInstalled && canUninstall && onUninstall && (
            <obox-button
              variant="text"
              size="xs"
              disabled={installing || disabled}
              onClick={onUninstall}
              title={t('ext.uninstall')}
              aria-label={t('ext.uninstall')}
            >
              <Trash2 className="w-3.5 h-3.5 text-red-400" />
            </obox-button>
          )}
          <obox-button
            variant={hasUpdate || !isInstalled ? 'primary' : 'secondary'}
            size="xs"
            loading={installing}
            disabled={installing || disabled}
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
    uninstallExtension,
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

  const isZh = locale === 'zh-CN';

  const hasMarketplaceProviders = registeredMarketplaceProviders.length > 0;
  const [viewMode, setViewMode] = useState<'installed' | 'marketplace'>('installed');
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!hasMarketplaceProviders && viewMode === 'marketplace') {
      setViewMode('installed');
    }
  }, [hasMarketplaceProviders, viewMode]);

  const effectiveViewMode: 'installed' | 'marketplace' =
    hasMarketplaceProviders && viewMode === 'marketplace' ? 'marketplace' : 'installed';
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('all');
  const [detailTarget, setDetailTarget] = useState<DetailTarget | null>(null);
  const [resolvedMarketDetail, setResolvedMarketDetail] = useState<MarketplaceExtensionItem | null>(
    null,
  );
  const [readmeLoading, setReadmeLoading] = useState(false);
  const [readmeContent, setReadmeContent] = useState('');
  const [readmeError, setReadmeError] = useState('');

  // Marketplace state
  const [selectedProviderId, setSelectedProviderId] = useState<string>('');
  const [marketQuery, setMarketQuery] = useState('');
  const [marketCategory, setMarketCategory] = useState<MarketCategory>('all');
  const [marketItems, setMarketItems] = useState<MarketplaceExtensionItem[]>([]);
  const [marketLoading, setMarketLoading] = useState(false);
  const [marketError, setMarketError] = useState('');
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [availableUpdates, setAvailableUpdates] = useState<
    Record<string, MarketplaceExtensionUpdateInfo>
  >({});
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [updatingAll, setUpdatingAll] = useState(false);
  const [pendingUninstall, setPendingUninstall] = useState<{
    id: string;
    name: string;
    version: string;
  } | null>(null);
  const [uninstalling, setUninstalling] = useState(false);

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

  const installedRecordMap = useMemo(() => {
    const map = new Map<string, (typeof extensions)[number]>();
    for (const rec of extensions) {
      if (rec.installed) {
        map.set(rec.manifest.id, rec);
        map.set(rec.manifest.id.toLowerCase(), rec);
      }
    }
    return map;
  }, [extensions]);

  const getInstalledRecord = useCallback(
    (id: string) => installedRecordMap.get(id) ?? installedRecordMap.get(id.toLowerCase()),
    [installedRecordMap],
  );

  const getInstalledVersion = useCallback(
    (id: string) => getInstalledRecord(id)?.manifest.version,
    [getInstalledRecord],
  );

  const handleConfirmUninstall = async () => {
    if (!pendingUninstall || uninstalling) return;
    setUninstalling(true);
    try {
      const targetId = pendingUninstall.id;
      await uninstallExtension(targetId);
      setAvailableUpdates((prev) => {
        const key = targetId.toLowerCase();
        if (!(key in prev)) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
      if (
        detailTarget?.kind === 'installed' &&
        detailTarget.item.extensionId.toLowerCase() === targetId.toLowerCase()
      ) {
        setDetailTarget(null);
      }
      setPendingUninstall(null);
    } finally {
      setUninstalling(false);
    }
  };

  const checkExtensionUpdates = useCallback(
    async (forceRefresh = false, showFeedback = false) => {
      if (!hasMarketplaceProviders) {
        setAvailableUpdates({});
        return;
      }
      setCheckingUpdates(true);
      try {
        const res = await oboxApi.marketplace.checkUpdates(activeProviderId || undefined, {
          forceRefresh,
        });
        const next: Record<string, MarketplaceExtensionUpdateInfo> = {};
        for (const upd of res.updates) {
          next[upd.id.toLowerCase()] = upd;
        }
        setAvailableUpdates(next);
        if (showFeedback) {
          if (!res.ok && res.error) {
            notify(res.error, 'error');
          } else if (res.updates.length > 0) {
            notify(t('ext.market.updatesAvailable', { count: res.updates.length }), 'info');
          } else {
            notify(t('ext.market.upToDate'), 'success');
          }
        }
      } catch (err) {
        if (showFeedback) {
          notify(err instanceof Error ? err.message : String(err), 'error');
        }
      } finally {
        setCheckingUpdates(false);
      }
    },
    [activeProviderId, hasMarketplaceProviders, notify, oboxApi, t],
  );

  useEffect(() => {
    if (!hasMarketplaceProviders || !activeProviderId) {
      setAvailableUpdates({});
      return;
    }
    void checkExtensionUpdates(false, false);
  }, [activeProviderId, checkExtensionUpdates, hasMarketplaceProviders]);

  const availableUpdateCount = useMemo(
    () => Object.keys(availableUpdates).length,
    [availableUpdates],
  );

  const loadMarketplaceItems = useCallback(
    async (providerId: string, forceRefresh = false) => {
      if (!providerId) {
        setMarketItems([]);
        setMarketError('');
        return;
      }
      setMarketLoading(true);
      setMarketError('');
      try {
        const res = await oboxApi.marketplace.listExtensions(providerId, {
          search: '',
          category: 'all',
          forceRefresh,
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
    if (effectiveViewMode !== 'marketplace' || !activeProviderId) return;
    void loadMarketplaceItems(activeProviderId, false);
  }, [activeProviderId, effectiveViewMode, loadMarketplaceItems]);

  useEffect(() => {
    if (!detailTarget) {
      setResolvedMarketDetail(null);
      setReadmeContent('');
      setReadmeError('');
      setReadmeLoading(false);
      return;
    }
    let cancelled = false;
    setReadmeLoading(true);
    setReadmeContent('');
    setReadmeError('');
    setResolvedMarketDetail(detailTarget.kind === 'marketplace' ? detailTarget.item : null);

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
          const res = await oboxApi.marketplace.getDetail(
            detailTarget.item,
            detailTarget.item.providerId || activeProviderId,
          );
          if (!cancelled) {
            if (res.item) {
              setResolvedMarketDetail(res.item);
            }
            if (res.ok) {
              setReadmeContent(res.readme);
              if (res.error && !res.readme) {
                setReadmeError(res.error);
              }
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
    if (installingId || updatingAll) return;
    setInstallingId(item.id);
    const installedVer = getInstalledVersion(item.id);
    const isUpgrade = Boolean(installedVer && compareSemver(item.version, installedVer) > 0);
    try {
      const res = isUpgrade
        ? await oboxApi.marketplace.updateExtension(item, item.providerId || activeProviderId)
        : await oboxApi.marketplace.installExtension(item, item.providerId || activeProviderId);
      if (!res.ok) {
        notify(res.error || t('apps.market.installFailed'), 'error');
      } else {
        setAvailableUpdates((prev) => {
          const key = item.id.toLowerCase();
          if (!(key in prev)) return prev;
          const next = { ...prev };
          delete next[key];
          return next;
        });
        if (res.requiresRestart) {
          notify(
            t('ext.oix.installedRestartRequired', { name: res.extensionId || rt(item.name) }),
            'warning',
          );
        } else if (isUpgrade) {
          notify(
            t('ext.market.updatedSuccess', { name: res.extensionId || rt(item.name) }),
            'success',
          );
        } else {
          notify(
            t('ext.oix.installedSuccess', { name: res.extensionId || rt(item.name) }),
            'success',
          );
        }
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setInstallingId(null);
    }
  };

  const handleUpdateInstalledExtension = async (upd: MarketplaceExtensionUpdateInfo) => {
    if (installingId || updatingAll) return;
    setInstallingId(upd.id);
    try {
      const res = await oboxApi.marketplace.updateExtension(
        upd,
        upd.providerId || activeProviderId,
      );
      if (!res.ok) {
        notify(res.error || t('apps.market.installFailed'), 'error');
      } else {
        setAvailableUpdates((prev) => {
          const next = { ...prev };
          delete next[upd.id.toLowerCase()];
          return next;
        });
        const label = upd.name ? rt(upd.name) : res.extensionId || upd.id;
        if (res.requiresRestart) {
          notify(t('ext.oix.installedRestartRequired', { name: label }), 'warning');
        } else {
          notify(t('ext.market.updatedSuccess', { name: label }), 'success');
        }
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setInstallingId(null);
    }
  };

  const handleUpdateAllExtensions = async () => {
    if (updatingAll || installingId || !hasMarketplaceProviders) return;
    setUpdatingAll(true);
    try {
      const res = await oboxApi.marketplace.updateAllExtensions(activeProviderId || undefined, {
        forceRefresh: false,
      });
      if (res.updated.length > 0) {
        setAvailableUpdates((prev) => {
          const next = { ...prev };
          for (const id of res.updated) {
            delete next[id.toLowerCase()];
          }
          return next;
        });
      }
      if (!res.ok && res.failed.length > 0) {
        notify(res.error || t('apps.market.installFailed'), 'error');
      } else if (res.updated.length > 0) {
        notify(
          res.requiresRestart
            ? t('ext.restartBanner', { count: res.updated.length })
            : t('ext.market.updateAllDone', { count: res.updated.length }),
          res.requiresRestart ? 'warning' : 'success',
        );
      } else if (!res.ok && res.error) {
        notify(res.error, 'error');
      } else {
        notify(t('ext.market.upToDate'), 'success');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setUpdatingAll(false);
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

  const marketCategoryCounts = useMemo(() => {
    const counts: Record<MarketCategory, number> = {
      all: marketItems.length,
      themes: 0,
      developer: 0,
      utilities: 0,
      productivity: 0,
      custom: 0,
    };
    for (const item of marketItems) {
      if (isThemeMarketplaceItem(item)) {
        counts.themes += 1;
      } else if (item.category === 'developer') {
        counts.developer += 1;
      } else if (item.category === 'utilities') {
        counts.utilities += 1;
      } else if (item.category === 'productivity') {
        counts.productivity += 1;
      } else {
        counts.custom += 1;
      }
    }
    return counts;
  }, [marketItems]);

  const filteredMarketItems = useMemo(() => {
    const q = marketQuery.trim().toLowerCase();
    return marketItems.filter((item) => {
      if (!matchesMarketCategory(item, marketCategory)) return false;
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

  const marketDropdownItems = useMemo(() => {
    const items: Array<{ key: string; label: string; disabled?: boolean }> = [
      { key: 'install-oix', label: t('apps.installOix') },
      {
        key: 'check-updates',
        label: checkingUpdates ? t('ext.market.checkingUpdates') : t('ext.market.checkUpdates'),
        disabled: checkingUpdates || updatingAll,
      },
    ];
    if (availableUpdateCount > 0) {
      items.push({
        key: 'update-all',
        label: updatingAll
          ? t('ext.market.updatingAll')
          : `${t('ext.market.updateAll')} (${availableUpdateCount})`,
        disabled: updatingAll || installingId !== null,
      });
    }
    if (activeProviderId) {
      items.push({
        key: 'refresh',
        label: t('apps.market.refresh'),
        disabled: marketLoading,
      });
    }
    items.push({ key: 'extensions', label: t('apps.goExtensions') });
    return items;
  }, [
    activeProviderId,
    availableUpdateCount,
    checkingUpdates,
    installingId,
    marketLoading,
    t,
    updatingAll,
  ]);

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

  const uninstallConfirmModal = (
    <obox-modal
      open={Boolean(pendingUninstall)}
      title={isZh ? '确认卸载扩展' : 'Confirm Extension Uninstall'}
      width={440}
      onobox-cancel={() => {
        if (!uninstalling) setPendingUninstall(null);
      }}
    >
      {pendingUninstall && (
        <p className="text-xs text-[var(--wb-text-secondary)] leading-relaxed m-0">
          {isZh
            ? `确定要卸载「${pendingUninstall.name}」（v${pendingUninstall.version}）吗？卸载后将移除该扩展程序文件，是否继续？`
            : `Are you sure you want to uninstall "${pendingUninstall.name}" (v${pendingUninstall.version})? Its extension files will be removed. Continue?`}
        </p>
      )}
      <div slot="footer" className="flex items-center justify-end gap-2">
        <obox-button
          variant="secondary"
          size="sm"
          disabled={uninstalling}
          onClick={() => setPendingUninstall(null)}
        >
          {isZh ? '取消' : 'Cancel'}
        </obox-button>
        <obox-button
          variant="danger"
          size="sm"
          loading={uninstalling}
          disabled={uninstalling}
          onClick={() => void handleConfirmUninstall()}
        >
          {!uninstalling && <Trash2 className="w-3.5 h-3.5" />}
          {uninstalling
            ? isZh
              ? '正在卸载...'
              : 'Uninstalling...'
            : isZh
              ? '继续卸载'
              : 'Continue Uninstall'}
        </obox-button>
      </div>
    </obox-modal>
  );

  // App Detail Page (renders README.md for both Installed Apps and Marketplace Extensions)
  if (detailTarget) {
    const isInstalledDetail = detailTarget.kind === 'installed';
    const marketDetailItem =
      detailTarget.kind === 'marketplace'
        ? resolvedMarketDetail ?? detailTarget.item
        : null;
    const extId = isInstalledDetail ? detailTarget.item.extensionId : marketDetailItem!.id;
    const extRecord = getInstalledRecord(extId);
    const canUninstallDetail = Boolean(
      extRecord && !extRecord.manifest.system && !extRecord.manifest.locked,
    );
    const isThemeDetail = marketDetailItem ? isThemeMarketplaceItem(marketDetailItem) : false;
    const title = isInstalledDetail
      ? rt(detailTarget.item.app.name)
      : rt(marketDetailItem!.name);
    const subtitle = isInstalledDetail
      ? rt(detailTarget.item.app.shortDescription)
      : rt(marketDetailItem!.description);
    const iconName = isInstalledDetail
      ? detailTarget.item.app.icon
      : marketDetailItem!.icon || (isThemeDetail ? 'Palette' : 'Package');
    const version = isInstalledDetail
      ? extRecord?.manifest.version ?? '1.0.0'
      : marketDetailItem!.version;
    const author = isInstalledDetail
      ? extRecord?.manifest.author ?? ''
      : marketDetailItem!.author;
    const runtime = isInstalledDetail
      ? extRecord?.manifest.runtime ?? 'js'
      : marketDetailItem!.runtime ?? 'js';
    const categoryKey = isInstalledDetail
      ? detailTarget.item.app.category
      : isThemeDetail
        ? 'themes'
        : marketDetailItem!.category ?? 'custom';
    const homepageUrl = marketDetailItem
      ? marketDetailItem.homepage || marketDetailItem.repository
      : undefined;
    const installedVer = extRecord?.manifest.version;
    const pendingExtUpdate = availableUpdates[extId.toLowerCase()];
    const hasUpdate = Boolean(
      marketDetailItem && installedVer && compareSemver(marketDetailItem.version, installedVer) > 0,
    );
    const matchingRegisteredApp: RegisteredAppItem | undefined =
      detailTarget.kind === 'installed'
        ? detailTarget.item
        : registeredApps.find(
            (entry) =>
              (entry.extensionId === marketDetailItem!.id ||
                entry.extensionId.toLowerCase() === marketDetailItem!.id.toLowerCase()) &&
              !entry.app.hidden,
          );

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
                    {isThemeDetail && (
                      <obox-tag tone="accent">
                        <Palette className="w-3 h-3 inline mr-0.5" />
                        {t('apps.market.themeBadge')}
                      </obox-tag>
                    )}
                    {!isThemeDetail && (
                      <obox-tag tone="accent">{t(`apps.category.${categoryKey}`)}</obox-tag>
                    )}
                    {installedVer && !isInstalledDetail && (
                      <obox-tag tone={hasUpdate ? 'warning' : 'success'}>
                        {hasUpdate
                          ? t('apps.market.updateAvailable', { version: installedVer })
                          : t('apps.market.installedBadge')}
                      </obox-tag>
                    )}
                    {isInstalledDetail && pendingExtUpdate && (
                      <obox-tag tone="warning">→ v{pendingExtUpdate.latestVersion}</obox-tag>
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
                {marketDetailItem && (
                  <obox-button
                    variant={hasUpdate || !installedVer ? 'primary' : 'secondary'}
                    size="sm"
                    loading={installingId === marketDetailItem.id}
                    disabled={installingId !== null || updatingAll || uninstalling}
                    onClick={() => void handleInstallMarketplaceItem(marketDetailItem)}
                  >
                    {installingId !== marketDetailItem.id && <Download className="w-3.5 h-3.5" />}
                    {installingId === marketDetailItem.id
                      ? t('apps.market.installing')
                      : hasUpdate
                        ? t('apps.market.update')
                        : installedVer
                          ? t('apps.market.reinstall')
                          : t('apps.market.install')}
                  </obox-button>
                )}

                {marketDetailItem && canUninstallDetail && extRecord && (
                  <obox-button
                    variant="danger"
                    size="sm"
                    disabled={installingId !== null || updatingAll || uninstalling}
                    onClick={() =>
                      setPendingUninstall({
                        id: extRecord.manifest.id,
                        name: rt(extRecord.manifest.name),
                        version: extRecord.manifest.version,
                      })
                    }
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {t('ext.uninstall')}
                  </obox-button>
                )}

                {isInstalledDetail && pendingExtUpdate && (
                  <obox-button
                    variant="primary"
                    size="sm"
                    loading={installingId === pendingExtUpdate.id}
                    disabled={installingId !== null || updatingAll || uninstalling}
                    onClick={() => void handleUpdateInstalledExtension(pendingExtUpdate)}
                  >
                    {installingId !== pendingExtUpdate.id && (
                      <ArrowUpCircle className="w-3.5 h-3.5" />
                    )}
                    {installingId === pendingExtUpdate.id
                      ? t('apps.market.installing')
                      : t('ext.market.updateTo', { version: pendingExtUpdate.latestVersion })}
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
              <obox-empty title={t('apps.detail.noReadme')} />
            )}
          </obox-card>
        </div>
        {uninstallConfirmModal}
      </div>
    );
  }

  return (
    <div className="h-full overflow-auto bg-[var(--wb-bg)]">
      <div className="max-w-6xl mx-auto px-6 py-6 flex flex-col gap-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-[var(--wb-border)]">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-xl font-semibold tracking-tight text-[var(--wb-text)]">
              {t('apps.title')}
            </h1>
            {hasMarketplaceProviders && (
              <obox-segmented
                size="sm"
                value={effectiveViewMode}
                options={[
                  { value: 'installed', label: t('apps.tab.installed') },
                  { value: 'marketplace', label: t('apps.tab.marketplace') },
                ]}
                onobox-change={(e) => {
                  const next = String(e.detail?.value ?? 'installed');
                  if (next === 'installed' || next === 'marketplace') setViewMode(next);
                }}
              />
            )}
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <div className="w-64">
              <obox-input
                allow-clear
                size="sm"
                value={effectiveViewMode === 'installed' ? query : marketQuery}
                placeholder={
                  effectiveViewMode === 'installed'
                    ? t('apps.searchPlaceholder')
                    : t('apps.market.searchPlaceholder')
                }
                onobox-input={(e) => {
                  const val = String(e.detail?.value ?? '');
                  if (effectiveViewMode === 'installed') setQuery(val);
                  else setMarketQuery(val);
                }}
                onobox-clear={() => {
                  if (effectiveViewMode === 'installed') setQuery('');
                  else setMarketQuery('');
                }}
              >
                <Search slot="prefix" className="w-3.5 h-3.5" />
              </obox-input>
            </div>
            {!hasMarketplaceProviders && (
              <obox-button
                variant="secondary"
                size="sm"
                onClick={() => void handleInstallFromOixClick()}
              >
                <PackagePlus className="w-3.5 h-3.5 text-[var(--wb-accent)]" />
                {t('apps.installOix')}
              </obox-button>
            )}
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

        {effectiveViewMode === 'marketplace' ? (
          <div className="flex flex-col gap-5">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2.5 flex-wrap">
                <div className="w-7 h-7 rounded-md bg-[var(--wb-accent-soft)] text-[var(--wb-accent)] flex items-center justify-center shrink-0">
                  <Store className="w-3.5 h-3.5" />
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
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <span className="text-xs text-[var(--wb-text-muted)] font-mono tabular-nums">
                  {filteredMarketItems.length} / {marketItems.length}
                </span>
                <obox-dropdown
                  placement="bottom-end"
                  items={marketDropdownItems}
                  onobox-select={(e) => {
                    const key = String(e.detail?.key ?? '');
                    if (key === 'install-oix') {
                      void handleInstallFromOixClick();
                    } else if (key === 'check-updates') {
                      void checkExtensionUpdates(true, true);
                    } else if (key === 'update-all') {
                      void handleUpdateAllExtensions();
                    } else if (key === 'refresh' && activeProviderId) {
                      void loadMarketplaceItems(activeProviderId, true);
                    } else if (key === 'extensions') {
                      setActiveView('extensions');
                    }
                  }}
                >
                  <obox-button variant="secondary" size="sm" aria-label={t('apps.market.actions')}>
                    <MoreHorizontal className="w-3.5 h-3.5" />
                    <span>{t('apps.market.actions')}</span>
                    <ChevronDown className="w-3 h-3" />
                  </obox-button>
                </obox-dropdown>
              </div>
            </div>

            <obox-tabs
              value={marketCategory}
              onobox-change={(e) => {
                const next = String(e.detail?.value ?? 'all') as MarketCategory;
                if ((MARKET_CATEGORIES as readonly string[]).includes(next)) {
                  setMarketCategory(next);
                }
              }}
            >
              {MARKET_CATEGORIES.map((cat) => (
                <obox-tab key={cat} value={cat}>
                  {marketItems.length > 0
                    ? `${t(`apps.category.${cat}`)} (${marketCategoryCounts[cat]})`
                    : t(`apps.category.${cat}`)}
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
                <obox-empty title={t('apps.market.empty')} />
              </obox-card>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredMarketItems.map((item) => {
                  const installedRec = getInstalledRecord(item.id);
                  const canUninstall = Boolean(
                    installedRec && !installedRec.manifest.system && !installedRec.manifest.locked,
                  );
                  return (
                    <MarketplaceCard
                      key={`${item.providerId || activeProviderId}:${item.id}`}
                      item={item}
                      installedVersion={installedRec?.manifest.version}
                      canUninstall={canUninstall}
                      installing={installingId === item.id}
                      disabled={installingId !== null || updatingAll || uninstalling}
                      onInspectDetail={() => setDetailTarget({ kind: 'marketplace', item })}
                      onInstall={() => void handleInstallMarketplaceItem(item)}
                      onUninstall={
                        installedRec && canUninstall
                          ? () =>
                              setPendingUninstall({
                                id: installedRec.manifest.id,
                                name: rt(installedRec.manifest.name),
                                version: installedRec.manifest.version,
                              })
                          : undefined
                      }
                    />
                  );
                })}
              </div>
            )}
          </div>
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
              {filteredApps.length === 0 ? (
                <obox-card padding="lg">
                  <obox-empty title={t('apps.empty')} />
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
      {uninstallConfirmModal}
    </div>
  );
}
