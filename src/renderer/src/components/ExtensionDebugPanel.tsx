import { Bug, Play, RefreshCw, Square, Wrench, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  DebugCommandEvalResult,
  DebugLogEntry,
  DebugLogLevel,
  DebugRuntimeMetrics,
  ExtensionDebugSession,
  ExtensionDebugSnapshot,
} from '../api/types';
import { useWorkbench } from '../core/ExtensionHost';
import { DebugConsoleTab } from './debug/DebugConsoleTab';
import { DebugExtensionList } from './debug/DebugExtensionList';
import { DebugInspectorTab } from './debug/DebugInspectorTab';
import { DebugRuntimeTab } from './debug/DebugRuntimeTab';

type DebugTab = 'logs' | 'inspector' | 'runtime';

function parseEvalArgs(rawJson: string): unknown[] {
  const trimmed = rawJson.trim();
  if (!trimmed) return [];
  const parsed = JSON.parse(trimmed);
  return Array.isArray(parsed) ? parsed : [parsed];
}

function getTabLabel(tab: DebugTab, isZh: boolean): string {
  if (tab === 'logs') return isZh ? '调试控制台' : 'Console';
  if (tab === 'inspector') return isZh ? '上下文检查' : 'Context';
  return isZh ? '运行环境' : 'Runtime';
}

function DebugToolbar({
  activeTab,
  isZh,
  hasSelection,
  isDebugging,
  reloading,
  onSelectTab,
  onToggleSession,
  onReload,
}: {
  activeTab: DebugTab;
  isZh: boolean;
  hasSelection: boolean;
  isDebugging: boolean;
  reloading: boolean;
  onSelectTab: (tab: DebugTab) => void;
  onToggleSession: () => void;
  onReload: () => void;
}) {
  return (
    <div className="px-3.5 py-2 border-b border-[var(--wb-border)] flex flex-wrap items-center justify-between gap-2 bg-[var(--wb-bg)]">
      <div className="flex items-center gap-1">
        {(['logs', 'inspector', 'runtime'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => onSelectTab(tab)}
            className={`px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
              activeTab === tab
                ? 'bg-[var(--wb-accent)] text-[var(--wb-accent-fg)]'
                : 'text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)]'
            }`}
          >
            {getTabLabel(tab, isZh)}
          </button>
        ))}
      </div>

      {hasSelection && (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleSession}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
              isDebugging
                ? 'bg-red-600/20 text-red-400 border border-red-500/40 hover:bg-red-600/30'
                : 'bg-[var(--wb-accent)] text-[var(--wb-accent-fg)] hover:bg-[var(--wb-accent-hover)]'
            }`}
          >
            {isDebugging ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            <span>{isDebugging ? (isZh ? '停止调试' : 'Stop') : isZh ? '开始调试' : 'Debug'}</span>
          </button>
          <button
            type="button"
            disabled={reloading}
            onClick={onReload}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs border border-[var(--wb-border)] bg-[var(--wb-surface)] hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text)] transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${reloading ? 'animate-spin' : ''}`} />
            <span>{isZh ? '热重载' : 'Reload'}</span>
          </button>
        </div>
      )}
    </div>
  );
}

