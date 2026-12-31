import {
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Code2,
  Database,
  FolderOpen,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_SETTINGS,
  GLASS_TINT_PRESETS,
  OboxSelect,
  SUPPORTED_LOCALES,
  resolveFontFamilyCss,
  useWorkbench,
  type AppLaunchMode,
  type GlassTintPreset,
  type LocaleCode,
  type SearchIndexStatus,
  type SearchProviderContribution,
  type SettingSchemaContribution,
  type WorkbenchSettings,
} from '@obox/api';
import { AiSettingsPanel } from './AiSettingsPanel';
import { KeybindingsSettingsPanel } from './KeybindingsSettingsPanel';
import { OboxHomeMigrationPanel } from './OboxHomeMigrationPanel';
import { PermissionsSettingsPanel } from './PermissionsSettingsPanel';
import { ProxySettingsPanel } from './ProxySettingsPanel';
import { PythonPackagesPanel } from './PythonPackagesPanel';

type SettingCategory =
  | 'common'
  | 'appearance'
  | 'localization'
  | 'windows'
  | 'keybindings'
  | 'permissions'
  | 'proxy'
  | 'ai'
  | 'python'
  | 'web'
  | 'extensions';

function parseTimeListValue(raw: unknown): string[] {
  const str = String(raw ?? '');
  const out: string[] = [];
  for (const part of str.split(/[,，;；\s]+/)) {
    const t = part.trim();
    if (!t) continue;
    const normalized = /^\d:\d{2}$/.test(t) ? `0${t}` : t;
    if (/^([01]\d|2[0-3]):[0-5]\d$/.test(normalized) && !out.includes(normalized)) {
      out.push(normalized);
    }
  }
  out.sort();
  return out;
}

const TIME_PICKER_HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const TIME_PICKER_MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));
const TIME_PICKER_PRESETS = ['08:00', '09:00', '12:30', '18:00', '21:00', '22:00'];

function splitHHMM(raw: string): [string, string] {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(raw.trim());
  return m ? [m[1], m[2]] : ['09', '00'];
}

