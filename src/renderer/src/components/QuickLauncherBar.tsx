import {
  AppWindow,
  CornerDownLeft,
  FolderOpen,
  Loader2,
  RefreshCw,
  Search,
  Terminal,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useWorkbench } from '../core/ExtensionHost';
import type { PaletteAction } from '../core/hooks/usePaletteActions';
import {
  formatFileSize,
  getFileEntryIcon,
  useUnifiedSearch,
} from '../core/hooks/useUnifiedSearch';
import type { SearchProviderEntry } from '../core/types';
import { OboxBrandIcon } from './OboxBrandIcon';
import { VirtualList } from './VirtualList';

/**
 * Background-free Quick Launcher search box retained after closing the main window to tray.
 * Tightly wraps only the visible search box & dropdown content, resizing the native window
 * dynamically via ResizeObserver with zero extra space occupied.
 */
export function QuickLauncherBar({
  standalone = false,
  onRestoreMain,
  onCloseLauncher,
}: {
  standalone?: boolean;
  onRestoreMain?: () => void;
  onCloseLauncher?: () => void;
}) {
  const { electronBridge, rescanLocalExtensions, t, rt } = useWorkbench();

  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const lastMeasuredHeightRef = useRef<number>(0);

  const {
    isCommandMode,
    fileQuery,
    commandResults,
    fileResults,
    totalFileMatches,
    searchDurationMs,
    isSearchingFiles,
    hasSearchProvider,
    activeProvider,
    statusProvider,
    providers,
    indexStatus,
    incrementalIndex,
    openFileEntry,
    revealFileEntry,
  } = useUnifiedSearch(query, true, 40);

  const itemCount = isCommandMode ? commandResults.length : fileResults.length;
  const showResults = expanded || query.trim().length > 0;

  const syncStandaloneWindowHeight = useCallback(() => {
    if (!standalone) return;
    const el = cardRef.current;
    if (!el) return;
    const exactHeight = Math.ceil(el.getBoundingClientRect().height);
    if (exactHeight > 0 && exactHeight !== lastMeasuredHeightRef.current) {
      lastMeasuredHeightRef.current = exactHeight;
      void electronBridge.resizeLauncher(exactHeight);
    }
  }, [electronBridge, standalone]);

  useEffect(() => {
    inputRef.current?.focus();
    let rafId: number | null = null;
    const unsub = electronBridge.onLauncherShown(() => {
      setQuery('');
      setExpanded(false);
      setSelectedIndex(0);
      lastMeasuredHeightRef.current = 0;
      void rescanLocalExtensions(true);
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = null;
        syncStandaloneWindowHeight();
        inputRef.current?.focus();
      });
    });
    const onFocus = () => {
      if (standalone) {
        void rescanLocalExtensions(true);
      }
    };
    window.addEventListener('focus', onFocus);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      unsub();
      window.removeEventListener('focus', onFocus);
    };
  }, [electronBridge, rescanLocalExtensions, standalone, syncStandaloneWindowHeight]);

  useEffect(() => {
    if (selectedIndex >= itemCount && itemCount > 0) {
      setSelectedIndex(0);
    }
  }, [itemCount, selectedIndex]);

  // Strictly observe the visible card DOM height and shrink/grow the native BrowserWindow to match pixel-for-pixel
  useLayoutEffect(() => {
    if (!standalone) return;
    const el = cardRef.current;
    if (!el) return;

    syncStandaloneWindowHeight();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      syncStandaloneWindowHeight();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [standalone, syncStandaloneWindowHeight, showResults, itemCount, isCommandMode, hasSearchProvider]);

  // Ensure html, body, and #root remain 100% transparent and content-sized in standalone mode
  useEffect(() => {
    if (!standalone) return;
    document.documentElement.classList.add('launcher-window');
    document.documentElement.style.colorScheme = 'normal';
    document.documentElement.style.backgroundColor = 'rgba(0, 0, 0, 0)';
    document.body.style.backgroundColor = 'rgba(0, 0, 0, 0)';
    return () => {
      document.documentElement.classList.remove('launcher-window');
      document.documentElement.style.backgroundColor = '';
      document.body.style.backgroundColor = '';
    };
  }, [standalone]);

  const handleRestoreMain = () => {
    if (standalone) {
      void electronBridge.showMainWindow();
    } else {
      onRestoreMain?.();
    }
  };

  const handleCloseLauncher = () => {
    setQuery('');
    setExpanded(false);
    setSelectedIndex(0);
    if (standalone) {
      void electronBridge.hideLauncher();
    } else {
      onCloseLauncher?.();
    }
  };

  const executeCommand = (action: PaletteAction) => {
    setQuery('');
    setExpanded(false);
    setSelectedIndex(0);

    if (standalone) {
      void electronBridge.dispatchLauncherAction({
        kind: action.kind,
        targetId: action.targetId,
        restoreMain: action.restoreMain,
      });
      return;
    }

    action.run();
    if (action.restoreMain) {
      onRestoreMain?.();
    }
  };

  const executeFile = (entry: SearchProviderEntry, revealOnly = false) => {
    setQuery('');
    setExpanded(false);
    setSelectedIndex(0);
    if (revealOnly) {
      void revealFileEntry(entry);
    } else {
      void openFileEntry(entry);
    }
  };

  const switchToCommandMode = () => {
    setQuery('> ');
    setExpanded(true);
    setSelectedIndex(0);
    inputRef.current?.focus();
  };

  const searchPlaceholder = activeProvider?.placeholder
    ? rt(activeProvider.placeholder)
    : t('palette.placeholder');

  const modeBadgeLabel = isCommandMode
    ? t('search.modeCommands')
    : providers.length > 1
      ? t('search.modeAll')
      : activeProvider
        ? rt(activeProvider.title)
        : t('search.modeFiles');

  return (
    <div
      className={
        standalone
          ? 'w-full p-0 m-0 bg-transparent flex flex-col overflow-hidden'
          : 'w-full max-w-[620px] mx-auto flex flex-col'
      }
    >
      <div
        ref={cardRef}
        className={`w-full rounded-xl border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] bg-clip-padding overflow-hidden flex flex-col ${
          standalone ? '' : 'shadow-2xl'
        }`}
      >
        {/* Search-box-only row (background-free floating search bar) */}
        <div className="h-[54px] px-3.5 flex items-center gap-2.5 bg-transparent">
          <div
            className="electron-drag flex items-center gap-2 shrink-0 cursor-move"
            title="obox"
          >
            <OboxBrandIcon className="w-6 h-6" />
          </div>

          {isCommandMode ? (
            <Terminal className="w-4 h-4 text-[var(--wb-accent)] shrink-0" />
          ) : (
            <Search className="w-4 h-4 text-[var(--wb-text-muted)] shrink-0" />
          )}

          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
              if (e.target.value.trim().length > 0) {
                setExpanded(true);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (!showResults) {
                  setExpanded(true);
                  setSelectedIndex(0);
                } else {
                  setSelectedIndex((i) => Math.min(i + 1, Math.max(0, itemCount - 1)));
                }
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIndex((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                if (!showResults && itemCount > 0) {
                  setExpanded(true);
                } else if (isCommandMode && commandResults[selectedIndex]) {
                  executeCommand(commandResults[selectedIndex]);
                } else if (!isCommandMode && fileResults[selectedIndex]) {
                  executeFile(fileResults[selectedIndex], e.ctrlKey || e.metaKey);
                }
              } else if (e.key === 'Escape') {
                e.preventDefault();
                if (showResults || query) {
                  setQuery('');
                  setExpanded(false);
                  setSelectedIndex(0);
                } else {
                  handleCloseLauncher();
                }
              } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                setExpanded((prev) => !prev);
              }
            }}
            placeholder={searchPlaceholder}
            className="flex-1 bg-transparent outline-none text-sm text-[var(--wb-text)] placeholder:text-[var(--wb-text-muted)] electron-no-drag"
          />

          <span
            className={`text-[10px] font-medium px-1.5 py-0.5 rounded border shrink-0 select-none electron-no-drag ${
              isCommandMode
                ? 'border-[var(--wb-accent)] text-[var(--wb-accent)] bg-[var(--wb-accent-soft)]'
                : 'border-[var(--wb-border)] text-[var(--wb-text-muted)] bg-[var(--wb-surface)]'
            }`}
          >
            {modeBadgeLabel}
          </span>

          <div className="flex items-center gap-1 shrink-0 electron-no-drag">
            <button
              type="button"
              onClick={handleRestoreMain}
              title={t('tray.openMain')}
              aria-label={t('tray.openMain')}
              className="p-1.5 rounded-md text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)] transition-colors cursor-pointer"
            >
              <AppWindow className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleCloseLauncher}
              title={t('launcher.close')}
              aria-label={t('launcher.close')}
              className="p-1.5 rounded-md text-[var(--wb-text-secondary)] hover:text-white hover:bg-red-600 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Dropdown Results */}
        {showResults && (
          <>
            <div className="border-t border-[var(--wb-border)] max-h-80 overflow-hidden py-1.5">
              {isCommandMode ? (
                commandResults.length === 0 ? (
                  <div className="px-4 py-6 text-center text-xs text-[var(--wb-text-muted)]">
                    {t('palette.empty')}
                  </div>
                ) : (
                  <VirtualList
                    items={commandResults}
                    itemHeight={46}
                    maxHeight={308}
                    selectedIndex={selectedIndex}
                    getKey={(item) => item.id}
                    renderItem={(item, idx) => (
                      <button
                        type="button"
                        onMouseEnter={() => setSelectedIndex(idx)}
                        onClick={() => executeCommand(item)}
                        className={`w-full h-full px-3.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                          idx === selectedIndex
                            ? 'bg-[var(--wb-accent-soft)] text-[var(--wb-text)]'
                            : 'text-[var(--wb-text-secondary)] hover:bg-[var(--wb-surface-hover)]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="shrink-0">{item.icon}</span>
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-[var(--wb-text)] truncate">
                              {item.label}
                            </div>
                            {item.detail && (
                              <div className="text-[11px] text-[var(--wb-text-muted)] truncate">
                                {item.detail}
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[11px] text-[var(--wb-text-muted)]">
                            {item.group}
                          </span>
                          {idx === selectedIndex && (
                            <CornerDownLeft className="w-3 h-3 text-[var(--wb-accent)]" />
                          )}
                        </div>
                      </button>
                    )}
                  />
                )
              ) : !hasSearchProvider ? (
                <div className="px-4 py-4 flex flex-col items-center justify-center gap-2 text-center">
                  <div className="text-xs font-medium text-[var(--wb-text)]">
                    {t('search.noProviderTitle')}
                  </div>
                  <div className="text-[11px] text-[var(--wb-text-muted)]">
                    {t('search.noProviderHint')}
                  </div>
                  <button
                    type="button"
                    onClick={switchToCommandMode}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--wb-accent-soft)] border border-[var(--wb-accent)]/40 text-xs text-[var(--wb-accent)] hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    <span className="font-mono font-semibold">&gt;</span>
                    <span>{t('search.switchCommandsHint')}</span>
                  </button>
                </div>
              ) : !fileQuery ? (
                <div className="px-4 py-5 flex items-center justify-center gap-3 text-xs text-[var(--wb-text-muted)]">
                  <span>{t('search.emptyHint')}</span>
                  <button
                    type="button"
                    onClick={switchToCommandMode}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--wb-accent-soft)] border border-[var(--wb-accent)]/40 text-[var(--wb-accent)] hover:opacity-90 transition-opacity cursor-pointer shrink-0"
                  >
                    <span className="font-mono font-semibold">&gt;</span>
                    <span>{t('search.switchCommandsHint')}</span>
                  </button>
                </div>
              ) : fileResults.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-[var(--wb-text-muted)] flex items-center justify-center gap-2">
                  {isSearchingFiles && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{isSearchingFiles ? t('search.searching') : t('search.emptyFiles')}</span>
                </div>
              ) : (
                <VirtualList
                  items={fileResults}
                  itemHeight={46}
                  maxHeight={308}
                  selectedIndex={selectedIndex}
                  getKey={(entry) => entry.id || entry.path}
                  renderItem={(entry, idx) => (
                    <div
                      onMouseEnter={() => setSelectedIndex(idx)}
                      onClick={() => executeFile(entry, false)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') executeFile(entry, e.ctrlKey || e.metaKey);
                      }}
                      className={`w-full h-full px-3.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                        idx === selectedIndex
                          ? 'bg-[var(--wb-accent-soft)] text-[var(--wb-text)]'
                          : 'text-[var(--wb-text-secondary)] hover:bg-[var(--wb-surface-hover)]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <span className="shrink-0 flex items-center justify-center w-6 h-6">
                          {getFileEntryIcon(entry)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium text-[var(--wb-text)] truncate">
                            {entry.name}
                          </div>
                          <div
                            className={`text-[11px] truncate font-mono ${
                              entry.kind === 'app'
                                ? 'text-neutral-400'
                                : 'text-[var(--wb-text-muted)]'
                            }`}
                            title={entry.path}
                          >
                            {entry.kind === 'app'
                              ? entry.path
                              : entry.parentDir || entry.detail || entry.path}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[11px] text-[var(--wb-text-muted)] font-mono tabular-nums">
                          {entry.kind === 'app'
                            ? t('search.appBadge')
                            : entry.isDir
                              ? t('search.folderBadge')
                              : formatFileSize(entry.size)}
                        </span>
                        <button
                          type="button"
                          title={t('search.revealInFolder')}
                          aria-label={t('search.revealInFolder')}
                          onClick={(e) => {
                            e.stopPropagation();
                            executeFile(entry, true);
                          }}
                          className="p-1 rounded text-[var(--wb-text-muted)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface)] transition-colors cursor-pointer"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                        </button>
                        {idx === selectedIndex && (
                          <CornerDownLeft className="w-3 h-3 text-[var(--wb-accent)]" />
                        )}
                      </div>
                    </div>
                  )}
                />
              )}
            </div>

            <div className="px-3.5 py-1.5 border-t border-[var(--wb-border)] bg-[var(--wb-titlebar)] rounded-b-[11px] text-[11px] text-[var(--wb-text-muted)] flex items-center justify-between gap-2">
              <span className="truncate">
                {isCommandMode ? t('palette.hint') : t('search.fileHint')}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {!isCommandMode && hasSearchProvider && statusProvider?.statusCommand && (
                  <>
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                      {indexStatus.indexing && <Loader2 className="w-3 h-3 animate-spin" />}
                      {indexStatus.indexing
                        ? t(
                            indexStatus.buildMode === 'incremental'
                              ? 'search.indexingIncremental'
                              : indexStatus.buildMode === 'full'
                                ? 'search.indexingFull'
                                : 'search.indexing',
                            {
                              count: (
                                indexStatus.scannedCount || indexStatus.indexedCount
                              ).toLocaleString(),
                            },
                          )
                        : t('search.indexedCount', {
                            count: indexStatus.indexedCount.toLocaleString(),
                          })}
                    </span>
                    {(statusProvider.incrementalCommand || statusProvider.rebuildCommand) && (
                      <button
                        type="button"
                        onClick={() => void incrementalIndex()}
                        title={t('search.incrementalIndex')}
                        aria-label={t('search.incrementalIndex')}
                        className="p-0.5 rounded hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)] transition-colors cursor-pointer"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${indexStatus.indexing ? 'animate-spin' : ''}`}
                        />
                      </button>
                    )}
                  </>
                )}
                <span className="font-mono tabular-nums">
                  {isCommandMode
                    ? commandResults.length
                    : hasSearchProvider && fileQuery
                      ? `${fileResults.length}${totalFileMatches > fileResults.length ? ` / ${totalFileMatches}` : ''} · ${searchDurationMs.toFixed(1)}ms`
                      : ''}
                </span>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
