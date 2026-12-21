import type { DebugRuntimeMetrics } from '../../api/types';

export function DebugRuntimeTab({ metrics }: { metrics: DebugRuntimeMetrics | null }) {
  if (!metrics) {
    return (
      <div className="flex-1 overflow-auto p-4 text-xs bg-[var(--wb-bg)]">
        <div className="h-full flex items-center justify-center text-[var(--wb-text-muted)]">
          Loading runtime info...
        </div>
      </div>
    );
  }

  const rows: Array<[string, string]> = [
    ['Platform / Arch', `${metrics.platform} (${metrics.arch})`],
    ['Electron', metrics.electronVersion ?? 'Browser Preview'],
    ['Node.js', metrics.nodeVersion],
    ['Packaged', metrics.isPackaged ? 'Yes' : 'Dev'],
    ['Heap Used / Total', `${metrics.heapUsedMb} MB / ${metrics.heapTotalMb} MB`],
    ['RSS Memory', `${metrics.rssMb} MB`],
    ['Active Extensions', String(metrics.activeExtensions)],
    ['Debug Sessions', String(metrics.activeDebugSessions)],
    ['Buffered Logs', String(metrics.bufferedLogs)],
  ];

  return (
    <div className="flex-1 overflow-auto p-4 text-xs bg-[var(--wb-bg)]">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {rows.map(([label, val]) => (
          <div
            key={label}
            className="p-3 rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)]"
          >
            <div className="text-[11px] text-[var(--wb-text-muted)]">{label}</div>
            <div className="mt-1 font-mono font-semibold text-xs text-[var(--wb-text)]">{val}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