function TimeListSettingControl({
  value,
  onChange,
}: {
  value: unknown;
  onChange: (nextCsv: string) => void;
}) {
  const times = useMemo(() => parseTimeListValue(value), [value]);
  const [pickerMode, setPickerMode] = useState<'closed' | 'add' | number>('closed');
  const [selectedHour, setSelectedHour] = useState<string>('20');
  const [selectedMinute, setSelectedMinute] = useState<string>('00');
  const containerRef = useRef<HTMLDivElement | null>(null);

  const isOpen = pickerMode !== 'closed';
  const pickedTime = `${selectedHour}:${selectedMinute}`;

  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setPickerMode('closed');
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setPickerMode('closed');
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen]);

  const commit = (list: string[]) => {
    const unique = Array.from(
      new Set(list.filter((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t))),
    ).sort();
    onChange(unique.join(', '));
  };

  const openForAdd = () => {
    const suggested =
      TIME_PICKER_PRESETS.find((p) => !times.includes(p)) ?? '20:00';
    const [h, m] = splitHHMM(suggested);
    setSelectedHour(h);
    setSelectedMinute(m);
    setPickerMode('add');
  };

  const openForEdit = (index: number, existing: string) => {
    const [h, m] = splitHHMM(existing);
    setSelectedHour(h);
    setSelectedMinute(m);
    setPickerMode(index);
  };

  const handleConfirm = () => {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(pickedTime)) return;
    if (pickerMode === 'add') {
      if (!times.includes(pickedTime)) {
        commit([...times, pickedTime]);
      }
    } else if (typeof pickerMode === 'number') {
      const next = [...times];
      next[pickerMode] = pickedTime;
      commit(next);
    }
    setPickerMode('closed');
  };

  const handleQuickPreset = (preset: string) => {
    const [h, m] = splitHHMM(preset);
    setSelectedHour(h);
    setSelectedMinute(m);
  };

  const handleRemove = (target: string) => {
    commit(times.filter((t) => t !== target));
    if (typeof pickerMode === 'number') {
      setPickerMode('closed');
    }
  };

  const alreadyExistsForAdd = pickerMode === 'add' && times.includes(pickedTime);

  return (
    <div ref={containerRef} className="relative flex flex-col gap-2.5 max-w-xl">
      {times.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          {times.map((time, idx) => {
            const isEditing = pickerMode === idx;
            return (
              <div
                key={`${time}-${idx}`}
                className={`inline-flex items-center gap-1 rounded-md border text-xs transition-colors ${
                  isEditing
                    ? 'border-[var(--wb-accent)] bg-[var(--wb-accent-soft)]'
                    : 'border-[var(--wb-border-strong)] bg-[var(--wb-surface)] hover:border-[var(--wb-accent)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => (isEditing ? setPickerMode('closed') : openForEdit(idx, time))}
                  title={`点击通过时间选择器修改 ${time}`}
                  aria-label={`编辑提醒时间 ${time}`}
                  className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1.5 font-mono tabular-nums text-xs text-[var(--wb-text)] cursor-pointer"
                >
                  <Clock className="w-3.5 h-3.5 text-[var(--wb-accent)] shrink-0" />
                  <span>{time}</span>
                </button>
                <button
                  type="button"
                  title={`删除 ${time}`}
                  aria-label={`删除 ${time}`}
                  onClick={() => handleRemove(time)}
                  className="inline-flex items-center justify-center p-1 mr-1 rounded text-[var(--wb-text-muted)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)] transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="text-xs text-[var(--wb-text-muted)]">
          当前未设置提醒时间（每日提醒已关闭）
        </div>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => (pickerMode === 'add' ? setPickerMode('closed') : openForAdd())}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            pickerMode === 'add'
              ? 'border-[var(--wb-accent)] bg-[var(--wb-accent-soft)] text-[var(--wb-accent)]'
              : 'border-[var(--wb-border-strong)] bg-[var(--wb-surface)] hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text)]'
          }`}
        >
          <Clock className="w-3.5 h-3.5 text-[var(--wb-accent)]" />
          <Plus className="w-3.5 h-3.5 -ml-0.5" />
          打开时间选择器添加
        </button>
        {times.length > 0 && (
          <span className="text-[11px] text-[var(--wb-text-muted)]">
            点击已有时间可重新选择
          </span>
        )}
      </div>

      {isOpen && (
        <div className="mt-0.5 w-full max-w-sm rounded-lg border border-[var(--wb-border-strong)] bg-[var(--wb-surface-elevated)] shadow-xl p-3 flex flex-col gap-3 z-20">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--wb-border)]">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[var(--wb-accent)]" />
              <span className="text-xs font-semibold text-[var(--wb-text)]">
                {pickerMode === 'add' ? '选择提醒时间' : '修改提醒时间'}
              </span>
            </div>
            <span className="px-2 py-0.5 rounded border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] font-mono tabular-nums text-sm font-semibold text-[var(--wb-accent)]">
              {pickedTime}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-[var(--wb-text-muted)] mr-0.5">快捷：</span>
            {TIME_PICKER_PRESETS.map((preset) => {
              const active = pickedTime === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleQuickPreset(preset)}
                  className={`px-2 py-0.5 rounded text-[11px] font-mono tabular-nums border transition-colors cursor-pointer ${
                    active
                      ? 'border-[var(--wb-accent)] bg-[var(--wb-accent)] text-[var(--wb-accent-fg)]'
                      : 'border-[var(--wb-border)] bg-[var(--wb-surface)] text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)]'
                  }`}
                >
                  {preset}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="flex flex-col gap-1.5">
              <div className="text-[11px] font-medium text-[var(--wb-text-muted)] px-1">
                小时 (00–23)
              </div>
              <div className="h-44 overflow-y-auto rounded-md border border-[var(--wb-border)] bg-[var(--wb-input-bg)] p-1 grid grid-cols-3 gap-1">
                {TIME_PICKER_HOURS.map((h) => {
                  const active = selectedHour === h;
                  return (
                    <button
                      key={h}
                      type="button"
                      onClick={() => setSelectedHour(h)}
                      className={`py-1 rounded text-xs font-mono tabular-nums transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--wb-accent)] text-[var(--wb-accent-fg)] font-semibold'
                          : 'text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)]'
                      }`}
                    >
                      {h}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="text-[11px] font-medium text-[var(--wb-text-muted)] px-1">
                分钟 (00–59)
              </div>
              <div className="h-44 overflow-y-auto rounded-md border border-[var(--wb-border)] bg-[var(--wb-input-bg)] p-1 grid grid-cols-3 gap-1">
                {TIME_PICKER_MINUTES.map((m) => {
                  const active = selectedMinute === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setSelectedMinute(m)}
                      className={`py-1 rounded text-xs font-mono tabular-nums transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--wb-accent)] text-[var(--wb-accent-fg)] font-semibold'
                          : 'text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)]'
                      }`}
                    >
                      {m}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--wb-border)]">
            <span className="text-[11px] text-[var(--wb-text-muted)]">
              {alreadyExistsForAdd ? `${pickedTime} 已在提醒列表中` : '24 小时制'}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPickerMode('closed')}
                className="px-2.5 py-1 text-xs rounded-md border border-[var(--wb-border)] bg-[var(--wb-surface)] hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text-secondary)] cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                disabled={alreadyExistsForAdd}
                className="inline-flex items-center gap-1 px-3 py-1 text-xs font-medium rounded-md bg-[var(--wb-accent)] hover:bg-[var(--wb-accent-hover)] disabled:opacity-45 disabled:cursor-not-allowed text-[var(--wb-accent-fg)] cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                {pickerMode === 'add' ? '确认添加' : '保存时间'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface SettingDescriptor {
  key: keyof WorkbenchSettings;
  namespace: string;
  categories: SettingCategory[];
  titleKey: string;
  descKey: string;
}

const SETTING_DESCRIPTORS: SettingDescriptor[] = [
  {
    key: 'workbench.locale',
    namespace: 'Workbench · i18n',
    categories: ['common', 'localization'],
    titleKey: 'setting.locale.title',
    descKey: 'setting.locale.desc',
  },
  {
    key: 'workbench.colorTheme',
    namespace: 'Workbench · Appearance',
    categories: ['common', 'appearance'],
    titleKey: 'setting.theme.title',
    descKey: 'setting.theme.desc',
  },
  {
    key: 'workbench.glassTint',
    namespace: 'Workbench · Appearance',
    categories: ['appearance'],
    titleKey: 'setting.glassTint.title',
    descKey: 'setting.glassTint.desc',
  },
  {
    key: 'window.closeAction',
    namespace: 'Window · Tray',
    categories: ['common', 'windows'],
    titleKey: 'setting.closeAction.title',
    descKey: 'setting.closeAction.desc',
  },
  {
    key: 'window.quickLauncher.enabled',
    namespace: 'Window · Quick Search',
    categories: ['common', 'windows'],
    titleKey: 'setting.quickLauncher.title',
    descKey: 'setting.quickLauncher.desc',
  },
  {
    key: 'window.quickLauncher.openOnClose',
    namespace: 'Window · Quick Search',
    categories: ['common', 'windows'],
    titleKey: 'setting.quickLauncherOpenOnClose.title',
    descKey: 'setting.quickLauncherOpenOnClose.desc',
  },
  {
    key: 'window.hardwareAcceleration.enabled',
    namespace: 'Window · GPU · Hardware Acceleration · 硬件加速',
    categories: ['common', 'windows'],
    titleKey: 'setting.hardwareAcceleration.title',
    descKey: 'setting.hardwareAcceleration.desc',
  },
  {
    key: 'window.hardwareAcceleration.extensions',
    namespace: 'Window · GPU · Hardware Acceleration · 硬件加速',
    categories: ['windows'],
    titleKey: 'setting.hardwareAccelerationExts.title',
    descKey: 'setting.hardwareAccelerationExts.desc',
  },
  {
    key: 'apps.defaultLaunchMode',
    namespace: 'Apps · Window',
    categories: ['common', 'windows'],
    titleKey: 'setting.launchMode.title',
    descKey: 'setting.launchMode.desc',
  },
  {
    key: 'workbench.fontFamily',
    namespace: 'Workbench · Appearance · Typography · 字体 · 鸿蒙',
    categories: ['common', 'appearance'],
    titleKey: 'setting.fontFamily.title',
    descKey: 'setting.fontFamily.desc',
  },
  {
    key: 'workbench.fontSize',
    namespace: 'Workbench · Appearance',
    categories: ['appearance'],
    titleKey: 'setting.fontSize.title',
    descKey: 'setting.fontSize.desc',
  },
  {
    key: 'workbench.statusBar.visible',
    namespace: 'Workbench · Appearance',
    categories: ['appearance'],
    titleKey: 'setting.statusBarVisible.title',
    descKey: 'setting.statusBarVisible.desc',
  },
  {
    key: 'workbench.activityBar.tooltipDelay',
    namespace: 'Workbench · Navigation',
    categories: ['appearance'],
    titleKey: 'setting.tooltipDelay.title',
    descKey: 'setting.tooltipDelay.desc',
  },
  {
    key: 'localization.use24HourClock',
    namespace: 'Localization',
    categories: ['localization'],
    titleKey: 'setting.clock24.title',
    descKey: 'setting.clock24.desc',
  },
  {
    key: 'apps.backdropBlur',
    namespace: 'Apps · Window',
    categories: ['windows'],
    titleKey: 'setting.backdropBlur.title',
    descKey: 'setting.backdropBlur.desc',
  },
  {
    key: 'extensions.allowDynamicMicroApps',
    namespace: 'Extensions',
    categories: ['extensions'],
    titleKey: 'setting.allowDynamic.title',
    descKey: 'setting.allowDynamic.desc',
  },
];

const SIDEBAR_CATEGORIES: { id: SettingCategory; labelKey: string }[] = [
  { id: 'common', labelKey: 'settings.cat.common' },
  { id: 'appearance', labelKey: 'settings.cat.appearance' },
  { id: 'localization', labelKey: 'settings.cat.localization' },
  { id: 'windows', labelKey: 'settings.cat.windows' },
  { id: 'keybindings', labelKey: 'settings.cat.keybindings' },
  { id: 'permissions', labelKey: 'settings.cat.permissions' },
  { id: 'proxy', labelKey: 'settings.cat.proxy' },
  { id: 'ai', labelKey: 'settings.cat.ai' },
  { id: 'python', labelKey: 'settings.cat.python' },
  { id: 'web', labelKey: 'settings.cat.web' },
  { id: 'extensions', labelKey: 'settings.cat.extensions' },
];

function formatIndexTimestamp(ts: number | undefined): string {
  if (!ts || ts <= 0) return '—';
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

function normalizeProviderStatus(raw: SearchIndexStatus): SearchIndexStatus {
  return {
    ready: Boolean(raw.ready),
    indexing: Boolean(raw.indexing),
    buildMode: raw.buildMode,
    lastBuildMode: raw.lastBuildMode,
    hasFullIndex: typeof raw.hasFullIndex === 'boolean' ? raw.hasFullIndex : undefined,
    indexedCount: Number(raw.indexedCount ?? 0),
    scannedCount: typeof raw.scannedCount === 'number' ? raw.scannedCount : undefined,
    scannedDirs: typeof raw.scannedDirs === 'number' ? raw.scannedDirs : undefined,
    reusedDirs: typeof raw.reusedDirs === 'number' ? raw.reusedDirs : undefined,
    changedDirs: typeof raw.changedDirs === 'number' ? raw.changedDirs : undefined,
    addedCount: typeof raw.addedCount === 'number' ? raw.addedCount : undefined,
    updatedCount: typeof raw.updatedCount === 'number' ? raw.updatedCount : undefined,
    removedCount: typeof raw.removedCount === 'number' ? raw.removedCount : undefined,
    roots: Array.isArray(raw.roots) ? raw.roots.map(String) : [],
    lastDurationMs: Number(raw.lastDurationMs ?? 0),
    lastBuildAt: typeof raw.lastBuildAt === 'number' ? raw.lastBuildAt : undefined,
    lastFullBuildAt: typeof raw.lastFullBuildAt === 'number' ? raw.lastFullBuildAt : undefined,
    nextScheduledBuildAt:
      typeof raw.nextScheduledBuildAt === 'number' ? raw.nextScheduledBuildAt : undefined,
    dailyAutoEnabled:
      typeof raw.dailyAutoEnabled === 'boolean' ? raw.dailyAutoEnabled : undefined,
    dailyIntervalHours:
      typeof raw.dailyIntervalHours === 'number' ? raw.dailyIntervalHours : undefined,
    error: typeof raw.error === 'string' ? raw.error : undefined,
  };
}

function SearchIndexProviderCard({
  provider,
  status,
  rebuildingMode,
  onIncrementalBuild,
  onFullRebuild,
  t,
  rt,
}: {
  provider: SearchProviderContribution;
  status: SearchIndexStatus | undefined;
  rebuildingMode: 'incremental' | 'full' | null;
  onIncrementalBuild: () => void;
  onFullRebuild: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
  rt: (value: SearchProviderContribution['title']) => string;
}) {
  const indexing = Boolean(status?.indexing) || rebuildingMode !== null;
  const activeMode = status?.indexing
    ? status.buildMode
    : rebuildingMode ?? undefined;
  const count = status?.indexedCount ?? 0;
  const durationMs = status?.lastDurationMs ?? 0;
  const roots = status?.roots ?? [];
  const durationLabel =
    durationMs >= 1000 ? `${(durationMs / 1000).toFixed(2)}s` : `${Math.round(durationMs)}ms`;

  const statusBadgeText = indexing
    ? activeMode === 'incremental'
      ? t('settings.index.buildingIncremental')
      : activeMode === 'full' && status?.hasFullIndex === false
        ? t('settings.index.buildingFirstFull')
        : activeMode === 'full'
          ? t('settings.index.buildingFull')
          : t('settings.index.building')
    : status?.ready
      ? t('settings.index.ready')
      : t('settings.index.idle');

  const lastModeLabel =
    status?.lastBuildMode === 'incremental'
      ? t('settings.index.modeIncremental')
      : status?.lastBuildMode === 'full'
        ? t('settings.index.modeFull')
        : '';

  const hasDelta =
    (status?.addedCount ?? 0) > 0 ||
    (status?.updatedCount ?? 0) > 0 ||
    (status?.removedCount ?? 0) > 0;

  return (
    <div className="p-4 rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0 flex flex-col gap-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Database className="w-3.5 h-3.5 text-[var(--wb-accent)] shrink-0" />
            <span className="text-xs font-semibold text-[var(--wb-text)]">
              {rt(provider.title)}
            </span>
            <span
              className={`text-[10px] font-medium px-2 py-0.5 rounded border ${
                indexing
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-400'
                  : status?.ready
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                    : 'border-[var(--wb-border)] bg-[var(--wb-bg)] text-[var(--wb-text-muted)]'
              }`}
            >
              {statusBadgeText}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {(provider.incrementalCommand || provider.rebuildCommand) && (
            <button
              type="button"
              disabled={indexing}
              onClick={onIncrementalBuild}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[var(--wb-accent)] bg-[var(--wb-accent-soft)] hover:bg-[var(--wb-accent)] hover:text-[var(--wb-accent-fg)] text-[var(--wb-accent)] disabled:opacity-60 transition-colors cursor-pointer shrink-0"
            >
              {indexing && activeMode === 'incremental' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>
                {indexing && activeMode === 'incremental'
                  ? t('settings.index.incrementalBuilding')
                  : t('settings.index.incrementalBtn')}
              </span>
            </button>
          )}

          {provider.rebuildCommand && (
            <button
              type="button"
              disabled={indexing}
              onClick={onFullRebuild}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text)] disabled:opacity-60 transition-colors cursor-pointer shrink-0"
            >
              {indexing && activeMode === 'full' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RotateCcw className="w-3.5 h-3.5" />
              )}
              <span>
                {indexing && activeMode === 'full'
                  ? t('settings.index.rebuilding')
                  : t('settings.index.rebuildBtn')}
              </span>
            </button>
          )}
        </div>
      </div>

      {indexing && (
        <div className="px-3 py-2 rounded-md border border-amber-500/35 bg-amber-500/10 text-amber-300 text-[11px] font-mono flex items-center justify-between gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5">
            <Loader2 className="w-3 h-3 animate-spin shrink-0" />
            <span>
              {t('settings.index.liveProgress', {
                scanned: (status?.scannedCount ?? count).toLocaleString(),
                dirs: (status?.scannedDirs ?? 0).toLocaleString(),
                reused: (status?.reusedDirs ?? 0).toLocaleString(),
              })}
            </span>
          </span>
          {activeMode === 'incremental' && hasDelta && (
            <span className="tabular-nums">
              +{(status?.addedCount ?? 0).toLocaleString()} ~{(status?.updatedCount ?? 0).toLocaleString()} -{(status?.removedCount ?? 0).toLocaleString()}
            </span>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
        <div className="px-3 py-2 rounded-md border border-[var(--wb-border)] bg-[var(--wb-bg)]">
          <div className="text-[11px] text-[var(--wb-text-muted)]">
            {t('settings.index.countLabel')}
          </div>
          <div className="font-mono font-semibold text-sm text-[var(--wb-text)] mt-0.5 tabular-nums">
            {count.toLocaleString()}
          </div>
        </div>
        <div className="px-3 py-2 rounded-md border border-[var(--wb-border)] bg-[var(--wb-bg)]">
          <div className="text-[11px] text-[var(--wb-text-muted)]">
            {t('settings.index.durationLabel')}
          </div>
          <div className="font-mono font-semibold text-sm text-[var(--wb-text)] mt-0.5 tabular-nums">
            {durationMs > 0 ? durationLabel : '—'}
          </div>
        </div>
        <div className="px-3 py-2 rounded-md border border-[var(--wb-border)] bg-[var(--wb-bg)]">
          <div className="text-[11px] text-[var(--wb-text-muted)]">
            {t('settings.index.lastBuildLabel')}
          </div>
          <div className="font-mono font-medium text-xs text-[var(--wb-text)] mt-1 tabular-nums truncate">
            {status?.lastBuildAt
              ? `${lastModeLabel ? `${lastModeLabel} · ` : ''}${formatIndexTimestamp(status.lastBuildAt)}`
              : '—'}
          </div>
          {status?.lastBuildMode === 'incremental' && hasDelta && (
            <div className="font-mono text-[10px] text-[var(--wb-text-muted)] mt-0.5 tabular-nums">
              <span className="text-emerald-400">+{(status.addedCount ?? 0).toLocaleString()}</span>{' '}
              <span className="text-sky-400">~{(status.updatedCount ?? 0).toLocaleString()}</span>{' '}
              <span className="text-rose-400">-{(status.removedCount ?? 0).toLocaleString()}</span>
            </div>
          )}
        </div>
        <div className="px-3 py-2 rounded-md border border-[var(--wb-border)] bg-[var(--wb-bg)]">
          <div className="text-[11px] text-[var(--wb-text-muted)]">
            {t('settings.index.scheduleLabel')}
          </div>
          <div className="font-mono font-medium text-xs text-[var(--wb-text)] mt-1 tabular-nums truncate">
            {status?.dailyAutoEnabled === false
              ? t('settings.index.scheduleOff')
              : status?.nextScheduledBuildAt
                ? t('settings.index.nextBuild', {
                    time: formatIndexTimestamp(status.nextScheduledBuildAt),
                  })
                : '24h'}
          </div>
        </div>
      </div>

      {roots.length > 0 && (
        <div className="flex flex-col gap-1">
          <div className="text-[11px] text-[var(--wb-text-muted)]">
            {t('settings.index.rootsLabel')} ({roots.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {roots.map((root) => (
              <span
                key={root}
                className="px-2 py-0.5 rounded border border-[var(--wb-border)] bg-[var(--wb-input-bg)] font-mono text-[11px] text-[var(--wb-text-secondary)]"
              >
                {root}
              </span>
            ))}
          </div>
        </div>
      )}

      {status?.error && (
        <div className="px-3 py-2 rounded-md border border-red-500/40 bg-red-500/10 text-red-400 text-xs">
          {status.error}
        </div>
      )}
    </div>
  );
}

export default function SettingsView() {
  const {
    settings,
    updateSetting,
    replaceSettings,
    resetSetting,
    resetAllSettings,
    settingsSection,
    setSettingsSection,
    extensions,
    registeredThemes,
    registeredSearchProviders,
    extensionSettingSchemas,
    oboxApi,
    electronBridge,
    restartApp,
    notify,
    t,
    rt,
  } = useWorkbench();

  const [search, setSearch] = useState('');
  const [jsonMode, setJsonMode] = useState(false);
  const [jsonDraft, setJsonDraft] = useState('');
  const [jsonError, setJsonError] = useState('');
  const [indexStatuses, setIndexStatuses] = useState<Record<string, SearchIndexStatus>>({});
  const [rebuildingModes, setRebuildingModes] = useState<
    Record<string, 'incremental' | 'full' | null>
  >({});
  const [extensionsGroupExpanded, setExtensionsGroupExpanded] = useState(() =>
    settingsSection.startsWith('ext:'),
  );
  const [hwAccelActive, setHwAccelActive] = useState<boolean | null>(null);
  const [systemFonts, setSystemFonts] = useState<string[]>([]);
  const [systemFontsPlatform, setSystemFontsPlatform] = useState<string>('');
  const [systemFontsLoading, setSystemFontsLoading] = useState(false);

  const loadSystemFonts = useCallback(
    async (forceRefresh = false) => {
      setSystemFontsLoading(true);
      try {
        const res = await electronBridge.listSystemFonts(forceRefresh);
        if (res && Array.isArray(res.fonts)) {
          setSystemFonts(res.fonts);
          setSystemFontsPlatform(res.platform || '');
        }
      } catch {
        // Keep previous font list if enumeration fails
      } finally {
        setSystemFontsLoading(false);
      }
    },
    [electronBridge],
  );

  useEffect(() => {
    void loadSystemFonts(false);
  }, [loadSystemFonts]);

  useEffect(() => {
    if (settingsSection.startsWith('ext:')) {
      setExtensionsGroupExpanded(true);
    }
  }, [settingsSection]);

  useEffect(() => {
    let mounted = true;
    void electronBridge
      .getWindowState()
      .then((state) => {
        if (mounted && typeof state.hardwareAccelerationActive === 'boolean') {
          setHwAccelActive(state.hardwareAccelerationActive);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [electronBridge]);

  const installedUserExtensions = useMemo(
    () =>
      extensions
        .filter((rec) => !rec.manifest.system && rec.installed)
        .sort((a, b) => rt(a.manifest.name).localeCompare(rt(b.manifest.name))),
    [extensions, rt],
  );

  const hardwareAccelerationCandidates = useMemo(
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

  const selectedExtensionId = settingsSection.startsWith('ext:')
    ? settingsSection.slice(4)
    : null;

  const selectedUserExtension = useMemo(
    () =>
      selectedExtensionId
        ? (installedUserExtensions.find((rec) => rec.manifest.id === selectedExtensionId) ?? null)
        : null,
    [installedUserExtensions, selectedExtensionId],
  );

  useEffect(() => {
    if (selectedUserExtension) {
      setExtensionsGroupExpanded(true);
    }
  }, [selectedUserExtension]);

  const activeCategory = (
    SIDEBAR_CATEGORIES.some((c) => c.id === settingsSection) ? settingsSection : 'common'
  ) as SettingCategory;

  const indexableProviders = useMemo(
    () => registeredSearchProviders.filter((p) => Boolean(p.statusCommand)),
    [registeredSearchProviders],
  );

  // Poll index status for installed search provider extensions (live progress while indexing)
  useEffect(() => {
    if (indexableProviders.length === 0) {
      setIndexStatuses({});
      return;
    }

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const schedule = (delayMs: number) => {
      if (cancelled || document.hidden) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void refreshStatuses();
      }, delayMs);
    };

    const refreshStatuses = async () => {
      if (cancelled || document.hidden) return;
      const next: Record<string, SearchIndexStatus> = {};
      let anyIndexing = false;

      await Promise.all(
        indexableProviders.map(async (provider) => {
          if (!provider.statusCommand) return;
          try {
            const raw = await oboxApi.commands.executeCommand<SearchIndexStatus>(
              provider.statusCommand,
            );
            if (raw && typeof raw === 'object') {
              next[provider.id] = normalizeProviderStatus(raw);
              if (raw.indexing) anyIndexing = true;
            }
          } catch {
            // Provider may still be starting up
          }
        }),
      );

      if (cancelled) return;
      setIndexStatuses((prev) => ({ ...prev, ...next }));
      schedule(anyIndexing ? 700 : 3500);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
      } else {
        void refreshStatuses();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    void refreshStatuses();
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (timer) clearTimeout(timer);
    };
  }, [indexableProviders, oboxApi]);

  const handleBuildProviderIndex = async (
    provider: SearchProviderContribution,
    mode: 'incremental' | 'full',
  ) => {
    const commandId =
      mode === 'incremental'
        ? (provider.incrementalCommand ?? provider.rebuildCommand)
        : provider.rebuildCommand;
    if (!commandId) return;
    setRebuildingModes((prev) => ({ ...prev, [provider.id]: mode }));
    try {
      const raw = await oboxApi.commands.executeCommand<SearchIndexStatus>(commandId, { mode });
      if (raw && typeof raw === 'object') {
        setIndexStatuses((prev) => ({
          ...prev,
          [provider.id]: normalizeProviderStatus(raw),
        }));
      }
      notify(
        mode === 'incremental' ? t('search.incrementalStarted') : t('search.rebuildStarted'),
        'info',
      );
    } catch {
      // Ignore build error
    } finally {
      setRebuildingModes((prev) => ({ ...prev, [provider.id]: null }));
    }
  };

  const visibleIndexableProviders = useMemo(() => {
    if (indexableProviders.length === 0) return [];
    const q = search.trim().toLowerCase();
    if (q) {
      const genericMatch =
        t('settings.index.title').toLowerCase().includes(q) ||
        t('settings.index.desc').toLowerCase().includes(q) ||
        'index'.includes(q) ||
        'search'.includes(q) ||
        '索引'.includes(q) ||
        '搜索'.includes(q);
      return indexableProviders.filter((p) => {
        if (genericMatch) return true;
        const owner = installedUserExtensions.find((ext) => ext.manifest.id === p.extensionId);
        return (
          rt(p.title).toLowerCase().includes(q) ||
          (p.extensionId ?? '').toLowerCase().includes(q) ||
          (owner ? rt(owner.manifest.name).toLowerCase().includes(q) : false)
        );
      });
    }
    if (selectedUserExtension) {
      return indexableProviders.filter((p) => p.extensionId === selectedUserExtension.manifest.id);
    }
    return [];
  }, [indexableProviders, installedUserExtensions, rt, search, selectedUserExtension, t]);

  const showSearchIndexSection = visibleIndexableProviders.length > 0;

  const showProxyPanel = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q) {
      return (
        'proxy socks5 http https ssl bypass 代理 忽略 证书 プロキシ'.includes(q) ||
        t('settings.proxy.title').toLowerCase().includes(q) ||
        t('settings.proxy.desc').toLowerCase().includes(q)
      );
    }
    return !selectedUserExtension && activeCategory === 'proxy';
  }, [activeCategory, search, selectedUserExtension, t]);

  const showAiPanel = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q) {
      return (
        'ai openai anthropic claude gpt model chat vision context token 模型 对话 上下文'.includes(q) ||
        t('settings.ai.title').toLowerCase().includes(q) ||
        t('settings.ai.desc').toLowerCase().includes(q)
      );
    }
    return !selectedUserExtension && activeCategory === 'ai';
  }, [activeCategory, search, selectedUserExtension, t]);

  const showPythonPanel = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q) {
      return (
        'python pip paramiko numpy pandas matplotlib package library 库 依赖 三方库'.includes(q) ||
        t('settings.python.title').toLowerCase().includes(q) ||
        t('settings.python.desc').toLowerCase().includes(q)
      );
    }
    return !selectedUserExtension && activeCategory === 'python';
  }, [activeCategory, search, selectedUserExtension, t]);

  const showKeybindingsPanel = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q) {
      return (
        'shortcut keybinding hotkey keyboard 快捷键 按键 热键 ショートカット'.includes(q) ||
        t('settings.kb.title').toLowerCase().includes(q) ||
        t('settings.kb.desc').toLowerCase().includes(q)
      );
    }
    return !selectedUserExtension && activeCategory === 'keybindings';
  }, [activeCategory, search, selectedUserExtension, t]);

  const showPermissionsPanel = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q) {
      return (
        'permission sandbox security privacy fs net ssh sftp 权限 沙箱 安全 隐私 授权 権限'.includes(q) ||
        t('settings.cat.permissions').toLowerCase().includes(q)
      );
    }
    return !selectedUserExtension && activeCategory === 'permissions';
  }, [activeCategory, search, selectedUserExtension, t]);

  const showOboxHomePanel = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q) {
      return (
        'obox home directory folder migrate move storage 数据目录 迁移 移动 路径 ディレクトリ 移行'.includes(q) ||
        t('setting.oboxHome.title').toLowerCase().includes(q) ||
        t('setting.oboxHome.desc').toLowerCase().includes(q)
      );
    }
    return !selectedUserExtension && (activeCategory === 'common' || activeCategory === 'extensions');
  }, [activeCategory, search, selectedUserExtension, t]);

  const hasGlassTheme = useMemo(
    () => registeredThemes.some((th) => Boolean(th.glass)),
    [registeredThemes],
  );

  const visibleSettings = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q && selectedUserExtension) {
      return [];
    }
    return SETTING_DESCRIPTORS.filter((item) => {
      if (item.key === 'workbench.glassTint' && !hasGlassTheme) {
        return false;
      }
      if (q) {
        return (
          t(item.titleKey).toLowerCase().includes(q) ||
          t(item.descKey).toLowerCase().includes(q) ||
          String(item.key).toLowerCase().includes(q) ||
          item.namespace.toLowerCase().includes(q)
        );
      }
      return item.categories.includes(activeCategory);
    });
  }, [activeCategory, hasGlassTheme, search, selectedUserExtension, t]);

  const visibleExtensionSettings = useMemo(() => {
    const q = search.trim().toLowerCase();
    return extensionSettingSchemas.filter((schema) => {
      if (q) {
        return (
          rt(schema.title).toLowerCase().includes(q) ||
          rt(schema.description).toLowerCase().includes(q) ||
          schema.key.toLowerCase().includes(q) ||
          (schema.extensionName ? rt(schema.extensionName).toLowerCase().includes(q) : false)
        );
      }
      if (selectedUserExtension) {
        return schema.extensionId === selectedUserExtension.manifest.id;
      }
      // Built-in categories only show system-extension schemas; user extensions live under the dedicated collapsible Extensions tree
      const isUserExt = installedUserExtensions.some((ext) => ext.manifest.id === schema.extensionId);
      if (isUserExt) return false;
      return schema.section === activeCategory;
    });
  }, [activeCategory, extensionSettingSchemas, installedUserExtensions, rt, search, selectedUserExtension]);

  const toggleJsonMode = () => {
    if (!jsonMode) {
      setJsonDraft(JSON.stringify(settings, null, 2));
      setJsonError('');
      setJsonMode(true);
    } else {
      setJsonMode(false);
    }
  };

  const applyJsonDraft = () => {
    try {
      const parsed = JSON.parse(jsonDraft) as WorkbenchSettings;
      replaceSettings(parsed);
      setJsonError('');
      notify(t('settings.jsonSaved'), 'success');
    } catch {
      setJsonError(t('settings.jsonInvalid'));
    }
  };

  const renderControl = (desc: SettingDescriptor) => {
    switch (desc.key) {
      case 'workbench.locale':
        return (
          <div className="flex items-center gap-2 flex-wrap">
            {SUPPORTED_LOCALES.map((loc) => {
              const selected = settings['workbench.locale'] === loc.code;
              return (
                <button
                  key={loc.code}
                  type="button"
                  onClick={() => updateSetting('workbench.locale', loc.code as LocaleCode)}
                  className={`px-3.5 py-2 rounded-md border text-xs font-medium transition-colors flex items-center gap-2 cursor-pointer ${
                    selected
                      ? 'border-[var(--wb-accent)] bg-[var(--wb-accent-soft)] text-[var(--wb-text)]'
                      : 'border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)]'
                  }`}
                >
                  {selected && <Check className="w-3.5 h-3.5 text-[var(--wb-accent)]" />}
                  <span>{loc.nativeName}</span>
                  <span className="font-mono text-[11px] text-[var(--wb-text-muted)]">{loc.code}</span>
                </button>
              );
            })}
          </div>
        );

      case 'workbench.colorTheme':
        return (
          <div className="flex flex-wrap gap-3">
            {registeredThemes.map((theme) => {
              const selected = settings['workbench.colorTheme'] === theme.id;
              return (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => updateSetting('workbench.colorTheme', theme.id)}
                  className={`w-[224px] shrink-0 p-3 rounded-lg border text-left transition-colors flex flex-col gap-2.5 cursor-pointer ${
                    selected
                      ? 'border-[var(--wb-accent)] bg-[var(--wb-accent-soft)]'
                      : 'border-[var(--wb-border)] bg-[var(--wb-surface)] hover:border-[var(--wb-border-strong)]'
                  }`}
                >
                  <div
                    className="h-10 rounded-md border overflow-hidden flex flex-col"
                    style={{
                      backgroundColor: theme.tokens.bg,
                      backgroundImage: theme.glass ? theme.tokens.glassBackdrop : undefined,
                      borderColor: theme.tokens.border,
                    }}
                  >
                    <div className="h-2.5 w-full" style={{ backgroundColor: theme.tokens.titlebar }} />
                    <div className="flex-1 flex">
                      <div className="w-3 h-full" style={{ backgroundColor: theme.tokens.activitybar }} />
                      <div className="flex-1 p-1.5 flex items-center gap-1.5">
                        <span
                          className="w-5 h-2 rounded-xs"
                          style={{ backgroundColor: theme.tokens.accent }}
                        />
                        <span
                          className="w-8 h-2 rounded-xs opacity-60"
                          style={{ backgroundColor: theme.tokens.text }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--wb-text)] truncate">
                      {rt(theme.label)}
                    </span>
                    <span className="text-[11px] text-[var(--wb-text-muted)] shrink-0">
                      {theme.glassAdaptive
                        ? t('common.adaptive')
                        : theme.type === 'dark'
                          ? t('common.dark')
                          : t('common.light')}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        );

      case 'workbench.glassTint': {
        const currentTint = (settings['workbench.glassTint'] ?? 'auto') as GlassTintPreset;
        return (
          <div className="flex items-center gap-2 flex-wrap">
            {GLASS_TINT_PRESETS.map((preset) => {
              const selected = currentTint === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => updateSetting('workbench.glassTint', preset.id)}
                  className={`px-3 py-1.5 rounded-md border text-xs font-medium transition-colors inline-flex items-center gap-2 cursor-pointer ${
                    selected
                      ? 'border-[var(--wb-accent)] bg-[var(--wb-accent-soft)] text-[var(--wb-text)]'
                      : 'border-[var(--wb-border-strong)] bg-[var(--wb-surface)] text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)]'
                  }`}
                >
                  <span
                    className="w-3.5 h-3.5 rounded-full border border-white/30 shrink-0"
                    style={{ background: preset.swatch }}
                  />
                  <span>{rt(preset.label)}</span>
                </button>
              );
            })}
          </div>
        );
      }

      case 'window.closeAction':
        return (
          <OboxSelect
            value={settings['window.closeAction']}
            onChange={(val) => updateSetting('window.closeAction', val === 'quit' ? 'quit' : 'tray')}
            options={[
              { value: 'tray', label: t('setting.closeAction.tray') },
              { value: 'quit', label: t('setting.closeAction.quit') },
            ]}
            wrapperClassName="w-full max-w-sm"
          />
        );

      case 'apps.defaultLaunchMode':
        return (
          <OboxSelect
            value={settings['apps.defaultLaunchMode']}
            onChange={(val) => updateSetting('apps.defaultLaunchMode', val as AppLaunchMode)}
            options={[
              { value: 'window', label: t('setting.launchMode.window') },
              { value: 'modal', label: t('setting.launchMode.modal') },
              { value: 'embedded', label: t('setting.launchMode.embedded') },
            ]}
            wrapperClassName="w-full max-w-sm"
          />
        );

      case 'workbench.fontFamily': {
        const rawFont = String(settings['workbench.fontFamily'] || 'harmonyos').trim() || 'harmonyos';
        const isHarmony = rawFont === 'harmonyos';
        const activeSystemFont = isHarmony ? 'system' : rawFont;
        const platformLabel =
          systemFontsPlatform === 'win32'
            ? 'Windows'
            : systemFontsPlatform === 'darwin'
              ? 'macOS'
              : systemFontsPlatform === 'linux'
                ? 'Linux'
                : systemFontsPlatform || 'OS';
        const osFontOptions = [
          {
            value: 'system',
            label: t('setting.fontFamily.systemDefault'),
            fontFamily: resolveFontFamilyCss('system'),
          },
          ...systemFonts.map((fontName) => ({
            value: fontName,
            label: fontName,
            fontFamily: resolveFontFamilyCss(fontName),
          })),
        ];
        if (!isHarmony && activeSystemFont !== 'system' && !systemFonts.includes(activeSystemFont)) {
          osFontOptions.splice(1, 0, {
            value: activeSystemFont,
            label: activeSystemFont,
            fontFamily: resolveFontFamilyCss(activeSystemFont),
          });
        }
        return (
          <div className="flex flex-col gap-3 max-w-2xl">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => updateSetting('workbench.fontFamily', 'harmonyos')}
                className={`p-3 rounded-lg border text-left transition-colors flex flex-col gap-1.5 cursor-pointer ${
                  isHarmony
                    ? 'border-[var(--wb-accent)] bg-[var(--wb-accent-soft)]'
                    : 'border-[var(--wb-border)] bg-[var(--wb-surface)] hover:border-[var(--wb-border-strong)] hover:bg-[var(--wb-surface-hover)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-xs font-semibold text-[var(--wb-text)]"
                    style={{ fontFamily: resolveFontFamilyCss('harmonyos') }}
                  >
                    {t('setting.fontFamily.harmonyos')}
                  </span>
                  {isHarmony && <Check className="w-3.5 h-3.5 text-[var(--wb-accent)] shrink-0" />}
                </div>
                <p className="text-[11px] text-[var(--wb-text-secondary)] leading-relaxed">
                  {t('setting.fontFamily.harmonyosDesc')}
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (isHarmony) {
                    updateSetting('workbench.fontFamily', 'system');
                  }
                }}
                className={`p-3 rounded-lg border text-left transition-colors flex flex-col gap-1.5 cursor-pointer ${
                  !isHarmony
                    ? 'border-[var(--wb-accent)] bg-[var(--wb-accent-soft)]'
                    : 'border-[var(--wb-border)] bg-[var(--wb-surface)] hover:border-[var(--wb-border-strong)] hover:bg-[var(--wb-surface-hover)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-xs font-semibold text-[var(--wb-text)] truncate"
                    style={{ fontFamily: resolveFontFamilyCss(activeSystemFont) }}
                  >
                    {t('setting.fontFamily.system')}
                    {!isHarmony && activeSystemFont !== 'system' ? ` · ${activeSystemFont}` : ''}
                  </span>
                  {!isHarmony && <Check className="w-3.5 h-3.5 text-[var(--wb-accent)] shrink-0" />}
                </div>
                <p className="text-[11px] text-[var(--wb-text-secondary)] leading-relaxed">
                  {t('setting.fontFamily.systemDesc')}
                </p>
              </button>
            </div>

            {!isHarmony && (
              <div className="p-3 rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[11px] font-medium text-[var(--wb-text-secondary)]">
                    {systemFontsLoading
                      ? t('setting.fontFamily.loading')
                      : t('setting.fontFamily.count', {
                          platform: platformLabel,
                          count: systemFonts.length,
                        })}
                  </span>
                  <button
                    type="button"
                    disabled={systemFontsLoading}
                    onClick={() => void loadSystemFonts(true)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded border border-[var(--wb-border)] bg-[var(--wb-bg)] hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${systemFontsLoading ? 'animate-spin' : ''}`} />
                    <span>{t('setting.fontFamily.refresh')}</span>
                  </button>
                </div>
                <OboxSelect
                  aria-label={t('setting.fontFamily.osFontLabel')}
                  value={activeSystemFont}
                  onChange={(val) => updateSetting('workbench.fontFamily', val)}
                  options={osFontOptions}
                  searchable
                  searchPlaceholder={t('setting.fontFamily.searchPlaceholder')}
                  emptyText={t('setting.fontFamily.empty')}
                  maxListHeight={260}
                  wrapperClassName="w-full"
                />
              </div>
            )}

            <div
              className="px-3 py-2 rounded-md border border-[var(--wb-border)] bg-[var(--wb-bg)] text-xs text-[var(--wb-text)] truncate"
              style={{ fontFamily: resolveFontFamilyCss(rawFont) }}
            >
              {t('setting.fontFamily.preview')}
            </div>
          </div>
        );
      }

      case 'workbench.fontSize':
        return (
          <OboxSelect
            value={String(settings['workbench.fontSize'])}
            onChange={(val) => updateSetting('workbench.fontSize', Number(val))}
            options={[13, 14, 15, 16].map((size) => ({
              value: String(size),
              label: `${size}px`,
            }))}
            wrapperClassName="w-40"
            className="font-mono"
          />
        );

      case 'workbench.activityBar.tooltipDelay':
        return (
          <input
            type="number"
            min={0}
            max={1000}
            step={50}
            value={settings['workbench.activityBar.tooltipDelay']}
            onChange={(e) =>
              updateSetting('workbench.activityBar.tooltipDelay', Math.max(0, Number(e.target.value)))
            }
            className="w-36 px-3 py-1.5 text-xs font-mono rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] text-[var(--wb-text)] outline-none focus:border-[var(--wb-accent)]"
          />
        );

      case 'window.hardwareAcceleration.enabled': {
        const checked = Boolean(settings['window.hardwareAcceleration.enabled']);
        const needsRestart =
          electronBridge.isElectron && hwAccelActive !== null && hwAccelActive !== checked;
        return (
          <div className="flex flex-col gap-2">
            <label className="inline-flex items-center gap-2.5 text-xs text-[var(--wb-text)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) =>
                  updateSetting('window.hardwareAcceleration.enabled', e.target.checked)
                }
                className="w-4 h-4 rounded accent-[var(--wb-accent)] cursor-pointer"
              />
              <span>{t(desc.descKey)}</span>
            </label>
            {needsRestart && (
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border border-[var(--wb-border-strong)] bg-[var(--wb-surface-elevated)] text-[var(--wb-text)] text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-7 h-7 rounded-md bg-[var(--wb-accent-soft)] text-[var(--wb-accent)] flex items-center justify-center shrink-0">
                    <RotateCw className="w-3.5 h-3.5" />
                  </span>
                  <span className="leading-relaxed">
                    {t('setting.hardwareAcceleration.restartNeeded')}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void restartApp()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[var(--wb-accent)] text-[var(--wb-accent-fg)] hover:bg-[var(--wb-accent-hover)] text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  {t('setting.hardwareAcceleration.restartBtn')}
                </button>
              </div>
            )}
          </div>
        );
      }

      case 'window.hardwareAcceleration.extensions': {
        const selectedList = Array.isArray(settings['window.hardwareAcceleration.extensions'])
          ? settings['window.hardwareAcceleration.extensions']
          : [];
        const selectedSet = new Set(selectedList);
        const allIds = hardwareAccelerationCandidates.map((rec) => rec.manifest.id);
        const selectedCount = allIds.filter((id) => selectedSet.has(id)).length;
        const allSelected = allIds.length > 0 && selectedCount === allIds.length;
        const noneSelected = selectedCount === 0;

        const toggleExtensionHw = (extId: string) => {
          const next = selectedSet.has(extId)
            ? selectedList.filter((id) => id !== extId)
            : [...selectedList, extId];
          updateSetting('window.hardwareAcceleration.extensions', next);
        };

        return (
          <div className="rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-[var(--wb-border)] flex items-center justify-between gap-3 flex-wrap">
              <span className="text-[11px] font-mono text-[var(--wb-text-muted)] tabular-nums">
                {t('setting.hardwareAccelerationExts.selectedCount', {
                  selected: selectedCount,
                  total: allIds.length,
                })}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={allIds.length === 0 || allSelected}
                  onClick={() => updateSetting('window.hardwareAcceleration.extensions', allIds)}
                  className="px-2.5 py-1 rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] hover:bg-[var(--wb-surface-hover)] text-[11px] font-medium text-[var(--wb-text)] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  {t('setting.hardwareAccelerationExts.selectAll')}
                </button>
                <button
                  type="button"
                  disabled={noneSelected}
                  onClick={() => updateSetting('window.hardwareAcceleration.extensions', [])}
                  className="px-2.5 py-1 rounded-md border border-[var(--wb-border)] bg-[var(--wb-bg)] hover:bg-[var(--wb-surface-hover)] text-[11px] font-medium text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  {t('setting.hardwareAccelerationExts.deselectAll')}
                </button>
              </div>
            </div>

            {hardwareAccelerationCandidates.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-[var(--wb-text-muted)]">
                {t('setting.hardwareAccelerationExts.empty')}
              </div>
            ) : (
              <div className="divide-y divide-[var(--wb-border)] max-h-64 overflow-auto">
                {hardwareAccelerationCandidates.map((rec) => {
                  const extId = rec.manifest.id;
                  const checked = selectedSet.has(extId);
                  return (
                    <label
                      key={extId}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-[var(--wb-surface-hover)] transition-colors cursor-pointer select-none"
                    >
                      <span className="inline-flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleExtensionHw(extId)}
                          className="w-4 h-4 rounded accent-[var(--wb-accent)] cursor-pointer shrink-0"
                        />
                        <span className="text-xs font-medium text-[var(--wb-text)] truncate">
                          {rt(rec.manifest.name)}
                        </span>
                        <span className="text-[11px] font-mono text-[var(--wb-text-muted)] shrink-0">
                          v{rec.manifest.version}
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1.5 shrink-0">
                        {checked && (
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded border border-[var(--wb-accent)] bg-[var(--wb-accent-soft)] text-[var(--wb-accent)]">
                            {t('setting.hardwareAccelerationExts.autoActive')}
                          </span>
                        )}
                        <span className="text-[10px] text-[var(--wb-text-muted)]">
                          {rec.manifest.system ? t('ext.systemLabel') : t('ext.userLabel')}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        );
      }

      case 'workbench.statusBar.visible':
      case 'apps.backdropBlur':
      case 'window.quickLauncher.enabled':
      case 'window.quickLauncher.openOnClose':
      case 'localization.use24HourClock':
      case 'extensions.allowDynamicMicroApps': {
        const checked = Boolean(settings[desc.key]);
        const disabled =
          desc.key === 'window.quickLauncher.openOnClose' &&
          !Boolean(settings['window.quickLauncher.enabled']);
        return (
          <label
            className={`inline-flex items-center gap-2.5 text-xs text-[var(--wb-text)] select-none ${
              disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
            }`}
          >
            <input
              type="checkbox"
              checked={checked}
              disabled={disabled}
              onChange={(e) => updateSetting(desc.key, e.target.checked)}
              className="w-4 h-4 rounded accent-[var(--wb-accent)] cursor-pointer disabled:cursor-not-allowed"
            />
            <span>{t(desc.descKey)}</span>
          </label>
        );
      }

      default:
        return null;
    }
  };

  const normalizeSettingDirectory = (raw: string): string =>
    raw.trim().replace(/\\/g, '/').replace(/\\/g, '/');

  const renderExtensionControl = (schema: SettingSchemaContribution) => {
    const currentValue = settings[schema.key] ?? schema.defaultValue;
    switch (schema.type) {
      case 'boolean':
        return (
          <label className="inline-flex items-center gap-2.5 text-xs text-[var(--wb-text)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={Boolean(currentValue)}
              onChange={(e) => updateSetting(schema.key, e.target.checked)}
              className="w-4 h-4 rounded accent-[var(--wb-accent)] cursor-pointer"
            />
            <span>{rt(schema.description)}</span>
          </label>
        );
      case 'number': {
        const numericVal = Number.isFinite(Number(currentValue))
          ? Number(currentValue)
          : Number(schema.defaultValue ?? 0);
        const hasRange = typeof schema.min === 'number' && typeof schema.max === 'number';
        const commitNumber = (raw: number) => {
          if (!Number.isFinite(raw)) return;
          let clamped = raw;
          if (typeof schema.min === 'number') clamped = Math.max(schema.min, clamped);
          if (typeof schema.max === 'number') clamped = Math.min(schema.max, clamped);
          updateSetting(schema.key, clamped);
        };
        return (
          <div className="flex items-center gap-3 max-w-md">
            {hasRange && (
              <input
                type="range"
                min={schema.min}
                max={schema.max}
                step={schema.step ?? 1}
                value={numericVal}
                onChange={(e) => commitNumber(Number(e.target.value))}
                className="flex-1 accent-[var(--wb-accent)] cursor-pointer"
              />
            )}
            <input
              type="number"
              min={schema.min}
              max={schema.max}
              step={schema.step}
              value={numericVal}
              onChange={(e) => commitNumber(Number(e.target.value))}
              className="w-28 px-3 py-1.5 text-xs font-mono rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] text-[var(--wb-text)] outline-none focus:border-[var(--wb-accent)] tabular-nums"
            />
          </div>
        );
      }
      case 'color': {
        const rawColor = String(currentValue ?? schema.defaultValue ?? '#ef4444');
        const pickerColor = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : '#ef4444';
        return (
          <div className="inline-flex items-center gap-2.5">
            <input
              type="color"
              value={pickerColor}
              onChange={(e) => updateSetting(schema.key, e.target.value)}
              className="w-9 h-8 p-0.5 rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] cursor-pointer"
            />
            <input
              type="text"
              value={rawColor}
              onChange={(e) => updateSetting(schema.key, e.target.value.trim())}
              placeholder="#ef4444"
              className="w-28 px-2.5 py-1.5 text-xs font-mono rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] text-[var(--wb-text)] outline-none focus:border-[var(--wb-accent)]"
            />
          </div>
        );
      }
      case 'directory': {
        const dirValue = normalizeSettingDirectory(String(currentValue ?? ''));
        return (
          <div className="flex items-center gap-2 max-w-xl">
            <input
              type="text"
              value={dirValue}
              placeholder={schema.placeholder ? rt(schema.placeholder) : ''}
              onChange={(e) => updateSetting(schema.key, normalizeSettingDirectory(e.target.value))}
              className="flex-1 min-w-0 px-3 py-1.5 text-xs font-mono rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] text-[var(--wb-text)] outline-none focus:border-[var(--wb-accent)]"
            />
            <button
              type="button"
              onClick={async () => {
                if (!electronBridge.isElectron) return;
                const picked = await electronBridge.showOpenDialog({
                  title: rt(schema.title),
                  properties: ['openDirectory'],
                });
                if (!picked.canceled && picked.filePaths?.[0]) {
                  updateSetting(schema.key, normalizeSettingDirectory(picked.filePaths[0]));
                }
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-md border border-[var(--wb-border)] bg-[var(--wb-surface)] hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5 text-[var(--wb-text-secondary)]" />
              选择目录
            </button>
            {dirValue && (
              <button
                type="button"
                title="清空"
                onClick={() => updateSetting(schema.key, '')}
                className="inline-flex items-center justify-center p-1.5 rounded-md border border-[var(--wb-border)] bg-[var(--wb-surface)] hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text-muted)] hover:text-[var(--wb-text)] transition-colors shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        );
      }
      case 'timeList':
        return (
          <TimeListSettingControl
            value={currentValue}
            onChange={(nextCsv) => updateSetting(schema.key, nextCsv)}
          />
        );
      case 'select':
        return (
          <OboxSelect
            value={String(currentValue ?? '')}
            onChange={(val) => updateSetting(schema.key, val)}
            options={(schema.options ?? []).map((opt) => ({
              value: opt.value,
              label: rt(opt.label),
            }))}
            wrapperClassName="w-full max-w-sm"
          />
        );
      default:
        if (schema.key === 'wordMemory.reminderTimes') {
          return (
            <TimeListSettingControl
              value={currentValue}
              onChange={(nextCsv) => updateSetting(schema.key, nextCsv)}
            />
          );
        }
        if (schema.readOnly) {
          return (
            <div className="w-full max-w-xl px-3 py-2 text-xs rounded-md border border-[var(--wb-border)] bg-[var(--wb-surface)] text-[var(--wb-text)] leading-relaxed select-text">
              {String(currentValue ?? '')}
            </div>
          );
        }
        return (
          <input
            type="text"
            value={String(currentValue ?? '')}
            placeholder={schema.placeholder ? rt(schema.placeholder) : undefined}
            onChange={(e) => updateSetting(schema.key, e.target.value)}
            className="w-full max-w-md px-3 py-1.5 text-xs rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] text-[var(--wb-text)] outline-none focus:border-[var(--wb-accent)]"
          />
        );
    }
  };

  return (
    <div className="h-full flex flex-col bg-[var(--wb-bg)] text-[var(--wb-text)] overflow-hidden">
      <div className="shrink-0 px-6 pt-5 pb-3 border-b border-[var(--wb-border)] bg-[var(--wb-bg)] flex flex-col gap-3">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-4">
            <h1 className="text-lg font-semibold tracking-tight">{t('settings.title')}</h1>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={resetAllSettings}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-md border border-[var(--wb-border)] bg-[var(--wb-surface)] hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {t('settings.resetAll')}
            </button>
            <button
              type="button"
              onClick={toggleJsonMode}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-surface)] hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {jsonMode ? (
                <>
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  {t('settings.openUi')}
                </>
              ) : (
                <>
                  <Code2 className="w-3.5 h-3.5" />
                  {t('settings.openJson')}
                </>
              )}
            </button>
          </div>
        </div>

        {!jsonMode && (
          <div className="relative max-w-2xl">
            <Search className="w-4 h-4 text-[var(--wb-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('settings.searchPlaceholder')}
              className="w-full pl-9 pr-3 py-2 text-xs rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] text-[var(--wb-text)] placeholder:text-[var(--wb-text-muted)] outline-none focus:border-[var(--wb-accent)]"
            />
          </div>
        )}
      </div>

      {jsonMode ? (
        <div className="flex-1 min-h-0 p-6 max-w-4xl w-full mx-auto flex flex-col gap-3">
          <div className="flex items-center justify-between text-xs text-[var(--wb-text-secondary)]">
            <span className="font-mono">settings.json</span>
            <button
              type="button"
              onClick={applyJsonDraft}
              className="px-4 py-1.5 rounded-md bg-[var(--wb-accent)] text-[var(--wb-accent-fg)] hover:bg-[var(--wb-accent-hover)] font-medium cursor-pointer"
            >
              {t('settings.jsonSave')}
            </button>
          </div>
          <textarea
            value={jsonDraft}
            onChange={(e) => setJsonDraft(e.target.value)}
            spellCheck={false}
            className="flex-1 p-4 rounded-lg border border-[var(--wb-border)] bg-[var(--wb-input-bg)] font-mono text-xs leading-6 outline-none focus:border-[var(--wb-accent)] resize-none select-text"
          />
          {jsonError && (
            <div className="px-3 py-2 rounded-md border border-red-500/40 bg-red-500/10 text-red-400 text-xs">
              {jsonError}
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <nav
            aria-label="Settings Categories"
            className="w-56 shrink-0 border-r border-[var(--wb-border)] bg-[var(--wb-sidebar)] py-3 px-2 overflow-auto hidden sm:flex flex-col gap-0.5"
          >
            {SIDEBAR_CATEGORIES.map((cat) => {
              const selected = !search.trim() && !selectedUserExtension && activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setSettingsSection(cat.id);
                  }}
                  className={`w-full px-3 py-2 rounded-md text-left text-xs font-medium transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[var(--wb-accent-soft)] text-[var(--wb-text)]'
                      : 'text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)]'
                  }`}
                >
                  {t(cat.labelKey)}
                </button>
              );
            })}

            <div className="mt-2 pt-2 border-t border-[var(--wb-border)] flex flex-col gap-0.5">
              <button
                type="button"
                aria-expanded={extensionsGroupExpanded}
                onClick={() => setExtensionsGroupExpanded((prev) => !prev)}
                className="w-full px-2.5 py-2 rounded-md text-left text-xs font-medium text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)] transition-colors flex items-center justify-between gap-2 cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  {extensionsGroupExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[var(--wb-text-muted)]" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[var(--wb-text-muted)]" />
                  )}
                  <span className="truncate">{t('settings.cat.userExtensions')}</span>
                </span>
                <span className="text-[11px] font-mono text-[var(--wb-text-muted)] tabular-nums shrink-0">
                  {installedUserExtensions.length}
                </span>
              </button>

              {extensionsGroupExpanded && (
                <div className="pl-4 flex flex-col gap-0.5">
                  {installedUserExtensions.length === 0 ? (
                    <div className="px-3 py-1.5 text-[11px] text-[var(--wb-text-muted)]">
                      {t('settings.userExtensions.emptyList')}
                    </div>
                  ) : (
                    installedUserExtensions.map((ext) => {
                      const extSectionId = `ext:${ext.manifest.id}`;
                      const selected = !search.trim() && settingsSection === extSectionId;
                      return (
                        <button
                          key={ext.manifest.id}
                          type="button"
                          title={`${t('settings.cat.userExtensions')} - ${rt(ext.manifest.name)}`}
                          onClick={() => {
                            setSearch('');
                            setSettingsSection(extSectionId);
                          }}
                          className={`w-full px-2.5 py-1.5 rounded-md text-left text-xs transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                            selected
                              ? 'bg-[var(--wb-accent-soft)] text-[var(--wb-text)] font-medium'
                              : 'text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)]'
                          }`}
                        >
                          <span className="truncate">{rt(ext.manifest.name)}</span>
                          {!ext.enabled && (
                            <span className="text-[10px] text-[var(--wb-text-muted)] shrink-0">
                              {t('ext.disabledState')}
                            </span>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </nav>

          <div className="flex-1 overflow-auto px-6 py-5">
            <div
              className={`${
                showKeybindingsPanel || showPermissionsPanel ? 'max-w-5xl' : 'max-w-3xl'
              } flex flex-col divide-y divide-[var(--wb-border)]`}
            >
              {!search.trim() && selectedUserExtension && (
                <div className="pb-4 flex items-center justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-[var(--wb-text)] tracking-tight">
                      {`${t('settings.cat.userExtensions')} - ${rt(selectedUserExtension.manifest.name)}`}
                    </h2>
                    <div className="text-[11px] font-mono text-[var(--wb-text-muted)] mt-0.5">
                      v{selectedUserExtension.manifest.version}
                    </div>
                  </div>
                </div>
              )}

              {!search.trim() &&
              selectedUserExtension &&
              !selectedUserExtension.enabled ? (
                <div className="py-10 text-center text-xs text-[var(--wb-text-muted)]">
                  {t('settings.userExtensions.disabledNotice')}
                </div>
              ) : visibleSettings.length === 0 &&
                visibleExtensionSettings.length === 0 &&
                !showSearchIndexSection &&
                !showKeybindingsPanel &&
                !showPermissionsPanel &&
                !showProxyPanel &&
                !showAiPanel &&
                !showPythonPanel &&
                !showOboxHomePanel ? (
                <div className="py-12 text-center text-xs text-[var(--wb-text-muted)]">
                  {!search.trim() && selectedUserExtension
                    ? t('settings.userExtensions.noSettings')
                    : t('settings.noMatches', { query: search })}
                </div>
              ) : (
                <>
                  {showKeybindingsPanel && <KeybindingsSettingsPanel />}
                  {showPermissionsPanel && <PermissionsSettingsPanel />}
                  {showProxyPanel && <ProxySettingsPanel />}
                  {showAiPanel && <AiSettingsPanel />}
                  {showPythonPanel && <PythonPackagesPanel />}
                  {showOboxHomePanel && <OboxHomeMigrationPanel />}

                  {showSearchIndexSection && (
                    <div className="py-5 first:pt-1 flex flex-col gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs flex-wrap">
                          <span className="text-[var(--wb-text-muted)]">
                            {selectedUserExtension
                              ? `${t('settings.cat.userExtensions')} - ${rt(selectedUserExtension.manifest.name)}:`
                              : `${t('settings.cat.userExtensions')}:`}
                          </span>
                          <span className="font-semibold text-[var(--wb-text)]">
                            {t('settings.index.title')}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--wb-text-secondary)] mt-1 leading-relaxed">
                          {t('settings.index.desc')}
                        </p>
                      </div>
                      <div className="flex flex-col gap-3">
                        {visibleIndexableProviders.map((provider) => (
                          <SearchIndexProviderCard
                            key={provider.id}
                            provider={provider}
                            status={indexStatuses[provider.id]}
                            rebuildingMode={rebuildingModes[provider.id] ?? null}
                            onIncrementalBuild={() =>
                              void handleBuildProviderIndex(provider, 'incremental')
                            }
                            onFullRebuild={() => void handleBuildProviderIndex(provider, 'full')}
                            t={t}
                            rt={rt}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {visibleSettings.map((item) => {
                    const currentVal = settings[item.key];
                    const defaultVal = DEFAULT_SETTINGS[item.key];
                    const isModified = Array.isArray(currentVal)
                      ? currentVal.length > 0
                      : currentVal !== defaultVal;
                    const isCheckbox =
                      item.key === 'workbench.statusBar.visible' ||
                      item.key === 'apps.backdropBlur' ||
                      item.key === 'window.quickLauncher.enabled' ||
                      item.key === 'window.quickLauncher.openOnClose' ||
                      item.key === 'window.hardwareAcceleration.enabled' ||
                      item.key === 'localization.use24HourClock' ||
                      item.key === 'extensions.allowDynamicMicroApps';

                    return (
                      <div
                        key={String(item.key)}
                        className="py-5 first:pt-1 flex flex-col gap-2.5 group"
                      >
                        <div className="flex items-start justify-between gap-4">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 text-xs flex-wrap">
                              <span className="font-semibold text-[var(--wb-text)]">
                                {t(item.titleKey)}
                              </span>
                              {isModified && (
                                <span className="text-[11px] text-[var(--wb-accent)]">
                                  · {t('settings.modified')}
                                </span>
                              )}
                            </div>
                            {!isCheckbox && (
                              <p className="text-xs text-[var(--wb-text-secondary)] mt-1 leading-relaxed">
                                {t(item.descKey)}
                              </p>
                            )}
                          </div>

                          {isModified && (
                            <button
                              type="button"
                              onClick={() => resetSetting(item.key)}
                              className="text-[11px] text-[var(--wb-text-muted)] hover:text-[var(--wb-text)] inline-flex items-center gap-1 shrink-0 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              {t('settings.reset')}
                            </button>
                          )}
                        </div>

                        <div className="pt-0.5">{renderControl(item)}</div>
                      </div>
                    );
                  })}

                  {visibleExtensionSettings.map((schema) => {
                    const currentValue = settings[schema.key] ?? schema.defaultValue;
                    const isModified = !schema.readOnly && currentValue !== schema.defaultValue;

                    return (
                      <div
                        key={schema.key}
                        className="py-5 first:pt-1 flex flex-col gap-2.5 group"
                      >
                        <div className="flex items-start justify-between gap-4">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 text-xs flex-wrap">
                              <span className="text-[var(--wb-text-muted)]">
                                {schema.extensionName
                                  ? `${rt(schema.extensionName)}:`
                                  : `${t('settings.cat.userExtensions')}:`}
                              </span>
                              <span className="font-semibold text-[var(--wb-text)]">
                                {rt(schema.title)}
                              </span>
                              {isModified && (
                                <span className="text-[11px] text-[var(--wb-accent)]">
                                  · {t('settings.modified')}
                                </span>
                              )}
                            </div>
                            {schema.type !== 'boolean' && (
                              <p className="text-xs text-[var(--wb-text-secondary)] mt-1 leading-relaxed">
                                {rt(schema.description)}
                              </p>
                            )}
                          </div>

                          {isModified && (
                            <button
                              type="button"
                              onClick={() => updateSetting(schema.key, schema.defaultValue)}
                              className="text-[11px] text-[var(--wb-text-muted)] hover:text-[var(--wb-text)] inline-flex items-center gap-1 shrink-0 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              {t('settings.reset')}
                            </button>
                          )}
                        </div>

                        <div className="pt-0.5">{renderExtensionControl(schema)}</div>
                      </div>
                    );
                  })}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