function useDebugPanelData() {
  const {
    oboxApi,
    debugPanelOpen,
    debugTargetExtId,
    setDebugTargetExtId,
  } = useWorkbench();

  const [snapshots, setSnapshots] = useState<ExtensionDebugSnapshot[]>([]);
  const [sessions, setSessions] = useState<ExtensionDebugSession[]>([]);
  const [logs, setLogs] = useState<DebugLogEntry[]>([]);
  const [metrics, setMetrics] = useState<DebugRuntimeMetrics | null>(null);

  const refreshState = useCallback(() => {
    const nextSnapshots = oboxApi.debug.listExtensionSnapshots();
    setSnapshots(nextSnapshots);
    setSessions(oboxApi.debug.getActiveSessions());
    setLogs(oboxApi.debug.getLogs({ limit: 300 }));
    if (!debugTargetExtId && nextSnapshots.length > 0) {
      setDebugTargetExtId(nextSnapshots[0].extensionId);
    }
  }, [debugTargetExtId, oboxApi, setDebugTargetExtId]);

  const refreshMetrics = useCallback(async () => {
    setMetrics(await oboxApi.debug.getRuntimeMetrics());
  }, [oboxApi]);

  useEffect(() => {
    if (!debugPanelOpen) return;
    refreshState();
    void refreshMetrics();

    const disposables = [
      oboxApi.debug.onDidReceiveLog(() => setLogs(oboxApi.debug.getLogs({ limit: 300 }))),
      oboxApi.debug.onDidStartDebugSession(() => setSessions(oboxApi.debug.getActiveSessions())),
      oboxApi.debug.onDidTerminateDebugSession(() => setSessions(oboxApi.debug.getActiveSessions())),
      oboxApi.extensions.onDidChange(() => refreshState()),
    ];
    return () => disposables.forEach((d) => d.dispose());
  }, [debugPanelOpen, oboxApi, refreshMetrics, refreshState]);

  return { snapshots, sessions, logs, metrics, setLogs, refreshState, refreshMetrics };
}

