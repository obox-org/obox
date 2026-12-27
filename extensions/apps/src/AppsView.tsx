import {
  AppWindow,
  ArrowLeft,
  PackagePlus,
  PanelRight,
  PictureInPicture2,
  Pin,
  PinOff,
  Search,
} from 'lucide-react';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  ExtensionContextProvider,
  SandboxMicroApp,
  useWorkbench,
  VirtualList,
  WorkbenchIcon,
  type RegisteredAppItem,
} from '@obox/api';

const CATEGORIES = ['all', 'developer', 'utilities', 'productivity', 'custom'] as const;

function AppCard({
  item,
  pinned,
  onTogglePin,
  onOpen,
}: {
  item: RegisteredAppItem;
  pinned: boolean;
  onTogglePin: () => void;
  onOpen: (mode?: 'window' | 'modal' | 'embedded') => void;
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

        <button
          type="button"
          onClick={onTogglePin}
          title={t(pinned ? 'apps.unpinApp' : 'apps.pinApp')}
          aria-label={t(pinned ? 'apps.unpinApp' : 'apps.pinApp')}
          className={`p-1.5 rounded-md transition-colors shrink-0 cursor-pointer ${
            pinned
              ? 'text-[var(--wb-accent)] bg-[var(--wb-accent-soft)]'
              : 'text-[var(--wb-text-muted)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)]'
          }`}
        >
          {pinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
        </button>
      </div>

      <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--wb-border)]">
        <span className="text-[11px] text-[var(--wb-text-muted)] truncate">
          {rt(extensionName)} · {t(`apps.category.${app.category}`)}
        </span>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onOpen('window')}
            title={t('apps.openWindow')}
            className="p-1.5 rounded-md text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)] transition-colors cursor-pointer"
          >
            <AppWindow className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onOpen('modal')}
            title={t('apps.openModal')}
            className="p-1.5 rounded-md text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)] transition-colors cursor-pointer"
          >
            <PictureInPicture2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onOpen('embedded')}
            title={t('apps.openEmbedded')}
            className="p-1.5 rounded-md text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)] transition-colors cursor-pointer"
          >
            <PanelRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

export default function AppsView() {
  const {
    registeredApps,
    embeddedAppId,
    setEmbeddedAppId,
    pinnedAppIds,
    togglePinApp,
    openApp,
    openWindows,
    setActiveView,
    installOixFile,
    pickAndInstallOixFile,
    electronBridge,
    locale,
    activeTheme,
    getExtensionContext,
    t,
    rt,
  } = useWorkbench();

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('all');
  const oixInputRef = useRef<HTMLInputElement | null>(null);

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
      if (category !== 'all' && item.app.category !== category) return false;
      if (!q) return true;
      return (
        rt(item.app.name).toLowerCase().includes(q) ||
        rt(item.app.shortDescription).toLowerCase().includes(q) ||
        rt(item.extensionName).toLowerCase().includes(q)
      );
    });
  }, [category, query, rt, visibleApps]);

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
  }, [embeddedEntry]);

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
            <button
              type="button"
              onClick={() => setEmbeddedAppId(null)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {t('apps.backToHub')}
            </button>
            <span className="text-[var(--wb-border-strong)]" aria-hidden="true">
              |
            </span>
            <WorkbenchIcon name={app.icon} className="w-4 h-4 text-[var(--wb-accent)] shrink-0" />
            <span className="text-sm font-semibold text-[var(--wb-text)] truncate">{rt(app.name)}</span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setEmbeddedAppId(null);
                openApp(app.id, 'window');
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs border border-[var(--wb-border)] bg-[var(--wb-bg)] hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <AppWindow className="w-3.5 h-3.5" />
              {t('apps.popoutWindow')}
            </button>
            <button
              type="button"
              onClick={() => {
                setEmbeddedAppId(null);
                openApp(app.id, 'modal');
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs border border-[var(--wb-border)] bg-[var(--wb-bg)] hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <PictureInPicture2 className="w-3.5 h-3.5" />
              {t('apps.switchModal')}
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-hidden">
          {EmbeddedComp ? (
            <ExtensionContextProvider value={extContext}>
              <Suspense
                fallback={
                  <div className="h-full flex items-center justify-center text-xs text-[var(--wb-text-muted)]">
                    Loading...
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

  return (
    <div className="h-full overflow-auto bg-[var(--wb-bg)]">
      <div className="max-w-6xl mx-auto px-6 py-6 flex flex-col gap-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-[var(--wb-border)]">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-[var(--wb-text)]">
              {t('apps.title')}
            </h1>
            <p className="text-xs text-[var(--wb-text-secondary)] mt-1">{t('apps.subtitle')}</p>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <div className="relative w-64">
              <Search className="w-3.5 h-3.5 text-[var(--wb-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('apps.searchPlaceholder')}
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] text-[var(--wb-text)] placeholder:text-[var(--wb-text-muted)] outline-none focus:border-[var(--wb-accent)]"
              />
            </div>
            <button
              type="button"
              onClick={() => void handleInstallFromOixClick()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-surface)] hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <PackagePlus className="w-3.5 h-3.5 text-[var(--wb-accent)]" />
              {t('apps.installOix')}
            </button>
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
              <span className="text-xs text-[var(--wb-text-secondary)] font-mono tabular-nums whitespace-nowrap">
                {t('apps.runningCount')}: {openWindows.length}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--wb-surface)] border border-[var(--wb-border)]">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  category === cat
                    ? 'bg-[var(--wb-accent)] text-[var(--wb-accent-fg)]'
                    : 'text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)]'
                }`}
              >
                {t(`apps.category.${cat}`)}
              </button>
            ))}
          </div>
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
            <div className="rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] p-10 text-center flex flex-col items-center gap-3">
              <p className="text-sm font-medium text-[var(--wb-text)]">{t('apps.empty')}</p>
              <p className="text-xs text-[var(--wb-text-muted)] max-w-md">{t('apps.emptyHint')}</p>
              <button
                type="button"
                onClick={() => setActiveView('extensions')}
                className="mt-1 px-4 py-2 text-xs font-medium rounded-md bg-[var(--wb-accent)] text-[var(--wb-accent-fg)] hover:bg-[var(--wb-accent-hover)] transition-colors cursor-pointer"
              >
                {t('apps.goExtensions')}
              </button>
            </div>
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
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
