/**
 * obox — Windows Explorer-Style Remote SSH / SFTP File & Directory Picker Modal
 *
 * Powers `obox.window.showRemoteOpenDialog(...)` and `obox.window.showRemoteDirectoryDialog(...)`.
 * Follows `/DESIGN.md`: 100% `--wb-*` semantic tokens, tabular-nums for sizes/timestamps,
 * single-elevation surfaces, keyboard navigation, and 4 complete UI states.
 */

import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronRight,
  File,
  FileCode,
  FileImage,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Home,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  Server,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { RemoteFsEntry, SftpConnectionConfig } from '../../../preload/index.d';
import type { RemoteOpenDialogOptions, RemoteOpenDialogResult } from '../api/types';
import { useWorkbench } from '../core/ExtensionHost';

interface RemoteFilePickerModalProps {
  options: RemoteOpenDialogOptions;
  extensionId?: string;
  onResolve: (result: RemoteOpenDialogResult | undefined) => void;
}

type SortField = 'name' | 'mtime' | 'type' | 'size';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let val = bytes / 1024;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 100 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2)} ${units[idx]}`;
}

function formatDate(ms: number): string {
  if (!ms) return '—';
  try {
    const d = new Date(ms);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return '—';
  }
}

function getFileIcon(entry: RemoteFsEntry) {
  if (entry.isDirectory) return <Folder className="w-4 h-4 text-[var(--wb-accent)] shrink-0" />;
  const ext = (entry.extension ?? '').toLowerCase();
  if (['ts', 'tsx', 'js', 'jsx', 'py', 'rs', 'go', 'json', 'yml', 'yaml', 'sh', 'toml', 'conf'].includes(ext)) {
    return <FileCode className="w-4 h-4 text-[var(--wb-text-secondary)] shrink-0" />;
  }
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico'].includes(ext)) {
    return <FileImage className="w-4 h-4 text-[var(--wb-text-secondary)] shrink-0" />;
  }
  if (['txt', 'md', 'log', 'csv', 'xml', 'ini', 'env'].includes(ext)) {
    return <FileText className="w-4 h-4 text-[var(--wb-text-secondary)] shrink-0" />;
  }
  return <File className="w-4 h-4 text-[var(--wb-text-muted)] shrink-0" />;
}

function getParentPosixPath(p: string): string {
  const clean = p.replace(/\/+$/, '') || '/';
  if (clean === '/') return '/';
  const idx = clean.lastIndexOf('/');
  return idx <= 0 ? '/' : clean.slice(0, idx);
}

export function RemoteFilePickerModal({
  options,
  extensionId,
  onResolve,
}: RemoteFilePickerModalProps) {
  const { electronBridge, locale } = useWorkbench();
  const isZh = locale === 'zh-CN';
  const mode = options.mode ?? (options.canSelectFolders && options.canSelectFiles === false ? 'directory' : 'file');
  const canSelectMany = Boolean(options.canSelectMany) && mode !== 'directory';

  const [conn, setConn] = useState<SftpConnectionConfig>(() => ({
    host: options.connection?.host ?? '',
    port: options.connection?.port ?? 22,
    username: options.connection?.username ?? 'root',
    authType: options.connection?.authType ?? (options.connection?.privateKeyPath ? 'privateKey' : 'password'),
    password: options.connection?.password ?? '',
    privateKeyPath: options.connection?.privateKeyPath ?? '',
    passphrase: options.connection?.passphrase ?? '',
    timeoutMs: options.connection?.timeoutMs ?? 15000,
  }));

  const hasInitialCreds = Boolean(
    options.connection?.host &&
      options.connection?.username &&
      (options.connection?.password || options.connection?.privateKeyPath || options.connection?.privateKeyContent),
  );

  const [showConnForm, setShowConnForm] = useState(!hasInitialCreds);
  const [connected, setConnected] = useState(false);
  const [homeDir, setHomeDir] = useState('/root');
  const [currentPath, setCurrentPath] = useState(options.defaultPath || options.initialPath || '~');
  const [editingPath, setEditingPath] = useState(false);
  const [pathDraft, setPathDraft] = useState(options.defaultPath || options.initialPath || '~');

  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);

  const [entries, setEntries] = useState<RemoteFsEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [sortField, setSortField] = useState<SortField>('name');
  const [sortAsc, setSortAsc] = useState(true);
  const [activeFilterIdx, setActiveFilterIdx] = useState(0);

  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  // Quick access tree memory of visited subdirectories
  const [knownDirs, setKnownDirs] = useState<string[]>([]);

  const filters = useMemo(() => {
    const base = Array.isArray(options.filters) && options.filters.length > 0 ? options.filters : [];
    const hasAll = base.some((f) => f.extensions.includes('*'));
    return hasAll
      ? base
      : [...base, { name: isZh ? '所有文件 (*.*)' : 'All Files (*.*)', extensions: ['*'] }];
  }, [isZh, options.filters]);

  const loadDirectory = useCallback(
    async (targetPath: string, activeConn: SftpConnectionConfig, pushHistory = true) => {
      if (!activeConn.host.trim() || !activeConn.username.trim()) {
        setShowConnForm(true);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await electronBridge.sftpListDirectory(
          activeConn,
          targetPath,
          { showHidden: options.showHidden },
          extensionId,
        );
        if (!res.ok) {
          setError(res.error || (isZh ? '无法读取远程目录' : 'Failed to list remote directory'));
          setLoading(false);
          return;
        }
        const resolvedPath = res.path || res.cwd || targetPath;
        setConnected(true);
        setShowConnForm(false);
        if (res.homeDir) setHomeDir(res.homeDir);
        setCurrentPath(resolvedPath);
        setPathDraft(resolvedPath);
        setEntries(res.entries ?? []);
        setSelectedPaths([]);
        setKnownDirs((prev) => {
          const next = new Set(prev);
          next.add(resolvedPath);
          for (const e of res.entries ?? []) {
            if (e.isDirectory) next.add(e.path);
          }
          return Array.from(next).slice(0, 60);
        });
        if (pushHistory) {
          setHistory((prev) => {
            const trimmed = prev.slice(0, historyIndex + 1);
            if (trimmed[trimmed.length - 1] === resolvedPath) return trimmed;
            const next = [...trimmed, resolvedPath];
            setHistoryIndex(next.length - 1);
            return next;
          });
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [electronBridge, extensionId, historyIndex, isZh],
  );

  useEffect(() => {
    if (hasInitialCreds) {
      void loadDirectory(options.defaultPath || '~', conn, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleBack = () => {
    if (historyIndex <= 0) return;
    const nextIdx = historyIndex - 1;
    setHistoryIndex(nextIdx);
    void loadDirectory(history[nextIdx], conn, false);
  };

  const handleForward = () => {
    if (historyIndex >= history.length - 1) return;
    const nextIdx = historyIndex + 1;
    setHistoryIndex(nextIdx);
    void loadDirectory(history[nextIdx], conn, false);
  };

  const handleUp = () => {
    const parent = getParentPosixPath(currentPath);
    if (parent !== currentPath) {
      void loadDirectory(parent, conn, true);
    }
  };

  const handleCreateFolder = async () => {
    const name = newFolderName.trim();
    if (!name || name.includes('/') || name === '.' || name === '..') return;
    const fullPath = currentPath === '/' ? `/${name}` : `${currentPath}/${name}`;
    setLoading(true);
    const res = await electronBridge.sftpMakeDirectory(conn, fullPath, extensionId);
    if (!res.ok) {
      setError(res.error || (isZh ? '创建目录失败' : 'Failed to create folder'));
      setLoading(false);
      return;
    }
    setCreatingFolder(false);
    setNewFolderName('');
    await loadDirectory(currentPath, conn, false);
  };

  const activeFilter = filters[activeFilterIdx] ?? filters[0];

  const visibleEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const exts = activeFilter?.extensions ?? ['*'];
    const allowAll = exts.includes('*');

    const filtered = entries.filter((entry) => {
      if (mode === 'directory' && !entry.isDirectory) return false;
      if (q && !entry.name.toLowerCase().includes(q)) return false;
      if (!entry.isDirectory && !allowAll) {
        const entryExt = (entry.extension ?? '').toLowerCase();
        const match = exts.some((ext) => entryExt === ext.toLowerCase().replace(/^\./, ''));
        if (!match) return false;
      }
      return true;
    });

    const sorted = [...filtered].sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      let cmp = 0;
      if (sortField === 'name') cmp = a.name.localeCompare(b.name);
      else if (sortField === 'mtime') cmp = a.mtime - b.mtime;
      else if (sortField === 'size') cmp = a.size - b.size;
      else if (sortField === 'type') {
        const ta = a.isDirectory ? 'folder' : a.extension || 'file';
        const tb = b.isDirectory ? 'folder' : b.extension || 'file';
        cmp = ta.localeCompare(tb);
      }
      return sortAsc ? cmp : -cmp;
    });

    return sorted;
  }, [activeFilter?.extensions, entries, mode, searchQuery, sortAsc, sortField]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) setSortAsc((v) => !v);
    else {
      setSortField(field);
      setSortAsc(true);
    }
  };

  const handleRowClick = (entry: RemoteFsEntry, e: React.MouseEvent) => {
    if (canSelectMany && (e.ctrlKey || e.metaKey)) {
      setSelectedPaths((prev) =>
        prev.includes(entry.path) ? prev.filter((p) => p !== entry.path) : [...prev, entry.path],
      );
    } else {
      setSelectedPaths([entry.path]);
    }
  };

  const confirmSelection = (overridePaths?: string[]) => {
    if (!connected) return;
    const pickedPaths = overridePaths ?? selectedPaths;

    if (mode === 'directory') {
      const selectedDirEntry =
        pickedPaths.length > 0
          ? entries.find((e) => e.path === pickedPaths[0] && e.isDirectory)
          : undefined;
      const finalPath = selectedDirEntry ? selectedDirEntry.path : currentPath;
      onResolve({
        canceled: false,
        host: conn.host,
        port: conn.port ?? 22,
        username: conn.username,
        paths: [finalPath],
        entries: selectedDirEntry
          ? [selectedDirEntry]
          : [
              {
                name: finalPath === '/' ? '/' : finalPath.split('/').pop() || finalPath,
                path: finalPath,
                isDirectory: true,
                isSymlink: false,
                size: 0,
                mtime: Date.now(),
                permissions: 'drwxr-xr-x',
                extension: '',
              },
            ],
      });
      return;
    }

    const pickedEntries = entries.filter((e) => pickedPaths.includes(e.path));
    if (pickedEntries.length === 0) return;

    // If a single folder is selected in file-only mode, enter it instead of returning it
    if (
      pickedEntries.length === 1 &&
      pickedEntries[0].isDirectory &&
      !options.canSelectFolders
    ) {
      void loadDirectory(pickedEntries[0].path, conn, true);
      return;
    }

    onResolve({
      canceled: false,
      host: conn.host,
      port: conn.port ?? 22,
      username: conn.username,
      paths: pickedEntries.map((e) => e.path),
      entries: pickedEntries,
    });
  };

  const handleRowDoubleClick = (entry: RemoteFsEntry) => {
    if (entry.isDirectory) {
      void loadDirectory(entry.path, conn, true);
    } else if (mode !== 'directory') {
      confirmSelection([entry.path]);
    }
  };

  const breadcrumbSegments = useMemo(() => {
    const clean = currentPath.replace(/\/+$/, '') || '/';
    if (clean === '/') return [{ label: '/', path: '/' }];
    const parts = clean.split('/').filter(Boolean);
    const out = [{ label: '/', path: '/' }];
    let acc = '';
    for (const part of parts) {
      acc += `/${part}`;
      out.push({ label: part, path: acc });
    }
    return out;
  }, [currentPath]);

  const quickPlaces = useMemo(
    () => [
      { label: isZh ? '主目录 (~)' : 'Home (~)', path: homeDir, icon: Home },
      { label: isZh ? '根目录 (/)' : 'Root (/)', path: '/', icon: HardDrive },
      { label: '/etc', path: '/etc', icon: Folder },
      { label: '/var/log', path: '/var/log', icon: Folder },
      { label: '/opt', path: '/opt', icon: Folder },
      { label: '/tmp', path: '/tmp', icon: Folder },
    ],
    [homeDir, isZh],
  );

  const selectedDisplayText = useMemo(() => {
    if (mode === 'directory') {
      if (selectedPaths.length === 1) {
        const hit = entries.find((e) => e.path === selectedPaths[0] && e.isDirectory);
        if (hit) return hit.path;
      }
      return currentPath;
    }
    if (selectedPaths.length === 0) return '';
    if (selectedPaths.length === 1) {
      return selectedPaths[0].split('/').pop() || selectedPaths[0];
    }
    return selectedPaths.map((p) => `"${p.split('/').pop() || p}"`).join(' ');
  }, [currentPath, entries, mode, selectedPaths]);

  const canConfirm =
    connected &&
    (mode === 'directory' ||
      selectedPaths.some((p) => {
        const hit = entries.find((e) => e.path === p);
        return hit && (options.canSelectFolders || !hit.isDirectory);
      }));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[2px]"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onResolve(undefined);
      }}
    >
      <div className="w-full max-w-[920px] h-[640px] max-h-[88vh] rounded-xl border border-[var(--wb-border-strong)] bg-[var(--wb-surface)] shadow-2xl flex flex-col overflow-hidden text-[var(--wb-text)]">
        {/* Windows-style Modal Titlebar */}
        <div className="h-10 px-3.5 flex items-center justify-between border-b border-[var(--wb-border)] bg-[var(--wb-titlebar)] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Server className="w-4 h-4 text-[var(--wb-accent)] shrink-0" />
            <span className="text-[13px] font-semibold truncate">
              {options.title ||
                (mode === 'directory'
                  ? isZh
                    ? '选择远程目录 (SFTP)'
                    : 'Select Remote Folder (SFTP)'
                  : isZh
                    ? '打开远程文件 (SFTP)'
                    : 'Open Remote File (SFTP)')}
            </span>
            {connected && (
              <span className="text-[11px] font-mono text-[var(--wb-text-muted)] truncate">
                {conn.username}@{conn.host}:{conn.port ?? 22}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowConnForm((v) => !v)}
              className="px-2 py-1 text-[11px] rounded-md border border-[var(--wb-border)] text-[var(--wb-text-secondary)] hover:bg-[var(--wb-surface-hover)] hover:text-[var(--wb-text)] cursor-pointer transition-colors"
            >
              {showConnForm
                ? isZh
                  ? '收起连接配置'
                  : 'Hide SSH Config'
                : isZh
                  ? 'SSH 连接配置'
                  : 'SSH Config'}
            </button>
            <button
              type="button"
              onClick={() => onResolve(undefined)}
              className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--wb-text-muted)] hover:bg-[var(--wb-surface-hover)] hover:text-[var(--wb-text)] cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Collapsible SSH / SFTP Connection Bar */}
        {showConnForm && (
          <div className="px-3.5 py-2.5 border-b border-[var(--wb-border)] bg-[var(--wb-sidebar)] grid grid-cols-12 gap-2 text-xs shrink-0">
            <div className="col-span-4 flex flex-col gap-1">
              <label className="text-[11px] text-[var(--wb-text-muted)]">
                {isZh ? '主机地址 (Host)' : 'Host'}
              </label>
              <input
                type="text"
                value={conn.host}
                onChange={(e) => setConn((c) => ({ ...c, host: e.target.value }))}
                placeholder="192.168.1.10"
                className="h-7 px-2 rounded-md border border-[var(--wb-border)] bg-[var(--wb-input-bg)] text-xs font-mono outline-none focus:border-[var(--wb-accent)]"
              />
            </div>
            <div className="col-span-2 flex flex-col gap-1">
              <label className="text-[11px] text-[var(--wb-text-muted)]">
                {isZh ? '端口' : 'Port'}
              </label>
              <input
                type="number"
                value={conn.port ?? 22}
                onChange={(e) => setConn((c) => ({ ...c, port: Number(e.target.value) || 22 }))}
                className="h-7 px-2 rounded-md border border-[var(--wb-border)] bg-[var(--wb-input-bg)] text-xs font-mono tabular-nums outline-none focus:border-[var(--wb-accent)]"
              />
            </div>
            <div className="col-span-2 flex flex-col gap-1">
              <label className="text-[11px] text-[var(--wb-text-muted)]">
                {isZh ? '用户名' : 'Username'}
              </label>
              <input
                type="text"
                value={conn.username}
                onChange={(e) => setConn((c) => ({ ...c, username: e.target.value }))}
                placeholder="root"
                className="h-7 px-2 rounded-md border border-[var(--wb-border)] bg-[var(--wb-input-bg)] text-xs font-mono outline-none focus:border-[var(--wb-accent)]"
              />
            </div>
            <div className="col-span-2 flex flex-col gap-1">
              <label className="text-[11px] text-[var(--wb-text-muted)]">
                {isZh ? '认证方式' : 'Auth'}
              </label>
              <select
                value={conn.authType ?? 'password'}
                onChange={(e) =>
                  setConn((c) => ({
                    ...c,
                    authType: e.target.value === 'privateKey' ? 'privateKey' : 'password',
                  }))
                }
                className="h-7 px-2 rounded-md border border-[var(--wb-border)] bg-[var(--wb-input-bg)] text-xs outline-none focus:border-[var(--wb-accent)]"
              >
                <option value="password">{isZh ? '密码认证' : 'Password'}</option>
                <option value="privateKey">{isZh ? '私钥文件' : 'Private Key'}</option>
              </select>
            </div>
            <div className="col-span-2 flex items-end">
              <button
                type="button"
                disabled={loading || !conn.host.trim() || !conn.username.trim()}
                onClick={() => void loadDirectory(currentPath || '~', conn, true)}
                className="w-full h-7 px-2.5 rounded-md bg-[var(--wb-accent)] text-[var(--wb-accent-fg)] hover:bg-[var(--wb-accent-hover)] disabled:opacity-45 text-xs font-medium cursor-pointer flex items-center justify-center gap-1.5"
              >
                {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                <span>{isZh ? '连接' : 'Connect'}</span>
              </button>
            </div>

            {conn.authType === 'privateKey' ? (
              <>
                <div className="col-span-8 flex flex-col gap-1">
                  <label className="text-[11px] text-[var(--wb-text-muted)] flex items-center gap-1">
                    <KeyRound className="w-3 h-3" />
                    {isZh ? '私钥文件路径' : 'Private Key Path'}
                  </label>
                  <input
                    type="text"
                    value={conn.privateKeyPath ?? ''}
                    onChange={(e) => setConn((c) => ({ ...c, privateKeyPath: e.target.value }))}
                    placeholder="~/.ssh/id_ed25519"
                    className="h-7 px-2 rounded-md border border-[var(--wb-border)] bg-[var(--wb-input-bg)] text-xs font-mono outline-none focus:border-[var(--wb-accent)]"
                  />
                </div>
                <div className="col-span-4 flex flex-col gap-1">
                  <label className="text-[11px] text-[var(--wb-text-muted)]">
                    {isZh ? '私钥口令 (可选)' : 'Passphrase (optional)'}
                  </label>
                  <input
                    type="password"
                    value={conn.passphrase ?? ''}
                    onChange={(e) => setConn((c) => ({ ...c, passphrase: e.target.value }))}
                    className="h-7 px-2 rounded-md border border-[var(--wb-border)] bg-[var(--wb-input-bg)] text-xs outline-none focus:border-[var(--wb-accent)]"
                  />
                </div>
              </>
            ) : (
              <div className="col-span-12 flex flex-col gap-1">
                <label className="text-[11px] text-[var(--wb-text-muted)] flex items-center gap-1">
                  <Lock className="w-3 h-3" />
                  {isZh ? 'SSH 密码' : 'SSH Password'}
                </label>
                <input
                  type="password"
                  value={conn.password ?? ''}
                  onChange={(e) => setConn((c) => ({ ...c, password: e.target.value }))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void loadDirectory(currentPath || '~', conn, true);
                  }}
                  placeholder={isZh ? '输入密码后按回车连接' : 'Enter SSH password and press Enter'}
                  className="h-7 px-2 rounded-md border border-[var(--wb-border)] bg-[var(--wb-input-bg)] text-xs outline-none focus:border-[var(--wb-accent)]"
                />
              </div>
            )}
          </div>
        )}

        {/* Windows Explorer Address & Search Bar */}
        <div className="px-3 py-2 border-b border-[var(--wb-border)] bg-[var(--wb-surface)] flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              disabled={historyIndex <= 0 || loading}
              onClick={handleBack}
              title={isZh ? '后退' : 'Back'}
              className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--wb-text-secondary)] hover:bg-[var(--wb-surface-hover)] disabled:opacity-35 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={historyIndex >= history.length - 1 || loading}
              onClick={handleForward}
              title={isZh ? '前进' : 'Forward'}
              className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--wb-text-secondary)] hover:bg-[var(--wb-surface-hover)] disabled:opacity-35 cursor-pointer"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!connected || currentPath === '/' || loading}
              onClick={handleUp}
              title={isZh ? '上一级目录' : 'Up one level'}
              className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--wb-text-secondary)] hover:bg-[var(--wb-surface-hover)] disabled:opacity-35 cursor-pointer"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!connected || loading}
              onClick={() => void loadDirectory(currentPath, conn, false)}
              title={isZh ? '刷新' : 'Refresh'}
              className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--wb-text-secondary)] hover:bg-[var(--wb-surface-hover)] disabled:opacity-35 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {/* Clickable Breadcrumb / Direct Path Input */}
          <div
            className="flex-1 h-7 px-2 rounded-md border border-[var(--wb-border)] bg-[var(--wb-input-bg)] flex items-center overflow-hidden min-w-0"
            onClick={() => {
              if (!editingPath && connected) {
                setPathDraft(currentPath);
                setEditingPath(true);
              }
            }}
          >
            {editingPath ? (
              <input
                autoFocus
                type="text"
                value={pathDraft}
                onChange={(e) => setPathDraft(e.target.value)}
                onBlur={() => setEditingPath(false)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    setEditingPath(false);
                    void loadDirectory(pathDraft.trim() || '/', conn, true);
                  } else if (e.key === 'Escape') {
                    setEditingPath(false);
                  }
                }}
                className="w-full bg-transparent text-xs font-mono outline-none"
              />
            ) : (
              <div className="flex items-center gap-0.5 overflow-x-auto no-scrollbar text-xs font-mono">
                {breadcrumbSegments.map((seg, idx) => (
                  <div key={seg.path} className="flex items-center shrink-0">
                    {idx > 0 && <ChevronRight className="w-3 h-3 text-[var(--wb-text-muted)] mx-0.5" />}
                    <button
                      type="button"
                      disabled={!connected}
                      onClick={(e) => {
                        e.stopPropagation();
                        void loadDirectory(seg.path, conn, true);
                      }}
                      className="px-1 py-0.5 rounded hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text)] cursor-pointer"
                    >
                      {seg.label}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* New Folder Button */}
          <button
            type="button"
            disabled={!connected || loading}
            onClick={() => setCreatingFolder((v) => !v)}
            title={isZh ? '新建远程文件夹' : 'New Folder'}
            className="h-7 px-2 rounded-md border border-[var(--wb-border)] text-xs text-[var(--wb-text-secondary)] hover:bg-[var(--wb-surface-hover)] disabled:opacity-40 cursor-pointer flex items-center gap-1 shrink-0"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{isZh ? '新建文件夹' : 'New Folder'}</span>
          </button>

          {/* Search Filter */}
          <div className="w-44 h-7 px-2 rounded-md border border-[var(--wb-border)] bg-[var(--wb-input-bg)] flex items-center gap-1.5 shrink-0">
            <Search className="w-3.5 h-3.5 text-[var(--wb-text-muted)] shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isZh ? '筛选当前目录...' : 'Filter folder...'}
              className="w-full bg-transparent text-xs outline-none placeholder:text-[var(--wb-text-muted)]"
            />
          </div>
        </div>

        {/* Inline New Folder Creation Bar */}
        {creatingFolder && (
          <div className="px-3.5 py-2 border-b border-[var(--wb-border)] bg-[var(--wb-sidebar)] flex items-center gap-2 text-xs shrink-0">
            <FolderPlus className="w-3.5 h-3.5 text-[var(--wb-accent)]" />
            <span className="text-[var(--wb-text-secondary)]">{isZh ? '新文件夹名称：' : 'Folder name:'}</span>
            <input
              autoFocus
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleCreateFolder();
                if (e.key === 'Escape') setCreatingFolder(false);
              }}
              placeholder="new-folder"
              className="h-7 px-2 flex-1 max-w-xs rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] font-mono outline-none focus:border-[var(--wb-accent)]"
            />
            <button
              type="button"
              onClick={() => void handleCreateFolder()}
              className="h-7 px-3 rounded-md bg-[var(--wb-accent)] text-[var(--wb-accent-fg)] text-xs font-medium cursor-pointer"
            >
              {isZh ? '创建' : 'Create'}
            </button>
            <button
              type="button"
              onClick={() => setCreatingFolder(false)}
              className="h-7 px-2.5 rounded-md border border-[var(--wb-border)] text-xs cursor-pointer"
            >
              {isZh ? '取消' : 'Cancel'}
            </button>
          </div>
        )}

        {/* Main Explorer Split Pane */}
        <div className="flex-1 min-h-0 flex">
          {/* Left Navigation Pane (Quick Access + Visited Tree) */}
          <aside className="w-48 border-r border-[var(--wb-border)] bg-[var(--wb-sidebar)] p-2 overflow-y-auto shrink-0 flex flex-col gap-3">
            <div>
              <div className="px-2 py-1 text-[11px] font-semibold text-[var(--wb-text-muted)]">
                {isZh ? '快速访问' : 'Quick Access'}
              </div>
              <div className="flex flex-col gap-0.5">
                {quickPlaces.map((place) => {
                  const Icon = place.icon;
                  const active = currentPath === place.path;
                  return (
                    <button
                      key={place.path}
                      type="button"
                      disabled={!connected || loading}
                      onClick={() => void loadDirectory(place.path, conn, true)}
                      className={`w-full px-2 py-1.5 rounded-md text-left text-xs flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-45 ${
                        active
                          ? 'bg-[var(--wb-accent-soft)] text-[var(--wb-text)] font-medium'
                          : 'text-[var(--wb-text-secondary)] hover:bg-[var(--wb-surface-hover)]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 text-[var(--wb-accent)] shrink-0" />
                      <span className="truncate">{place.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {knownDirs.length > 0 && (
              <div>
                <div className="px-2 py-1 text-[11px] font-semibold text-[var(--wb-text-muted)]">
                  {isZh ? '已浏览目录' : 'Recent Folders'}
                </div>
                <div className="flex flex-col gap-0.5">
                  {knownDirs.slice(0, 12).map((dir) => (
                    <button
                      key={dir}
                      type="button"
                      disabled={loading}
                      onClick={() => void loadDirectory(dir, conn, true)}
                      title={dir}
                      className={`w-full px-2 py-1 rounded-md text-left text-[11px] font-mono flex items-center gap-1.5 cursor-pointer ${
                        currentPath === dir
                          ? 'bg-[var(--wb-accent-soft)] text-[var(--wb-text)]'
                          : 'text-[var(--wb-text-muted)] hover:bg-[var(--wb-surface-hover)] hover:text-[var(--wb-text)]'
                      }`}
                    >
                      <FolderOpen className="w-3 h-3 shrink-0" />
                      <span className="truncate">{dir}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </aside>

          {/* Right File Details List */}
          <div className="flex-1 min-w-0 flex flex-col bg-[var(--wb-bg)]">
            {/* Column Headers */}
            <div className="grid grid-cols-12 px-3 py-1.5 border-b border-[var(--wb-border)] bg-[var(--wb-surface)] text-[11px] font-medium text-[var(--wb-text-muted)] select-none shrink-0">
              <button
                type="button"
                onClick={() => toggleSort('name')}
                className="col-span-5 text-left hover:text-[var(--wb-text)] cursor-pointer"
              >
                {isZh ? '名称' : 'Name'} {sortField === 'name' ? (sortAsc ? '↑' : '↓') : ''}
              </button>
              <button
                type="button"
                onClick={() => toggleSort('mtime')}
                className="col-span-3 text-left hover:text-[var(--wb-text)] cursor-pointer"
              >
                {isZh ? '修改日期' : 'Date Modified'} {sortField === 'mtime' ? (sortAsc ? '↑' : '↓') : ''}
              </button>
              <button
                type="button"
                onClick={() => toggleSort('type')}
                className="col-span-2 text-left hover:text-[var(--wb-text)] cursor-pointer"
              >
                {isZh ? '类型' : 'Type'} {sortField === 'type' ? (sortAsc ? '↑' : '↓') : ''}
              </button>
              <button
                type="button"
                onClick={() => toggleSort('size')}
                className="col-span-2 text-right hover:text-[var(--wb-text)] cursor-pointer"
              >
                {isZh ? '大小' : 'Size'} {sortField === 'size' ? (sortAsc ? '↑' : '↓') : ''}
              </button>
            </div>

            {/* Body States */}
            <div className="flex-1 overflow-y-auto">
              {error ? (
                <div className="p-6 flex flex-col items-center justify-center text-center gap-2.5 h-full">
                  <AlertCircle className="w-6 h-6 text-red-400" />
                  <div className="text-xs font-medium text-[var(--wb-text)]">
                    {isZh ? '远程连接或目录读取失败' : 'Remote SFTP Error'}
                  </div>
                  <div className="text-[11px] text-[var(--wb-text-muted)] max-w-md break-all">
                    {error}
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadDirectory(currentPath || '~', conn, false)}
                    className="mt-1 px-3 py-1.5 rounded-md border border-[var(--wb-border-strong)] text-xs hover:bg-[var(--wb-surface-hover)] cursor-pointer"
                  >
                    {isZh ? '重试连接' : 'Retry'}
                  </button>
                </div>
              ) : !connected && !loading ? (
                <div className="p-8 flex flex-col items-center justify-center text-center gap-2 h-full text-[var(--wb-text-muted)]">
                  <Server className="w-7 h-7 opacity-60" />
                  <div className="text-xs font-medium text-[var(--wb-text-secondary)]">
                    {isZh ? '请先在上方填写 SSH 主机信息并点击连接' : 'Configure SSH credentials above and click Connect'}
                  </div>
                </div>
              ) : loading ? (
                <div className="p-8 flex items-center justify-center gap-2 h-full text-xs text-[var(--wb-text-muted)]">
                  <Loader2 className="w-4 h-4 animate-spin text-[var(--wb-accent)]" />
                  <span>{isZh ? '正在读取远程目录...' : 'Loading remote directory...'}</span>
                </div>
              ) : visibleEntries.length === 0 ? (
                <div className="p-8 flex flex-col items-center justify-center h-full text-xs text-[var(--wb-text-muted)]">
                  {isZh ? '此远程文件夹为空' : 'This remote folder is empty'}
                </div>
              ) : (
                <div className="py-1">
                  {visibleEntries.map((entry) => {
                    const selected = selectedPaths.includes(entry.path);
                    return (
                      <div
                        key={entry.path}
                        onClick={(e) => handleRowClick(entry, e)}
                        onDoubleClick={() => handleRowDoubleClick(entry)}
                        className={`grid grid-cols-12 items-center px-3 py-1.5 text-xs select-none cursor-pointer transition-colors ${
                          selected
                            ? 'bg-[var(--wb-accent-soft)] text-[var(--wb-text)]'
                            : 'hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text-secondary)]'
                        }`}
                      >
                        <div className="col-span-5 flex items-center gap-2 min-w-0 pr-2">
                          {getFileIcon(entry)}
                          <span className="truncate text-[var(--wb-text)]">{entry.name}</span>
                        </div>
                        <div className="col-span-3 font-mono tabular-nums text-[11px] text-[var(--wb-text-muted)] truncate">
                          {formatDate(entry.mtime)}
                        </div>
                        <div className="col-span-2 text-[11px] text-[var(--wb-text-muted)] truncate">
                          {entry.isDirectory
                            ? isZh
                              ? '文件夹'
                              : 'Folder'
                            : entry.extension
                              ? `${entry.extension.toUpperCase()} ${isZh ? '文件' : 'File'}`
                              : isZh
                                ? '文件'
                                : 'File'}
                        </div>
                        <div className="col-span-2 text-right font-mono tabular-nums text-[11px] text-[var(--wb-text-muted)]">
                          {entry.isDirectory ? '' : formatBytes(entry.size)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Windows-Style Bottom Selection & Confirm Bar */}
        <div className="px-3.5 py-2.5 border-t border-[var(--wb-border)] bg-[var(--wb-surface)] flex flex-col gap-2 shrink-0">
          <div className="flex items-center gap-2.5 text-xs">
            <span className="w-20 text-right text-[var(--wb-text-secondary)] shrink-0">
              {mode === 'directory' ? (isZh ? '文件夹(F):' : 'Folder:') : isZh ? '文件名(N):' : 'File name:'}
            </span>
            <input
              type="text"
              readOnly
              value={selectedDisplayText}
              className="flex-1 h-7 px-2.5 rounded-md border border-[var(--wb-border)] bg-[var(--wb-input-bg)] text-xs font-mono text-[var(--wb-text)] outline-none"
            />
            {mode !== 'directory' && (
              <select
                value={activeFilterIdx}
                onChange={(e) => setActiveFilterIdx(Number(e.target.value) || 0)}
                className="w-44 h-7 px-2 rounded-md border border-[var(--wb-border)] bg-[var(--wb-input-bg)] text-xs outline-none"
              >
                {filters.map((f, idx) => (
                  <option key={`${f.name}-${idx}`} value={idx}>
                    {f.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--wb-text-muted)] font-mono tabular-nums">
              {connected
                ? isZh
                  ? `共 ${visibleEntries.length} 个项目${selectedPaths.length > 0 ? ` · 已选择 ${selectedPaths.length} 项` : ''}`
                  : `${visibleEntries.length} items${selectedPaths.length > 0 ? ` · ${selectedPaths.length} selected` : ''}`
                : isZh
                  ? '未连接远程主机'
                  : 'Disconnected'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!canConfirm}
                onClick={() => confirmSelection()}
                className="px-4 py-1.5 rounded-md bg-[var(--wb-accent)] text-[var(--wb-accent-fg)] hover:bg-[var(--wb-accent-hover)] disabled:opacity-45 text-xs font-medium cursor-pointer transition-colors"
              >
                {mode === 'directory'
                  ? isZh
                    ? '选择文件夹'
                    : 'Select Folder'
                  : isZh
                    ? '打开'
                    : 'Open'}
              </button>
              <button
                type="button"
                onClick={() => onResolve(undefined)}
                className="px-4 py-1.5 rounded-md border border-[var(--wb-border-strong)] text-xs text-[var(--wb-text-secondary)] hover:bg-[var(--wb-surface-hover)] cursor-pointer transition-colors"
              >
                {isZh ? '取消' : 'Cancel'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
