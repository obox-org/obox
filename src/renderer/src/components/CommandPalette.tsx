import { FolderOpen, Loader2, PackagePlus, RefreshCw, Search, Terminal } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useWorkbench } from '../core/ExtensionHost';
import type { PaletteAction } from '../core/hooks/usePaletteActions';
import {
  formatFileSize,
  getFileEntryIcon,
  useUnifiedSearch,
} from '../core/hooks/useUnifiedSearch';
import type { SearchProviderEntry } from '../core/types';
import { VirtualList } from './VirtualList';

export function CommandPalette() {
  const { commandPaletteOpen, setCommandPaletteOpen, setActiveView, t, rt } = useWorkbench();

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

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
  } = useUnifiedSearch(query, commandPaletteOpen, 50);

  useEffect(() => {
    if (!commandPaletteOpen) return;
    setQuery('');
    setSelectedIndex(0);
    const timer = setTimeout(() => inputRef.current?.focus(), 20);
    return () => clearTimeout(timer);
  }, [commandPaletteOpen]);

  const itemCount = isCommandMode ? commandResults.length : fileResults.length;

  useEffect(() => {
    if (selectedIndex >= itemCount && itemCount > 0) {
      setSelectedIndex(0);
    }
  }, [itemCount, selectedIndex]);

  if (!commandPaletteOpen) return null;

  const executeCommand = (action: PaletteAction) => {
    setCommandPaletteOpen(false);
    action.run();
  };

  const executeFile = (entry: SearchProviderEntry, revealOnly = false) => {
    setCommandPaletteOpen(false);
    if (revealOnly) {
      void revealFileEntry(entry);
    } else {
      void openFileEntry(entry);
    }
  };

  const switchToCommandMode = () => {
    setQuery('> ');
    setSelectedIndex(0);
    inputRef.current?.focus();
  };

  const openExtensionsView = () => {
    setCommandPaletteOpen(false);
    setActiveView('extensions');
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
      onClick={(e) => {
        if (e.target === e.currentTarget) setCommandPaletteOpen(false);
      }}
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 px-4 bg-black/50"
    >
      <div className="w-full max-w-2xl rounded-xl border border-[var(--wb-border-strong)] bg-[var(--wb-surface)] shadow-2xl overflow-hidden flex flex-col">
        {/* Search Input Row */}
        <div className="flex items-center gap-2.5 px-3.5 py-3 border-b border-[var(--wb-border)] bg-[var(--wb-input-bg)]">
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
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIndex((i) => Math.min(i + 1, Math.max(0, itemCount - 1)));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIndex((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                if (isCommandMode && commandResults[selectedIndex]) {
                  executeCommand(commandResults[selectedIndex]);
                } else if (!isCommandMode && fileResults[selectedIndex]) {
                  executeFile(fileResults[selectedIndex], e.ctrlKey || e.metaKey);
                }
              }
            }}
            placeholder={searchPlaceholder}
            className="flex-1 bg-transparent outline-none text-sm text-[var(--wb-text)] placeholder:text-[var(--wb-text-muted)]"
          />
          <span
            className={`text-[10px] font-medium px-1.5 py-0.5 rounded border shrink-0 select-none ${
              isCommandMode
                ? 'border-[var(--wb-accent)] text-[var(--wb-accent)] bg-[var(--wb-accent-soft)]'
                : 'border-[var(--wb-border)] text-[var(--wb-text-muted)] bg-[var(--wb-surface)]'
            }`}
          >
            {modeBadgeLabel}
          </span>
        </div>

        {/* Results Area */}
        <div className="max-h-96 overflow-hidden py-1.5">
          {isCommandMode ? (
            commandResults.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-[var(--wb-text-muted)]">
                {t('palette.empty')}
              </div>
            ) : (
              <VirtualList
                items={commandResults}
                itemHeight={48}
                maxHeight={372}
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
                    <span className="text-[11px] text-[var(--wb-text-muted)] shrink-0">
                      {item.group}
                    </span>
                  </button>
                )}
              />
            )
          ) : !hasSearchProvider ? (
            <div className="px-5 py-7 flex flex-col items-center justify-center gap-3 text-center">
              <div className="text-xs font-medium text-[var(--wb-text)]">
                {t('search.noProviderTitle')}
              </div>
              <div className="text-xs text-[var(--wb-text-muted)] max-w-md leading-relaxed">
                {t('search.noProviderHint')}
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={switchToCommandMode}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[var(--wb-accent-soft)] border border-[var(--wb-accent)]/40 text-xs text-[var(--wb-accent)] hover:opacity-90 transition-opacity cursor-pointer"
                >
                  <span className="font-mono font-semibold">&gt;</span>
                  <span>{t('search.switchCommandsHint')}</span>
                </button>
                <button
                  type="button"
                  onClick={openExtensionsView}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-surface-elevated)] text-xs text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)] transition-colors cursor-pointer"
                >
                  <PackagePlus className="w-3.5 h-3.5" />
                  <span>{t('search.goInstallExt')}</span>
                </button>
              </div>
            </div>
          ) : !fileQuery ? (
            <div className="px-4 py-7 flex flex-col items-center justify-center gap-2.5 text-center">
              <div className="text-xs text-[var(--wb-text-secondary)]">
                {t('search.emptyHint')}
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] text-[var(--wb-text-muted)]">
                <code className="px-1.5 py-0.5 rounded bg-[var(--wb-bg)] border border-[var(--wb-border)] font-mono">
                  *.pdf
                </code>
                <code className="px-1.5 py-0.5 rounded bg-[var(--wb-bg)] border border-[var(--wb-border)] font-mono">
                  dir: project
                </code>
                <button
                  type="button"
                  onClick={switchToCommandMode}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--wb-accent-soft)] border border-[var(--wb-accent)]/40 text-[var(--wb-accent)] hover:opacity-90 transition-opacity cursor-pointer"
                >
                  <span className="font-mono font-semibold">&gt;</span>
                  <span>{t('search.switchCommandsHint')}</span>
                </button>
              </div>
            </div>
          ) : fileResults.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-[var(--wb-text-muted)] flex items-center justify-center gap-2">
              {isSearchingFiles && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isSearchingFiles ? t('search.searching') : t('search.emptyFiles')}</span>
            </div>
          ) : (
            <VirtualList
              items={fileResults}
              itemHeight={48}
              maxHeight={372}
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
                  <div className="flex items-center gap-2 shrink-0">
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
                  </div>
                </div>
              )}
            />
          )}
        </div>

        {/* Footer Status Bar */}
        <div className="px-3.5 py-2 border-t border-[var(--wb-border)] bg-[var(--wb-titlebar)] text-[11px] text-[var(--wb-text-muted)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="truncate">
              {isCommandMode ? t('palette.hint') : t('search.fileHint')}
            </span>
          </div>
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
      </div>
    </div>
  );
}
