import type { ExtensionDebugSession, ExtensionDebugSnapshot } from '../../api/types';

interface DebugExtensionListProps {
  snapshots: ExtensionDebugSnapshot[];
  sessions: ExtensionDebugSession[];
  selectedId?: string;
  isZh: boolean;
  onSelect: (extensionId: string) => void;
}

function getExtensionStatusLabel(
  snap: ExtensionDebugSnapshot,
  isDebugging: boolean,
  isZh: boolean,
): string {
  if (snap.lastError) return isZh ? '异常' : 'ERR';
  if (isDebugging) return isZh ? '调试中' : 'DBG';
  if (snap.isActive) return isZh ? '已启用' : 'ON';
  return isZh ? '已禁用' : 'OFF';
}

export function DebugExtensionList({
  snapshots,
  sessions,
  selectedId,
  isZh,
  onSelect,
}: DebugExtensionListProps) {
  return (
    <aside className="w-60 shrink-0 border-r border-[var(--wb-border)] bg-[var(--wb-bg)] flex flex-col overflow-hidden">
      <div className="px-3 py-2 text-[11px] font-semibold text-[var(--wb-text-muted)] border-b border-[var(--wb-border)] flex items-center justify-between">
        <span>{isZh ? '已安装扩展' : 'Extensions'}</span>
        <span className="font-mono tabular-nums">{snapshots.length}</span>
      </div>
      <div className="flex-1 overflow-auto py-1">
        {snapshots.map((snap) => {
          const isSelected = selectedId === snap.extensionId;
          const isDebugging = sessions.some((s) => s.extensionId === snap.extensionId);
          return (
            <button
              key={snap.extensionId}
              type="button"
              onClick={() => onSelect(snap.extensionId)}
              className={`w-full px-3 py-2 text-left transition-colors cursor-pointer flex flex-col gap-0.5 ${
                isSelected
                  ? 'bg-[var(--wb-accent-soft)] text-[var(--wb-text)]'
                  : 'hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text-secondary)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--wb-text)] truncate">
                  {snap.extensionName}
                </span>
                <span className="text-[10px] font-mono text-[var(--wb-text-muted)] shrink-0">
                  {snap.activationMs !== undefined ? `${snap.activationMs}ms` : '--'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--wb-text-muted)]">
                <span className="truncate font-mono">{snap.extensionId}</span>
                <span className="shrink-0">
                  {getExtensionStatusLabel(snap, isDebugging, isZh)}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </aside>
  );
}
