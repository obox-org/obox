import {
  AppWindow,
  File,
  FileArchive,
  FileAudio,
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Folder,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useWorkbench } from '../ExtensionHost';
import type {
  SearchIndexStatus,
  SearchProviderContribution,
  SearchProviderEntry,
  SearchProviderResponse,
} from '../types';
import { usePaletteActions, type PaletteAction } from './usePaletteActions';

const CODE_EXTS = new Set([
  'ts',
  'tsx',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'rs',
  'py',
  'go',
  'java',
  'kt',
  'c',
  'cpp',
  'h',
  'hpp',
  'cs',
  'json',
  'yaml',
  'yml',
  'toml',
  'xml',
  'html',
  'css',
  'scss',
  'sql',
  'sh',
  'ps1',
  'bat',
]);

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico', 'bmp', 'avif']);
const ARCHIVE_EXTS = new Set(['zip', '7z', 'rar', 'tar', 'gz', 'bz2', 'xz', 'oix']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'flac', 'aac', 'ogg', 'm4a']);
const VIDEO_EXTS = new Set(['mp4', 'mkv', 'mov', 'avi', 'webm', 'wmv']);
const DOC_EXTS = new Set(['md', 'txt', 'pdf', 'doc', 'docx', 'rtf', 'log']);
const SHEET_EXTS = new Set(['csv', 'xls', 'xlsx', 'tsv']);

