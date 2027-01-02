import {
  AlertCircle,
  ArrowUpCircle,
  CheckCircle2,
  ChevronDown,
  Download,
  ExternalLink,
  FileArchive,
  MoreHorizontal,
  PackagePlus,
  Palette,
  RefreshCw,
  RotateCw,
  Search,
  Store,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MarkdownView,
  useWorkbench,
  VirtualList,
  WorkbenchIcon,
  type MarketplaceExtensionItem,
  type MarketplaceExtensionUpdateInfo,
} from '@obox/api';

type ExtensionFilter = 'all' | 'system' | 'user';
const MARKET_CATEGORIES = [
  'all',
  'themes',
  'developer',
  'utilities',
  'productivity',
  'custom',
] as const;
type MarketCategory = (typeof MARKET_CATEGORIES)[number];

function compareSemver(a: string, b: string): number {
  const pa = String(a || '0.0.0')
    .replace(/^v/i, '')
    .split(/[.+-]/)
    .slice(0, 3)
    .map((x) => Number(x) || 0);
  const pb = String(b || '0.0.0')
    .replace(/^v/i, '')
    .split(/[.+-]/)
    .slice(0, 3)
    .map((x) => Number(x) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  }
  return 0;
}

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

export default function ExtensionsView() {
  const {
    extensions,
    registeredApps,
    registeredMarketplaceProviders,
    toggleExtensionEnabled,
    installOixFile,
    pickAndInstallOixFile,
    uninstallExtension,
    extensionsDirectory,
    userExtensionsDirectory,
    extensionDiagnostics,
    restartRequiredExtIds,
    restartApp,
    rescanLocalExtensions,
    electronBridge,
    oboxApi,
    notify,
    openApp,
    updateSetting,
    locale,
    t,
    rt,
  } = useWorkbench();

  const isZh = locale === 'zh-CN';
  const hasMarketplaceProviders = registeredMarketplaceProviders.length > 0;

  const [tab, setTab] = useState<'installed' | 'oix' | 'marketplace'>('installed');
  const [filter, setFilter] = useState<ExtensionFilter>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>('apps.obox');
  const [detailTab, setDetailTab] = useState<'readme' | 'overview' | 'manifest'>('readme');
  const [readmeLoading, setReadmeLoading] = useState(false);
  const [readmeContent, setReadmeContent] = useState('');
  const [readmeError, setReadmeError] = useState('');

  // Local `.oix` install tab state (used when no marketplace provider is installed)
  const [isDragging, setIsDragging] = useState(false);
  const [oixStatus, setOixStatus] = useState<{
    tone: 'error' | 'success' | 'warning';
    message: string;
    extensionId?: string;
    requiresRestart?: boolean;
  } | null>(null);

  // Marketplace state (shown only when marketplace provider extensions are registered)
  const [selectedProviderId, setSelectedProviderId] = useState<string>('');
  const [marketQuery, setMarketQuery] = useState('');
  const [marketCategory, setMarketCategory] = useState<MarketCategory>('all');
  const [marketItems, setMarketItems] = useState<MarketplaceExtensionItem[]>([]);
  const [marketLoading, setMarketLoading] = useState(false);
  const [marketError, setMarketError] = useState('');
  const [selectedMarketId, setSelectedMarketId] = useState<string>('');
  const [resolvedMarketDetail, setResolvedMarketDetail] = useState<MarketplaceExtensionItem | null>(
    null,
  );
  const [marketReadmeLoading, setMarketReadmeLoading] = useState(false);
  const [marketReadmeContent, setMarketReadmeContent] = useState('');
  const [marketReadmeError, setMarketReadmeError] = useState('');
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

  // Keep active tab aligned with marketplace provider availability
  useEffect(() => {
    if (!hasMarketplaceProviders && tab === 'marketplace') {
      setTab('oix');
    } else if (hasMarketplaceProviders && tab === 'oix') {
      setTab('marketplace');
    }
  }, [hasMarketplaceProviders, tab]);

  const effectiveTab: 'installed' | 'oix' | 'marketplace' =
    tab === 'installed' ? 'installed' : hasMarketplaceProviders ? 'marketplace' : 'oix';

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
        map.set(rec.manifest.id.toLowerCase(), rec.manifest.version);
      }
    }
    return map;
  }, [extensions]);

  const getInstalledVersion = useCallback(
    (id: string) => installedVersionMap.get(id) ?? installedVersionMap.get(id.toLowerCase()),
    [installedVersionMap],
  );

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
      setPendingUninstall(null);
    } finally {
      setUninstalling(false);
    }
  };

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
    if (effectiveTab !== 'marketplace' || !activeProviderId) return;
    void loadMarketplaceItems(activeProviderId, false);
  }, [activeProviderId, effectiveTab, loadMarketplaceItems]);

  const filteredExtensions = useMemo(() => {
    const q = query.trim().toLowerCase();
    return extensions.filter((rec) => {
      if (!rec.installed) return false;
      if (filter === 'system' && !rec.manifest.system) return false;
      if (filter === 'user' && rec.manifest.system) return false;
      if (!q) return true;
      return (
        rt(rec.manifest.name).toLowerCase().includes(q) ||
        rec.manifest.id.toLowerCase().includes(q) ||
        (rec.manifest.folderName ?? '').toLowerCase().includes(q) ||
        rec.manifest.author.toLowerCase().includes(q) ||
        rt(rec.manifest.description).toLowerCase().includes(q)
      );
    });
  }, [extensions, filter, query, rt]);

  const selectedRecord = useMemo(
    () =>
      extensions.find((e) => e.manifest.id === selectedId) ??
      filteredExtensions[0] ??
      extensions[0],
    [extensions, filteredExtensions, selectedId],
  );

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

  const selectedMarketItem = useMemo(
    () =>
      filteredMarketItems.find((item) => item.id === selectedMarketId) ??
      filteredMarketItems[0] ??
      null,
    [filteredMarketItems, selectedMarketId],
  );

  useEffect(() => {
    if (effectiveTab !== 'installed' || !selectedRecord) {
      setReadmeContent('');
      setReadmeError('');
      setReadmeLoading(false);
      return;
    }
    let cancelled = false;
    setReadmeLoading(true);
    setReadmeContent('');
    setReadmeError('');
    void oboxApi.extensions
      .readReadme({
        extensionId: selectedRecord.manifest.id,
        folderName: selectedRecord.manifest.folderName,
      })
      .then((res) => {
        if (cancelled) return;
        if (res.ok && res.found) {
          setReadmeContent(res.content);
        } else if (!res.ok && res.error) {
          setReadmeError(res.error);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setReadmeError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (!cancelled) setReadmeLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [effectiveTab, oboxApi, selectedRecord]);

  useEffect(() => {
    if (effectiveTab !== 'marketplace' || !selectedMarketItem) {
      setResolvedMarketDetail(null);
      setMarketReadmeContent('');
      setMarketReadmeError('');
      setMarketReadmeLoading(false);
      return;
    }
    let cancelled = false;
    setMarketReadmeLoading(true);
    setMarketReadmeContent('');
    setMarketReadmeError('');
    setResolvedMarketDetail(selectedMarketItem);

    void oboxApi.marketplace
      .getDetail(selectedMarketItem, selectedMarketItem.providerId || activeProviderId)
      .then((res) => {
        if (cancelled) return;
        if (res.item) {
          setResolvedMarketDetail(res.item);
        }
        if (res.ok) {
          setMarketReadmeContent(res.readme);
          if (res.error && !res.readme) {
            setMarketReadmeError(res.error);
          }
        } else if (res.error) {
          setMarketReadmeError(res.error);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setMarketReadmeError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (!cancelled) setMarketReadmeLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeProviderId, effectiveTab, oboxApi, selectedMarketItem]);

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

  const handleOixFiles = async (file: File | undefined) => {
    if (!file) return;
    setOixStatus(null);
    const res = await installOixFile(file);
    if (!res.ok) {
      setOixStatus({
        tone: 'error',
        message: res.error || t('ext.oix.invalidFile'),
      });
    } else {
      setOixStatus({
        tone: res.requiresRestart ? 'warning' : 'success',
        message: res.requiresRestart
          ? t('ext.oix.installedRestartRequired', { name: res.extensionId ?? file.name })
          : t('ext.oix.installedSuccess', { name: res.extensionId ?? file.name }),
        extensionId: res.extensionId,
        requiresRestart: res.requiresRestart,
      });
      if (res.extensionId) {
        setSelectedId(res.extensionId);
      }
    }
  };

  const handlePickOixClick = async () => {
    setOixStatus(null);
    if (electronBridge.isElectron) {
      const res = await pickAndInstallOixFile();
      if (res.canceled) return;
      if (!res.ok) {
        setOixStatus({
          tone: 'error',
          message: res.error || t('ext.oix.invalidFile'),
        });
      } else {
        setOixStatus({
          tone: res.requiresRestart ? 'warning' : 'success',
          message: res.requiresRestart
            ? t('ext.oix.installedRestartRequired', { name: res.extensionId ?? '' })
            : t('ext.oix.installedSuccess', { name: res.extensionId ?? '' }),
          extensionId: res.extensionId,
          requiresRestart: res.requiresRestart,
        });
        if (res.extensionId) {
          setSelectedId(res.extensionId);
        }
      }
    } else {
      oixInputRef.current?.click();
    }
  };

  const marketplaceDropdownItems = useMemo(() => {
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
    if (effectiveTab === 'marketplace' && activeProviderId) {
      items.push({
        key: 'refresh-market',
        label: t('apps.market.refresh'),
        disabled: marketLoading,
      });
    }
    items.push({
      key: 'rescan',
      label: isZh ? '重新扫描扩展目录' : 'Rescan Directories',
    });
    return items;
  }, [
    activeProviderId,
    availableUpdateCount,
    checkingUpdates,
    effectiveTab,
    installingId,
    isZh,
    marketLoading,
    t,
    updatingAll,
  ]);

  const activeMarketDetail = resolvedMarketDetail ?? selectedMarketItem;

  return (
    <div className="h-full flex bg-[var(--wb-bg)] text-[var(--wb-text)] overflow-hidden">
      <aside className="w-80 lg:w-96 shrink-0 flex flex-col border-r border-[var(--wb-border)] bg-[var(--wb-sidebar)]">
        <div className="p-4 border-b border-[var(--wb-border)] flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-base font-semibold tracking-tight truncate">{t('ext.title')}</h1>
            <div className="flex items-center gap-1.5 shrink-0">
              {restartRequiredExtIds.length > 0 && (
                <obox-button variant="primary" size="xs" onClick={() => void restartApp()}>
                  <RotateCw className="w-3 h-3" />
                  {t('ext.restartApp')}
                </obox-button>
              )}
              {hasMarketplaceProviders ? (
                <obox-dropdown
                  placement="bottom-end"
                  items={marketplaceDropdownItems}
                  onobox-select={(e) => {
                    const key = String(e.detail?.key ?? '');
                    if (key === 'install-oix') {
                      void handlePickOixClick();
                    } else if (key === 'check-updates') {
                      void checkExtensionUpdates(true, true);
                    } else if (key === 'update-all') {
                      void handleUpdateAllExtensions();
                    } else if (key === 'refresh-market' && activeProviderId) {
                      void loadMarketplaceItems(activeProviderId, true);
                    } else if (key === 'rescan') {
                      void rescanLocalExtensions();
                    }
                  }}
                >
                  <obox-button variant="secondary" size="xs" aria-label={t('apps.market.actions')}>
                    <MoreHorizontal className="w-3.5 h-3.5" />
                    <ChevronDown className="w-3 h-3" />
                  </obox-button>
                </obox-dropdown>
              ) : (
                <obox-button
                  variant="ghost"
                  size="xs"
                  title={isZh ? '重新扫描扩展目录' : 'Rescan Directories'}
                  onClick={() => void rescanLocalExtensions()}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </obox-button>
              )}
              <input
                ref={oixInputRef}
                type="file"
                accept=".oix"
                className="hidden"
                onChange={(e) => {
                  void handleOixFiles(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </div>
          </div>

          <obox-tabs
            block
            value={effectiveTab}
            onobox-change={(e) => {
              const next = String(e.detail?.value ?? 'installed');
              if (next === 'installed' || next === 'oix' || next === 'marketplace') {
                setTab(next);
              }
            }}
          >
            <obox-tab value="installed">{t('ext.tab.installed')}</obox-tab>
            {hasMarketplaceProviders ? (
              <obox-tab value="marketplace">{t('ext.tab.marketplace')}</obox-tab>
            ) : (
              <obox-tab value="oix">{t('ext.tab.oix')}</obox-tab>
            )}
          </obox-tabs>

          {effectiveTab === 'installed' && (
            <>
              <obox-input
                allow-clear
                size="sm"
                value={query}
                placeholder={t('ext.searchPlaceholder')}
                onobox-input={(e) => setQuery(String(e.detail?.value ?? ''))}
                onobox-clear={() => setQuery('')}
              >
                <Search slot="prefix" className="w-3.5 h-3.5" />
              </obox-input>

              <obox-segmented
                size="sm"
                value={filter}
                options={[
                  { value: 'all', label: isZh ? '全部' : 'All' },
                  { value: 'system', label: t('ext.systemLabel') },
                  { value: 'user', label: t('ext.userLabel') },
                ]}
                onobox-change={(e) => {
                  const next = String(e.detail?.value ?? 'all') as ExtensionFilter;
                  if (next === 'all' || next === 'system' || next === 'user') setFilter(next);
                }}
              />

              {hasMarketplaceProviders && availableUpdateCount > 0 && (
                <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-amber-500/30 bg-amber-500/10">
                  <span className="text-[11px] font-medium text-amber-500 truncate">
                    {t('ext.market.updatesAvailable', { count: availableUpdateCount })}
                  </span>
                  <obox-button
                    variant="primary"
                    size="xs"
                    loading={updatingAll}
                    disabled={updatingAll || installingId !== null}
                    onClick={() => void handleUpdateAllExtensions()}
                  >
                    {!updatingAll && <ArrowUpCircle className="w-3 h-3" />}
                    {updatingAll ? t('ext.market.updatingAll') : t('ext.market.updateAll')}
                  </obox-button>
                </div>
              )}
            </>
          )}

          {effectiveTab === 'marketplace' && (
            <>
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-md bg-[var(--wb-accent-soft)] text-[var(--wb-accent)] flex items-center justify-center shrink-0">
                  <Store className="w-3.5 h-3.5" />
                </div>
                <div className="flex-1 min-w-0">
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

              <obox-input
                allow-clear
                size="sm"
                value={marketQuery}
                placeholder={t('apps.market.searchPlaceholder')}
                onobox-input={(e) => setMarketQuery(String(e.detail?.value ?? ''))}
                onobox-clear={() => setMarketQuery('')}
              >
                <Search slot="prefix" className="w-3.5 h-3.5" />
              </obox-input>

              <div className="flex items-center gap-1.5 flex-wrap">
                {MARKET_CATEGORIES.map((cat) => {
                  const active = marketCategory === cat;
                  const count = marketCategoryCounts[cat];
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setMarketCategory(cat)}
                      className={`px-2 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer inline-flex items-center gap-1 ${
                        active
                          ? 'bg-[var(--wb-accent-soft)] text-[var(--wb-accent)] border-[var(--wb-accent)]/35'
                          : 'bg-[var(--wb-surface)] text-[var(--wb-text-secondary)] border-[var(--wb-border)] hover:text-[var(--wb-text)] hover:border-[var(--wb-border-strong)]'
                      }`}
                    >
                      {cat === 'themes' && <Palette className="w-3 h-3" />}
                      <span>{t(`apps.category.${cat}`)}</span>
                      {marketItems.length > 0 && (
                        <span className="font-mono text-[10px] opacity-75 tabular-nums">
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {effectiveTab === 'oix' ? (
          <div className="flex-1 overflow-auto p-4 flex flex-col gap-4">
            <div className="flex flex-col gap-2.5">
              <div className="text-xs font-semibold text-[var(--wb-text)]">
                {isZh ? '本地扩展目录' : 'Local Directories'}
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[11px] text-[var(--wb-text-muted)]">
                  {t('ext.systemLabel')}
                </span>
                <div className="px-2.5 py-1.5 rounded-lg bg-[var(--wb-input-bg)] border border-[var(--wb-border)] font-mono text-[11px] text-[var(--wb-text-secondary)] truncate">
                  {extensionsDirectory}
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[11px] text-[var(--wb-text-muted)]">
                  {t('ext.userLabel')}
                </span>
                <div className="px-2.5 py-1.5 rounded-lg bg-[var(--wb-input-bg)] border border-[var(--wb-border)] font-mono text-[11px] text-[var(--wb-text-secondary)] truncate">
                  {userExtensionsDirectory}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2 pt-3 border-t border-[var(--wb-border)]">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--wb-text-secondary)]">
                <span>{isZh ? '已加载扩展包' : 'Loaded Packages'}</span>
                <span className="font-mono text-[11px] text-[var(--wb-text-muted)] tabular-nums">
                  {extensionDiagnostics.length}
                </span>
              </div>
              <div className="flex flex-col gap-1.5">
                {extensionDiagnostics.map((diag) => (
                  <div
                    key={diag.manifestPath}
                    className="px-3 py-2 rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] flex flex-col gap-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-medium text-[var(--wb-text)] truncate">
                        {diag.folderName}
                      </span>
                      {diag.status === 'loaded' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                      )}
                    </div>
                    {diag.author && (
                      <div className="text-[11px] text-[var(--wb-text-muted)] truncate">
                        {diag.isSystem ? t('ext.systemLabel') : t('ext.userLabel')} · {diag.author}
                      </div>
                    )}
                    {diag.error && <div className="text-[11px] text-red-400">{diag.error}</div>}
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : effectiveTab === 'marketplace' ? (
          marketLoading ? (
            <div className="flex-1 flex items-center justify-center p-6">
              <obox-spin tip={t('apps.market.loading')} />
            </div>
          ) : marketError ? (
            <div className="p-4">
              <obox-alert tone="error">{marketError}</obox-alert>
            </div>
          ) : filteredMarketItems.length === 0 ? (
            <div className="flex-1 flex items-center justify-center p-6">
              <obox-empty title={t('apps.market.empty')} />
            </div>
          ) : (
            <VirtualList
              items={filteredMarketItems}
              itemHeight={82}
              className="flex-1 min-h-0"
              getKey={(item) => `${item.providerId || activeProviderId}:${item.id}`}
              renderItem={(item) => {
                const active = selectedMarketItem?.id === item.id;
                const isTheme = isThemeMarketplaceItem(item);
                const categoryKey = isTheme ? 'themes' : item.category || 'custom';
                const installedVer = getInstalledVersion(item.id);
                const hasUpdate = Boolean(
                  installedVer && compareSemver(item.version, installedVer) > 0,
                );
                return (
                  <button
                    type="button"
                    onClick={() => setSelectedMarketId(item.id)}
                    className={`w-full h-full px-3.5 py-2.5 text-left flex items-start gap-3 border-b border-[var(--wb-border)] transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--wb-accent-soft)]'
                        : 'hover:bg-[var(--wb-surface-hover)]'
                    }`}
                  >
                    <div
                      className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                        isTheme
                          ? 'bg-[var(--wb-accent-soft)] border-[var(--wb-accent)]/25 text-[var(--wb-accent)]'
                          : 'bg-[var(--wb-surface)] border-[var(--wb-border)] text-[var(--wb-accent)]'
                      }`}
                    >
                      <WorkbenchIcon
                        name={item.icon || (isTheme ? 'Palette' : 'Package')}
                        className="w-4.5 h-4.5"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-semibold text-[var(--wb-text)] truncate">
                          {rt(item.name)}
                        </span>
                        <span className="font-mono text-[11px] text-[var(--wb-text-muted)] shrink-0">
                          v{item.version}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--wb-text-secondary)] line-clamp-1 mt-0.5 m-0">
                        {rt(item.description)}
                      </p>
                      <div className="text-[11px] text-[var(--wb-text-muted)] mt-1.5 flex items-center justify-between gap-2">
                        <div className="min-w-0 flex items-center gap-1.5 truncate">
                          {isTheme ? (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-[var(--wb-accent-soft)] text-[var(--wb-accent)] font-medium shrink-0">
                              <Palette className="w-2.5 h-2.5" />
                              {t('apps.market.themeBadge')}
                            </span>
                          ) : (
                            <span className="truncate">{t(`apps.category.${categoryKey}`)}</span>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="truncate font-mono">{item.author}</span>
                        </div>
                        {installedVer && (
                          <span
                            className={`shrink-0 ml-auto inline-flex items-center gap-1 font-medium ${
                              hasUpdate ? 'text-amber-500' : 'text-emerald-500'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                hasUpdate ? 'bg-amber-500' : 'bg-emerald-500'
                              }`}
                            />
                            {hasUpdate ? t('apps.market.update') : t('apps.market.installedBadge')}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              }}
            />
          )
        ) : (
          <VirtualList
            items={filteredExtensions}
            itemHeight={76}
            className="flex-1 min-h-0"
            getKey={(rec) => rec.manifest.id}
            renderItem={(rec) => {
              const active = selectedRecord?.manifest.id === rec.manifest.id;
              const needsRestart = restartRequiredExtIds.includes(rec.manifest.id);
              const pendingUpdate = availableUpdates[rec.manifest.id.toLowerCase()];
              return (
                <button
                  type="button"
                  onClick={() => setSelectedId(rec.manifest.id)}
                  className={`w-full h-full px-3.5 py-2.5 text-left flex items-start gap-3 border-b border-[var(--wb-border)] transition-colors cursor-pointer ${
                    active ? 'bg-[var(--wb-accent-soft)]' : 'hover:bg-[var(--wb-surface-hover)]'
                  }`}
                >
                  <div className="w-9 h-9 rounded-xl bg-[var(--wb-surface)] border border-[var(--wb-border)] flex items-center justify-center text-[var(--wb-accent)] shrink-0">
                    <WorkbenchIcon name={rec.manifest.icon} className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-[var(--wb-text)] truncate">
                        {rt(rec.manifest.name)}
                      </span>
                      <span className="font-mono text-[11px] text-[var(--wb-text-muted)] shrink-0">
                        v{rec.manifest.version}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--wb-text-secondary)] line-clamp-1 mt-0.5 m-0">
                      {rt(rec.manifest.description)}
                    </p>
                    <div className="text-[11px] text-[var(--wb-text-muted)] mt-1 flex items-center justify-between gap-2 font-mono">
                      <div className="min-w-0 flex items-center gap-1.5 truncate">
                        <span className="truncate">
                          {rec.manifest.system ? t('ext.systemLabel') : t('ext.userLabel')}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">
                          {rec.manifest.runtime === 'rust'
                            ? t('ext.runtime.rust')
                            : rec.manifest.runtime === 'python'
                              ? t('ext.runtime.python')
                              : t('ext.runtime.js')}
                        </span>
                      </div>
                      <span
                        className={`shrink-0 ml-auto font-sans font-medium inline-flex items-center gap-1 ${
                          needsRestart || pendingUpdate
                            ? 'text-amber-500'
                            : rec.manifest.locked
                              ? 'text-[var(--wb-text-secondary)]'
                              : rec.enabled
                                ? 'text-emerald-500'
                                : 'text-[var(--wb-text-muted)]'
                        }`}
                      >
                        {needsRestart
                          ? t('ext.restartRequired')
                          : pendingUpdate
                            ? `↑ v${pendingUpdate.latestVersion}`
                            : rec.manifest.locked
                              ? t('ext.coreLocked')
                              : rec.enabled
                                ? t('ext.enabledState')
                                : t('ext.disabledState')}
                      </span>
                    </div>
                  </div>
                </button>
              );
            }}
          />
        )}
      </aside>

      <main className="flex-1 min-w-0 overflow-auto">
        {effectiveTab === 'oix' ? (
          <div className="max-w-2xl mx-auto p-8 flex flex-col gap-5">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const droppedFile = e.dataTransfer.files?.[0];
                if (droppedFile) void handleOixFiles(droppedFile);
              }}
              className={`rounded-2xl border-2 border-dashed p-12 flex flex-col items-center justify-center text-center gap-4 transition-all ${
                isDragging
                  ? 'border-[var(--wb-accent)] bg-[var(--wb-accent-soft)]'
                  : 'border-[var(--wb-border-strong)] bg-[var(--wb-surface)] hover:border-[var(--wb-accent)]/50'
              }`}
            >
              <div className="w-14 h-14 rounded-2xl bg-[var(--wb-accent-soft)] border border-[var(--wb-accent)]/20 flex items-center justify-center text-[var(--wb-accent)]">
                <FileArchive className="w-7 h-7" />
              </div>
              <div className="text-sm font-semibold text-[var(--wb-text)]">
                {t('ext.oix.dropTitle')}
              </div>
              <obox-button
                variant="primary"
                size="md"
                onClick={() => void handlePickOixClick()}
              >
                <PackagePlus className="w-4 h-4" />
                {t('ext.oix.selectBtn')}
              </obox-button>
            </div>

            {oixStatus && (
              <obox-alert tone={oixStatus.tone}>
                <span className="break-all leading-relaxed">{oixStatus.message}</span>
                {oixStatus.requiresRestart && (
                  <obox-button
                    slot="actions"
                    variant="primary"
                    size="sm"
                    onClick={() => void restartApp()}
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    {t('ext.restartApp')}
                  </obox-button>
                )}
                {oixStatus.tone !== 'error' && oixStatus.extensionId && (
                  <obox-button
                    slot="actions"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSelectedId(oixStatus.extensionId!);
                      setTab('installed');
                    }}
                  >
                    {isZh ? '查看扩展' : 'Inspect'}
                  </obox-button>
                )}
              </obox-alert>
            )}
          </div>
        ) : effectiveTab === 'marketplace' ? (
          activeMarketDetail ? (
            (() => {
              const isThemeDetail = isThemeMarketplaceItem(activeMarketDetail);
              const categoryKey = isThemeDetail ? 'themes' : activeMarketDetail.category || 'custom';
              const installedRecord = extensions.find(
                (e) =>
                  e.installed &&
                  (e.manifest.id === activeMarketDetail.id ||
                    e.manifest.id.toLowerCase() === activeMarketDetail.id.toLowerCase()),
              );
              const installedVer = installedRecord?.manifest.version ?? getInstalledVersion(activeMarketDetail.id);
              const canUninstall = Boolean(
                installedRecord && !installedRecord.manifest.system && !installedRecord.manifest.locked,
              );
              const hasUpdate = Boolean(
                installedVer && compareSemver(activeMarketDetail.version, installedVer) > 0,
              );
              const homepageUrl = activeMarketDetail.homepage || activeMarketDetail.repository;
              const matchingApp = registeredApps.find(
                (entry) =>
                  (entry.extensionId === activeMarketDetail.id ||
                    entry.extensionId.toLowerCase() === activeMarketDetail.id.toLowerCase()) &&
                  !entry.app.hidden,
              );
              return (
                <div className="max-w-4xl mx-auto p-6 flex flex-col gap-5">
                  {restartRequiredExtIds.length > 0 && (
                    <obox-alert tone="warning">
                      <span className="leading-relaxed">
                        {t('ext.restartBanner', { count: restartRequiredExtIds.length })}
                      </span>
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

                  <div className="rounded-xl border border-[var(--wb-border)] bg-[var(--wb-surface)] p-5 flex items-start justify-between gap-4 flex-wrap">
                    <div className="flex items-start gap-4 min-w-0 flex-1">
                      <div
                        className={`w-14 h-14 rounded-2xl border flex items-center justify-center shrink-0 ${
                          isThemeDetail
                            ? 'bg-[var(--wb-accent-soft)] border-[var(--wb-accent)]/25 text-[var(--wb-accent)]'
                            : 'bg-[var(--wb-surface-elevated)] border-[var(--wb-border)] text-[var(--wb-accent)]'
                        }`}
                      >
                        <WorkbenchIcon
                          name={activeMarketDetail.icon || (isThemeDetail ? 'Palette' : 'Package')}
                          className="w-7 h-7"
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h2 className="text-lg font-semibold text-[var(--wb-text)] m-0">
                            {rt(activeMarketDetail.name)}
                          </h2>
                          <obox-tag tone="neutral">v{activeMarketDetail.version}</obox-tag>
                          {isThemeDetail ? (
                            <obox-tag tone="accent">
                              <Palette className="w-3 h-3 inline mr-0.5" />
                              {t('apps.market.themeBadge')}
                            </obox-tag>
                          ) : (
                            <obox-tag tone="accent">{t(`apps.category.${categoryKey}`)}</obox-tag>
                          )}
                          {installedVer && (
                            <obox-tag tone={hasUpdate ? 'warning' : 'success'}>
                              {hasUpdate
                                ? t('apps.market.updateAvailable', { version: installedVer })
                                : t('apps.market.installedBadge')}
                            </obox-tag>
                          )}
                        </div>
                        <div className="text-xs text-[var(--wb-text-muted)] mt-1.5 flex items-center gap-2 flex-wrap font-mono">
                          <span>{activeMarketDetail.id}</span>
                          {activeMarketDetail.author && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{activeMarketDetail.author}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>
                            {activeMarketDetail.runtime === 'rust'
                              ? t('ext.runtime.rust')
                              : activeMarketDetail.runtime === 'python'
                                ? t('ext.runtime.python')
                                : t('ext.runtime.js')}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--wb-text-secondary)] mt-2.5 leading-relaxed max-w-2xl m-0">
                          {rt(activeMarketDetail.description)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap shrink-0">
                      <obox-button
                        variant={hasUpdate || !installedVer ? 'primary' : 'secondary'}
                        size="sm"
                        loading={installingId === activeMarketDetail.id}
                        disabled={installingId !== null || updatingAll || uninstalling}
                        onClick={() => void handleInstallMarketplaceItem(activeMarketDetail)}
                      >
                        {installingId !== activeMarketDetail.id && (
                          <Download className="w-3.5 h-3.5" />
                        )}
                        {installingId === activeMarketDetail.id
                          ? t('apps.market.installing')
                          : hasUpdate
                            ? t('apps.market.update')
                            : installedVer
                              ? t('apps.market.reinstall')
                              : t('apps.market.install')}
                      </obox-button>
                      {canUninstall && installedRecord && (
                        <obox-button
                          variant="danger"
                          size="sm"
                          disabled={installingId !== null || updatingAll || uninstalling}
                          onClick={() =>
                            setPendingUninstall({
                              id: installedRecord.manifest.id,
                              name: rt(installedRecord.manifest.name),
                              version: installedRecord.manifest.version,
                            })
                          }
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          {t('ext.uninstall')}
                        </obox-button>
                      )}
                      {matchingApp && (
                        <obox-button
                          variant="secondary"
                          size="sm"
                          onClick={() => openApp(matchingApp.app.id)}
                        >
                          {t('apps.launchDefault')}
                        </obox-button>
                      )}
                      {homepageUrl && /^https?:\/\//i.test(homepageUrl) && (
                        <obox-button
                          variant="secondary"
                          size="sm"
                          title={t('apps.detail.openHomepage')}
                          onClick={() => void oboxApi.env.openExternal(homepageUrl)}
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </obox-button>
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[var(--wb-border)] bg-[var(--wb-surface)] p-6">
                    {marketReadmeLoading ? (
                      <div className="py-12 flex items-center justify-center">
                        <obox-spin tip={t('apps.detail.loadingReadme')} />
                      </div>
                    ) : marketReadmeError ? (
                      <obox-alert tone="warning">{marketReadmeError}</obox-alert>
                    ) : marketReadmeContent.trim() ? (
                      <MarkdownView
                        content={marketReadmeContent}
                        onOpenLink={(url) => void oboxApi.env.openExternal(url)}
                      />
                    ) : (
                      <obox-empty title={t('apps.detail.noReadme')} />
                    )}
                  </div>
                </div>
              );
            })()
          ) : (
            <div className="h-full flex items-center justify-center p-6">
              {marketLoading ? (
                <obox-spin tip={t('apps.market.loading')} />
              ) : (
                <obox-empty title={t('apps.market.empty')} />
              )}
            </div>
          )
        ) : selectedRecord ? (
          <div className="max-w-4xl mx-auto p-6 flex flex-col gap-5">
            {restartRequiredExtIds.length > 0 && (
              <obox-alert tone="warning">
                <span className="leading-relaxed">
                  {t('ext.restartBanner', { count: restartRequiredExtIds.length })}
                </span>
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
            <div className="rounded-xl border border-[var(--wb-border)] bg-[var(--wb-surface)] p-5 flex items-start justify-between gap-4 flex-wrap">
              <div className="flex items-start gap-4 min-w-0 flex-1">
                <div className="w-14 h-14 rounded-2xl bg-[var(--wb-surface-elevated)] border border-[var(--wb-border)] flex items-center justify-center text-[var(--wb-accent)] shrink-0">
                  <WorkbenchIcon name={selectedRecord.manifest.icon} className="w-7 h-7" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-lg font-semibold text-[var(--wb-text)] m-0">
                      {rt(selectedRecord.manifest.name)}
                    </h2>
                    <obox-tag tone="neutral">v{selectedRecord.manifest.version}</obox-tag>
                    {availableUpdates[selectedRecord.manifest.id.toLowerCase()] && (
                      <obox-tag tone="warning">
                        → v{availableUpdates[selectedRecord.manifest.id.toLowerCase()].latestVersion}
                      </obox-tag>
                    )}
                  </div>
                  <div className="text-xs text-[var(--wb-text-muted)] mt-1.5 flex items-center gap-2 flex-wrap font-mono">
                    <span>
                      {selectedRecord.manifest.system ? t('ext.systemLabel') : t('ext.userLabel')}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {selectedRecord.manifest.runtime === 'rust'
                        ? t('ext.runtime.rust')
                        : selectedRecord.manifest.runtime === 'python'
                          ? t('ext.runtime.python')
                          : t('ext.runtime.js')}
                    </span>
                    {(selectedRecord.manifest.target ||
                      (selectedRecord.manifest.targets &&
                        selectedRecord.manifest.targets.length > 0)) && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          target:{' '}
                          {selectedRecord.manifest.target ??
                            selectedRecord.manifest.targets?.join(', ')}
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{selectedRecord.manifest.author}</span>
                  </div>
                  <p className="text-xs text-[var(--wb-text-secondary)] mt-2.5 leading-relaxed max-w-2xl m-0">
                    {rt(selectedRecord.manifest.description)}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap shrink-0">
                {restartRequiredExtIds.includes(selectedRecord.manifest.id) && (
                  <obox-button variant="primary" size="sm" onClick={() => void restartApp()}>
                    <RotateCw className="w-3.5 h-3.5" />
                    {t('ext.restartApp')}
                  </obox-button>
                )}
                {availableUpdates[selectedRecord.manifest.id.toLowerCase()] && (
                  <obox-button
                    variant="primary"
                    size="sm"
                    loading={installingId === selectedRecord.manifest.id}
                    disabled={installingId !== null || updatingAll}
                    onClick={() =>
                      void handleUpdateInstalledExtension(
                        availableUpdates[selectedRecord.manifest.id.toLowerCase()],
                      )
                    }
                  >
                    {installingId !== selectedRecord.manifest.id && (
                      <ArrowUpCircle className="w-3.5 h-3.5" />
                    )}
                    {installingId === selectedRecord.manifest.id
                      ? t('apps.market.installing')
                      : t('ext.market.updateTo', {
                          version:
                            availableUpdates[selectedRecord.manifest.id.toLowerCase()]
                              .latestVersion,
                        })}
                  </obox-button>
                )}
                {selectedRecord.manifest.locked ? (
                  <obox-tag tone="neutral">{t('ext.coreLocked')}</obox-tag>
                ) : (
                  <>
                    <obox-button
                      variant={selectedRecord.enabled ? 'secondary' : 'primary'}
                      size="sm"
                      onClick={() => toggleExtensionEnabled(selectedRecord.manifest.id)}
                    >
                      {selectedRecord.enabled ? t('ext.disable') : t('ext.enable')}
                    </obox-button>
                    {!selectedRecord.manifest.system && (
                      <obox-button
                        variant="danger"
                        size="sm"
                        onClick={() =>
                          setPendingUninstall({
                            id: selectedRecord.manifest.id,
                            name: rt(selectedRecord.manifest.name),
                            version: selectedRecord.manifest.version,
                          })
                        }
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        {t('ext.uninstall')}
                      </obox-button>
                    )}
                  </>
                )}
              </div>
            </div>

            <obox-tabs
              variant="line"
              value={detailTab}
              onobox-change={(e) => {
                const next = String(e.detail?.value ?? 'readme');
                if (next === 'readme' || next === 'overview' || next === 'manifest') {
                  setDetailTab(next);
                }
              }}
            >
              <obox-tab value="readme">{t('ext.readme')}</obox-tab>
              <obox-tab value="overview">{t('ext.contributions')}</obox-tab>
              <obox-tab value="manifest">{t('ext.manifestJson')}</obox-tab>
            </obox-tabs>

            {detailTab === 'readme' ? (
              <div className="rounded-xl border border-[var(--wb-border)] bg-[var(--wb-surface)] p-6">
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
                  <obox-empty title={t('ext.readmeEmpty')} />
                )}
              </div>
            ) : detailTab === 'overview' ? (
              <div className="flex flex-col gap-5">
                {selectedRecord.manifest.contributes.activityBar && (
                  <section className="flex flex-col gap-2">
                    <h3 className="text-xs font-semibold text-[var(--wb-text-secondary)]">
                      {t('ext.contrib.activityBar')}
                    </h3>
                    <div className="rounded-xl border border-[var(--wb-border)] bg-[var(--wb-surface)] divide-y divide-[var(--wb-border)]">
                      {selectedRecord.manifest.contributes.activityBar.map((item) => (
                        <div
                          key={item.id}
                          className="px-4 py-2.5 flex items-center justify-between text-xs"
                        >
                          <div className="flex items-center gap-2.5">
                            <WorkbenchIcon
                              name={item.icon}
                              className="w-4 h-4 text-[var(--wb-accent)]"
                            />
                            <span className="font-medium">{rt(item.title)}</span>
                          </div>
                          <span className="font-mono text-[11px] text-[var(--wb-text-muted)]">
                            {item.actionType}:{item.targetId}
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {selectedRecord.manifest.contributes.views && (
                  <section className="flex flex-col gap-2">
                    <h3 className="text-xs font-semibold text-[var(--wb-text-secondary)]">
                      {t('ext.contrib.views')}
                    </h3>
                    <div className="rounded-xl border border-[var(--wb-border)] bg-[var(--wb-surface)] divide-y divide-[var(--wb-border)]">
                      {selectedRecord.manifest.contributes.views.map((view) => (
                        <div
                          key={view.id}
                          className="px-4 py-2.5 flex items-center justify-between text-xs"
                        >
                          <span className="font-medium">{rt(view.title)}</span>
                          <span className="font-mono text-[11px] text-[var(--wb-text-muted)]">
                            {view.id} · {view.entry}
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {selectedRecord.manifest.contributes.statusBar && (
                  <section className="flex flex-col gap-2">
                    <h3 className="text-xs font-semibold text-[var(--wb-text-secondary)]">
                      {t('ext.contrib.statusBar')}
                    </h3>
                    <div className="rounded-xl border border-[var(--wb-border)] bg-[var(--wb-surface)] divide-y divide-[var(--wb-border)]">
                      {selectedRecord.manifest.contributes.statusBar.map((item) => (
                        <div
                          key={item.id}
                          className="px-4 py-2.5 flex items-center justify-between text-xs"
                        >
                          <span className="font-medium">{rt(item.text)}</span>
                          <span className="font-mono text-[11px] text-[var(--wb-text-muted)]">
                            align:{item.alignment} · priority:{item.priority ?? 0}
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {selectedRecord.manifest.contributes.apps && (
                  <section className="flex flex-col gap-2">
                    <h3 className="text-xs font-semibold text-[var(--wb-text-secondary)]">
                      {t('ext.contrib.apps')}
                    </h3>
                    <div className="rounded-xl border border-[var(--wb-border)] bg-[var(--wb-surface)] divide-y divide-[var(--wb-border)]">
                      {selectedRecord.manifest.contributes.apps.map((app) => (
                        <div
                          key={app.id}
                          className="px-4 py-3 flex items-center justify-between gap-4 text-xs"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <WorkbenchIcon
                              name={app.icon}
                              className="w-4 h-4 text-[var(--wb-accent)] shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="font-medium text-[var(--wb-text)]">
                                {rt(app.name)}
                              </div>
                              <div className="text-[11px] text-[var(--wb-text-muted)] truncate">
                                {rt(app.shortDescription)}
                              </div>
                            </div>
                          </div>
                          {selectedRecord.enabled && (
                            <obox-button
                              variant="secondary"
                              size="xs"
                              onClick={() => openApp(app.id)}
                            >
                              {t('apps.launchDefault')}
                            </obox-button>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {selectedRecord.manifest.contributes.themes && (
                  <section className="flex flex-col gap-2">
                    <h3 className="text-xs font-semibold text-[var(--wb-text-secondary)]">
                      {t('ext.contrib.themes')}
                    </h3>
                    <div className="rounded-xl border border-[var(--wb-border)] bg-[var(--wb-surface)] divide-y divide-[var(--wb-border)]">
                      {selectedRecord.manifest.contributes.themes.map((th) => (
                        <div
                          key={th.id}
                          className="px-4 py-3 flex items-center justify-between gap-4 text-xs"
                        >
                          <div className="flex items-center gap-3">
                            <span
                              className="w-5 h-5 rounded border border-[var(--wb-border-strong)] shrink-0"
                              style={{
                                backgroundColor: th.tokens.bg,
                                boxShadow: `inset 0 0 0 3px ${th.tokens.accent}`,
                              }}
                            />
                            <div>
                              <div className="font-medium">{rt(th.label)}</div>
                              <div className="text-[11px] text-[var(--wb-text-muted)] font-mono">
                                {th.id} · {th.type}
                              </div>
                            </div>
                          </div>
                          {selectedRecord.enabled && (
                            <obox-button
                              variant="secondary"
                              size="xs"
                              onClick={() => updateSetting('workbench.colorTheme', th.id)}
                            >
                              {isZh ? '立即应用' : 'Apply Theme'}
                            </obox-button>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>
                )}
                {selectedRecord.manifest.contributes.searchProviders &&
                  selectedRecord.manifest.contributes.searchProviders.length > 0 && (
                    <section className="flex flex-col gap-2">
                      <h3 className="text-xs font-semibold text-[var(--wb-text-secondary)]">
                        {t('ext.contrib.searchProviders')}
                      </h3>
                      <div className="rounded-xl border border-[var(--wb-border)] bg-[var(--wb-surface)] divide-y divide-[var(--wb-border)]">
                        {selectedRecord.manifest.contributes.searchProviders.map((provider) => (
                          <div
                            key={provider.id}
                            className="px-4 py-2.5 flex items-center justify-between gap-4 text-xs"
                          >
                            <span className="font-medium">{rt(provider.title)}</span>
                            <span className="font-mono text-[11px] text-[var(--wb-text-muted)] truncate">
                              {provider.searchCommand}
                            </span>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                {selectedRecord.manifest.contributes.marketplaceProviders &&
                  selectedRecord.manifest.contributes.marketplaceProviders.length > 0 && (
                    <section className="flex flex-col gap-2">
                      <h3 className="text-xs font-semibold text-[var(--wb-text-secondary)]">
                        {t('ext.contrib.marketplaceProviders')}
                      </h3>
                      <div className="rounded-xl border border-[var(--wb-border)] bg-[var(--wb-surface)] divide-y divide-[var(--wb-border)]">
                        {selectedRecord.manifest.contributes.marketplaceProviders.map((provider) => (
                          <div
                            key={provider.id}
                            className="px-4 py-2.5 flex items-center justify-between gap-4 text-xs"
                          >
                            <span className="font-medium">{rt(provider.name)}</span>
                            <span className="font-mono text-[11px] text-[var(--wb-text-muted)] truncate">
                              {[
                                provider.listCommand,
                                provider.downloadCommand || provider.installCommand,
                                provider.checkUpdatesCommand,
                                provider.updateCommand,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                {selectedRecord.manifest.contributes.updateProviders &&
                  selectedRecord.manifest.contributes.updateProviders.length > 0 && (
                    <section className="flex flex-col gap-2">
                      <h3 className="text-xs font-semibold text-[var(--wb-text-secondary)]">
                        {t('ext.contrib.updateProviders')}
                      </h3>
                      <div className="rounded-xl border border-[var(--wb-border)] bg-[var(--wb-surface)] divide-y divide-[var(--wb-border)]">
                        {selectedRecord.manifest.contributes.updateProviders.map((provider) => (
                          <div
                            key={provider.id}
                            className="px-4 py-2.5 flex items-center justify-between gap-4 text-xs"
                          >
                            <span className="font-medium">{rt(provider.name)}</span>
                            <span className="font-mono text-[11px] text-[var(--wb-text-muted)] truncate">
                              {provider.checkCommand} · {provider.downloadCommand}
                            </span>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
              </div>
            ) : (
              <pre className="p-4 rounded-xl border border-[var(--wb-border)] bg-[var(--wb-input-bg)] font-mono text-xs leading-6 overflow-auto select-text m-0">
                {JSON.stringify(
                  {
                    ...selectedRecord.manifest,
                    contributes: {
                      activityBar: selectedRecord.manifest.contributes.activityBar,
                      views: selectedRecord.manifest.contributes.views?.map(
                        ({ component: _c, ...rest }) => rest,
                      ),
                      statusBar: selectedRecord.manifest.contributes.statusBar?.map(
                        ({ render: _r, onClick: _o, ...rest }) => rest,
                      ),
                      apps: selectedRecord.manifest.contributes.apps?.map(
                        ({ component: _c, inlineHtml, ...rest }) => ({
                          ...rest,
                          inlineHtml: inlineHtml ? `<${inlineHtml.length} bytes HTML>` : undefined,
                        }),
                      ),
                      themes: selectedRecord.manifest.contributes.themes?.map((th) => ({
                        id: th.id,
                        label: th.label,
                        type: th.type,
                      })),
                      searchProviders: selectedRecord.manifest.contributes.searchProviders,
                      marketplaceProviders: selectedRecord.manifest.contributes.marketplaceProviders,
                      updateProviders: selectedRecord.manifest.contributes.updateProviders,
                    },
                  },
                  null,
                  2,
                )}
              </pre>
            )}
          </div>
        ) : (
          <div className="h-full flex items-center justify-center text-xs text-[var(--wb-text-muted)]">
            {t('ext.selectHint')}
          </div>
        )}
      </main>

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
    </div>
  );
}
