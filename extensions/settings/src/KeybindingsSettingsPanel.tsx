import {
  AlertTriangle,
  Globe,
  Keyboard,
  Monitor,
  Pencil,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  formatKeybindingParts,
  keyEventToAccelerator,
  useWorkbench,
  type KeybindingScope,
  type ResolvedKeybinding,
} from '@obox/api';

type FilterTab = 'all' | 'global' | 'internal' | 'conflict' | 'modified';

function KeycapList({
  accelerator,
  platform,
  inactive,
  emptyLabel,
}: {
  accelerator: string;
  platform: string;
  inactive?: boolean;
  emptyLabel: string;
}) {
  const parts = formatKeybindingParts(accelerator, platform);
  if (parts.length === 0) {
    return <span className="text-[11px] text-[var(--wb-text-muted)] italic">{emptyLabel}</span>;
  }
  return (
    <span
      className={`inline-flex items-center gap-1 flex-wrap ${
        inactive ? 'opacity-55 line-through decoration-amber-400/90' : ''
      }`}
    >
      {parts.map((part, idx) => (
        <span key={`${part}-${idx}`} className="inline-flex items-center gap-1">
          {idx > 0 && <span className="text-[10px] text-[var(--wb-text-muted)]">+</span>}
          <kbd className="px-1.5 py-0.5 text-[11px] font-mono leading-none rounded border border-[var(--wb-border-strong)] bg-[var(--wb-bg)] text-[var(--wb-text)] shadow-[0_1px_0_var(--wb-border-strong)]">
            {part}
          </kbd>
        </span>
      ))}
    </span>
  );
}

function ConflictTooltipBadge({
  binding,
  platform,
  t,
}: {
  binding: ResolvedKeybinding;
  platform: string;
  t: (key: string, params?: Record<string, string | number>) => string;
}) {
  if (!binding.conflicted && !binding.osConflict) return null;

  return (
    <div className="relative inline-flex items-center group/conflict">
      <button
        type="button"
        tabIndex={0}
        aria-label={t('settings.kb.conflictTitle')}
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-amber-500/45 bg-amber-500/12 text-amber-400 text-[10px] font-medium cursor-help focus:outline-none focus:ring-1 focus:ring-amber-400"
      >
        <AlertTriangle className="w-3 h-3 shrink-0" />
        <span className="whitespace-nowrap">{t('settings.kb.conflictBadge')}</span>
      </button>

      {/* Mouse-hover / focus-visible floating tooltip bubble */}
      <div
        role="tooltip"
        className="pointer-events-none opacity-0 translate-y-1 group-hover/conflict:opacity-100 group-hover/conflict:translate-y-0 group-focus-within/conflict:opacity-100 group-focus-within/conflict:translate-y-0 transition-all duration-150 absolute left-0 top-full mt-2 z-50 w-72 p-3 rounded-lg border border-amber-500/45 bg-[var(--wb-surface-elevated)] shadow-2xl text-left"
      >
        <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-400 mb-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>{t('settings.kb.conflictTitle')}</span>
        </div>
        <p className="text-[11px] leading-relaxed text-[var(--wb-text-secondary)] mb-2">
          {binding.osConflict
            ? t('settings.kb.conflictReasonOs')
            : t('settings.kb.conflictReasonOrder')}
        </p>
        {binding.conflictWith && (
          <div className="rounded-md border border-[var(--wb-border)] bg-[var(--wb-bg)] p-2 flex flex-col gap-1 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--wb-text-muted)] shrink-0">
                {t('settings.kb.conflictWinner')}
              </span>
              <span className="font-medium text-[var(--wb-text)] truncate">
                {binding.conflictWith.title}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--wb-text-muted)] shrink-0">ID</span>
              <span className="font-mono text-[10px] text-[var(--wb-text-secondary)] truncate">
                {binding.conflictWith.command}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--wb-text-muted)] shrink-0">
                {t('settings.kb.conflictSource')}
              </span>
              <span className="text-[var(--wb-text-secondary)] truncate">
                {binding.conflictWith.sourceName} (
                {binding.conflictWith.scope === 'global'
                  ? t('settings.kb.scopeGlobal')
                  : t('settings.kb.scopeInternal')}
                )
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="text-[var(--wb-text-muted)] shrink-0">
                {t('settings.kb.conflictKey')}
              </span>
              <KeycapList
                accelerator={binding.conflictWith.key}
                platform={platform}
                emptyLabel="—"
              />
            </div>
          </div>
        )}
        {binding.osConflict && (
          <div className="mt-1.5 text-[10px] font-mono text-amber-400/90 break-words">
            {binding.osConflict}
          </div>
        )}
      </div>
    </div>
  );
}