export default function ExtensionDebugPanel() {
  const { oboxApi, debugPanelOpen, setDebugPanelOpen, debugTargetExtId, setDebugTargetExtId, locale } =
    useWorkbench();
  const isZh = locale === 'zh-CN';
  const { snapshots, sessions, logs, metrics, setLogs, refreshState, refreshMetrics } =
    useDebugPanelData();

  const [activeTab, setActiveTab] = useState<DebugTab>('logs');
  const [levelFilter, setLevelFilter] = useState<DebugLogLevel | 'all'>('all');
  const [onlySelectedLogs, setOnlySelectedLogs] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [evalCommandId, setEvalCommandId] = useState('');
  const [evalArgsJson, setEvalArgsJson] = useState('[]');
  const [evalResult, setEvalResult] = useState<DebugCommandEvalResult | null>(null);
  const [evalRunning, setEvalRunning] = useState(false);

  const selectedSnapshot = useMemo(
    () => snapshots.find((s) => s.extensionId === debugTargetExtId) ?? snapshots[0] ?? null,
    [debugTargetExtId, snapshots],
  );
  const activeSession = useMemo(
    () => selectedSnapshot && sessions.find((s) => s.extensionId === selectedSnapshot.extensionId),
    [selectedSnapshot, sessions],
  );
  const filteredLogs = useMemo(
    () =>
      logs.filter((entry) => {
        if (onlySelectedLogs && selectedSnapshot && entry.extensionId !== selectedSnapshot.extensionId) {
          return false;
        }
        return levelFilter === 'all' || entry.level === levelFilter;
      }),
    [levelFilter, logs, onlySelectedLogs, selectedSnapshot],
  );

  if (!debugPanelOpen) return null;

  const handleToggleSession = async () => {
    if (!selectedSnapshot) return;
    if (activeSession) await oboxApi.debug.stopDebugging(activeSession.id);
    else await oboxApi.debug.startDebugging(selectedSnapshot.extensionId);
    refreshState();
  };

  const handleReload = async () => {
    if (!selectedSnapshot) return;
    setReloading(true);
    try {
      await oboxApi.debug.reloadExtension(selectedSnapshot.extensionId);
      refreshState();
    } finally {
      setReloading(false);
    }
  };

  const handleEvaluateCommand = async () => {
    const cmd = evalCommandId.trim();
    if (!cmd) return;
    setEvalRunning(true);
    try {
      setEvalResult(await oboxApi.debug.evaluateCommand(cmd, ...parseEvalArgs(evalArgsJson)));
    } catch (err) {
      setEvalResult({
        ok: false,
        commandId: cmd,
        error: err instanceof Error ? err.message : String(err),
        durationMs: 0,
      });
    } finally {
      setEvalRunning(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) setDebugPanelOpen(false);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isZh ? '扩展调试器' : 'Extension Debugger'}
        className="w-full max-w-5xl h-[min(560px,82vh)] rounded-xl border border-[var(--wb-border-strong)] bg-[var(--wb-surface)] text-[var(--wb-text)] shadow-2xl flex flex-col overflow-hidden"
      >
        <header className="h-11 shrink-0 px-3.5 flex items-center justify-between gap-3 border-b border-[var(--wb-border)] bg-[var(--wb-titlebar)]">
          <div className="flex items-center gap-2 min-w-0">
            <Bug className="w-4 h-4 text-[var(--wb-accent)] shrink-0" />
            <span className="text-xs font-semibold truncate">
              {isZh ? '扩展调试器' : 'Extension Debugger'}
            </span>
            <span className="text-[11px] text-[var(--wb-text-muted)] font-mono">Ctrl+Shift+D</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void oboxApi.debug.toggleDevTools()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs border border-[var(--wb-border)] bg-[var(--wb-bg)] hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] transition-colors cursor-pointer"
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>DevTools</span>
            </button>
            <button
              type="button"
              onClick={() => {
                refreshState();
                void refreshMetrics();
              }}
              title={isZh ? '刷新快照' : 'Refresh snapshot'}
              className="p-1.5 rounded text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)] transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setDebugPanelOpen(false)}
              title={isZh ? '关闭' : 'Close'}
              className="p-1.5 rounded text-[var(--wb-text-secondary)] hover:text-white hover:bg-red-600 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        <div className="flex-1 min-h-0 flex overflow-hidden">
          <DebugExtensionList
            snapshots={snapshots}
            sessions={sessions}
            selectedId={selectedSnapshot?.extensionId}
            isZh={isZh}
            onSelect={setDebugTargetExtId}
          />

          <section className="flex-1 min-w-0 flex flex-col overflow-hidden bg-[var(--wb-surface)]">
            <DebugToolbar
              activeTab={activeTab}
              isZh={isZh}
              hasSelection={Boolean(selectedSnapshot)}
              isDebugging={Boolean(activeSession)}
              reloading={reloading}
              onSelectTab={(tab) => {
                setActiveTab(tab);
                if (tab === 'runtime') void refreshMetrics();
              }}
              onToggleSession={() => void handleToggleSession()}
              onReload={() => void handleReload()}
            />

            {activeTab === 'logs' && (
              <DebugConsoleTab
                isZh={isZh}
                filteredLogs={filteredLogs}
                levelFilter={levelFilter}
                onlySelectedLogs={onlySelectedLogs}
                evalCommandId={evalCommandId}
                evalArgsJson={evalArgsJson}
                evalResult={evalResult}
                evalRunning={evalRunning}
                onLevelFilterChange={setLevelFilter}
                onOnlySelectedChange={setOnlySelectedLogs}
                onClearLogs={() => {
                  oboxApi.debug.clearLogs(
                    onlySelectedLogs && selectedSnapshot ? selectedSnapshot.extensionId : undefined,
                  );
                  setLogs(oboxApi.debug.getLogs({ limit: 300 }));
                }}
                onEvalCommandIdChange={setEvalCommandId}
                onEvalArgsJsonChange={setEvalArgsJson}
                onEvaluateCommand={() => void handleEvaluateCommand()}
              />
            )}

            {activeTab === 'inspector' && selectedSnapshot && (
              <DebugInspectorTab
                snapshot={selectedSnapshot}
                isZh={isZh}
                onSelectCommand={(cmd) => {
                  setEvalCommandId(cmd);
                  setActiveTab('logs');
                }}
              />
            )}

            {activeTab === 'runtime' && <DebugRuntimeTab metrics={metrics} />}
          </section>
        </div>
      </div>
    </div>
  );
}