export function getFileEntryIcon(entry: SearchProviderEntry): ReactNode {
  if (
    typeof entry.iconDataUrl === 'string' &&
    entry.iconDataUrl.startsWith('data:image/')
  ) {
    return (
      <img
        src={entry.iconDataUrl}
        alt=""
        decoding="async"
        loading="lazy"
        className="w-6 h-6 rounded object-contain shrink-0 select-none"
      />
    );
  }
  if (entry.kind === 'app') {
    return (
      <span className="w-6 h-6 rounded bg-[var(--wb-accent-soft)] flex items-center justify-center shrink-0">
        <AppWindow className="w-4 h-4 text-[var(--wb-accent)]" />
      </span>
    );
  }
  if (entry.isDir) {
    return <Folder className="w-4 h-4 text-amber-400" />;
  }
  const ext = (entry.ext || '').toLowerCase();
  if (CODE_EXTS.has(ext)) return <FileCode className="w-4 h-4 text-sky-400" />;
  if (IMAGE_EXTS.has(ext)) return <FileImage className="w-4 h-4 text-emerald-400" />;
  if (ARCHIVE_EXTS.has(ext)) return <FileArchive className="w-4 h-4 text-purple-400" />;
  if (AUDIO_EXTS.has(ext)) return <FileAudio className="w-4 h-4 text-pink-400" />;
  if (VIDEO_EXTS.has(ext)) return <FileVideo className="w-4 h-4 text-rose-400" />;
  if (SHEET_EXTS.has(ext)) return <FileSpreadsheet className="w-4 h-4 text-green-400" />;
  if (DOC_EXTS.has(ext)) return <FileText className="w-4 h-4 text-[var(--wb-accent)]" />;
  return <File className="w-4 h-4 text-[var(--wb-text-muted)]" />;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export interface UnifiedSearchState {
  isCommandMode: boolean;
  commandQuery: string;
  fileQuery: string;
  commandResults: PaletteAction[];
  fileResults: SearchProviderEntry[];
  totalFileMatches: number;
  searchDurationMs: number;
  isSearchingFiles: boolean;
  hasSearchProvider: boolean;
  activeProvider: SearchProviderContribution | null;
  statusProvider: SearchProviderContribution | null;
  providers: SearchProviderContribution[];
  indexStatus: SearchIndexStatus;
  incrementalIndex: () => Promise<void>;
  rebuildIndex: () => Promise<void>;
  openFileEntry: (entry: SearchProviderEntry) => Promise<void>;
  revealFileEntry: (entry: SearchProviderEntry) => Promise<void>;
}

const DEFAULT_INDEX_STATUS: SearchIndexStatus = {
  ready: false,
  indexing: false,
  indexedCount: 0,
  roots: [],
  lastDurationMs: 0,
};

function normalizeSearchResponse(
  raw: unknown,
  query: string,
  providerId: string,
): SearchProviderResponse {
  if (!raw || typeof raw !== 'object') {
    return {
      query,
      entries: [],
      totalMatches: 0,
      indexedCount: 0,
      indexing: false,
      durationMs: 0,
    };
  }
  const obj = raw as Partial<SearchProviderResponse>;
  const entries = Array.isArray(obj.entries)
    ? obj.entries.map((entry) => ({
        name: String(entry.name ?? ''),
        path: String(entry.path ?? ''),
        parentDir: String(entry.parentDir ?? ''),
        isDir: Boolean(entry.isDir),
        ext: String(entry.ext ?? ''),
        size: Number(entry.size ?? 0),
        modifiedMs: Number(entry.modifiedMs ?? 0),
        score: Number(entry.score ?? 0),
        detail: entry.detail ? String(entry.detail) : undefined,
        id: entry.id ? String(entry.id) : undefined,
        kind: entry.kind ? String(entry.kind) : undefined,
        iconDataUrl:
          typeof entry.iconDataUrl === 'string' && entry.iconDataUrl.startsWith('data:image/')
            ? entry.iconDataUrl
            : undefined,
        providerId,
      }))
    : [];
  return {
    query: typeof obj.query === 'string' ? obj.query : query,
    entries,
    totalMatches: Number(obj.totalMatches ?? entries.length),
    indexedCount: Number(obj.indexedCount ?? 0),
    indexing: Boolean(obj.indexing),
    durationMs: Number(obj.durationMs ?? 0),
  };
}

function normalizeIndexStatus(raw: unknown): SearchIndexStatus {
  if (!raw || typeof raw !== 'object') return DEFAULT_INDEX_STATUS;
  const obj = raw as Partial<SearchIndexStatus>;
  return {
    ready: Boolean(obj.ready),
    indexing: Boolean(obj.indexing),
    buildMode:
      obj.buildMode === 'full' || obj.buildMode === 'incremental' || obj.buildMode === 'idle'
        ? obj.buildMode
        : undefined,
    lastBuildMode:
      obj.lastBuildMode === 'full' ||
      obj.lastBuildMode === 'incremental' ||
      obj.lastBuildMode === 'none'
        ? obj.lastBuildMode
        : undefined,
    hasFullIndex: typeof obj.hasFullIndex === 'boolean' ? obj.hasFullIndex : undefined,
    indexedCount: Number(obj.indexedCount ?? 0),
    scannedCount: typeof obj.scannedCount === 'number' ? obj.scannedCount : undefined,
    scannedDirs: typeof obj.scannedDirs === 'number' ? obj.scannedDirs : undefined,
    reusedDirs: typeof obj.reusedDirs === 'number' ? obj.reusedDirs : undefined,
    changedDirs: typeof obj.changedDirs === 'number' ? obj.changedDirs : undefined,
    addedCount: typeof obj.addedCount === 'number' ? obj.addedCount : undefined,
    updatedCount: typeof obj.updatedCount === 'number' ? obj.updatedCount : undefined,
    removedCount: typeof obj.removedCount === 'number' ? obj.removedCount : undefined,
    roots: Array.isArray(obj.roots) ? obj.roots.map(String) : [],
    lastDurationMs: Number(obj.lastDurationMs ?? 0),
    lastBuildAt: typeof obj.lastBuildAt === 'number' ? obj.lastBuildAt : undefined,
    lastFullBuildAt: typeof obj.lastFullBuildAt === 'number' ? obj.lastFullBuildAt : undefined,
    nextScheduledBuildAt:
      typeof obj.nextScheduledBuildAt === 'number' ? obj.nextScheduledBuildAt : undefined,
    dailyAutoEnabled:
      typeof obj.dailyAutoEnabled === 'boolean' ? obj.dailyAutoEnabled : undefined,
    dailyIntervalHours:
      typeof obj.dailyIntervalHours === 'number' ? obj.dailyIntervalHours : undefined,
    error: typeof obj.error === 'string' ? obj.error : undefined,
  };
}

/**
 * Shared search hook used by both CommandPalette (Ctrl+K) and QuickLauncherBar.
 *
 * Strict rule:
 * - Input starting with `>` ALWAYS searches & executes obox commands, views, themes, locales, and extensions.
 * - Plain input (no leading `>`) delegates to installed extensions that register Search Providers
 *   via `contributes.searchProviders` / `obox.search.registerSearchProvider`.
 * - Each provider streams its results independently so instant providers (e.g. App Search) never
 *   wait behind slower full-disk providers.
 */
export function useUnifiedSearch(query: string, active: boolean, limit = 50): UnifiedSearchState {
  const { electronBridge, oboxApi, registeredSearchProviders, notify, t } = useWorkbench();
  const { filterActions, searchActionsAsync } = usePaletteActions();

  const trimmedStart = query.trimStart();
  const isCommandMode = trimmedStart.startsWith('>');
  const commandQuery = isCommandMode ? trimmedStart.slice(1).trimStart() : '';
  const fileQuery = isCommandMode ? '' : query.trim();

  const activeProvider = registeredSearchProviders[0] ?? null;
  const statusProvider = useMemo(
    () => registeredSearchProviders.find((p) => Boolean(p.statusCommand)) ?? activeProvider,
    [activeProvider, registeredSearchProviders],
  );
  const hasSearchProvider = registeredSearchProviders.length > 0;

  const [rankedCommands, setRankedCommands] = useState<PaletteAction[] | null>(null);
  const [fileResults, setFileResults] = useState<SearchProviderEntry[]>([]);
  const [totalFileMatches, setTotalFileMatches] = useState(0);
  const [searchDurationMs, setSearchDurationMs] = useState(0);
  const [isSearchingFiles, setIsSearchingFiles] = useState(false);
  const [indexStatus, setIndexStatus] = useState<SearchIndexStatus>(DEFAULT_INDEX_STATUS);
  const [lifecycleVersion, setLifecycleVersion] = useState(0);
  const searchSeqRef = useRef(0);
  const inFlightByProviderRef = useRef<Map<string, boolean>>(new Map());
  const pendingByProviderRef = useRef<Map<string, () => void>>(new Map());

  // Re-run status polling & active search as soon as a newly installed extension finishes activating
  useEffect(() => {
    const disp = oboxApi.extensions.onDidChange(() => {
      setLifecycleVersion((v) => v + 1);
    });
    return () => disp.dispose();
  }, [oboxApi]);

  // Sync command filter (used only in `>` command mode)
  const syncCommands = useMemo(
    () => (isCommandMode ? filterActions(commandQuery) : []),
    [commandQuery, filterActions, isCommandMode],
  );

  // Async command ranking in `>` mode
  useEffect(() => {
    if (!active || !isCommandMode) {
      setRankedCommands(null);
      return;
    }
    if (!commandQuery) {
      setRankedCommands(null);
      return;
    }
    let cancelled = false;
    void searchActionsAsync(commandQuery, 120).then((res) => {
      if (!cancelled) {
        setRankedCommands(res);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [active, commandQuery, isCommandMode, searchActionsAsync]);

  const commandResults = isCommandMode
    ? commandQuery && rankedCommands
      ? rankedCommands
      : syncCommands
    : [];

  // Refresh index status from the provider exposing statusCommand (e.g. file-search)
  useEffect(() => {
    if (!active || !statusProvider?.statusCommand) {
      if (!statusProvider) setIndexStatus(DEFAULT_INDEX_STATUS);
      return;
    }
    const statusCommand = statusProvider.statusCommand;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let warmupRetries = 0;

    const pollStatus = async () => {
      try {
        const raw = await oboxApi.commands.executeCommand<SearchIndexStatus>(statusCommand);
        if (cancelled) return;
        warmupRetries = 0;
        const status = normalizeIndexStatus(raw);
        setIndexStatus(status);
        if (status.indexing) {
          timer = setTimeout(() => void pollStatus(), 1200);
        }
      } catch {
        // Retry briefly while a newly installed native extension finishes registering its commands
        if (!cancelled && warmupRetries < 10) {
          warmupRetries += 1;
          timer = setTimeout(() => void pollStatus(), 450);
        }
      }
    };

    void pollStatus();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [active, statusProvider, lifecycleVersion, oboxApi]);

  // Fast, per-provider coalesced streaming search across all registered search providers
  useEffect(() => {
    if (!active || isCommandMode || !hasSearchProvider) {
      searchSeqRef.current += 1;
      pendingByProviderRef.current.clear();
      setFileResults([]);
      setTotalFileMatches(0);
      setIsSearchingFiles(false);
      return;
    }
    if (!fileQuery) {
      searchSeqRef.current += 1;
      pendingByProviderRef.current.clear();
      setFileResults([]);
      setTotalFileMatches(0);
      setSearchDurationMs(0);
      setIsSearchingFiles(false);
      return;
    }

    const seq = ++searchSeqRef.current;
    setIsSearchingFiles(true);

    const perProviderLimit =
      registeredSearchProviders.length > 1
        ? Math.max(15, Math.ceil(limit / registeredSearchProviders.length))
        : limit;

    const partialMap = new Map<string, SearchProviderResponse>();
    let remaining = registeredSearchProviders.length;

    const commitPartial = () => {
      if (seq !== searchSeqRef.current) return;
      const responses = Array.from(partialMap.values());
      const merged = responses
        .flatMap((r) => r.entries)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit);
      const totalMatches = responses.reduce((sum, r) => sum + r.totalMatches, 0);
      const durationMs = responses.reduce((max, r) => Math.max(max, r.durationMs), 0);
      setFileResults(merged);
      setTotalFileMatches(totalMatches);
      setSearchDurationMs(durationMs);

      const statusResp = statusProvider ? partialMap.get(statusProvider.id) : undefined;
      if (statusResp && (statusResp.indexedCount > 0 || statusResp.indexing)) {
        setIndexStatus((prev) => ({
          ...prev,
          indexedCount: statusResp.indexedCount || prev.indexedCount,
          indexing: statusResp.indexing,
          ready: prev.ready || statusResp.indexedCount > 0,
        }));
      }
    };

    const runProvider = (provider: SearchProviderContribution) => {
      const dispatch = () => {
        if (seq !== searchSeqRef.current) return;
        if (inFlightByProviderRef.current.get(provider.id)) {
          pendingByProviderRef.current.set(provider.id, dispatch);
          return;
        }
        inFlightByProviderRef.current.set(provider.id, true);
        pendingByProviderRef.current.delete(provider.id);

        void oboxApi.commands
          .executeCommand<SearchProviderResponse>(
            provider.searchCommand,
            fileQuery,
            perProviderLimit,
          )
          .then((raw) => normalizeSearchResponse(raw, fileQuery, provider.id))
          .catch(() => normalizeSearchResponse(null, fileQuery, provider.id))
          .then((resp) => {
            if (seq !== searchSeqRef.current) return;
            partialMap.set(provider.id, resp);
            commitPartial();
          })
          .finally(() => {
            inFlightByProviderRef.current.set(provider.id, false);
            const next = pendingByProviderRef.current.get(provider.id);
            if (next) {
              pendingByProviderRef.current.delete(provider.id);
              next();
            }
            remaining -= 1;
            if (remaining <= 0 && seq === searchSeqRef.current) {
              setIsSearchingFiles(false);
            }
          });
      };
      dispatch();
    };

    const timer = setTimeout(() => {
      if (seq !== searchSeqRef.current) return;
      for (const provider of registeredSearchProviders) {
        runProvider(provider);
      }
    }, 25);

    return () => {
      clearTimeout(timer);
      pendingByProviderRef.current.clear();
      if (searchSeqRef.current === seq) {
        searchSeqRef.current += 1;
      }
    };
  }, [
    active,
    fileQuery,
    hasSearchProvider,
    isCommandMode,
    lifecycleVersion,
    limit,
    oboxApi,
    registeredSearchProviders,
    statusProvider,
  ]);

  const incrementalIndex = useCallback(async () => {
    const cmd = statusProvider?.incrementalCommand ?? statusProvider?.rebuildCommand;
    if (!cmd) return;
    try {
      const raw = await oboxApi.commands.executeCommand<SearchIndexStatus>(cmd, {
        mode: 'incremental',
      });
      setIndexStatus(normalizeIndexStatus(raw));
      notify(t('search.incrementalStarted'), 'info');
    } catch {
      // Ignore incremental build error
    }
  }, [statusProvider, notify, oboxApi, t]);

  const rebuildIndex = useCallback(async () => {
    if (!statusProvider?.rebuildCommand) return;
    try {
      const raw = await oboxApi.commands.executeCommand<SearchIndexStatus>(
        statusProvider.rebuildCommand,
        { mode: 'full' },
      );
      setIndexStatus(normalizeIndexStatus(raw));
      notify(t('search.rebuildStarted'), 'info');
    } catch {
      // Ignore rebuild error
    }
  }, [statusProvider, notify, oboxApi, t]);

  const openFileEntry = useCallback(
    async (entry: SearchProviderEntry) => {
      const owner =
        registeredSearchProviders.find((p) => p.id === entry.providerId) ?? activeProvider;
      if (owner?.openCommand) {
        try {
          await oboxApi.commands.executeCommand(owner.openCommand, entry.path, entry);
          return;
        } catch {
          // Fall through to default OS openPath
        }
      }
      if (!electronBridge.isElectron) {
        notify(`${t('search.webOpenNotice')}: ${entry.path}`, 'info');
        return;
      }
      const res = await electronBridge.openPath(entry.path);
      if (!res.ok) {
        notify(res.error || t('search.openFailed'), 'error');
      }
    },
    [activeProvider, electronBridge, notify, oboxApi, registeredSearchProviders, t],
  );

  const revealFileEntry = useCallback(
    async (entry: SearchProviderEntry) => {
      const owner =
        registeredSearchProviders.find((p) => p.id === entry.providerId) ?? activeProvider;
      if (owner?.revealCommand) {
        try {
          await oboxApi.commands.executeCommand(owner.revealCommand, entry.path, entry);
          return;
        } catch {
          // Fall through to default OS reveal
        }
      }
      if (!electronBridge.isElectron) {
        notify(`${t('search.webOpenNotice')}: ${entry.parentDir || entry.path}`, 'info');
        return;
      }
      await electronBridge.showItemInFolder(entry.path);
    },
    [activeProvider, electronBridge, notify, oboxApi, registeredSearchProviders, t],
  );

  return {
    isCommandMode,
    commandQuery,
    fileQuery,
    commandResults,
    fileResults,
    totalFileMatches,
    searchDurationMs,
    isSearchingFiles,
    hasSearchProvider,
    activeProvider,
    statusProvider,
    providers: registeredSearchProviders,
    indexStatus,
    incrementalIndex,
    rebuildIndex,
    openFileEntry,
    revealFileEntry,
  };
}