export function KeybindingsSettingsPanel() {
  const {
    resolvedKeybindings,
    updateKeybinding,
    updateKeybindingScope,
    clearKeybinding,
    resetKeybinding,
    resetAllKeybindings,
    setRecordingKeybinding,
    electronBridge,
    t,
  } = useWorkbench();

  const [query, setQuery] = useState('');
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [editing, setEditing] = useState<ResolvedKeybinding | null>(null);
  const [draftKey, setDraftKey] = useState('');
  const [draftScope, setDraftScope] = useState<KeybindingScope>('internal');

  const platform = electronBridge.platform || 'web';

  const openRecorder = (kb: ResolvedKeybinding) => {
    setEditing(kb);
    setDraftKey(kb.key);
    setDraftScope(kb.scope);
    setRecordingKeybinding(true);
  };

  const closeRecorder = () => {
    setEditing(null);
    setDraftKey('');
    setRecordingKeybinding(false);
  };

  useEffect(() => {
    return () => {
      setRecordingKeybinding(false);
    };
  }, [setRecordingKeybinding]);

  useEffect(() => {
    if (!editing) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      ev.preventDefault();
      ev.stopPropagation();

      if (ev.key === 'Escape' && !ev.ctrlKey && !ev.altKey && !ev.shiftKey && !ev.metaKey) {
        closeRecorder();
        return;
      }
      if (ev.key === 'Enter' && !ev.ctrlKey && !ev.altKey && !ev.shiftKey && !ev.metaKey) {
        if (draftKey) {
          updateKeybinding(editing.id, draftKey, draftScope);
          closeRecorder();
        }
        return;
      }
      if (
        (ev.key === 'Backspace' || ev.key === 'Delete') &&
        !ev.ctrlKey &&
        !ev.altKey &&
        !ev.shiftKey &&
        !ev.metaKey
      ) {
        setDraftKey('');
        return;
      }

      const accel = keyEventToAccelerator(ev);
      if (accel) {
        setDraftKey(accel);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [draftKey, draftScope, editing, updateKeybinding]);

  const conflictCount = useMemo(
    () => resolvedKeybindings.filter((kb) => kb.conflicted || Boolean(kb.osConflict)).length,
    [resolvedKeybindings],
  );
  const modifiedCount = useMemo(
    () => resolvedKeybindings.filter((kb) => kb.modified).length,
    [resolvedKeybindings],
  );

  const filteredBindings = useMemo(() => {
    const q = query.trim().toLowerCase();
    return resolvedKeybindings.filter((kb) => {
      if (filterTab === 'global' && kb.scope !== 'global') return false;
      if (filterTab === 'internal' && kb.scope !== 'internal') return false;
      if (filterTab === 'conflict' && !kb.conflicted && !kb.osConflict) return false;
      if (filterTab === 'modified' && !kb.modified) return false;
      if (!q) return true;
      return (
        kb.title.toLowerCase().includes(q) ||
        kb.command.toLowerCase().includes(q) ||
        kb.key.toLowerCase().includes(q) ||
        kb.sourceName.toLowerCase().includes(q) ||
        kb.sourceId.toLowerCase().includes(q) ||
        kb.scope.toLowerCase().includes(q)
      );
    });
  }, [filterTab, query, resolvedKeybindings]);

  const draftConflictPreview = useMemo(() => {
    if (!editing || !draftKey) return null;
    return (
      resolvedKeybindings.find(
        (kb) => kb.id !== editing.id && kb.key === draftKey && Boolean(kb.key),
      ) ?? null
    );
  }, [draftKey, editing, resolvedKeybindings]);

  const filterTabs: { id: FilterTab; label: string; count?: number }[] = [
    { id: 'all', label: t('settings.kb.filterAll'), count: resolvedKeybindings.length },
    {
      id: 'global',
      label: t('settings.kb.filterGlobal'),
      count: resolvedKeybindings.filter((kb) => kb.scope === 'global').length,
    },
    {
      id: 'internal',
      label: t('settings.kb.filterInternal'),
      count: resolvedKeybindings.filter((kb) => kb.scope === 'internal').length,
    },
    { id: 'conflict', label: t('settings.kb.filterConflict'), count: conflictCount },
    { id: 'modified', label: t('settings.kb.filterModified'), count: modifiedCount },
  ];

  const sourceBadgeLabel = (kb: ResolvedKeybinding) => {
    if (kb.sourceType === 'builtin') return t('settings.kb.sourceBuiltin');
    if (kb.sourceType === 'system') return `${kb.sourceName} · ${t('settings.kb.sourceSystem')}`;
    return `${kb.sourceName} · ${t('settings.kb.sourceUser')}`;
  };

  return (
    <div className="py-4 first:pt-1 flex flex-col gap-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <Keyboard className="w-4 h-4 text-[var(--wb-accent)] shrink-0" />
            <h2 className="text-sm font-semibold text-[var(--wb-text)] tracking-tight">
              {t('settings.kb.title')}
            </h2>
            {conflictCount > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-amber-500/40 bg-amber-500/12 text-amber-400 text-[11px] font-medium tabular-nums">
                <AlertTriangle className="w-3 h-3 shrink-0" />
                {t('settings.kb.conflictCount', { count: conflictCount })}
              </span>
            )}
          </div>
          <p className="text-xs text-[var(--wb-text-secondary)] mt-1 leading-relaxed">
            {t('settings.kb.desc')}
          </p>
        </div>

        <button
          type="button"
          onClick={resetAllKeybindings}
          disabled={modifiedCount === 0}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-md border border-[var(--wb-border)] bg-[var(--wb-surface)] hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          {t('settings.kb.resetAll')}
        </button>
      </div>

      {/* VS Code-style search + filter bar */}
      <div className="flex flex-col gap-2.5">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[var(--wb-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('settings.kb.searchPlaceholder')}
            className="w-full pl-9 pr-8 py-1.5 text-xs rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] text-[var(--wb-text)] placeholder:text-[var(--wb-text-muted)] outline-none focus:border-[var(--wb-accent)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label={t('common.clear')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--wb-text-muted)] hover:text-[var(--wb-text)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="inline-flex items-center gap-1 flex-wrap">
            {filterTabs.map((tab) => {
              const active = filterTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors cursor-pointer ${
                    active
                      ? 'border-[var(--wb-accent)] bg-[var(--wb-accent-soft)] text-[var(--wb-text)]'
                      : 'border-[var(--wb-border)] bg-[var(--wb-surface)] text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="font-mono text-[10px] opacity-75 tabular-nums">
                    {tab.count ?? 0}
                  </span>
                </button>
              );
            })}
          </div>
          <span className="text-[11px] text-[var(--wb-text-muted)]">
            {t('settings.kb.doubleClickHint')}
          </span>
        </div>
      </div>

      {/* VS Code-style dense table */}
      <div className="rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] overflow-visible">
        <div className="grid grid-cols-[minmax(180px,1.5fr)_minmax(170px,1.25fr)_110px_minmax(120px,0.9fr)_84px] gap-2 px-3 py-2 border-b border-[var(--wb-border)] bg-[var(--wb-bg)] text-[11px] font-semibold text-[var(--wb-text-muted)] uppercase tracking-wider rounded-t-lg">
          <div>{t('settings.kb.colCommand')}</div>
          <div>{t('settings.kb.colKeybinding')}</div>
          <div>{t('settings.kb.colScope')}</div>
          <div>{t('settings.kb.colSource')}</div>
          <div className="text-right">{t('settings.kb.colActions')}</div>
        </div>

        {filteredBindings.length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--wb-text-muted)]">
            {t('settings.kb.empty')}
          </div>
        ) : (
          <div className="divide-y divide-[var(--wb-border)]">
            {filteredBindings.map((kb) => {
              const isInactiveConflict = kb.conflicted || Boolean(kb.osConflict);
              return (
                <div
                  key={kb.id}
                  onDoubleClick={() => openRecorder(kb)}
                  className={`grid grid-cols-[minmax(180px,1.5fr)_minmax(170px,1.25fr)_110px_minmax(120px,0.9fr)_84px] gap-2 items-center px-3 py-2 text-xs transition-colors group hover:bg-[var(--wb-surface-hover)] ${
                    isInactiveConflict ? 'bg-amber-500/[0.04]' : ''
                  }`}
                >
                  {/* Command */}
                  <div className="min-w-0 pr-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-medium text-[var(--wb-text)] truncate">{kb.title}</span>
                      {kb.modified && (
                        <span className="text-[10px] text-[var(--wb-accent)] shrink-0">
                          · {t('settings.modified')}
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] font-mono text-[var(--wb-text-muted)] truncate mt-0.5">
                      {kb.command}
                    </div>
                  </div>

                  {/* Keybinding + Conflict Hover Bubble */}
                  <div className="flex items-center gap-2 flex-wrap min-w-0">
                    <KeycapList
                      accelerator={kb.key}
                      platform={platform}
                      inactive={isInactiveConflict}
                      emptyLabel={t('settings.kb.unassigned')}
                    />
                    <ConflictTooltipBadge binding={kb} platform={platform} t={t} />
                  </div>

                  {/* Scope Switcher */}
                  <div>
                    <select
                      aria-label={t('settings.kb.colScope')}
                      value={kb.scope}
                      onChange={(e) =>
                        updateKeybindingScope(
                          kb.id,
                          e.target.value === 'global' ? 'global' : 'internal',
                        )
                      }
                      className={`w-full px-2 py-1 text-[11px] rounded border outline-none cursor-pointer transition-colors ${
                        kb.scope === 'global'
                          ? 'border-[var(--wb-accent)]/50 bg-[var(--wb-accent-soft)] text-[var(--wb-text)]'
                          : 'border-[var(--wb-border)] bg-[var(--wb-input-bg)] text-[var(--wb-text-secondary)]'
                      }`}
                    >
                      <option value="internal">{t('settings.kb.scopeInternal')}</option>
                      <option value="global">{t('settings.kb.scopeGlobal')}</option>
                    </select>
                  </div>

                  {/* Source */}
                  <div className="min-w-0">
                    <span
                      title={kb.sourceId}
                      className="text-[11px] text-[var(--wb-text-secondary)] truncate block"
                    >
                      {sourceBadgeLabel(kb)}
                    </span>
                  </div>

                  {/* Row actions */}
                  <div className="flex items-center justify-end gap-1">
                    <button
                      type="button"
                      title={t('settings.kb.edit')}
                      onClick={() => openRecorder(kb)}
                      className="p-1.5 rounded hover:bg-[var(--wb-bg)] text-[var(--wb-text-muted)] hover:text-[var(--wb-text)] transition-colors cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    {kb.key && (
                      <button
                        type="button"
                        title={t('settings.kb.clear')}
                        onClick={() => clearKeybinding(kb.id)}
                        className="p-1.5 rounded hover:bg-[var(--wb-bg)] text-[var(--wb-text-muted)] hover:text-red-400 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {kb.modified && (
                      <button
                        type="button"
                        title={t('settings.kb.reset')}
                        onClick={() => resetKeybinding(kb.id)}
                        className="p-1.5 rounded hover:bg-[var(--wb-bg)] text-[var(--wb-text-muted)] hover:text-[var(--wb-accent)] transition-colors cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* VS Code-style Key Combination Recorder Modal */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
          onClick={closeRecorder}
        >
          <div
            className="w-full max-w-md rounded-xl border border-[var(--wb-border-strong)] bg-[var(--wb-surface-elevated)] shadow-2xl p-5 flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--wb-text)]">
                  {t('settings.kb.recorderTitle')}
                </div>
                <div className="text-[11px] text-[var(--wb-text-secondary)] mt-0.5 truncate">
                  {editing.title} · <span className="font-mono">{editing.command}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={closeRecorder}
                className="p-1 rounded hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text-muted)] hover:text-[var(--wb-text)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="min-h-14 rounded-lg border border-[var(--wb-accent)] bg-[var(--wb-input-bg)] px-4 py-3 flex items-center justify-center">
              {draftKey ? (
                <KeycapList accelerator={draftKey} platform={platform} emptyLabel="" />
              ) : (
                <span className="text-xs text-[var(--wb-text-muted)]">
                  {t('settings.kb.recorderWaiting')}
                </span>
              )}
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-[var(--wb-text-secondary)]">
                {t('settings.kb.colScope')}
              </span>
              <div className="inline-flex rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-bg)] p-0.5">
                <button
                  type="button"
                  onClick={() => setDraftScope('internal')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] rounded transition-colors cursor-pointer ${
                    draftScope === 'internal'
                      ? 'bg-[var(--wb-accent)] text-[var(--wb-accent-fg)] font-medium'
                      : 'text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)]'
                  }`}
                >
                  <Monitor className="w-3 h-3" />
                  {t('settings.kb.scopeInternal')}
                </button>
                <button
                  type="button"
                  onClick={() => setDraftScope('global')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] rounded transition-colors cursor-pointer ${
                    draftScope === 'global'
                      ? 'bg-[var(--wb-accent)] text-[var(--wb-accent-fg)] font-medium'
                      : 'text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)]'
                  }`}
                >
                  <Globe className="w-3 h-3" />
                  {t('settings.kb.scopeGlobal')}
                </button>
              </div>
            </div>

            {draftConflictPreview && (
              <div className="px-3 py-2 rounded-md border border-amber-500/40 bg-amber-500/10 text-amber-400 text-[11px] flex items-start gap-2 leading-relaxed">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  {t('settings.kb.recorderWillConflict', {
                    title: draftConflictPreview.title,
                    source: draftConflictPreview.sourceName,
                  })}
                </span>
              </div>
            )}

            <p className="text-[11px] text-[var(--wb-text-muted)]">
              {t('settings.kb.recorderHint')}
            </p>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={closeRecorder}
                className="px-3 py-1.5 text-xs rounded-md border border-[var(--wb-border)] bg-[var(--wb-surface)] hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text-secondary)] cursor-pointer"
              >
                {t('settings.kb.cancel')}
              </button>
              <button
                type="button"
                disabled={!draftKey}
                onClick={() => {
                  if (!draftKey) return;
                  updateKeybinding(editing.id, draftKey, draftScope);
                  closeRecorder();
                }}
                className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-[var(--wb-accent)] hover:bg-[var(--wb-accent-hover)] text-[var(--wb-accent-fg)] disabled:opacity-40 cursor-pointer"
              >
                {t('settings.kb.save')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
