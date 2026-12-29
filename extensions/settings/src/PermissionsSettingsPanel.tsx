import {
  ChevronDown,
  ChevronRight,
  Cpu,
  FolderLock,
  Globe,
  HardDrive,
  History,
  KeyRound,
  Layout,
  Monitor,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  OboxBanner,
  OboxButton,
  OboxSearchInput,
  OboxStatusTag,
  useWorkbench,
  type ExtensionPermissionSnapshot,
  type PermissionAuditEntry,
  type PermissionDefinition,
  type PermissionGroup,
  type PermissionMode,
} from '@obox/api';

const GROUP_ORDER: PermissionGroup[] = [
  'filesystem',
  'network',
  'compute',
  'system',
  'window',
  'custom',
];

const MODE_OPTIONS: Array<{
  mode: PermissionMode;
  labelZh: string;
  labelEn: string;
}> = [
  { mode: 'allow_always', labelZh: '始终允许', labelEn: 'Always' },
  { mode: 'allow_while_using', labelZh: '使用期间', labelEn: 'While Using' },
  { mode: 'ask', labelZh: '每次询问', labelEn: 'Ask' },
  { mode: 'deny', labelZh: '拒绝', labelEn: 'Deny' },
];

function groupLabel(group: PermissionGroup, isZh: boolean): string {
  switch (group) {
    case 'filesystem':
      return isZh ? '外部文件系统' : 'External Filesystem';
    case 'network':
      return isZh ? '网络与远程连接' : 'Network & Remote SSH';
    case 'compute':
      return isZh ? 'Python / AI / 原生计算' : 'Python / AI / Native Compute';
    case 'system':
      return isZh ? '系统能力（剪贴板 / 截屏 / 外部程序）' : 'System Capabilities';
    case 'window':
      return isZh ? '窗口个性化定制' : 'Window Customization';
    case 'custom':
    default:
      return isZh ? '扩展自定义权限' : 'Custom Extension Permissions';
  }
}

function GroupIcon({ group }: { group: PermissionGroup }) {
  switch (group) {
    case 'filesystem':
      return <HardDrive className="w-3.5 h-3.5 text-[var(--wb-accent)]" />;
    case 'network':
      return <Globe className="w-3.5 h-3.5 text-[var(--wb-accent)]" />;
    case 'compute':
      return <Cpu className="w-3.5 h-3.5 text-[var(--wb-accent)]" />;
    case 'window':
      return <Layout className="w-3.5 h-3.5 text-[var(--wb-accent)]" />;
    case 'custom':
      return <KeyRound className="w-3.5 h-3.5 text-[var(--wb-accent)]" />;
    case 'system':
    default:
      return <Monitor className="w-3.5 h-3.5 text-[var(--wb-accent)]" />;
  }
}

