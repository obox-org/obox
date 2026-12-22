import { Terminal, Trash2 } from 'lucide-react';
import type { DebugCommandEvalResult, DebugLogEntry, DebugLogLevel } from '../../api/types';
import { VirtualList } from '../VirtualList';

const LEVEL_STYLES: Record<DebugLogLevel, string> = {
  trace: 'text-[var(--wb-text-muted)]',
  debug: 'text-[var(--wb-text-secondary)]',
  info: 'text-[var(--wb-accent)]',
  warn: 'text-amber-400',
  error: 'text-red-400',
};

function formatTime(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  const ms = String(d.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms}`;
}

function formatLogData(data: unknown): string {
  try {
    return JSON.stringify(data);
  } catch {
    return String(data);
  }
}

interface DebugConsoleTabProps {
  isZh: boolean;
  filteredLogs: DebugLogEntry[];
  levelFilter: DebugLogLevel | 'all';
  onlySelectedLogs: boolean;
  evalCommandId: string;
  evalArgsJson: string;
  evalResult: DebugCommandEvalResult | null;
  evalRunning: boolean;
  onLevelFilterChange: (level: DebugLogLevel | 'all') => void;
  onOnlySelectedChange: (checked: boolean) => void;
  onClearLogs: () => void;
  onEvalCommandIdChange: (value: string) => void;
  onEvalArgsJsonChange: (value: string) => void;
  onEvaluateCommand: () => void;
}

function DebugLogRow({ entry }: { entry: DebugLogEntry }) {
  return (
    <div className="h-full px-3 flex items-center gap-2 border-b border-[var(--wb-border)]/40 overflow-hidden">
      <span className="text-[var(--wb-text-muted)] shrink-0">{formatTime(entry.timestamp)}</span>
      <span className={`uppercase font-semibold w-11 shrink-0 ${LEVEL_STYLES[entry.level]}`}>
        {entry.level}
      </span>
      <span className="text-[var(--wb-text-secondary)] shrink-0">[{entry.extensionId}]</span>
      <span className="text-[var(--wb-text)] truncate flex-1" title={entry.message}>
        {entry.message}
        {entry.data !== undefined && (
          <span className="ml-1.5 text-[var(--wb-text-muted)]">{formatLogData(entry.data)}</span>
        )}
      </span>
    </div>
  );
}

export function DebugConsoleTab({
  isZh,
  filteredLogs,
  levelFilter,
  onlySelectedLogs,
  evalCommandId,
  evalArgsJson,
  evalResult,
  evalRunning,
  onLevelFilterChange,
  onOnlySelectedChange,
  onClearLogs,
  onEvalCommandIdChange,
  onEvalArgsJsonChange,
  onEvaluateCommand,
}: DebugConsoleTabProps) {
  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      <div className="px-3.5 py-1.5 border-b border-[var(--wb-border)] flex items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2">
          <select
            value={levelFilter}
            onChange={(e) => onLevelFilterChange(e.target.value as DebugLogLevel | 'all')}
            className="px-2 py-0.5 rounded border border-[var(--wb-border)] bg-[var(--wb-input-bg)] text-[var(--wb-text)] outline-none"
          >
            <option value="all">{isZh ? '全部级别' : 'All levels'}</option>
            <option value="info">info</option>
            <option value="warn">warn</option>
            <option value="error">error</option>
            <option value="debug">debug</option>
            <option value="trace">trace</option>
          </select>
          <label className="inline-flex items-center gap-1.5 text-[var(--wb-text-secondary)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={onlySelectedLogs}
              onChange={(e) => onOnlySelectedChange(e.target.checked)}
            />
            <span>{isZh ? '仅当前扩展' : 'Selected only'}</span>
          </label>
        </div>
        <button
          type="button"
          onClick={onClearLogs}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[var(--wb-text-muted)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)] cursor-pointer"
        >
          <Trash2 className="w-3 h-3" />
          <span>{isZh ? '清空' : 'Clear'}</span>
        </button>
      </div>

      <div className="flex-1 min-h-0 flex flex-col font-mono text-[11px] bg-[var(--wb-bg)]">
        {filteredLogs.length === 0 ? (
          <div className="h-full flex items-center justify-center p-3 text-[var(--wb-text-muted)]">
            {isZh
              ? '暂无调试日志 — 可在扩展中调用 obox.debug.log(...) 或 obox.debug.trace(...)'
              : 'No debug logs yet — call obox.debug.log(...) or obox.debug.trace(...) in extensions'}
          </div>
        ) : (
          <VirtualList
            items={filteredLogs}
            itemHeight={26}
            className="flex-1 min-h-0"
            getKey={(entry) => entry.id}
            renderItem={(entry) => <DebugLogRow entry={entry} />}
          />
        )}
      </div>

      <div className="p-2.5 border-t border-[var(--wb-border)] bg-[var(--wb-surface)] flex flex-col gap-1.5">
        <div className="flex items-center gap-1.5">
          <Terminal className="w-3.5 h-3.5 text-[var(--wb-accent)] shrink-0" />
          <input
            type="text"
            value={evalCommandId}
            onChange={(e) => onEvalCommandIdChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onEvaluateCommand();
            }}
            placeholder={
              isZh ? '命令 ID（如 obox.openView 或扩展注册命令）' : 'Command ID (e.g. obox.openView)'
            }
            className="flex-1 px-2.5 py-1 text-xs font-mono rounded border border-[var(--wb-border)] bg-[var(--wb-input-bg)] text-[var(--wb-text)] outline-none focus:border-[var(--wb-accent)]"
          />
          <input
            type="text"
            value={evalArgsJson}
            onChange={(e) => onEvalArgsJsonChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onEvaluateCommand();
            }}
            placeholder='["arg1"]'
            className="w-36 px-2 py-1 text-xs font-mono rounded border border-[var(--wb-border)] bg-[var(--wb-input-bg)] text-[var(--wb-text)] outline-none focus:border-[var(--wb-accent)]"
          />
          <button
            type="button"
            disabled={evalRunning || !evalCommandId.trim()}
            onClick={onEvaluateCommand}
            className="px-3 py-1 rounded text-xs font-medium bg-[var(--wb-accent)] text-[var(--wb-accent-fg)] hover:bg-[var(--wb-accent-hover)] disabled:opacity-50 cursor-pointer shrink-0"
          >
            {isZh ? '执行' : 'Run'}
          </button>
        </div>
        {evalResult && (
          <div
            className={`text-[11px] font-mono px-2 py-1 rounded ${
              evalResult.ok ? 'bg-emerald-500/10 text-emerald-400' : 'bg-red-500/10 text-red-400'
            }`}
          >
            {evalResult.ok
              ? `OK (${evalResult.durationMs}ms): ${JSON.stringify(evalResult.result ?? null)}`
              : `ERR (${evalResult.durationMs}ms): ${evalResult.error}`}
          </div>
        )}
      </div>
    </div>
  );
}
