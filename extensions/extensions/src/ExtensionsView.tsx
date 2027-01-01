import {
  AlertCircle,
  CheckCircle2,
  FileArchive,
  PackagePlus,
  RefreshCw,
  RotateCw,
  Search,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { MarkdownView, useWorkbench, VirtualList, WorkbenchIcon } from '@obox/api';

type ExtensionFilter = 'all' | 'system' | 'user';

export default function ExtensionsView() {
  const {
    extensions,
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
    openApp,
    updateSetting,
    locale,
    t,
    rt,
  } = useWorkbench();

  const isZh = locale === 'zh-CN';
  const [tab, setTab] = useState<'installed' | 'oix'>('installed');
  const [filter, setFilter] = useState<ExtensionFilter>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>('apps.obox');
  const [detailTab, setDetailTab] = useState<'readme' | 'overview' | 'manifest'>('readme');
  const [readmeLoading, setReadmeLoading] = useState(false);
  const [readmeContent, setReadmeContent] = useState('');
  const [readmeError, setReadmeError] = useState('');

  const [isDragging, setIsDragging] = useState(false);
  const [pendingUninstall, setPendingUninstall] = useState<{
    id: string;
    name: string;
    version: string;
  } | null>(null);
  const [uninstalling, setUninstalling] = useState(false);
  const [oixStatus, setOixStatus] = useState<{
    tone: 'error' | 'success' | 'warning';
    message: string;
    extensionId?: string;
    requiresRestart?: boolean;
  } | null>(null);
  const oixInputRef = useRef<HTMLInputElement | null>(null);

  const handleConfirmUninstall = async () => {
    if (!pendingUninstall || uninstalling) return;
    setUninstalling(true);
    try {
      await uninstallExtension(pendingUninstall.id);
      setPendingUninstall(null);
    } finally {
      setUninstalling(false);
    }
  };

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

  useEffect(() => {
    if (!selectedRecord) {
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
  }, [oboxApi, selectedRecord]);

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

  return (
    <div className="h-full flex bg-[var(--wb-bg)] text-[var(--wb-text)] overflow-hidden">
      <aside className="w-80 lg:w-96 shrink-0 flex flex-col border-r border-[var(--wb-border)] bg-[var(--wb-sidebar)]">
        <div className="p-4 border-b border-[var(--wb-border)] flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h1 className="text-base font-semibold tracking-tight">{t('ext.title')}</h1>
              <p className="text-xs text-[var(--wb-text-muted)] mt-0.5">{t('ext.subtitle')}</p>
            </div>
            {restartRequiredExtIds.length > 0 && (
              <obox-button
                variant="primary"
                size="xs"
                onClick={() => void restartApp()}
              >
                <RotateCw className="w-3 h-3" />
                {t('ext.restartApp')}
              </obox-button>
            )}
          </div>

          <obox-tabs
            block
            value={tab}
            onobox-change={(e) => {
              const next = String(e.detail?.value ?? 'installed');
              if (next === 'installed' || next === 'oix') setTab(next);
            }}
          >
            <obox-tab value="installed">{t('ext.tab.installed')}</obox-tab>
            <obox-tab value="oix">{t('ext.tab.oix')}</obox-tab>
          </obox-tabs>

          {tab === 'installed' && (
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
            </>
          )}
        </div>

        {tab === 'oix' ? (
          <div className="flex-1 overflow-auto p-4 flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <div className="text-xs font-semibold text-[var(--wb-text)]">
                {isZh ? '本地扩展目录' : 'Local Extension Directories'}
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[11px] text-[var(--wb-text-muted)]">
                  {isZh
                    ? '系统扩展目录 (author: obox · 只读内置)'
                    : 'System Extensions (author: obox · Built-in Only)'}
                </span>
                <div className="px-2.5 py-1.5 rounded-md bg-[var(--wb-input-bg)] border border-[var(--wb-border)] font-mono text-[11px] text-[var(--wb-text-secondary)] truncate">
                  {extensionsDirectory}
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[11px] text-[var(--wb-text-muted)]">
                  {isZh
                    ? '用户扩展安装目录 (.oix 安装目标)'
                    : 'User Extensions Directory (.oix Target)'}
                </span>
                <div className="px-2.5 py-1.5 rounded-md bg-[var(--wb-input-bg)] border border-[var(--wb-border)] font-mono text-[11px] text-[var(--wb-text-secondary)] truncate">
                  {userExtensionsDirectory}
                </div>
              </div>
              <obox-button
                block
                variant="secondary"
                size="sm"
                onClick={() => void rescanLocalExtensions()}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {isZh ? '重新扫描扩展目录' : 'Rescan Directories'}
              </obox-button>
            </div>

            <div className="flex flex-col gap-2 pt-3 border-t border-[var(--wb-border)]">
              <div className="text-xs font-semibold text-[var(--wb-text-secondary)]">
                {isZh ? '已加载扩展包' : 'Loaded Extension Packages'} ({extensionDiagnostics.length})
              </div>
              <div className="flex flex-col gap-2">
                {extensionDiagnostics.map((diag) => (
                  <div
                    key={diag.manifestPath}
                    className="p-2.5 rounded-md border border-[var(--wb-border)] bg-[var(--wb-surface)] flex flex-col gap-1"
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
                    <div className="text-[11px] font-mono text-[var(--wb-text-muted)] truncate">
                      {diag.installPath ?? diag.manifestPath}
                    </div>
                    {diag.author && (
                      <div className="text-[11px] text-[var(--wb-text-secondary)]">
                        {diag.isSystem ? t('ext.systemLabel') : t('ext.userLabel')} · author:{' '}
                        {diag.author}
                      </div>
                    )}
                    {diag.error && <div className="text-[11px] text-red-400">{diag.error}</div>}
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <VirtualList
            items={filteredExtensions}
            itemHeight={76}
            className="flex-1 min-h-0"
            getKey={(rec) => rec.manifest.id}
            renderItem={(rec) => {
              const active = selectedRecord?.manifest.id === rec.manifest.id;
              const needsRestart = restartRequiredExtIds.includes(rec.manifest.id);
              return (
                <button
                  type="button"
                  onClick={() => setSelectedId(rec.manifest.id)}
                  className={`w-full h-full px-4 py-2.5 text-left flex items-start gap-3 border-b border-[var(--wb-border)] transition-colors cursor-pointer ${
                    active ? 'bg-[var(--wb-accent-soft)]' : 'hover:bg-[var(--wb-surface-hover)]'
                  }`}
                >
                  <div className="w-9 h-9 rounded-lg bg-[var(--wb-surface)] border border-[var(--wb-border)] flex items-center justify-center text-[var(--wb-accent)] shrink-0">
                    <WorkbenchIcon name={rec.manifest.icon} className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--wb-text)] truncate">
                        {rt(rec.manifest.name)}
                      </span>
                      <span className="font-mono text-[11px] text-[var(--wb-text-muted)] shrink-0">
                        v{rec.manifest.version}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--wb-text-secondary)] line-clamp-1 mt-0.5">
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
                        {rec.manifest.target && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{rec.manifest.target}</span>
                          </>
                        )}
                      </div>
                      <span
                        className={`shrink-0 ml-auto font-sans font-medium ${
                          needsRestart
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
        {tab === 'oix' ? (
          <div className="max-w-3xl mx-auto p-6 flex flex-col gap-5">
            <div className="pb-4 border-b border-[var(--wb-border)]">
              <h2 className="text-lg font-semibold">{t('ext.oix.title')}</h2>
              <p className="text-xs text-[var(--wb-text-secondary)] mt-1">{t('ext.oix.desc')}</p>
            </div>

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
              className={`rounded-xl border-2 border-dashed p-10 flex flex-col items-center justify-center text-center gap-3 transition-colors ${
                isDragging
                  ? 'border-[var(--wb-accent)] bg-[var(--wb-accent-soft)]'
                  : 'border-[var(--wb-border-strong)] bg-[var(--wb-surface)]'
              }`}
            >
              <div className="w-12 h-12 rounded-xl bg-[var(--wb-surface-elevated)] border border-[var(--wb-border)] flex items-center justify-center text-[var(--wb-accent)]">
                <FileArchive className="w-6 h-6" />
              </div>
              <div>
                <p className="text-sm font-medium text-[var(--wb-text)]">{t('ext.oix.dropTitle')}</p>
                <p className="text-xs text-[var(--wb-text-muted)] mt-1">{t('ext.oix.dropHint')}</p>
              </div>
              <obox-button
                variant="primary"
                size="md"
                onClick={() => void handlePickOixClick()}
              >
                <PackagePlus className="w-4 h-4" />
                {t('ext.oix.selectBtn')}
              </obox-button>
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

            <obox-card title={t('ext.oix.policyTitle')} padding="md">
              <ul className="text-xs text-[var(--wb-text-secondary)] space-y-1.5 list-disc pl-5 leading-relaxed m-0">
                <li>{t('ext.oix.policyRule1')}</li>
                <li>{t('ext.oix.policyRule2')}</li>
                <li>{t('ext.oix.policyRule3')}</li>
              </ul>
            </obox-card>

            <obox-card
              title={
                isZh
                  ? '.oix 扩展包结构与打包命令 (TS/JS · Python · Rust)'
                  : '.oix Package Layout & CLI (TS/JS · Python · Rust)'
              }
              padding="md"
            >
              <pre className="font-mono text-[11px] leading-5 text-[var(--wb-text-muted)] overflow-auto m-0 select-text">
{`# TS / JS 扩展（无需声明 target）：
my-tool.acme-1.0.0.oix (ZIP)
├── manifest.json       # author ≠ "obox"
├── index.html          # 微前端入口（可选）
└── i18n/{zh-CN,en-US}.json

# Python 扩展（Nuitka 编译为 index.pyd / index.so，必须声明 target）：
# target: win32-x64 | win32-arm64 | linux | macos
python3 scripts/build_ext.py <name> --target win32-x64

# Rust 扩展（编译为 index.dll / index.so / index.dylib / index.rlib，必须声明 target）：
python3 scripts/build_ext.py <name> --target win32-x64 --rust-target x86_64-pc-windows-msvc

# 打包 TS/JS 用户扩展：
npm run pack:oix -- <extensionName>`}
              </pre>
            </obox-card>
          </div>
        ) : selectedRecord ? (
          <div className="max-w-4xl mx-auto p-6 flex flex-col gap-6">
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
            <div className="flex items-start justify-between gap-4 pb-5 border-b border-[var(--wb-border)] flex-wrap">
              <div className="flex items-start gap-4 min-w-0">
                <div className="w-14 h-14 rounded-xl bg-[var(--wb-surface)] border border-[var(--wb-border)] flex items-center justify-center text-[var(--wb-accent)] shrink-0">
                  <WorkbenchIcon name={selectedRecord.manifest.icon} className="w-7 h-7" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold text-[var(--wb-text)]">
                    {rt(selectedRecord.manifest.name)}
                  </h2>
                  <div className="text-xs text-[var(--wb-text-muted)] mt-1 flex items-center gap-2 flex-wrap font-mono">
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
                    <span>
                      {selectedRecord.manifest.installPath ??
                        `~/obox/extensions/${selectedRecord.manifest.id}`}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>v{selectedRecord.manifest.version}</span>
                    <span aria-hidden="true">·</span>
                    <span>author: {selectedRecord.manifest.author}</span>
                  </div>
                  <p className="text-xs text-[var(--wb-text-secondary)] mt-2.5 leading-relaxed max-w-2xl">
                    {rt(selectedRecord.manifest.description)}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {restartRequiredExtIds.includes(selectedRecord.manifest.id) && (
                  <obox-button
                    variant="primary"
                    size="sm"
                    onClick={() => void restartApp()}
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    {t('ext.restartApp')}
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
              <obox-card padding="lg">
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
                    title={t('ext.readmeEmpty')}
                    description={rt(selectedRecord.manifest.description)}
                  />
                )}
              </obox-card>
            ) : detailTab === 'overview' ? (
              <div className="flex flex-col gap-5">
                {selectedRecord.manifest.contributes.activityBar && (
                  <section className="flex flex-col gap-2">
                    <h3 className="text-xs font-semibold text-[var(--wb-text-secondary)]">
                      {t('ext.contrib.activityBar')}
                    </h3>
                    <div className="rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] divide-y divide-[var(--wb-border)]">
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
                    <div className="rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] divide-y divide-[var(--wb-border)]">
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
                    <div className="rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] divide-y divide-[var(--wb-border)]">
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
                    <div className="rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] divide-y divide-[var(--wb-border)]">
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
                    <div className="rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] divide-y divide-[var(--wb-border)]">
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
                      <div className="rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] divide-y divide-[var(--wb-border)]">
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
                      <div className="rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] divide-y divide-[var(--wb-border)]">
                        {selectedRecord.manifest.contributes.marketplaceProviders.map((provider) => (
                          <div
                            key={provider.id}
                            className="px-4 py-2.5 flex items-center justify-between gap-4 text-xs"
                          >
                            <span className="font-medium">{rt(provider.name)}</span>
                            <span className="font-mono text-[11px] text-[var(--wb-text-muted)] truncate">
                              {provider.listCommand} · {provider.installCommand}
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
                      <div className="rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] divide-y divide-[var(--wb-border)]">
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
              <pre className="p-4 rounded-lg border border-[var(--wb-border)] bg-[var(--wb-input-bg)] font-mono text-xs leading-6 overflow-auto select-text m-0">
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