function formatTime(ts: number): string {
  if (!ts) return '—';
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function PermissionsSettingsPanel() {
  const { extensions, electronBridge, locale, rt, notify } = useWorkbench();
  const isZh = locale === 'zh-CN';

  const [definitions, setDefinitions] = useState<PermissionDefinition[]>([]);
  const [snapshots, setSnapshots] = useState<Record<string, ExtensionPermissionSnapshot>>({});
  const [selectedExtId, setSelectedExtId] = useState<string>('');
  const [extQuery, setExtQuery] = useState('');
  const [permQuery, setPermQuery] = useState('');
  const [showAuditLog, setShowAuditLog] = useState(false);
  const [auditEntries, setAuditEntries] = useState<PermissionAuditEntry[]>([]);
  const [loading, setLoading] = useState(false);

  const installedExtensions = useMemo(
    () =>
      extensions
        .filter((rec) => rec.installed)
        .sort((a, b) => {
          if (Boolean(a.manifest.system) !== Boolean(b.manifest.system)) {
            return a.manifest.system ? 1 : -1;
          }
          return rt(a.manifest.name).localeCompare(rt(b.manifest.name));
        }),
    [extensions, rt],
  );

  const knownIds = useMemo(
    () => installedExtensions.map((rec) => rec.manifest.id),
    [installedExtensions],
  );

  const loadPermissions = useCallback(async () => {
    setLoading(true);
    try {
      const [defs, allSnaps] = await Promise.all([
        electronBridge.permissionsListDefinitions(),
        electronBridge.permissionsListAll(knownIds),
      ]);
      setDefinitions(defs);
      const map: Record<string, ExtensionPermissionSnapshot> = {};
      for (const snap of allSnaps) {
        map[snap.extensionId] = snap;
      }
      setSnapshots(map);
    } catch {
      // Ignore in unsupported environment
    } finally {
      setLoading(false);
    }
  }, [electronBridge, knownIds]);

  const loadAuditLog = useCallback(
    async (extId?: string) => {
      try {
        const logs = await electronBridge.permissionsGetAuditLog(extId || undefined);
        setAuditEntries(logs.slice(0, 50));
      } catch {
        setAuditEntries([]);
      }
    },
    [electronBridge],
  );

  useEffect(() => {
    void loadPermissions();
    const unsub = electronBridge.onPermissionsChanged(() => {
      void loadPermissions();
    });
    return () => unsub();
  }, [electronBridge, loadPermissions]);

  useEffect(() => {
    if (!selectedExtId && installedExtensions.length > 0) {
      setSelectedExtId(installedExtensions[0].manifest.id);
    }
  }, [installedExtensions, selectedExtId]);

  useEffect(() => {
    if (showAuditLog) {
      void loadAuditLog(selectedExtId);
    }
  }, [loadAuditLog, selectedExtId, showAuditLog]);

  const filteredExtensions = useMemo(() => {
    const q = extQuery.trim().toLowerCase();
    if (!q) return installedExtensions;
    return installedExtensions.filter(
      (rec) =>
        rt(rec.manifest.name).toLowerCase().includes(q) ||
        rec.manifest.id.toLowerCase().includes(q) ||
        rec.manifest.author.toLowerCase().includes(q),
    );
  }, [extQuery, installedExtensions, rt]);

  const selectedExtension = useMemo(
    () => installedExtensions.find((rec) => rec.manifest.id === selectedExtId) ?? null,
    [installedExtensions, selectedExtId],
  );

  const selectedSnapshot = selectedExtId ? snapshots[selectedExtId] : undefined;

  const groupedDefinitions = useMemo(() => {
    const q = permQuery.trim().toLowerCase();
    const relevant = definitions.filter((def) => {
      if (!def.builtIn && def.ownerExtensionId && def.ownerExtensionId !== selectedExtId) {
        return Boolean(selectedSnapshot?.effective?.[def.id]?.declared);
      }
      if (!q) return true;
      return (
        def.id.toLowerCase().includes(q) ||
        def.name.toLowerCase().includes(q) ||
        def.nameZh.toLowerCase().includes(q) ||
        def.description.toLowerCase().includes(q) ||
        def.descriptionZh.toLowerCase().includes(q)
      );
    });

    return GROUP_ORDER.map((group) => ({
      group,
      items: relevant.filter((d) => d.group === group),
    })).filter((g) => g.items.length > 0);
  }, [definitions, permQuery, selectedExtId, selectedSnapshot]);

  const handleSetMode = async (permId: string, mode: PermissionMode) => {
    if (!selectedExtId) return;
    try {
      const updated = await electronBridge.permissionsSet({
        extensionId: selectedExtId,
        permission: permId,
        mode,
      });
      if (updated) {
        setSnapshots((prev) => ({ ...prev, [selectedExtId]: updated }));
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleResetAll = async () => {
    if (!selectedExtId) return;
    try {
      const updated = await electronBridge.permissionsReset(selectedExtId);
      if (updated) {
        setSnapshots((prev) => ({ ...prev, [selectedExtId]: updated }));
      }
      notify(
        isZh ? '已将该扩展所有权限恢复为默认策略' : 'Reset all permissions for this extension',
        'info',
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const summarizeCounts = (extId: string) => {
    const snap = snapshots[extId];
    if (!snap) return { granted: 0, denied: 0 };
    let granted = 0;
    let denied = 0;
    for (const item of Object.values(snap.effective ?? {})) {
      if (item.status === 'granted') granted += 1;
      else if (item.status === 'denied') denied += 1;
    }
    return { granted, denied };
  };

  return (
    <div className="py-5 first:pt-1 flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-[var(--wb-accent)] shrink-0" />
            <h2 className="text-sm font-semibold text-[var(--wb-text)]">
              {isZh ? '安全沙箱与扩展权限管理' : 'Sandbox & Extension Permissions'}
            </h2>
          </div>
          <p className="text-xs text-[var(--wb-text-secondary)] mt-1 leading-relaxed">
            {isZh
              ? '所有第三方 JS/TS 扩展均运行在主进程 Node.js 隔离沙箱中。仿照 iOS / Android 权限模型，按扩展逐项管理外部文件、网络、SSH/SFTP、Python、原生 N-API 与窗口定制权限。'
              : 'Third-party JS/TS extensions run inside the isolated Node.js sandbox. Manage filesystem, network, SSH/SFTP, Python, native N-API, and window permissions per extension.'}
          </p>
        </div>
        <OboxButton
          size="xs"
          variant="secondary"
          loading={loading}
          icon={<RefreshCw className="w-3 h-3" />}
          onClick={() => void loadPermissions()}
        >
          {isZh ? '刷新' : 'Refresh'}
        </OboxButton>
      </div>

      <OboxBanner
        tone="info"
        title={isZh ? '免申请默认安全边界' : 'Implicitly Permitted Sandbox Boundary'}
      >
        {isZh
          ? '扩展仅在读写「自身安装目录（含 storage/ 与 data/）」以及「专属存储目录 ~/obox/storage/{扩展ID}」时免授权。访问任何外部目录或敏感系统能力均需经由权限策略控制并按需弹窗授权。'
          : 'Extensions may read/write their own installation directory (including storage/ & data/) and ~/obox/storage/{extensionId} without prompting. Every other path or sensitive capability is gated by the rules below.'}
      </OboxBanner>

      <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-4 min-h-[460px]">
        {/* Left: Extension List */}
        <div className="rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] flex flex-col overflow-hidden">
          <div className="p-2.5 border-b border-[var(--wb-border)]">
            <OboxSearchInput
              value={extQuery}
              onChange={setExtQuery}
              placeholder={isZh ? '筛选扩展...' : 'Filter extensions...'}
            />
          </div>
          <div className="flex-1 overflow-auto p-1.5 flex flex-col gap-0.5 max-h-[540px]">
            {filteredExtensions.map((rec) => {
              const id = rec.manifest.id;
              const selected = id === selectedExtId;
              const counts = summarizeCounts(id);
              const runtimeLabel =
                rec.manifest.runtime === 'rust'
                  ? 'Rust'
                  : rec.manifest.runtime === 'python'
                    ? 'Python'
                    : 'Node VM';

              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSelectedExtId(id)}
                  className={`w-full px-2.5 py-2 rounded-md text-left transition-colors flex flex-col gap-1 cursor-pointer ${
                    selected
                      ? 'bg-[var(--wb-accent-soft)] text-[var(--wb-text)]'
                      : 'text-[var(--wb-text-secondary)] hover:bg-[var(--wb-surface-hover)] hover:text-[var(--wb-text)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium truncate">{rt(rec.manifest.name)}</span>
                    <span className="text-[10px] font-mono text-[var(--wb-text-muted)] shrink-0">
                      {rec.manifest.system ? (isZh ? '系统' : 'Sys') : runtimeLabel}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--wb-text-muted)]">
                    <span className="font-mono truncate">{id}</span>
                    <span className="font-mono tabular-nums shrink-0">
                      {counts.granted > 0 && (
                        <span className="text-emerald-400 mr-1.5">✓{counts.granted}</span>
                      )}
                      {counts.denied > 0 && <span className="text-red-400">✕{counts.denied}</span>}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Selected Extension Permission Matrix */}
        <div className="rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] flex flex-col overflow-hidden">
          {selectedExtension ? (
            <>
              <div className="px-4 py-3 border-b border-[var(--wb-border)] bg-[var(--wb-titlebar)] flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-[var(--wb-text)]">
                      {rt(selectedExtension.manifest.name)}
                    </span>
                    <OboxStatusTag tone={selectedExtension.manifest.system ? 'info' : 'neutral'}>
                      {selectedExtension.manifest.system
                        ? isZh
                          ? '系统扩展'
                          : 'System'
                        : isZh
                          ? '沙箱隔离'
                          : 'Sandboxed'}
                    </OboxStatusTag>
                    <span className="text-[11px] font-mono text-[var(--wb-text-muted)]">
                      {selectedExtension.manifest.id}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-[var(--wb-text-muted)] mt-1">
                    <FolderLock className="w-3 h-3 text-emerald-400 shrink-0" />
                    <span className="truncate font-mono">
                      {isZh ? '免授权目录：' : 'Exempt: '}
                      ~/obox/extensions/{selectedExtension.manifest.folderName ?? selectedExtension.manifest.id}
                      {' · '}
                      ~/obox/storage/{selectedExtension.manifest.id}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <OboxButton
                    size="xs"
                    variant="secondary"
                    icon={<RotateCcw className="w-3 h-3" />}
                    onClick={() => void handleResetAll()}
                  >
                    {isZh ? '恢复默认' : 'Reset'}
                  </OboxButton>
                </div>
              </div>

              <div className="px-4 py-2.5 border-b border-[var(--wb-border)] flex items-center justify-between gap-3 flex-wrap">
                <div className="w-64 max-w-full">
                  <OboxSearchInput
                    value={permQuery}
                    onChange={setPermQuery}
                    placeholder={isZh ? '搜索权限名称或 ID...' : 'Filter permissions...'}
                  />
                </div>
                <div className="text-[11px] text-[var(--wb-text-muted)] font-mono tabular-nums">
                  {isZh ? '清单已声明' : 'Declared'}:{' '}
                  {selectedSnapshot?.declaredPermissions.length ?? 0}
                </div>
              </div>

              <div className="flex-1 overflow-auto p-4 flex flex-col gap-5 max-h-[520px]">
                {groupedDefinitions.map(({ group, items }) => (
                  <div key={group} className="flex flex-col gap-2">
                    <div className="flex items-center gap-2 pb-1 border-b border-[var(--wb-border)]">
                      <GroupIcon group={group} />
                      <span className="text-xs font-semibold text-[var(--wb-text)]">
                        {groupLabel(group, isZh)}
                      </span>
                    </div>

                    <div className="flex flex-col divide-y divide-[var(--wb-border)]">
                      {items.map((def) => {
                        const eff = selectedSnapshot?.effective?.[def.id];
                        const currentMode: PermissionMode = eff?.mode ?? def.defaultMode;
                        const riskTone =
                          def.risk === 'critical' || def.risk === 'high'
                            ? 'error'
                            : def.risk === 'medium'
                              ? 'warning'
                              : 'success';

                        return (
                          <div
                            key={def.id}
                            className="py-2.5 flex items-start justify-between gap-3 flex-wrap"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                {currentMode === 'deny' ? (
                                  <ShieldOff className="w-3.5 h-3.5 text-red-400 shrink-0" />
                                ) : currentMode === 'allow_always' ||
                                  currentMode === 'allow_while_using' ? (
                                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                ) : (
                                  <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                                )}
                                <span className="text-xs font-medium text-[var(--wb-text)]">
                                  {isZh ? def.nameZh : def.name}
                                </span>
                                <OboxStatusTag tone={riskTone}>
                                  {def.risk.toUpperCase()}
                                </OboxStatusTag>
                                {eff?.declared && (
                                  <OboxStatusTag tone="info">
                                    {isZh ? '已声明' : 'Declared'}
                                  </OboxStatusTag>
                                )}
                                {!def.builtIn && (
                                  <OboxStatusTag tone="neutral">
                                    {isZh ? '自定义' : 'Custom'}
                                  </OboxStatusTag>
                                )}
                              </div>
                              <p className="text-[11px] text-[var(--wb-text-secondary)] mt-0.5 leading-snug">
                                {isZh ? def.descriptionZh : def.description}
                              </p>
                              <div className="flex items-center gap-3 mt-1 text-[10px] font-mono text-[var(--wb-text-muted)] flex-wrap">
                                <span>{def.id}</span>
                                {eff?.lastTarget && (
                                  <span className="truncate max-w-xs">
                                    {isZh ? '最近目标' : 'Last'}: {eff.lastTarget}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* iOS/Android 4-mode segmented selector */}
                            <div
                              role="radiogroup"
                              aria-label={isZh ? def.nameZh : def.name}
                              className="inline-flex items-center p-0.5 rounded-md border border-[var(--wb-border)] bg-[var(--wb-bg)] shrink-0"
                            >
                              {MODE_OPTIONS.map((opt) => {
                                const active = currentMode === opt.mode;
                                const activeCls =
                                  opt.mode === 'deny'
                                    ? 'bg-red-500/18 text-red-400 border-red-500/40'
                                    : opt.mode === 'allow_always' || opt.mode === 'allow_while_using'
                                      ? 'bg-emerald-500/18 text-emerald-400 border-emerald-500/40'
                                      : 'bg-[var(--wb-accent-soft)] text-[var(--wb-accent)] border-[var(--wb-accent)]';
                                return (
                                  <button
                                    key={opt.mode}
                                    type="button"
                                    role="radio"
                                    aria-checked={active}
                                    onClick={() => void handleSetMode(def.id, opt.mode)}
                                    className={`px-2 py-1 text-[11px] rounded-[4px] border transition-colors whitespace-nowrap cursor-pointer ${
                                      active
                                        ? `${activeCls} font-medium`
                                        : 'border-transparent text-[var(--wb-text-muted)] hover:text-[var(--wb-text)]'
                                    }`}
                                  >
                                    {isZh ? opt.labelZh : opt.labelEn}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="py-12 text-center text-xs text-[var(--wb-text-muted)]">
              {isZh ? '请从左侧选择一个扩展查看权限' : 'Select an extension to configure permissions'}
            </div>
          )}
        </div>
      </div>

      {/* Collapsible Recent Permission Audit Log */}
      <div className="rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] overflow-hidden">
        <button
          type="button"
          onClick={() => setShowAuditLog((v) => !v)}
          className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-medium text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)] cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            {showAuditLog ? (
              <ChevronDown className="w-3.5 h-3.5 text-[var(--wb-text-muted)]" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-[var(--wb-text-muted)]" />
            )}
            <History className="w-3.5 h-3.5 text-[var(--wb-accent)]" />
            <span>
              {isZh ? '最近权限审计记录' : 'Recent Permission Audit Log'}
            </span>
          </span>
          <span className="text-[11px] font-mono text-[var(--wb-text-muted)] tabular-nums">
            {auditEntries.length}
          </span>
        </button>

        {showAuditLog && (
          <div className="border-t border-[var(--wb-border)] max-h-56 overflow-auto">
            {auditEntries.length === 0 ? (
              <div className="py-6 text-center text-xs text-[var(--wb-text-muted)]">
                {isZh ? '暂无权限调用审计记录' : 'No permission audit events recorded yet'}
              </div>
            ) : (
              <table className="w-full text-xs border-collapse">
                <thead className="bg-[var(--wb-titlebar)] border-b border-[var(--wb-border)] text-[11px] text-[var(--wb-text-muted)]">
                  <tr>
                    <th className="px-3 py-1.5 text-left font-medium">{isZh ? '时间' : 'Time'}</th>
                    <th className="px-3 py-1.5 text-left font-medium">{isZh ? '权限' : 'Permission'}</th>
                    <th className="px-3 py-1.5 text-left font-medium">{isZh ? '结果' : 'Result'}</th>
                    <th className="px-3 py-1.5 text-left font-medium">{isZh ? '目标/说明' : 'Target'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--wb-border)]">
                  {auditEntries.map((entry) => (
                    <tr key={entry.id} className="hover:bg-[var(--wb-surface-hover)]">
                      <td className="px-3 py-1.5 font-mono text-[11px] text-[var(--wb-text-muted)] tabular-nums whitespace-nowrap">
                        {formatTime(entry.timestamp)}
                      </td>
                      <td className="px-3 py-1.5 font-mono text-[11px] text-[var(--wb-text)]">
                        {entry.permission}
                      </td>
                      <td className="px-3 py-1.5">
                        <OboxStatusTag tone={entry.allowed ? 'success' : 'error'}>
                          {entry.allowed
                            ? isZh
                              ? `允许 (${entry.mode})`
                              : `Allowed (${entry.mode})`
                            : isZh
                              ? '已拒绝'
                              : 'Denied'}
                        </OboxStatusTag>
                      </td>
                      <td className="px-3 py-1.5 text-[11px] text-[var(--wb-text-secondary)] truncate max-w-xs font-mono">
                        {entry.target || entry.reason || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
