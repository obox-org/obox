import type { ExtensionDebugSnapshot } from '../../api/types';

interface DebugInspectorTabProps {
  snapshot: ExtensionDebugSnapshot;
  isZh: boolean;
  onSelectCommand: (commandId: string) => void;
}

export function DebugInspectorTab({ snapshot, isZh, onSelectCommand }: DebugInspectorTabProps) {
  const summaryCards: Array<[string, string]> = [
    [isZh ? '激活耗时' : 'Activation', snapshot.activationMs !== undefined ? `${snapshot.activationMs} ms` : '--'],
    ['Subscriptions', String(snapshot.subscriptionCount)],
    [isZh ? '贡献命令' : 'Commands', String(snapshot.commands.length)],
    [isZh ? '版本' : 'Version', `v${snapshot.version}`],
  ];

  return (
    <div className="flex-1 overflow-auto p-4 space-y-4 text-xs bg-[var(--wb-bg)]">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {summaryCards.map(([label, value]) => (
          <div
            key={label}
            className="p-2.5 rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)]"
          >
            <div className="text-[11px] text-[var(--wb-text-muted)]">{label}</div>
            <div className="mt-1 font-mono font-semibold text-sm">{value}</div>
          </div>
        ))}
      </div>

      {snapshot.lastError && (
        <div className="p-3 rounded-lg border border-red-500/40 bg-red-500/10 text-red-400 font-mono text-[11px]">
          {snapshot.lastError}
        </div>
      )}

      <div className="space-y-1.5">
        <div className="text-[11px] font-semibold text-[var(--wb-text-secondary)]">
          {isZh ? '扩展路径' : 'Extension Path'}
        </div>
        <div className="p-2.5 rounded-md border border-[var(--wb-border)] bg-[var(--wb-surface)] font-mono text-[11px] break-all">
          {snapshot.extensionPath}
        </div>
      </div>

      {snapshot.commands.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold text-[var(--wb-text-secondary)]">
            {isZh ? '已声明命令（点击填入控制台）' : 'Contributed Commands (click to evaluate)'}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {snapshot.commands.map((cmd) => (
              <button
                key={cmd}
                type="button"
                onClick={() => onSelectCommand(cmd)}
                className="px-2 py-1 rounded border border-[var(--wb-border)] bg-[var(--wb-surface)] hover:border-[var(--wb-accent)] font-mono text-[11px] cursor-pointer"
              >
                {cmd}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-1.5">
        <div className="text-[11px] font-semibold text-[var(--wb-text-secondary)]">
          ExtensionContext.globalState ({snapshot.globalStateKeys.length})
        </div>
        <pre className="p-3 rounded-md border border-[var(--wb-border)] bg-[var(--wb-surface)] font-mono text-[11px] overflow-auto max-h-56">
          {JSON.stringify(snapshot.globalState, null, 2)}
        </pre>
      </div>
    </div>
  );
}
